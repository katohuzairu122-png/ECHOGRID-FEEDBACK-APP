import {test,expect} from '@playwright/test';
import type {BrowserContext} from '@playwright/test';
const base='http://localhost:3000',api='http://127.0.0.1:8795';
const complaints='/loyalty/dashboard/support/complaints',review='/independent-governance';
const fixtureKey=process.env.GOV_OPS_BROWSER_FIXTURE_KEY??'';
type Actor='reporter'|'otherCustomer'|'target'|'assigner'|'reviewer'|'alternate';
test.skip(process.env.GOV_OPS_BROWSER_TEST_ONLY!=='true','Dedicated disposable governance fixture only');
async function attachSession(context:BrowserContext,actor:Actor,token:string){
 const cookie={url:base,httpOnly:true,sameSite:'Lax' as const};
 if(actor==='reporter'||actor==='otherCustomer')await context.addCookies([{...cookie,name:'ff_customer_token',value:token}]);
 else await context.addCookies([{...cookie,name:'ff_access_token',value:token},{...cookie,name:'ff_refresh_token',value:'synthetic-presence-only-no-refresh'}]);
}
test('signed reporter, independent assignment, immutable evidence, reassignment and finding across real pages',async({browser,request})=>{
 const fixture=await request.get(api+'/__test/identities',{headers:{Authorization:'Bearer '+fixtureKey}});
 expect(fixture.ok()).toBe(true);
 const {ids,tokens}=await fixture.json() as {ids:Record<Actor,string>;tokens:Record<Actor,string>};
 const contexts:BrowserContext[]=[];
 async function actor(kind:Actor){const context=await browser.newContext({baseURL:base});contexts.push(context);await attachSession(context,kind,tokens[kind]);return context.newPage();}
 try{
  const anonymous=await browser.newContext({baseURL:base});contexts.push(anonymous);const visitor=await anonymous.newPage();
  await visitor.goto(complaints);await expect(visitor).toHaveURL(/\/loyalty\/login/);
  await visitor.goto('/support/account-access');await expect(visitor.getByRole('heading',{name:'Account access help'})).toBeVisible();
  const reporter=await actor('reporter');await reporter.setViewportSize({width:390,height:844});
  await reporter.goto(complaints);
  await expect(reporter.getByRole('heading',{name:'Confidential governance complaint'})).toBeVisible();
  await reporter.getByLabel('Reported staff reference').fill(ids.target);
  await reporter.getByLabel('Reason',{exact:true}).selectOption('abuse_of_authority');
  await reporter.getByRole('button',{name:'Submit complaint'}).click();
  const history=reporter.getByRole('link',{name:'View history',exact:true});
  await expect(history).toHaveCount(1);const href=await history.getAttribute('href');expect(href).toMatch(/\/complaints\/[0-9a-f-]{36}$/);
  const id=href!.split('/').at(-1)!;
  await history.click();
  await reporter.locator('input[type=file]').setInputFiles({name:'synthetic.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic governance evidence only')});
  await reporter.getByRole('button',{name:'Attach text file'}).click();
  await expect(reporter.getByText('Synthetic governance evidence only',{exact:true})).toBeVisible();
  await expect(reporter.locator('input[type=file]')).toHaveCount(0);
  const outsider=await actor('otherCustomer');
  await outsider.goto(complaints);
  await expect(outsider.getByText('No complaints yet',{exact:true})).toBeVisible();
  const denied=await request.get(api+'/api/v1/customer-complaints/'+id+'/evidence',{headers:{Authorization:'Bearer '+tokens.otherCustomer}});
  expect(denied.status()).toBe(404);
  const target=await actor('target');await target.goto(review);
  await expect(target.getByText('No complaints yet',{exact:true})).toBeVisible();
  const assigner=await actor('assigner');await assigner.goto(review);
  await assigner.getByLabel('Independent reviewer reference').fill(ids.reviewer);
  await assigner.getByRole('button',{name:'Assign',exact:true}).click();
  await expect(assigner.getByRole('button',{name:'Reassigned',exact:true})).toBeVisible();
  const investigator=await actor('reviewer');await investigator.goto(review);
  await investigator.getByRole('link',{name:'Private text evidence'}).click();
  await expect(investigator.getByText('Synthetic governance evidence only',{exact:true})).toBeVisible();
  await investigator.goto(review);await investigator.getByRole('button',{name:'Begin investigation'}).click();
  await expect(investigator.getByRole('button',{name:'Record finding'})).toBeVisible();
  await assigner.reload();await assigner.getByLabel('Independent reviewer reference').fill(ids.alternate);
  await assigner.getByRole('button',{name:'Reassigned',exact:true}).click();
  await expect.poll(async()=>{const res=await request.get(api+'/api/v1/independent-governance/complaints/'+id+'/evidence',{headers:{Authorization:'Bearer '+tokens.reviewer}});return res.status();}).toBe(404);
  await investigator.goto(review);await expect(investigator.getByText('No complaints yet',{exact:true})).toBeVisible();
  const alternate=await actor('alternate');await alternate.goto(review);
  await alternate.getByRole('button',{name:'Begin investigation'}).click();
  await alternate.getByLabel('Finding',{exact:true}).selectOption('further_review');
  await alternate.getByRole('button',{name:'Record finding'}).click();
  await expect(alternate.getByText('No complaints yet',{exact:true})).toBeVisible();
  await reporter.goto(complaints+'/updates');
  await expect(reporter.getByText('Resolved · Resolved · Further review',{exact:true})).toBeVisible();
  await reporter.context().addCookies([{url:base,name:'ff_locale',value:'ar'}]);
  await reporter.goto(complaints);
  await expect(reporter.getByRole('heading',{name:'شكوى حوكمة سرية'})).toBeVisible();
  await expect(reporter.locator('html')).toHaveAttribute('dir','rtl');
 }finally{for(const context of contexts)await context.close();}
});
