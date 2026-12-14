import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'../../node_modules/.cache/tentaship-component-fixtures');
const load=(state:string)=>readFileSync(path.join(root,'gov-eng-appeal-'+state+'.html'),'utf8');
test('appeal form provides only approved synthetic reason options and a review action',async({page})=>{
 await page.setContent(load('available'));
 await expect(page.getByRole('heading',{name:'Independent appeal'})).toBeVisible();
 await expect(page.getByRole('combobox',{name:'Reason'})).toBeVisible();
 await expect(page.getByRole('option')).toHaveCount(3);
 await page.getByRole('combobox').selectOption('conflict_of_interest');
 await expect(page.getByRole('combobox')).toHaveValue('conflict_of_interest');
 await expect(page.getByRole('button',{name:'Request independent review'})).toBeVisible();
 await expect(page.getByText('Review does not automatically reverse a decision or change an account.')).toBeVisible();
});
test('submitted and reviewed appeal states do not expose repeat submission',async({page})=>{
 for(const state of ['submitted','review_required']){
  await page.setContent(load(state));
  await expect(page.getByText('decision error · '+state.replaceAll('_',' '))).toBeVisible();
  await expect(page.getByRole('button',{name:'Request independent review'})).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
 }
});
