/**
 * Browser-test stand-in for the discovery server actions (the real module is server-only). ?mode=error answers a failure. Synthetic only; no API is called.
 * The submitted FormData is exposed on window.__submitted so the spec can assert exactly what would be sent.
 */
export interface DiscoveryFormState { ok?: string; error?: string }
const mode = new URLSearchParams(location.search).get('mode') ?? 'ok';
const record = (name: string, form: FormData | null) => { (window as unknown as { __submitted: unknown[] }).__submitted = [...(((window as unknown as { __submitted?: unknown[] }).__submitted) ?? []), { name, fields: form ? [...form.entries()].map(([k, v]) => [k, String(v)]) : [] }]; };
export async function savePreferencesAction(_p: DiscoveryFormState, form: FormData): Promise<DiscoveryFormState> { record('save', form); await new Promise((r) => setTimeout(r, 60)); return mode === 'error' ? { error: 'FAILED' } : { ok: 'saved' }; }
export async function clearPreferencesAction(): Promise<DiscoveryFormState> { record('clear', null); await new Promise((r) => setTimeout(r, 60)); return mode === 'error' ? { error: 'FAILED' } : { ok: 'cleared' }; }
export async function setDiscoveryParticipationAction(_p: DiscoveryFormState, form: FormData): Promise<DiscoveryFormState> { record('participation', form); await new Promise((r) => setTimeout(r, 60)); return mode === 'error' ? { error: 'unavailable' } : { ok: String(form.get('intent')) === 'withdraw' ? 'withdrawn' : 'opted_in' }; }
export async function recordDiscoveryOpenAction(): Promise<void> {}
