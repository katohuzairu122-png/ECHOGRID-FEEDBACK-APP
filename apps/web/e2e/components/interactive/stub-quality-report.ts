/** Browser-test stand-in for the report server action: records the submitted form and answers like the API would (synthetic, no network). */
export async function submitQualityReportAction(_previous: unknown, form: FormData): Promise<{ ok?: 'sent'; error?: 'invalid' }> {
  const w = window as unknown as { __submitted: Record<string, string>[] };
  w.__submitted = [...(w.__submitted ?? []), Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]))];
  return String(form.get('description') ?? '').trim().length < 5 ? { error: 'invalid' } : { ok: 'sent' };
}
