'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { moderationPath } from '../moderation';

type Attachment={id:string;contentType:string;stored:boolean;durationMs:number|null;state?:string;canRetry?:boolean;errorCode?:string|null};
export function OfficialAttachmentPanel({handle,refreshKey}:{handle:string;refreshKey:string}) {
  const [attachment,setAttachment]=useState<Attachment|null>(null);
  const [file,setFile]=useState<File|null>(null);
  const [busy,setBusy]=useState(false);
  const [editable,setEditable]=useState(false);
  const [message,setMessage]=useState('');
  const path=`${moderationPath}/publishing/media/${handle}`;
  const generation=useRef(0);
  const denied=(status:number)=>status===401||status===403||status===404;
  useEffect(()=>{
    if(!handle) return;
    const controller=new AbortController();
    const current=++generation.current;
    setEditable(false); setAttachment(null); setFile(null); setBusy(false); setMessage('');
    fetch(path,{cache:'no-store',signal:controller.signal}).then(async r=>{
      const j=await r.json();
      if(controller.signal.aborted||current!==generation.current)return;
      setEditable(r.ok);
      setAttachment(r.ok?j.result:null);
    }).catch(()=>{if(!controller.signal.aborted&&current===generation.current)setEditable(false);});
    return ()=>{controller.abort();generation.current++;};
  },[handle,path,refreshKey]);
  const jobState=attachment?.state;
  useEffect(()=>{
    if(busy||!editable||!jobState||!['VALIDATING','UPLOADED','PROCESSING','MODERATION_PENDING'].includes(jobState))return;
    const controller=new AbortController();
    const current=generation.current;
    let pending=false;
    const timer=setInterval(()=>{
      if(pending)return;
      pending=true;
      fetch(path,{cache:'no-store',signal:controller.signal}).then(async r=>{
        if(controller.signal.aborted||current!==generation.current)return;
        if(denied(r.status)){
          setEditable(false);setAttachment(null);setFile(null);
          setMessage('Access to this draft has ended. Sign in again or reopen an authorized draft.');
          return;
        }
        if(r.ok){const j=await r.json();if(!controller.signal.aborted&&current===generation.current)setAttachment(j.result);}
      }).catch(()=>undefined).finally(()=>{pending=false;});
    },3000);
    return ()=>{clearInterval(timer);controller.abort();};
  },[busy,editable,path,jobState]);
  async function change(method:'POST'|'DELETE'|'PATCH') {
    if(busy||!editable||(!file&&method==='POST'))return;
    if(method==='POST'&&file&&(!['image/jpeg','image/png','image/webp','video/mp4'].includes(file.type)||file.size<1||file.size>(file.type==='video/mp4'?5:3)*1024*1024)){setMessage('Choose a supported file within 3 MiB (image) or 5 MiB (video).');return;}
    const current=generation.current;
    setBusy(true);setMessage('');
    try{
      const r=await fetch(path,{method,...(method==='POST'&&file?{body:file,headers:{'Content-Type':file.type}}:{}),signal:AbortSignal.timeout(70000)});
      const j=await r.json();
      if(current!==generation.current)return;
      if(denied(r.status)){
        setEditable(false);setAttachment(null);setFile(null);
        setMessage('Access to this draft has ended. Sign in again or reopen an authorized draft.');
        return;
      }
      if(!r.ok)throw new Error(typeof j.error==='string'?j.error:'The change could not be confirmed.');
      setAttachment(method==='DELETE'?null:j.result);
      setFile(null);
      setMessage(method==='DELETE'?'Attachment removed from this draft.':j.result?.stored?'Media screened and stored on the saved draft. It is not published.':'Media job recorded. Publication remains blocked until it is ready.');
    }catch(error){
      if(current!==generation.current)return;
      setMessage(error instanceof Error&&error.message.length<=220?error.message:'The change could not be confirmed. Refresh the draft to check its status.');
      const r=await fetch(path,{cache:'no-store'}).catch(()=>null);
      if(current!==generation.current)return;
      if(r&&denied(r.status)){setEditable(false);setAttachment(null);setFile(null);setMessage('Access to this draft has ended. Sign in again or reopen an authorized draft.');}
      else if(r?.ok){const j=await r.json().catch(()=>null);if(j&&current===generation.current)setAttachment(j.result);}
    }finally{if(current===generation.current)setBusy(false);}
  }
  return <section aria-labelledby="official-attachment-title" className="space-y-2 rounded-lg border border-neutral-200 bg-white p-3">
    <h3 id="official-attachment-title" className="font-medium">Add media to saved draft</h3>
    <p className="text-sm">Save the current text before attaching. One screened image or MP4 clip up to ten seconds per revision. Remove the attachment before editing the text. Media is not visible until the post is published.</p>
    {!editable?<p>Save or open an editable draft first.</p>:attachment?<div className="space-y-2">
      <p aria-live="polite">{attachment.stored?'Screened and stored':attachment.state==='REJECTED'?'Media did not pass screening. Remove it or contact moderation.':attachment.state==='FAILED'?'Processing failed. Retry if available or remove the file.':attachment.state==='MODERATION_PENDING'?'Moderation pending':attachment.state==='PROCESSING'?'Processing media':attachment.state==='UPLOADED'?'Uploaded — waiting for processing':'Storage not confirmed — remove before publishing'}</p>
      {attachment.stored&&(attachment.contentType==='video/mp4'
        ?<video src={`${moderationPath}/media-preview/${attachment.id}?draft=1`} controls playsInline preload="none" className="max-w-full" aria-label="Draft video preview"/>
        :<img src={`${moderationPath}/media-preview/${attachment.id}?draft=1`} className="max-w-full" alt="Draft media preview"/>)}
      {attachment.canRetry&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void change('PATCH')}>Retry processing</Button>}
      <Button type="button" variant="outline" disabled={busy} onClick={()=>void change('DELETE')}>Remove attachment</Button>
    </div>:<div className="space-y-2">
      <label htmlFor="official-attach-file">JPEG, PNG, WebP or MP4</label>
      <input id="official-attach-file" className="block w-full" type="file" accept="image/jpeg,image/png,image/webp,video/mp4" disabled={busy} onChange={e=>setFile(e.target.files?.[0]??null)}/>
      <Button type="button" disabled={!file||busy} onClick={()=>void change('POST')}>{busy?'Processing…':'Screen and attach'}</Button>
    </div>}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
