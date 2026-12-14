// Private Worker service-binding gateway. No route or workers.dev deployment is configured.
export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || !['/normalize','/screen'].includes(new URL(request.url).pathname)) return new Response(null,{status:404});
    if (!env.OFFICIAL_MEDIA_PRIVATE_ORIGIN || !env.OFFICIAL_MEDIA_SERVICE_TOKEN || env.OFFICIAL_MEDIA_SERVICE_TOKEN.length < 32) return new Response(null,{status:503});
    const origin=new URL(env.OFFICIAL_MEDIA_PRIVATE_ORIGIN);
    if (origin.protocol!=='https:' || origin.username || origin.password || origin.search || origin.hash || origin.pathname!=='/') return new Response(null,{status:503});
    const type=request.headers.get('content-type')??'';
    const checksum=request.headers.get('x-input-sha256')??'';
    const cap=type==='video/mp4'?5*1024*1024:['image/png','image/jpeg','image/webp'].includes(type)?3*1024*1024:0;
    if (!cap||! /^[0-9a-f]{64}$/.test(checksum)||!request.body) return new Response(null,{status:422});
    const reader=request.body.getReader(); const parts=[];let size=0;
    try {for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap){await reader.cancel();return new Response(null,{status:413});}parts.push(value);}}finally{reader.releaseLock();}
    if(!size)return new Response(null,{status:422});
    const body=new Uint8Array(size);let offset=0;for(const part of parts){body.set(part,offset);offset+=part.byteLength;}
    const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',body))).map(v=>v.toString(16).padStart(2,'0')).join('');
    if(actual!==checksum)return new Response(null,{status:422});
    const url=new URL(new URL(request.url).pathname,origin);
    return fetch(url,{method:'POST',body,headers:{Authorization:'Bearer '+env.OFFICIAL_MEDIA_SERVICE_TOKEN,'Content-Type':type,'X-Input-Sha256':checksum},redirect:'error',signal:AbortSignal.timeout(url.pathname==='/screen'?55000:24000)});
  }
};
