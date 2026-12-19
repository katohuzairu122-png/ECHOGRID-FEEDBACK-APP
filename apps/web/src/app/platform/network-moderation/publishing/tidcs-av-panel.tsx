'use client';
import { useEffect, useState } from 'react';

type Preview={sha256:string;profile:string;locale:string;durationMs:number;publicationBlocked:true;actualAVAttachment:false;releaseReady:false;providerAuthorized:false;sourceAuthorityVerified:false};
function verified(data:unknown):Preview|null{
  if(!data||typeof data!=='object')return null;
  const v=data as Partial<Preview>;
  return typeof v.sha256==='string'&&/^[a-f0-9]{64}$/.test(v.sha256)&&['landscape','portrait','square'].includes(v.profile??'')&&typeof v.locale==='string'&&/^[a-z]{2}(?:-[A-Z]{2})?$/.test(v.locale)&&typeof v.durationMs==='number'&&Number.isSafeInteger(v.durationMs)&&v.durationMs>0&&v.durationMs<=120000&&v.publicationBlocked===true&&v.actualAVAttachment===false&&v.releaseReady===false&&v.providerAuthorized===false&&v.sourceAuthorityVerified===false?v as Preview:null;
}
export function TidcsAvPanel({handle,refreshKey}:{handle:string;refreshKey:string}){
  const path=`/platform/network-moderation/publishing/tidcs-av/${handle}`;
  const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  useEffect(()=>{
    const c=new AbortController();setPreview(null);setFile(null);
    fetch(path,{cache:'no-store',signal:c.signal}).then(async r=>{if(r.ok){const body=await r.json();if(!c.signal.aborted)setPreview(verified(body.data));}}).catch(()=>{});
    return ()=>c.abort();
  },[path,refreshKey]);
  async function upload(){
    if(!file||busy)return;
    if(file.size===0||file.size>12*1024*1024){setMessage('Choose a bundle no larger than 12 MB.');return;}
    setBusy(true);setPreview(null);setMessage('');
    try{
      const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/vnd.tidcs.av-preview'},body:file,cache:'no-store',signal:AbortSignal.timeout(45000)});
      const b=response.ok?verified((await response.json()).data):null;
      if(!b){setMessage(response.status===409?'This saved draft revision already has a different candidate.':'Private candidate not confirmed.');return;}
      setPreview(b);setMessage('Private bytes confirmed. Not approved for publication.');
    }catch{setMessage('Private candidate not confirmed.');}finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-lg border p-4" aria-label="Private audiovisual candidate">
    <h2 className="font-semibold">Private audiovisual candidate</h2>
    <p className="text-sm">Development only. Upload a locally verified Studio bundle for this saved draft. This is not an official attachment, moderation approval or publication authorization.</p>
    <label className="block text-sm">Studio preview bundle <input disabled={busy||!!preview} type="file" accept=".tidcsav" onChange={e=>setFile(e.target.files?.[0]??null)}/></label>
    <button type="button" disabled={!file||busy||!!preview} className="rounded border px-3 py-2 disabled:opacity-50" onClick={upload}>{busy?'Verifying…':'Store private candidate'}</button>
    <p role="status" aria-live="polite">{message}</p>
    {preview&&<div className="space-y-2"><p className="text-sm">{preview.profile} · {preview.durationMs/1000} seconds · publication blocked</p>
      <video key={preview.sha256} controls preload="metadata" className="w-full max-w-2xl" src={path+'/'+preview.sha256+'/video'}><track kind="captions" src={path+'/'+preview.sha256+'/captions'} srcLang={preview.locale} label="Captions"/></video>
      <a className="underline" href={path+'/'+preview.sha256+'/transcript'}>Read transcript</a>
    </div>}
  </section>;
}
