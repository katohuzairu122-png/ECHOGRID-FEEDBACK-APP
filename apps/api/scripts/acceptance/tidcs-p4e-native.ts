/** Run against an explicitly isolated, already-running development host only.
 * Requires two authenticated, disposable test-author storage states. Never print their contents.
 * This exercises the real Next publisher page, API, DB authority and bound R2, not a mock.
 */
import { chromium } from '@playwright/test';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

// Browser-only structural types avoid introducing DOM globals into Worker typechecking.
type BrowserVideo = { readyState:number; duration:number; currentTime:number; seeking:boolean; muted:boolean; videoWidth:number; videoHeight:number; textTracks:ArrayLike<{mode:string;cues:ArrayLike<unknown>|null}>; play():Promise<void> };

async function main() {
  const [origin,handle,bundle,ownerState,foreignState,mode='store',...extra]=process.argv.slice(2);
  assert.ok(!extra.length&&origin&&handle&&bundle&&ownerState&&foreignState&&['store','denied'].includes(mode),'INVALID_ARGUMENTS');
  assert.ok(/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin)&&Number(new URL(origin).port)>0&&Number(new URL(origin).port)<=65535,'LOOPBACK_ONLY');
  assert.ok(/^[A-Za-z0-9_-]{22}$/.test(handle)&&ownerState!==foreignState,'TEST_SCOPE_REQUIRED');
  const meta=await stat(bundle);assert.ok(meta.isFile()&&meta.size>0&&meta.size<=12*1024*1024,'BUNDLE_LIMIT');
  const bytes=await readFile(bundle);assert.ok(bytes.length===meta.size,'BUNDLE_CHANGED');
  const sha=createHash('sha256').update(bytes).digest('hex');
  const route=origin+'/platform/network-moderation/publishing/tidcs-av/'+handle;
  const workspace=origin+'/platform/network-moderation/publishing?tab=drafts&edit='+handle;
  const browser=await chromium.launch({headless:true});
  try{
    const owner=await browser.newContext({storageState:ownerState}),foreign=await browser.newContext({storageState:foreignState});
    await Promise.all([owner.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort()),foreign.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())]);
    const ownerPage=await owner.newPage(),foreignPage=await foreign.newPage();
    await ownerPage.goto(workspace);await foreignPage.goto(origin+'/platform/network-moderation/publishing');
    // Prove both browser sessions reach the actual official publishing workspace.
    await foreignPage.getByRole('heading',{name:'Official publishing',exact:true}).waitFor();
    if(mode==='denied'){
      for(const part of ['video','captions','transcript'])assert.ok([403,404].includes((await owner.request.get(route+'/'+sha+'/'+part,{maxRedirects:0})).status()),'PREVIOUS_OWNER_STILL_HAS_ACCESS');
      console.log(JSON.stringify({status:'PASS_NATIVE_PREVIOUS_OWNER_DENIAL',sha256:sha,publicationBlocked:true,formalAcceptance:'BLOCKED',hostAcceptance:false}));return;
    }
    const panel=ownerPage.getByRole('region',{name:'Private audiovisual candidate'});
    await panel.waitFor();let response=await owner.request.get(route,{maxRedirects:0});
    if(response.status()===404){
      await panel.getByLabel('Studio preview bundle').setInputFiles(bundle);
      await panel.getByRole('button',{name:'Store private candidate'}).click();
      await panel.getByText('Private bytes confirmed. Not approved for publication.',{exact:true}).waitFor({timeout:60000});
      response=await owner.request.get(route,{maxRedirects:0});
    }
    assert.equal(response.status(),200);const {data}=await response.json();
    assert.equal(data.sha256,sha);assert.equal(data.publicationBlocked,true);assert.equal(data.actualAVAttachment,false);assert.equal(data.sourceAuthorityVerified,false);assert.equal(data.providerAuthorized,false);
    await ownerPage.reload();await panel.locator('video').waitFor({timeout:30000});
    await ownerPage.waitForFunction(()=>{const v=(globalThis as unknown as {document:{querySelector<T>(selector:string):T|null}}).document.querySelector<BrowserVideo>('section[aria-label="Private audiovisual candidate"] video');return v&&v.readyState>=1&&Number.isFinite(v.duration);},{},{timeout:30000});
    const details=await panel.locator('video').evaluate(async v=>{const media=v as unknown as BrowserVideo;media.muted=true;media.textTracks[0]!.mode='showing';await media.play();return {duration:media.duration,width:media.videoWidth,height:media.videoHeight};});
    assert.equal(Math.round(details.duration*1000),data.durationMs);
    await ownerPage.waitForFunction(()=>(globalThis as unknown as {document:{querySelector<T>(selector:string):T|null}}).document.querySelector<BrowserVideo>('section[aria-label="Private audiovisual candidate"] video')!.currentTime>0.1,{},{timeout:30000});
    await panel.locator('video').evaluate(v=>{const media=v as unknown as BrowserVideo;media.currentTime=media.duration/2;});
    await ownerPage.waitForFunction(()=>{const v=(globalThis as unknown as {document:{querySelector<T>(selector:string):T|null}}).document.querySelector<BrowserVideo>('section[aria-label="Private audiovisual candidate"] video')!;return !v.seeking&&v.currentTime>=v.duration/2&&v.readyState>=2&&!!v.textTracks[0]?.cues?.length;},{},{timeout:30000});
    const range=await owner.request.get(route+'/'+sha+'/video',{headers:{Range:'bytes=0-63'},maxRedirects:0});assert.equal(range.status(),206);assert.equal((await range.body()).length,64);
    for(const part of ['video','captions','transcript']){
      const authorized=await owner.request.get(route+'/'+sha+'/'+part,{maxRedirects:0});assert.equal(authorized.status(),200);
      assert.equal(createHash('sha256').update(await authorized.body()).digest('hex'),data.parts[part].sha256,'READBACK_DIGEST');
      assert.ok([403,404].includes((await foreign.request.get(route+'/'+sha+'/'+part,{maxRedirects:0})).status()),'FOREIGN_ACCESS');
    }
    assert.ok([403,404].includes((await owner.request.get(route+'/'+('0'.repeat(64))+'/video',{maxRedirects:0})).status()),'WRONG_DIGEST');
    // No publication route is ever invoked by this harness.
    console.log(JSON.stringify({status:'PASS_NATIVE_PRIVATE_AV_BROWSER_SUBSET',sha256:sha,details,publicationBlocked:true,actualAVAttachment:false,formalAcceptance:'BLOCKED',fullAudiovisualAcceptance:false,hostAcceptance:false,providerAuthorized:false}));
  }finally{await browser.close();}
}
main().catch(()=>{console.error('BLOCKED: native browser acceptance subset failed; no acceptance receipt.');process.exitCode=1;});
