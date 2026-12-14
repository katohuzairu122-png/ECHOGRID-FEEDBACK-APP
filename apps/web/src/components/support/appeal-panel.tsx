import { appealReasons,supportLabel } from '@/lib/support-workspace';
import type { SupportAppeal } from '@/lib/support-workspace';
export function AppealPanel({appeal,action}:{appeal:SupportAppeal|null;action:(form:FormData)=>Promise<void>}){
  return <section className="space-y-3 rounded-lg border p-4"><h2 className="font-semibold">Independent appeal</h2>{appeal?<p>{supportLabel(appeal.reason)} · {supportLabel(appeal.status)}</p>:<form action={action} className="grid gap-3"><label>Reason <select name="reason" required className="rounded border p-2">{appealReasons.map(reason=><option key={reason} value={reason}>{supportLabel(reason)}</option>)}</select></label><button type="submit" className="rounded border p-2">Request independent review</button></form>}<p className="text-sm">Review does not automatically reverse a decision or change an account.</p></section>;
}
