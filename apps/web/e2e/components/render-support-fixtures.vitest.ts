import {it,expect} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {AppealPanel} from '../../src/components/support/appeal-panel';
const dir=path.resolve(__dirname,'../../node_modules/.cache/tentaship-component-fixtures');
it('renders actual appeal panel states for contained Chromium acceptance',()=>{
 mkdirSync(dir,{recursive:true});
 for(const state of ['available','submitted','review_required'] as const){
  const appeal=state==='available'?null:{id:'synthetic-appeal',caseId:'synthetic-case',reason:'decision_error',status:state,revision:state==='submitted'?0:1};
  const body=renderToStaticMarkup(createElement(AppealPanel,{appeal,action:async()=>{}}));
  expect(body).toContain('Independent appeal');
  writeFileSync(path.join(dir,'gov-eng-appeal-'+state+'.html'),'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>'+body+'</body></html>');
 }
});
