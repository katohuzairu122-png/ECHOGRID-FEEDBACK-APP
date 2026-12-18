import Link from 'next/link';
import { getFormatter,getTranslations } from 'next-intl/server';
import { loadOperationalInbox, platformInboxPath, businessInboxPath } from '@/lib/operational-inbox';
import { updateInboxRead,updateInboxPreference } from '@/lib/actions/operational-inbox';
import { Card,CardContent,CardHeader,CardTitle } from '@/components/ui';
import { InboxAction } from './inbox-action';

export async function OperationalInboxPage({scope,businessId,query}:{scope:'platform'|'business';businessId?:string;query:{unread?:string;offset?:string}}) {
  const t=await getTranslations('notifications.staff.operationalInbox');
  const format=await getFormatter();
  const unreadOnly=query.unread==='true';
  const raw=Number(query.offset??'0');
  const offset=Number.isSafeInteger(raw)&&raw>=0&&raw<=100000?raw:0;
  const page=scope==='platform'?platformInboxPath:businessInboxPath;
  const href=(unread:boolean,o=0)=>page+'?unread='+unread+'&offset='+o;
  const data=await loadOperationalInbox(scope,unreadOnly,offset,businessId).catch(()=>null);
  return <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
    <h1 className="text-2xl font-semibold">{t('title')}</h1>
    {scope==='business' && <Link className="underline text-sm" href="/dashboard/notifications">{t('recentActivity')}</Link>}
    {!data ? <p role="alert">{t('unavailable')}</p> : <>
      <p role="status" className="font-medium">{t('unread')}: {format.number(data.unread)}</p>
      <nav className="flex gap-4" aria-label={t('title')}>
        <Link className="underline" aria-current={!unreadOnly?'page':undefined} href={href(false)}>{t('all')}</Link>
        <Link className="underline" aria-current={unreadOnly?'page':undefined} href={href(true)}>{t('unread')}</Link>
      </nav>
      <Card><CardContent className="p-4">
        {data.items.length===0 ? <p>{t('empty')}</p> :
          <ul className="divide-y">{data.items.map(item=><li key={item.kind+':'+item.sourceId} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className={item.read?'':'font-semibold'}>{t('kinds.'+item.kind)}</p>
              <p className="break-words"><bdi>{item.name??t('unnamed')}</bdi></p>
              <time className="text-sm" dateTime={item.occurredAt}>{format.dateTime(new Date(item.occurredAt),'short')}</time>
              <p className="text-xs">{item.read?t('read'):t('unread')}</p>
              {(scope==='platform'||item.accountId) && <Link className="text-sm underline" href={scope==='business'?'/dashboard/loyalty/accounts/'+encodeURIComponent(item.accountId!):item.kind==='report_submitted'||item.kind==='incident_reported'?'/platform/quality/'+encodeURIComponent(item.sourceId):item.kind==='appeal_submitted'?'/platform/customers/appeals':item.kind==='verification_submitted'?'/platform/business-verifications/'+encodeURIComponent(item.businessId??''):'/platform/businesses/'+encodeURIComponent(item.businessId??'')}>{t('open')}</Link>}
            </div>
            <InboxAction key={String(item.read)} action={updateInboxRead.bind(null,scope,businessId,item.kind,item.sourceId,!item.read)} label={item.read?t('markUnread'):t('markRead')} failedLabel={t('failed')}/>
          </li>)}</ul>}
        <nav className="flex gap-4 mt-2">
          {offset>0 && <Link className="underline" href={href(unreadOnly,Math.max(0,offset-25))}>{t('previous')}</Link>}
          {data.more && offset<100000 && <Link className="underline" href={href(unreadOnly,offset+25)}>{t('next')}</Link>}
        </nav>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>{t('preferences')}</CardTitle></CardHeader><CardContent className="space-y-3">
        <p className="text-sm">{t('preferencesHelp')}</p>
        {data.preferences.map(pref=><div key={pref.kind} className="flex flex-wrap items-center justify-between gap-2">
          <div><p>{t('kinds.'+pref.kind)}</p><p className="text-xs">{pref.enabled?t('enabled'):t('muted')}</p></div>
          <InboxAction key={String(pref.enabled)} action={updateInboxPreference.bind(null,scope,businessId,pref.kind,!pref.enabled)} label={pref.enabled?t('mute'):t('enable')} failedLabel={t('failed')}/>
        </div>)}
      </CardContent></Card>
    </>}
  </div>;
}
