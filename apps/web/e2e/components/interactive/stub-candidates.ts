/**
 * Browser-test stand-in for the counter's progressive-recognition server action. Behaviour follows the page's ?state= query. Synthetic names and masked
 * numbers only; nothing here talks to any API. Calls are counted on window.__searches so the spec can prove the debounce and the seven-digit minimum.
 */
const state = new URLSearchParams(location.search).get('state') ?? 'ok';
export type CounterCandidatesState = { status: 'ready'; candidates: { handle: string; phoneMasked: string; displayName: string }[] } | { status: 'throttled' } | { status: 'error' };
export async function counterCandidatesAction(raw: string): Promise<CounterCandidatesState> {
  const w = window as unknown as { __searches?: string[] };
  (w.__searches ??= []).push(raw);
  await new Promise((r) => setTimeout(r, 60));
  if (state === 'throttled') return { status: 'throttled' };
  if (state === 'error') return { status: 'error' };
  if (state === 'none') return { status: 'ready', candidates: [] };
  return {
    status: 'ready',
    candidates: [
      { handle: 'h-1', phoneMasked: '+•••••••4567', displayName: 'Amina' },
      { handle: 'h-2', phoneMasked: '+•••••••8910', displayName: 'A very long member first name that must wrap and never overflow the narrow counter column' },
    ],
  };
}
