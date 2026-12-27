import { beforeEach, expect, it, vi } from 'vitest';
import { saveBusinessColoursAction } from './business-colours';
import { apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/business', () => ({ getActiveBusiness: vi.fn() }));

const form = (v: Record<string, string>) => { const d = new FormData(); for (const [k, x] of Object.entries(v)) d.set(k, x); return d; };
const good = { primaryColor: '#1f3a5f', secondaryColor: '#ffffff', accentColor: '#f5c542' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getActiveBusiness).mockResolvedValue({ id: 'business' } as Awaited<ReturnType<typeof getActiveBusiness>>);
  vi.mocked(apiFetch).mockResolvedValue({});
});

it('saves readable colours through PUT /business-appearance for the active business only', async () => {
  expect(await saveBusinessColoursAction({}, form(good))).toEqual({ status: 'saved' });
  expect(apiFetch).toHaveBeenCalledWith('/business-appearance', expect.objectContaining({ method: 'PUT', businessId: 'business', body: JSON.stringify(good) }));
});
it('refuses unreadable text, an invisible accent, malformed colours and a missing business without calling the API', async () => {
  expect(await saveBusinessColoursAction({}, form({ ...good, secondaryColor: '#1f3a60' }))).toEqual({ status: 'error' });
  expect(await saveBusinessColoursAction({}, form({ ...good, accentColor: '#1f3a61' }))).toEqual({ status: 'error' });
  expect(await saveBusinessColoursAction({}, form({ ...good, primaryColor: 'red' }))).toEqual({ status: 'error' });
  vi.mocked(getActiveBusiness).mockResolvedValue(null as never);
  expect(await saveBusinessColoursAction({}, form(good))).toEqual({ status: 'error' });
  expect(apiFetch).not.toHaveBeenCalled();
});
it('reports a server refusal as an error state, never a thrown error', async () => {
  vi.mocked(apiFetch).mockRejectedValue(new Error('403'));
  expect(await saveBusinessColoursAction({}, form(good))).toEqual({ status: 'error' });
});
