'use client';
import Link from 'next/link';
import { useEffect,useState } from 'react';
import { useFormatter,useTranslations } from 'next-intl';

export function OperationalInboxBadge({scope,businessId}:{scope:'platform'|'business';businessId?:string}) {
  const t=useTranslations('notifications.staff.operationalInbox');
  const format=useFormatter();
  const [count,setCount]=useState<number|null>(null);
  const [denied,setDenied]=useState(false);
  useEffect(()=>{
    setCount(null);setDenied(false);
    let stopped=false;let refused=false;let failures=0;
    let timer:ReturnType<typeof setTimeout>|undefined;let request:AbortController|undefined;
    async function refresh(){
      if(stopped||refused||request||document.visibilityState!=='visible')return;
      clearTimeout(timer);
      const controller=new AbortController();request=controller;
      const timeout=setTimeout(()=>controller.abort(),10000);
      try{
        const res=await fetch('/api/operational-inbox/unread?scope='+scope+(businessId?'&businessId='+encodeURIComponent(businessId):''),{credentials:'same-origin',cache:'no-store',signal:controller.signal});
        if(res.status===401||res.status===403){refused=true;if(!stopped){setDenied(true);setCount(null);}return;}
        if(!res.ok)throw new Error('unavailable');
        const d=await res.json() as {scope?:unknown;businessId?:unknown;unread?:unknown};
        if(d.scope!==scope||d.businessId!==(businessId??null)||typeof d.unread!=='number'||!Number.isSafeInteger(d.unread)||d.unread<0)throw new Error('invalid');
        failures=0;if(!stopped)setCount(d.unread);
      }catch{failures++;if(!stopped)setCount(null);}
      finally{
        clearTimeout(timeout);request=undefined;
        if(!stopped&&!refused&&document.visibilityState==='visible')timer=setTimeout(()=>{void refresh()},Math.min(60000*2**failures,300000));
      }
    }
    function visibility(){if(document.visibilityState==='visible')void refresh();else clearTimeout(timer);}
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',visibility);window.addEventListener('online',visibility);
    void refresh();
    return()=>{stopped=true;clearTimeout(timer);request?.abort();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',visibility);window.removeEventListener('online',visibility);};
  },[scope,businessId]);
  if(denied)return null;
  return <Link className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-current/20 px-3 text-sm" href={scope==='platform'?'/platform/notifications':'/dashboard/notifications/inbox'}>
    {t('title')} <span role="status" className="tabular-nums" title={count===null?t('unavailable'):t('unread')}>{count===null?'—':format.number(count)}</span>
  </Link>;
}
