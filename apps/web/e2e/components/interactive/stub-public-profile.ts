/**
 * Browser-test stand-in for the business public-profile server action (the real module is server-only). The page's ?mode= query picks the answer:
 * `fields` (default) mimics the API's PROFILE_VALIDATION_FAILED field list, `internal` mimics an unexpected server failure. Synthetic only; no API is called.
 */
export interface PublicProfileFormState { errorCode?: string; fieldErrors?: { field: string; rule: string }[]; done?: string }
const mode = new URLSearchParams(location.search).get('mode') ?? 'fields';
export async function businessPublicProfileAction(_prev: PublicProfileFormState, formData: FormData): Promise<PublicProfileFormState> {
  (window as unknown as { __submitted: unknown }).__submitted = JSON.parse(String(formData.get('content')));
  await new Promise((resolve) => setTimeout(resolve, 80));
  if (mode === 'internal') return { errorCode: 'FAILED' };
  return {
    errorCode: 'INVALID',
    fieldErrors: [{ field: 'translations[0].summary', rule: 'contact_pattern' }, { field: 'locations[0].country_code', rule: 'invalid_country' }, { field: 'website_url', rule: 'invalid_host' }],
  };
}
export async function publicProfileStatusAction(): Promise<PublicProfileFormState> { return {}; }
