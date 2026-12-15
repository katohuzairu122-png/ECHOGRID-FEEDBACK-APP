import {test,expect} from '@playwright/test';
import type {BrowserContext,Page} from '@playwright/test';
const base='http://localhost:3000',api='http://127.0.0.1:8796';
const fixtureKey=process.env.PCC_BROWSER_FIXTURE_KEY??'';
type Actor='support'|'billing'|'admin'|'noRole';
test.skip(process.env.PCC_BROWSER_TEST_ONLY!=='true','Dedicated disposable PCC fixture only');
// href -> overview test id, with the roles the server allows (mirrors apps/web/src/lib/platform-console.ts and the API role checks).
const OVERVIEWS:Array<{href:string;id:string;roles:Actor[]}>=[
 {href:'/platform/loyalty',id:'overview-loyalty',roles:['support','billing','admin']},
 {href:'/platform/publishing',id:'overview-publishing',roles:['admin']},
 {href:'/platform/commercial',id:'overview-commercial',roles:['billing','admin']},
 {href:'/platform/enforcement',id:'overview-enforcement',roles:['admin']},
 {href:'/platform/communications',id:'overview-communications',roles:['admin']},
 {href:'/platform/access',id:'overview-access',roles:['admin']},
 {href:'/platform/operations',id:'overview-operations',roles:['admin']},
 {href:'/platform/configuration',id:'overview-configuration',roles:['admin']},
];
async function attach(context:BrowserContext,token:string){
 const cookie={url:base,httpOnly:true,sameSite:'Lax' as const};
 await context.addCookies([{...cookie,name:'ff_access_token',value:token},{...cookie,name:'ff_refresh_token',value:'synthetic-presence-only-no-refresh'}]);
}
async function noHorizontalOverflow(page:Page){
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
 expect(overflow,'page must not scroll horizontally').toBeLessThanOrEqual(1);
}
async function structure(page:Page){
 await expect(page.locator('h1')).toHaveCount(1);
 await expect(page.locator('main')).toHaveCount(1);
 await expect(page.getByRole('navigation').first()).toBeVisible();
}
test('console overviews: role scoping, no personal data, controls closed, responsive and structural checks',async({browser,request})=>{
 const res=await request.get(api+'/__test/identities',{headers:{Authorization:'Bearer '+fixtureKey},timeout:20000});
 expect(res.ok()).toBe(true);
 const {tokens}=await res.json() as {ids:Record<Actor,string>;tokens:Record<Actor,string>};
 const contexts:BrowserContext[]=[];
 async function pageFor(actor:Actor|null,width:number){
  const context=await browser.newContext({baseURL:base,serviceWorkers:'block',viewport:{width,height:900}});
  contexts.push(context);context.setDefaultTimeout(20000);context.setDefaultNavigationTimeout(60000);
  if(actor)await attach(context,tokens[actor]);
  return context.newPage();
 }
 try{
  console.info('[PCC] anonymous is sent to sign-in');
  const visitor=await pageFor(null,1280);
  await visitor.goto('/platform',{waitUntil:'domcontentloaded'});await expect(visitor).toHaveURL(/\/login/);

  console.info('[PCC] account without a platform role is refused');
  const outsider=await pageFor('noRole',1280);
  await outsider.goto('/platform',{waitUntil:'domcontentloaded'});
  await expect(outsider.getByRole('heading',{name:'Platform admin access required'})).toBeVisible();
  await expect(outsider.getByTestId('overview-loyalty')).toHaveCount(0);

  for(const actor of ['support','billing','admin'] as const){
   console.info('[PCC] '+actor+' desktop');
   const page=await pageFor(actor,1280);
   await page.goto('/platform',{waitUntil:'domcontentloaded'});
   await structure(page);
   for(const o of OVERVIEWS){
    await page.goto(o.href,{waitUntil:'domcontentloaded'});
    await structure(page);
    const allowed=o.roles.includes(actor);
    // Allowed roles see real figures; others see the explicit unavailable state (the API refuses them), never fabricated numbers.
    if(allowed){
     await expect(page.getByTestId(o.id)).toBeVisible();
     await expect(page.getByTestId('overview-unavailable')).toHaveCount(0);
    }else{
     await expect(page.getByTestId('overview-unavailable')).toBeVisible();
    }
    const text=await page.locator('main').innerText();
    // Counts only: no addresses, no fixture identity names, no secrets.
    expect(text).not.toMatch(/@example\.test|Synthetic |sha256:|postgres(ql)?:\/\//i);
   }
   // The navigation never lists a workspace the role cannot use.
   const nav=await page.getByRole('navigation').first().innerText();
   if(actor!=='admin')expect(nav).not.toMatch(/Configuration|Operations/i);
   await page.context().close();
  }

  console.info('[PCC] admin sees only closed feature controls');
  const admin=await pageFor('admin',1280);
  await admin.goto('/platform/configuration',{waitUntil:'domcontentloaded'});
  await expect(admin.getByTestId('overview-configuration')).toBeVisible();
  const controls=await request.get(api+'/api/v1/platform/command-centre/configuration',{headers:{Authorization:'Bearer '+tokens.admin},timeout:20000});
  expect(controls.status()).toBe(200);
  const body=await controls.json() as {data:{controls:Array<{key:string;enabled:boolean}>}};
  for(const c of body.data.controls.filter(c=>/^(TENTASHIP_(BADGES|SHUFFLE|DROPS)|NETWORK_FEED)_ENABLED$/.test(c.key)))expect(c.enabled,c.key).toBe(false);

  console.info('[PCC] admin at phone width: every console page fits');
  const phone=await pageFor('admin',390);
  for(const href of ['/platform',...OVERVIEWS.map(o=>o.href)]){
   await phone.goto(href,{waitUntil:'domcontentloaded'});
   await expect(phone.locator('h1')).toHaveCount(1);
   await noHorizontalOverflow(phone);
  }
 }finally{for(const c of contexts)await c.close().catch(()=>undefined);}
});
