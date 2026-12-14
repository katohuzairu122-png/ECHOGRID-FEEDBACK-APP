import { NextResponse } from 'next/server';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { canUsePlatform, moderationPath } from '../../../moderation';

const caps: Readonly<Record<string, number>> = {
  'image/png': 3 * 1024 * 1024, 'image/jpeg': 3 * 1024 * 1024,
  'image/webp': 3 * 1024 * 1024, 'video/mp4': 5 * 1024 * 1024,
};
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

/** Authenticated draft attachment proxy. The API alone checks ownership and processing. */
export async function POST(request: Request, {params}: {params:Promise<{handle:string}>}) {
  const {handle}=await params;
  if (!/^[A-Za-z0-9_-]{22}$/.test(handle)) return reply({error:'Invalid post reference.'},404);
  if (request.headers.get('sec-fetch-site') === 'cross-site' ||
      request.headers.get('origin') !== new URL(request.url).origin) return reply({ error: 'Request refused.' }, 403);
  if (!canUsePlatform(await getCurrentUser())) return reply({ error: 'Not authorized.' }, 403);
  try {
    const access = await apiFetch<{ permissions: string[]; mediaAttachmentsEnabled?: boolean }>(`${moderationPath}/access/me`, { cache: 'no-store' });
    if (!access.permissions.includes('network:author')) return reply({ error: 'Not authorized.' }, 403);
    if (access.mediaAttachmentsEnabled !== true) return reply({ error: 'Media checking is unavailable.' }, 404);
    const type = (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const cap = Object.hasOwn(caps, type) ? caps[type]! : 0;
    if (!cap) return reply({ error: 'Choose JPEG, PNG, WebP or MP4.' }, 415);
    const declared = request.headers.get('content-length');
    if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > cap)) return reply({ error: 'File exceeds the technical size limit.' }, 413);
    if (!request.body) return reply({ error: 'Choose a file.' }, 422);
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > cap) {
          await reader.cancel().catch(() => undefined);
          return reply({ error: 'File exceeds the technical size limit.' }, 413);
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    if (!total || (declared !== null && Number(declared) !== total)) return reply({ error: 'Invalid file length.' }, 422);
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const result = await apiFetch<unknown>(`${moderationPath}/posts/${handle}/media`, {
      method: 'POST', body: bytes, headers: { 'Content-Type': type }, cache: 'no-store', signal: AbortSignal.timeout(65000),
    });
    return reply({ result });
  } catch (error) {
    if (error instanceof ApiError && [401, 403, 404, 409, 413, 415, 422].includes(error.status)) {
      return reply({ error: error.code === 'MEDIA_SCREENING_NOT_PASSED' ? 'Media did not pass screening. It was not attached. Choose another file or contact moderation.' : error.code === 'MEDIA_QUOTA_REACHED' ? 'The configured storage allowance is exhausted.' : error.status === 422 ? 'The media failed validation. Choose a supported file; MP4 clips must be ten seconds or shorter.' : 'Media attachment was refused; check draft status or storage allowance.' }, error.status);
    }
    return reply({ error: 'Processing or storage could not be confirmed. No unverified media can be published.' }, 503);
  }
}

export async function GET(_request:Request,{params}:{params:Promise<{handle:string}>}) {
  const {handle}=await params;
  if (!/^[A-Za-z0-9_-]{22}$/.test(handle)||!canUsePlatform(await getCurrentUser())) return reply({error:'Not found.'},404);
  try {return reply({result:await apiFetch<unknown>(`${moderationPath}/posts/${handle}/media`,{cache:'no-store'})});}
  catch(error){return reply({error:'No editable draft or media unavailable.'},error instanceof ApiError && [401,403,404].includes(error.status)?error.status:503);}
}
export async function DELETE(request:Request,{params}:{params:Promise<{handle:string}>}) {
  const {handle}=await params;
  if (request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site') return reply({error:'Request refused.'},403);
  if (!/^[A-Za-z0-9_-]{22}$/.test(handle)||!canUsePlatform(await getCurrentUser())) return reply({error:'Not found.'},404);
  try {return reply({result:await apiFetch<unknown>(`${moderationPath}/posts/${handle}/media`,{method:'DELETE'})});}
  catch(error){return reply({error:'Removal could not be confirmed.'},error instanceof ApiError && [401,403,404,409].includes(error.status)?error.status:503);}
}

export async function PATCH(request:Request,{params}:{params:Promise<{handle:string}>}){
  const {handle}=await params;
  if(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')return reply({error:'Request refused.'},403);
  if(!/^[A-Za-z0-9_-]{22}$/.test(handle)||!canUsePlatform(await getCurrentUser()))return reply({error:'Not found.'},404);
  try{return reply({result:await apiFetch<unknown>(`${moderationPath}/posts/${handle}/media/retry`,{method:'POST'})});}
  catch(error){return reply({error:'Retry could not be confirmed.'},error instanceof ApiError&&[401,403,404,409].includes(error.status)?error.status:503);}
}
