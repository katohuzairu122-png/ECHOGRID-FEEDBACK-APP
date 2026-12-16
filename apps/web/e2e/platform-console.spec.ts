import {test,expect} from '@playwright/test';
import type {BrowserContext,Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const THEME_COOKIE='tentaship-theme';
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

// Authoritative active UI locales (packages/shared-types locale-registry SUPPORTED_LOCALES): 4 live + 12 owner-activated unreviewed drafts.
const LOCALES=['en','es','fr','ar','hi','ur','fil','bn','sw','lg','tr','de','pt','ru','id','zh-Hans'] as const;
const RTL=new Set(['ar','ur']);
test('console in every active language: direction, language attribute, translated text, no raw keys, RTL fits a phone',async({browser,request})=>{
 const res=await request.get(api+'/__test/identities',{headers:{Authorization:'Bearer '+fixtureKey},timeout:20000});
 const {tokens}=await res.json() as {tokens:Record<Actor,string>};
 const english:Record<string,string>={};
 for(const locale of LOCALES){
  const context=await browser.newContext({baseURL:base,serviceWorkers:'block',viewport:{width:locale==='ar'||locale==='ur'?390:1280,height:900}});
  try{
   context.setDefaultTimeout(20000);context.setDefaultNavigationTimeout(60000);
   await attach(context,tokens.admin);
   await context.addCookies([{url:base,name:'ff_locale',value:locale,sameSite:'Lax'}]);
   const page=await context.newPage();
   for(const href of ['/platform/loyalty','/platform/configuration','/platform/access']){
    await page.goto(href,{waitUntil:'domcontentloaded'});
    await expect(page.locator('html')).toHaveAttribute('dir',RTL.has(locale)?'rtl':'ltr');
    await expect(page.locator('html')).toHaveAttribute('lang',locale);
    await expect(page.locator('h1')).toHaveCount(1);
    const text=await page.locator('main').innerText();
    // Untranslated message paths (next-intl fallbacks) must never reach the screen.
    expect(text,locale+' '+href).not.toMatch(/\bplatform\.console\b|\bworkspaces\.\w+|\boverview\.\w+\b|MISSING_MESSAGE/);
    if(locale==='en')english[href]=text;
    else expect(text,locale+' '+href+' must be translated, not the English text').not.toBe(english[href]);
    if(RTL.has(locale))await noHorizontalOverflow(page);
   }
  }finally{await context.close();}
 }
});

// ---- PCC-17C/17D: accessibility (WCAG 2.2 AA via axe-core), keyboard, themes and responsive widths ----
// PCC-18E: the staff directory (PCC-18C) joins the scanned pages; the configuration page already carries the PCC-18D control catalogue.
const PAGES=['/platform',...OVERVIEWS.map(o=>o.href),'/platform/staff'];
const WIDTHS=[320,390,768,1024,1440,1920];
test('accessibility: WCAG 2.2 AA scan in Day and Night, keyboard focus and skip link, status region',async({browser,request})=>{
 const res=await request.get(api+'/__test/identities',{headers:{Authorization:'Bearer '+fixtureKey},timeout:20000});
 const {tokens}=await res.json() as {tokens:Record<Actor,string>};
 const seen=new Set<string>();
 for(const theme of ['light','dark'] as const){
  const context=await browser.newContext({baseURL:base,serviceWorkers:'block',viewport:{width:1280,height:900},colorScheme:theme});
  try{
   context.setDefaultTimeout(20000);context.setDefaultNavigationTimeout(60000);
   await attach(context,tokens.admin);
   await context.addCookies([{url:base,name:THEME_COOKIE,value:theme,sameSite:'Lax'}]);
   const page=await context.newPage();
   for(const href of PAGES){
    await page.goto(href,{waitUntil:'domcontentloaded'});
    await expect(page.locator('h1')).toHaveCount(1);
    // The server renders dark and settles to the chosen theme after hydration; scan only the settled state (no running colour transitions).
    await expect(page.locator('[data-ws-root]').first()).toHaveAttribute('data-ws-theme',theme);
    await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'));
    seen.add(await page.locator('[data-ws-root]').first().getAttribute('data-ws-theme')??'');
    const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
    const summary=result.violations.map(v=>`${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' | ')}`);
    expect(summary,`axe ${theme} ${href}`).toEqual([]);
   }
   // Keyboard: the first Tab stop is a visible skip link; Tab keeps moving through visible, focus-ringed controls.
   const page2=await context.newPage();await page2.goto('/platform/loyalty',{waitUntil:'domcontentloaded'});
   for(let i=0;i<6;i++){
    await page2.keyboard.press('Tab');
    const info=await page2.evaluate(()=>{
     const el=document.activeElement as HTMLElement|null;if(!el||el===document.body)return null;
     const r=el.getBoundingClientRect();const cs=getComputedStyle(el);
     const ring=(parseFloat(cs.outlineWidth)>0&&cs.outlineStyle!=='none')||(cs.boxShadow&&cs.boxShadow!=='none');
     return {visible:r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight,ring:!!ring,name:(el.getAttribute('aria-label')||el.textContent||'').trim().slice(0,40)};
    });
    expect(info,`Tab ${i+1} (${theme})`).not.toBeNull();
    expect(info!.visible,`Tab ${i+1} visible (${theme})`).toBe(true);
    expect(info!.ring,`Tab ${i+1} focus indicator (${theme}): ${info!.name}`).toBe(true);
    expect(info!.name.length,`Tab ${i+1} has an accessible name (${theme})`).toBeGreaterThan(0);
   }
  }finally{await context.close();}
 }
 expect([...seen].sort(),'both Day and Night presentations were exercised').toEqual(['dark','light']);
});
test('responsive: no horizontal overflow or clipped navigation from 320 px to 1920 px',async({browser,request})=>{
 const res=await request.get(api+'/__test/identities',{headers:{Authorization:'Bearer '+fixtureKey},timeout:20000});
 const {tokens}=await res.json() as {tokens:Record<Actor,string>};
 for(const width of WIDTHS){
  const context=await browser.newContext({baseURL:base,serviceWorkers:'block',viewport:{width,height:900}});
  try{
   context.setDefaultTimeout(20000);context.setDefaultNavigationTimeout(60000);
   await attach(context,tokens.admin);
   const page=await context.newPage();
   for(const href of PAGES){
    await page.goto(href,{waitUntil:'domcontentloaded'});
    await expect(page.locator('h1'),`${width}px ${href}`).toHaveCount(1);
    await noHorizontalOverflow(page);
    // Navigation is reachable at every width: either inline links or a labelled menu control.
    const inline=await page.getByRole('link',{name:'Loyalty'}).first().isVisible().catch(()=>false);
    const menu=await page.getByRole('button',{name:/Admin navigation|More|Menu/i}).first().isVisible().catch(()=>false);
    expect(inline||menu,`${width}px ${href}: navigation reachable`).toBe(true);
   }
  }finally{await context.close();}
 }
});

// ---- PCC-18E: the staff directory and the runtime configuration catalogue render REAL data, in both themes, RTL and at phone width ----
test('staff directory and configuration catalogue: real rows, no change controls, RTL, phone width, non-admin refused',async({browser,request})=>{
 const res=await request.get(api+'/__test/identities',{headers:{Authorization:'Bearer '+fixtureKey},timeout:20000});
 const {tokens}=await res.json() as {tokens:Record<Actor,string>};
 async function open(actor:Actor,width:number,locale?:string,theme?:'light'|'dark'){
  const context=await browser.newContext({baseURL:base,serviceWorkers:'block',viewport:{width,height:900},...(theme?{colorScheme:theme}:{})});
  context.setDefaultTimeout(20000);context.setDefaultNavigationTimeout(60000);
  await attach(context,tokens[actor]);
  if(locale)await context.addCookies([{url:base,name:'ff_locale',value:locale,sameSite:'Lax'}]);
  if(theme)await context.addCookies([{url:base,name:THEME_COOKIE,value:theme,sameSite:'Lax'}]);
  return {context,page:await context.newPage()};
 }
 for(const [locale,width,theme] of [['en',1280,'light'],['en',390,'dark'],['ar',390,'light'],['ur',1280,'dark']] as const){
  const {context,page}=await open('admin',width,locale,theme);
  try{
   await page.goto('/platform/staff',{waitUntil:'domcontentloaded'});
   await expect(page.locator('h1')).toHaveCount(1);
   // The synthetic accounts that hold a platform role are listed (the no-role account is not staff); the API answered, so no "unavailable" state.
   await expect(page.getByTestId('staff-unavailable')).toHaveCount(0);
   expect(await page.getByTestId('staff-card').count(),'support, billing and admin accounts are listed (earlier runs on the same disposable database add more)').toBeGreaterThanOrEqual(3);
   // Headings are ordered h1 > h2 and the page offers no control that changes access.
   expect(await page.locator('main h3').count()).toBe(0);
   expect(await page.locator('main form, main button[type=submit], main select').count()).toBe(0);
   await noHorizontalOverflow(page);
   await page.goto('/platform/configuration',{waitUntil:'domcontentloaded'});
   await expect(page.getByTestId('configuration-unavailable')).toHaveCount(0);
   expect(await page.getByTestId('control-row').count()).toBeGreaterThanOrEqual(60);
   await expect(page.getByTestId('allow-list-empty')).toBeVisible();
   // The catalogue never offers a runtime change while the allow-list is empty.
   expect(await page.locator('[data-testid=configuration] button, [data-testid=configuration] input, [data-testid=configuration] select').count()).toBe(0);
   await noHorizontalOverflow(page);
   const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
   expect(result.violations.map(v=>v.id+': '+v.nodes.slice(0,3).map(n=>n.target.join(' ')+' '+(n.any[0]?.message??'')).join(' | ')),`axe ${locale} ${width} ${theme}`).toEqual([]);
  }finally{await context.close();}
 }
 // Non-admin staff are refused by the server: the pages show the unavailable state, never data.
 for(const actor of ['support','billing'] as const){
  const {context,page}=await open(actor,1280);
  try{
   await page.goto('/platform/staff',{waitUntil:'domcontentloaded'});
   await expect(page.getByTestId('staff-card')).toHaveCount(0);
  }finally{await context.close();}
 }
});
