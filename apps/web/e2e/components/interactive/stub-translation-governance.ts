/** Browser-test stand-ins for the translation governance server actions: record what the form sent and answer like the API would (synthetic, no network). */
type State = { ok?: 'saved' | 'created'; error?: 'invalid' | 'admin' };
const record = (name: string, form: FormData) => {
  const w = window as unknown as { __submitted: { name: string; fields: Record<string, string> }[] };
  w.__submitted = [...(w.__submitted ?? []), { name, fields: Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])) }];
};
export async function createTranslationCorrectionAction(_p: State, form: FormData): Promise<State> { record('create', form); return { ok: 'created' }; }
export async function transitionTranslationCorrectionAction(_p: State, form: FormData): Promise<State> {
  record('transition', form);
  return new URLSearchParams(location.search).get('mode') === 'admin-only' ? { error: 'admin' } : { ok: 'saved' };
}
export async function acknowledgeTranslationNoticeAction(route: string): Promise<void> {
  const w = window as unknown as { __acks: string[] };
  w.__acks = [...(w.__acks ?? []), route];
}
