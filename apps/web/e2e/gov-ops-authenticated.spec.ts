import {test,expect} from '@playwright/test';
import type {BrowserContext,Page} from '@playwright/test';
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
 console.info('[GOV-OPS] obtain disposable signed identities');
 const fixture=await request.get(api+'/__test/identities',{headers:{Authorization:'Bearer '+fixtureKey},timeout:20000});
 expect(fixture.ok()).toBe(true);
 const {ids,tokens}=await fixture.json() as {ids:Record<Actor,string>;tokens:Record<Actor,string>};
 const contexts:BrowserContext[]=[];
 // Manually created contexts do not inherit Playwright's test-use settings.
 async function contextForJourney(){
  const context=await browser.newContext({baseURL:base,serviceWorkers:'block'});
  contexts.push(context);context.setDefaultTimeout(20000);context.setDefaultNavigationTimeout(60000);
  return context;
 }
 async function actor(kind:Actor){const context=await contextForJourney();await attachSession(context,kind,tokens[kind]);return context.newPage();}
 async function navigate(page:Page,path:string){await page.goto(path,{waitUntil:'domcontentloaded'});}
 function stage(name:string){console.info('[GOV-OPS] '+name);}
 try{
  stage('anonymous access and account-access help');
  const anonymous=await contextForJourney();const visitor=await anonymous.newPage();
  await navigate(visitor,complaints);await expect(visitor).toHaveURL(/\/loyalty\/login/);
  await navigate(visitor,'/support/account-access');await expect(visitor.getByRole('heading',{name:'Account access help'})).toBeVisible();
  stage('reporter session and complaint submission');
  const reporter=await actor('reporter');await reporter.setViewportSize({width:390,height:844});
  await navigate(reporter,complaints);
  await expect(reporter.getByRole('heading',{name:'Confidential governance complaint'})).toBeVisible();
  await reporter.getByLabel('Reported staff reference').fill(ids.target);
  // Explicitly named controls must remain discoverable by accessible name.
  await expect(reporter.getByRole('combobox',{name:'Reported authority',exact:true})).toBeVisible();
  const reason=reporter.getByRole('combobox',{name:'Reason',exact:true});
  await expect(reason).toBeVisible();
  await reason.selectOption('abuse_of_authority');
  await expect(reason).toHaveValue('abuse_of_authority');
  await reporter.getByRole('button',{name:'Submit complaint'}).click();
  const history=reporter.getByRole('link',{name:'View history',exact:true});
  await expect(history).toHaveCount(1);const href=await history.getAttribute('href');expect(href).toMatch(/\/complaints\/[0-9a-f-]{36}$/);
  const id=href!.split('/').at(-1)!;
  stage('reporter history and immutable attachment');
  await history.click();
  await reporter.locator('input[type=file]').setInputFiles({name:'synthetic.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic governance evidence only')});
  await reporter.getByRole('button',{name:'Attach text file',exact:true}).click();
  await expect(reporter.getByText('Synthetic governance evidence only',{exact:true})).toBeVisible();
  await expect(reporter.locator('input[type=file]')).toHaveCount(0);
  stage('unrelated reporter and target exclusions');
  const outsider=await actor('otherCustomer');
  await navigate(outsider,complaints);
  await expect(outsider.getByText('No complaints yet',{exact:true})).toBeVisible();
  const denied=await request.get(api+'/api/v1/customer-complaints/'+id+'/evidence',{headers:{Authorization:'Bearer '+tokens.otherCustomer},timeout:20000});
  expect(denied.status()).toBe(404);
  const target=await actor('target');await navigate(target,review);
  await expect(target.getByText('No complaints yet',{exact:true})).toBeVisible();
  stage('independent assignment');
  const assigner=await actor('assigner');await navigate(assigner,review);
  await assigner.getByLabel('Independent reviewer reference').fill(ids.reviewer);
  await assigner.getByRole('button',{name:'Assign',exact:true}).click();
  await expect(assigner.getByRole('button',{name:'Reassigned',exact:true})).toBeVisible();
  stage('assigned reviewer evidence and investigation');
  const investigator=await actor('reviewer');await navigate(investigator,review);
  await investigator.getByRole('link',{name:'Private text evidence'}).click();
  await expect(investigator.getByText('Synthetic governance evidence only',{exact:true})).toBeVisible();
  await navigate(investigator,review);await investigator.getByRole('button',{name:'Begin investigation'}).click();
  await expect(investigator.getByRole('button',{name:'Record finding'})).toBeVisible();
  stage('reassignment and prior-reviewer revocation');
  await assigner.reload({waitUntil:'domcontentloaded'});await assigner.getByLabel('Independent reviewer reference').fill(ids.alternate);
  await assigner.getByRole('button',{name:'Reassigned',exact:true}).click();
  await expect.poll(async()=>{const res=await request.get(api+'/api/v1/independent-governance/complaints/'+id+'/evidence',{headers:{Authorization:'Bearer '+tokens.reviewer},timeout:10000});return res.status();}).toBe(404);
  await navigate(investigator,review);await expect(investigator.getByText('No complaints yet',{exact:true})).toBeVisible();
  stage('alternate reviewer finding');
  const alternate=await actor('alternate');await navigate(alternate,review);
  await alternate.getByRole('button',{name:'Begin investigation'}).click();
  const finding=alternate.getByRole('combobox',{name:'Finding',exact:true});
  await expect(finding).toBeVisible();
  await finding.selectOption('further_review');
  await expect(finding).toHaveValue('further_review');
  await alternate.getByRole('button',{name:'Record finding'}).click();
  await expect(alternate.getByText('No complaints yet',{exact:true})).toBeVisible();
  stage('reporter updates and Arabic direction');
  await navigate(reporter,complaints+'/updates');
  await expect(reporter.getByText('Resolved · Resolved · Further review',{exact:true})).toBeVisible();
  await reporter.context().addCookies([{url:base,name:'ff_locale',value:'ar'}]);
  await navigate(reporter,complaints);
  await expect(reporter.getByRole('heading',{name:'شكوى حوكمة سرية'})).toBeVisible();
  await expect(reporter.locator('html')).toHaveAttribute('dir','rtl');
 }finally{
  // A browser closed by a test timeout must not replace the underlying failure.
  if(browser.isConnected())await Promise.allSettled(contexts.map(context=>context.close()));
 }
});
