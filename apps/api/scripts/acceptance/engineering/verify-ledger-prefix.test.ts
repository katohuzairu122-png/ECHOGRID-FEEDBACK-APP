import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {compareLedger} from './verify-ledger-prefix.mjs';
const hash=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');
const journal={entries:[{when:1,tag:'0000_a'},{when:2,tag:'0001_b'},{when:3,tag:'0002_c'}]};
const read=()=>Buffer.from('SELECT 1;\nSELECT 2;');
describe('migration prefix offline reconciliation',()=>{
 it('identifies exact and line-ending equivalent hashes with a contiguous pending suffix',()=>{expect(compareLedger(journal,[{ts:'1',hash:hash(read())},{ts:'2',hash:hash('SELECT 1;\r\nSELECT 2;')}],read)).toMatchObject({status:'prefix-reconciled',matched:1,lineEndingMatches:['0001_b'],pending:['0002_c'],executionAuthorized:false});});
 it('blocks holes, duplicate timestamps and real SQL changes',()=>{for(const rows of [[{ts:'2',hash:hash(read())}],[{ts:'1',hash:hash(read())},{ts:'1',hash:hash(read())}],[{ts:'1',hash:hash('SELECT 9;')}]])expect(compareLedger(journal,rows,read).status).toBe('blocked');});
});
