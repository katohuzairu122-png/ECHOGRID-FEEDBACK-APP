'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { Badge, Button } from '@/components/ui';
import { rescanQualityAttachmentAction, type QualityActionState } from '@/lib/actions/quality-workspace';
import type { QualityAttachmentItem } from '@/lib/quality-workspace';

const INITIAL: QualityActionState = {};

function Rescan({ id, attachmentId }: { id: string; attachmentId: string }) {
  const t = useTranslations('platform.console.quality.attachments');
  const [state, action, pending] = useActionState(rescanQualityAttachmentAction, INITIAL);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="attachmentId" value={attachmentId} />
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? t('scanning') : t('rescan')}</Button>
      {state.error && <span role="status" className="ms-2 text-xs text-neutral-700">{t('rescanFailed')}</span>}
    </form>
  );
}

/** MASTER-05: screenshots of one report. Only a file that passed the malware scan can be downloaded; an unscanned one can be rescanned; an infected one is never offered. */
export function AttachmentsSection({ id, items }: { id: string; items: QualityAttachmentItem[] }) {
  const t = useTranslations('platform.console.quality.attachments');
  return (
    <section aria-labelledby={`att-${id}`} className="flex flex-col gap-2 rounded-lg border border-neutral-300 bg-white p-4" data-testid="quality-attachments">
      <h2 id={`att-${id}`} className="text-base font-semibold text-neutral-900">{t('title')}</h2>
      {items.length === 0 ? <p className="text-sm text-neutral-700">{t('none')}</p> : (
        <ul className="flex flex-col gap-2">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
              <Badge variant={a.scanStatus === 'CLEAN' ? 'success' : a.scanStatus === 'INFECTED' ? 'danger' : 'warning'}>{t(`scan.${a.scanStatus as 'CLEAN'}`)}</Badge>
              <span dir="ltr">{a.contentType} · {Math.max(1, Math.round(a.sizeBytes / 1024))} KB</span>
              {a.scanStatus === 'CLEAN' && <a href={`/api/platform/quality-attachment/${id}/${a.id}`} download className="font-medium underline">{t('download')}</a>}
              {(a.scanStatus === 'PENDING' || a.scanStatus === 'SCAN_UNAVAILABLE') && <Rescan id={id} attachmentId={a.id} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
