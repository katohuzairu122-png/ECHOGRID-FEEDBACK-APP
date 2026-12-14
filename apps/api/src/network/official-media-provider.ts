import type { OfficialMediaProcessor, OfficialMediaModerator } from './official-media-processing';

/** Private service binding only: no public URL, client-provided endpoint, or fabricated PASS. */
export interface OfficialMediaServiceBinding { fetch(request: Request): Promise<Response> }
async function bounded(response: Response, cap: number): Promise<Uint8Array> {
  if (!response.ok || !response.body) throw new Error('media provider refused');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > cap) { await reader.cancel(); throw new Error('media provider response too large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!length) throw new Error('empty media provider response');
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}
export function officialMediaAdapters(binding: OfficialMediaServiceBinding, approvedPolicyVersion: string): { processor: OfficialMediaProcessor; moderator: OfficialMediaModerator } {
  if (!approvedPolicyVersion || approvedPolicyVersion !== approvedPolicyVersion.trim() || approvedPolicyVersion.length > 128) throw new Error('approved visual policy required');
  const call = (path: string, input: { bytes: Uint8Array; checksum: string; contentType: string }) => binding.fetch(new Request('https://official-media.internal' + path, {
    method: 'POST', body: input.bytes as unknown as BodyInit, headers: { 'Content-Type': input.contentType, 'X-Input-Sha256': input.checksum },
    // The async visual provider has a separate bounded poll budget; no indefinite request.
    signal: AbortSignal.timeout(path === '/screen' ? 58000 : 25000),
  }));
  return {
    processor: { async normalize(input) {
      const r = await call('/normalize', input);
      const bytes = await bounded(r, 5 * 1024 * 1024);
      if (r.headers.get('x-decoded') !== 'true' || r.headers.get('x-metadata-removed') !== 'true') throw new Error('missing processing evidence');
      return { bytes, inputSha256: r.headers.get('x-input-sha256') ?? '', outputSha256: r.headers.get('x-output-sha256') ?? '',
        contentType: r.headers.get('content-type') ?? '', decoded: true, metadataRemoved: true,
        durationMs: r.headers.has('x-duration-ms') ? Number(r.headers.get('x-duration-ms')) : null };
    } },
    moderator: { async screen(input) {
      const r = await call('/screen', input);
      const j = JSON.parse(new TextDecoder().decode(await bounded(r, 8192))) as Awaited<ReturnType<OfficialMediaModerator['screen']>>;
      if (!j || j.policyVersion !== approvedPolicyVersion) throw new Error('unapproved visual policy evidence');
      return j;
    } },
  };
}
