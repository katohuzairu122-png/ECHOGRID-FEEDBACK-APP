'use client';
import { useActionState } from 'react';
import type { InboxActionState } from '@/lib/actions/operational-inbox';
import { Button } from '@/components/ui';

export function InboxAction({action,label,failedLabel}:{action:(state:InboxActionState,form:FormData)=>Promise<InboxActionState>;label:string;failedLabel:string}) {
  const [state,submit,pending]=useActionState(action,{});
  return <form action={submit} className="flex flex-col items-start gap-1">
    <Button type="submit" size="sm" variant="outline" disabled={pending}>{label}</Button>
    {state.failed && <p className="text-xs text-danger" role="alert">{failedLabel}</p>}
  </form>;
}
