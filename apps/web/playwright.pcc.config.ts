import {defineConfig,devices} from '@playwright/test';
// PCC_BROWSERS=chromium,firefox,webkit (CI). Local default is Chromium only.
const browsers=(process.env.PCC_BROWSERS??'chromium').split(',').map(b=>b.trim()).filter(Boolean);
const known={chromium:devices['Desktop Chrome'],firefox:devices['Desktop Firefox'],webkit:devices['Desktop Safari']} as const;
for(const b of browsers)if(!(b in known))throw Error('Unknown PCC browser: '+b);
const db=new URL(process.env.DATABASE_URL??'postgresql://localhost/invalid');
if(process.env.CI!=='true'||process.env.PCC_BROWSER_TEST_ONLY!=='true'||db.protocol!=='postgresql:'||!['localhost','127.0.0.1'].includes(db.hostname)||db.pathname!=='/echogrid_pcc_browser_test'||db.search||db.hash||!process.env.PCC_BROWSER_FIXTURE_KEY||process.env.PCC_BROWSER_FIXTURE_KEY.length<32)throw Error('Disposable PCC CI fixture only.');
export default defineConfig({
 testDir:'./e2e',testMatch:'platform-console.spec.ts',workers:1,retries:0,timeout:240000,expect:{timeout:30000},reporter:'list',
 projects:browsers.map(name=>({name,use:{...known[name as keyof typeof known],...(name==='chromium'&&process.env.PCC_BROWSER_EXECUTABLE?{launchOptions:{executablePath:process.env.PCC_BROWSER_EXECUTABLE}}:{})}})),
 use:{baseURL:'http://localhost:3000',trace:'off',screenshot:'off',video:'off'},
 webServer:[
  {command:'pnpm --filter @echo-grid-feedback/api exec node --import tsx/esm scripts/pcc-browser-fixture.ts',url:'http://127.0.0.1:8796/health',reuseExistingServer:false,timeout:60000,stdout:'pipe',stderr:'pipe'},
  {command:'pnpm dev',url:'http://localhost:3000',reuseExistingServer:false,timeout:90000,stdout:'pipe',stderr:'pipe',env:{API_BASE_URL:'http://127.0.0.1:8796',GOV_ENG_SUPPORT_WEB_ENABLED:'false',CUSTOMER_DELETION_ENABLED:'false',CUSTOMER_EMAIL_AUTH_ENABLED:'false'}},
 ],
});
