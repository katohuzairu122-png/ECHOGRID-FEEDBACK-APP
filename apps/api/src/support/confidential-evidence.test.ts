import {describe,it,expect} from 'vitest';
import {MAX_EVIDENCE_BYTES,validateEvidence,readEvidenceBody} from './confidential-evidence';
const bytes=(s:string)=>new TextEncoder().encode(s);
describe('confidential text attachment boundary',()=>{
 it('accepts bounded UTF-8 text and rejects binary, empty, oversized and control characters',()=>{expect(validateEvidence(bytes('Synthetic evidence\nExample'))).toContain('Example');for(const b of [bytes(' '),bytes('x'.repeat(MAX_EVIDENCE_BYTES+1)),new Uint8Array([0xff]),new Uint8Array([0]),bytes('\ufefftext')])expect(()=>validateEvidence(b)).toThrow();});
 it('checks media type and actual byte count, not a caller-controlled length',async()=>{const req=(body:string,type:string)=>new Request('https://test.invalid',{method:'POST',headers:{'content-type':type},body});expect(await readEvidenceBody(req('test','text/plain'))).toEqual(bytes('test'));await expect(readEvidenceBody(req('test','application/pdf'))).rejects.toThrow();await expect(readEvidenceBody(req('x'.repeat(MAX_EVIDENCE_BYTES+1),'text/plain'))).rejects.toThrow();});
});
