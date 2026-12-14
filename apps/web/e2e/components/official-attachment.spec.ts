import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

/**
 * Real Chromium, real hydrated component, synthetic intercepted HTTP responses (NOT API or production acceptance).
 * Desktop/mobile and LTR/RTL layout; the complete signed-in media flow remains in the disposable-stack suite.
 */
const ROOT=path.resolve(__dirname,'../../node_modules/.cache/tentaship-component-fixtures');
const origin='https://official-media-acceptance.invalid';
const endpoint='/platform/network-moderation/publishing/media/fixtureofficialmedia01';
const attachmentId='11111111-1111-4111-8111-111111111111';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X4j8AAAAASUVORK5CYII=','base64');
type State='UPLOADED'|'PROCESSING'|'MODERATION_PENDING'|'READY'|'FAILED'|'REJECTED';
function model(state:State,contentType='image/png'){
  return {id:attachmentId,contentType,stored:state==='READY',durationMs:contentType==='video/mp4'?1000:null,state,canRetry:state==='FAILED'};
}
async function mount(page:Page,locale:'en'|'ar'){
  let attachment:ReturnType<typeof model>|null=null;
  let status=200;
  let failure=false;
  const mutations:string[]=[];
  await page.route(origin+'/**',async route=>{
    const req=route.request();
    const p=new URL(req.url()).pathname;
    if(p==='/')return route.fulfill({path:path.join(ROOT,`official-attachment-${locale}.html`),contentType:'text/html'});
    if(p==='/official-attachment-entry.js')return route.fulfill({path:path.join(ROOT,'official-attachment-entry.js'),contentType:'text/javascript'});
    if(p.startsWith('/platform/network-moderation/media-preview/'))return route.fulfill({status:200,body:png,contentType:'image/png'});
    if(p!==endpoint)return route.fulfill({status:404});
    if(status!==200)return route.fulfill({status,json:{error:'not authorized'}});
    const method=req.method();
    if(method==='POST'){
      mutations.push('POST');
      if(failure)return route.fulfill({status:503,json:{error:'Processing unavailable'}});
      attachment=model('UPLOADED',req.headers()['content-type']);
    }else if(method==='DELETE'){
      mutations.push('DELETE');attachment=null;
    }else if(method==='PATCH'){
      mutations.push('PATCH');attachment=model('PROCESSING',attachment?.contentType);
    }
    return route.fulfill({status:200,json:{result:attachment}});
  });
  await page.goto(origin);
  const panel=page.getByRole('region',{name:'Add media to saved draft'});
  await expect(panel.locator('input[type=file]')).toBeVisible();
  return {panel,mutations,setState:(s:State,mime?:string)=>{attachment=model(s,mime??attachment?.contentType);},expire:()=>{status=403;},fail:()=>{failure=true;}};
}

for(const locale of ['en','ar'] as const){
  test(`official attachment state transitions, removal and layout (${locale})`,async({page})=>{
    const {panel,mutations,setState}=await mount(page,locale);
    const upload=panel.locator('input[type=file]');
    expect(await page.evaluate(()=>document.documentElement.dir)).toBe(locale==='ar'?'rtl':'ltr');
    await expect(panel.getByRole('button',{name:'Screen and attach'})).toBeDisabled();
    await upload.setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
    await panel.getByRole('button',{name:'Screen and attach'}).click();
    await expect(panel.getByText('Uploaded — waiting for processing',{exact:true})).toBeVisible();
    await expect(panel.locator('img,video')).toHaveCount(0);
    setState('PROCESSING');
    await expect(panel.getByText('Processing media',{exact:true})).toBeVisible();
    setState('MODERATION_PENDING');
    await expect(panel.getByText('Moderation pending',{exact:true})).toBeVisible();
    await expect(panel.locator('img,video')).toHaveCount(0);
    setState('READY');
    await expect(panel.getByText('Screened and stored',{exact:true})).toBeVisible();
    await expect(panel.getByAltText('Draft media preview')).toBeVisible();
    await panel.getByRole('button',{name:'Remove attachment'}).click();
    await expect(upload).toBeVisible();
    await expect(panel.locator('img,video')).toHaveCount(0);
    await upload.setInputFiles({name:'test.mp4',mimeType:'video/mp4',buffer:Buffer.from('synthetic transport fixture')});
    await panel.getByRole('button',{name:'Screen and attach'}).click();
    await expect(panel.getByText('Uploaded — waiting for processing',{exact:true})).toBeVisible();
    setState('REJECTED');
    await expect(panel.getByText(/Media did not pass screening/)).toBeVisible();
    await expect(panel.locator('video')).toHaveCount(0);
    expect(mutations).toEqual(['POST','DELETE','POST']);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  });
  test(`official attachment failures, retry and access expiry (${locale})`,async({page})=>{
    const {panel,setState,expire,mutations}=await mount(page,locale);
    await panel.locator('input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
    await panel.getByRole('button',{name:'Screen and attach'}).click();
    await expect(panel.getByText('Uploaded — waiting for processing',{exact:true})).toBeVisible();
    setState('FAILED');
    await expect(panel.getByRole('button',{name:'Retry processing'})).toBeVisible();
    await panel.getByRole('button',{name:'Retry processing'}).click();
    await expect(panel.getByText('Processing media',{exact:true})).toBeVisible();
    expire();
    await expect(panel.getByRole('status')).toContainText('Access to this draft has ended');
    await expect(panel.getByRole('button')).toHaveCount(0);
    await expect(panel.locator('img,video,input[type=file]')).toHaveCount(0);
    expect(mutations).toEqual(['POST','PATCH']);
  });
}
test('failed upload has an actionable notice, no attachment preview',async({page})=>{
  const {panel,fail}=await mount(page,'en');
  fail();
  await panel.locator('input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
  await panel.getByRole('button',{name:'Screen and attach'}).click();
  await expect(panel.getByRole('status')).toContainText('Processing unavailable');
  await expect(panel.locator('img,video')).toHaveCount(0);
});
