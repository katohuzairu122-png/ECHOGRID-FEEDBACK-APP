import test from 'node:test';
import assert from 'node:assert/strict';
import gateway from './private-gateway.mjs';

const bytes=new Uint8Array([1,2,3]);
const checksum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
const env={OFFICIAL_MEDIA_PRIVATE_ORIGIN:'https://private-provider.invalid/',OFFICIAL_MEDIA_SERVICE_TOKEN:'x'.repeat(32)};
const request=(path='/screen',hash=checksum)=>new Request('https://official-media.internal'+path,{method:'POST',body:bytes,headers:{'Content-Type':'image/png','X-Input-Sha256':hash}});

test('private gateway rejects invalid origin, invalid path and forged checksum without egress',async t=>{
  const call=t.mock.method(globalThis,'fetch',async()=>new Response('unexpected'));
  assert.equal((await gateway.fetch(request('/callback'),env)).status,404);
  assert.equal((await gateway.fetch(request('/screen','a'.repeat(64)),env)).status,422);
  assert.equal((await gateway.fetch(request(),{...env,OFFICIAL_MEDIA_PRIVATE_ORIGIN:'http://unsafe.invalid/'})).status,503);
  assert.equal(call.mock.callCount(),0);
});

test('private gateway derives destination and server credential, never forwards caller-supplied auth',async t=>{
  const call=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url.href,'https://private-provider.invalid/screen');
    assert.equal(options.headers.Authorization,'Bearer '+env.OFFICIAL_MEDIA_SERVICE_TOKEN);
    assert.equal(options.headers['X-Input-Sha256'],checksum);
    assert.equal(options.redirect,'error');
    assert.deepEqual(options.body,bytes);
    return new Response('provider response');
  });
  const input=request();input.headers.set('Authorization','Bearer forged');
  assert.equal(await (await gateway.fetch(input,env)).text(),'provider response');
  assert.equal(call.mock.callCount(),1);
});
