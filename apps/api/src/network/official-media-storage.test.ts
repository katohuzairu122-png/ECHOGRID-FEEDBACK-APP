import { describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../assets/asset-store';
import { FakeR2Bucket } from '../assets/r2-asset-store';
import { readVerifiedOfficialObject } from './official-media-storage';
import { officialMediaAdapters } from './official-media-provider';

const key='official/input/11111111-1111-4111-8111-111111111111';
const bytes=new Uint8Array([1,2,3]);
async function fixture(){
  const bucket=new FakeR2Bucket();
  const checksum=await sha256Hex(bytes);
  const evidence={checksum,contentType:'image/png',byteSize:3};
  await bucket.put(key,bytes,{httpMetadata:{contentType:evidence.contentType},customMetadata:{sha256:checksum}});
  return {bucket,evidence};
}

describe('official media storage and policy boundaries',()=>{
  it('checks opaque key, metadata, size and actual checksum',async()=>{
    const {bucket,evidence}=await fixture();
    expect(await readVerifiedOfficialObject(bucket,key,evidence)).toEqual(bytes);
    expect(await readVerifiedOfficialObject(bucket,'business/other/private',evidence)).toBeNull();
    expect(await readVerifiedOfficialObject(bucket,key,{...evidence,contentType:'image/svg+xml'})).toBeNull();
    expect(await readVerifiedOfficialObject(bucket,key,{...evidence,byteSize:3145729})).toBeNull();
    bucket.objects.get(key)!.bytes[0]=8;
    expect(await readVerifiedOfficialObject(bucket,key,evidence)).toBeNull();
    bucket.failNext=true;
    expect(await readVerifiedOfficialObject(bucket,key,evidence)).toBeNull();
  });
  it('never materializes an oversized, missing-size or mismatched R2 object',async()=>{
    const {bucket,evidence}=await fixture();
    const read=vi.fn(async()=>bytes.buffer as ArrayBuffer);
    for(const size of [undefined,4,10*1024*1024]){
      vi.spyOn(bucket,'get').mockResolvedValueOnce({size,arrayBuffer:read,httpMetadata:{contentType:evidence.contentType},customMetadata:{sha256:evidence.checksum}});
      expect(await readVerifiedOfficialObject(bucket,key,evidence)).toBeNull();
    }
    expect(read).not.toHaveBeenCalled();
  });
  it('rejects an otherwise successful provider response under a different policy version',async()=>{
    const checksum=await sha256Hex(bytes);
    const binding={fetch:async()=>Response.json({checksum,policyVersion:'obsolete',malware:'PASS',content:'PASS'})};
    const {moderator}=officialMediaAdapters(binding,'approved-v1');
    await expect(moderator.screen({bytes,checksum,contentType:'image/png'})).rejects.toThrow(/unapproved visual policy/);
    expect(()=>officialMediaAdapters(binding,'')).toThrow(/approved visual policy required/);
    const approved=officialMediaAdapters({fetch:async()=>Response.json({checksum,policyVersion:'approved-v1',malware:'PASS',content:'PASS'})},'approved-v1');
    expect(await approved.moderator.screen({bytes,checksum,contentType:'image/png'})).toMatchObject({policyVersion:'approved-v1',content:'PASS'});
  });
});
