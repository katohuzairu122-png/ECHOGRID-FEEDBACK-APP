#!/usr/bin/env node
// Offline comparison: input is a private JSON export of migration timestamp/hash pairs only.
// Reads committed SQL bytes, no database connection, no credentials, no writes.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=new URL('../../../drizzle/',import.meta.url);
const hash=b=>createHash('sha256').update(b).digest('hex');
export function compareLedger(journal,rows,read){
 const by=new Map(),issues=[];
 for(const row of rows){
  const ts=String(row.created_at??row.ts??'');
  if(!/^\d{1,16}$/.test(ts)||!(/^[a-f0-9]{64}$/.test(row.hash??''))||by.has(ts)){issues.push('invalid-or-duplicate-ledger-row');continue;}by.set(ts,row.hash);
 }
 const expected=new Set(journal.entries.map(e=>String(e.when))),matched=[],normalized=[],pending=[],different=[];
 let seenPending=false;
 for(const e of journal.entries){
  const stored=by.get(String(e.when));
  if(!stored){pending.push(e.tag);seenPending=true;continue;}
  if(seenPending)issues.push('noncontiguous-applied-prefix:'+e.tag);
  const raw=read(e.tag+'.sql'),lf=raw.toString('utf8').replace(/\r\n/g,'\n');
  if(hash(raw)===stored)matched.push(e.tag);
  else if([lf,lf.replace(/\n/g,'\r\n')].some(s=>hash(s)===stored))normalized.push(e.tag);
  else different.push(e.tag);
 }
 for(const ts of by.keys())if(!expected.has(ts))issues.push('unexpected-ledger-identity');
 return {status:issues.length||different.length?'blocked':'prefix-reconciled',matched:matched.length,lineEndingMatches:normalized,pending,different,issues,executionAuthorized:false};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const path=process.argv[2];if(!path){console.error('Usage: node verify-ledger-prefix.mjs <private-ledger-json>');process.exit(2);}
 const rows=JSON.parse(readFileSync(path,'utf8'));if(!Array.isArray(rows)||rows.length>4096)throw Error('INVALID_LEDGER');
 const journal=JSON.parse(readFileSync(new URL('meta/_journal.json',root),'utf8'));
 const result=compareLedger(journal,rows,file=>readFileSync(new URL(file,root)));
 console.log(JSON.stringify(result,null,2));if(result.status==='blocked')process.exitCode=1;
}
