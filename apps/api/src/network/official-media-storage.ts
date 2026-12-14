import { sha256Hex } from '../assets/asset-store';
import type { R2BucketLike } from '../assets/r2-asset-store';
import { IMAGE_TYPES, maxBytesFor } from '../assets/image-validation';
import { MAX_VIDEO_PREFLIGHT_BYTES } from '../assets/video-preflight';

type Evidence = {checksum:string;contentType:string;byteSize:number};
/** Read only opaque, server-derived official keys and independently bound bytes to DB evidence.
 * R2 reports object size before materialization; metadata or a successful GET alone cannot authorize access.
 * No public URLs and no deletes. Storage failures fail closed without exposing provider details.
 */
export async function readVerifiedOfficialObject(bucket:R2BucketLike,key:string,evidence:Evidence):Promise<Uint8Array|null>{
  if (!/^official\/(input|screened)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key)) return null;
  const cap=evidence.contentType==='video/mp4'?MAX_VIDEO_PREFLIGHT_BYTES:
    (IMAGE_TYPES as readonly string[]).includes(evidence.contentType)?maxBytesFor('post_image'):0;
  if (!cap || !Number.isSafeInteger(evidence.byteSize) || evidence.byteSize<1 || evidence.byteSize>cap || !/^[0-9a-f]{64}$/.test(evidence.checksum)) return null;
  try {
    const object=await bucket.get(key);
    if(!object || object.customMetadata?.sha256!==evidence.checksum || object.httpMetadata?.contentType!==evidence.contentType ||
        // Official storage requires R2's authoritative size before reading the body.
        object.size!==evidence.byteSize) return null;
    const bytes=new Uint8Array(await object.arrayBuffer());
    if(bytes.byteLength!==evidence.byteSize || await sha256Hex(bytes)!==evidence.checksum) return null;
    return bytes;
  } catch { return null; }
}
