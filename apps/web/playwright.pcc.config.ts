import {defineConfig,devices} from '@playwright/test';
const db=new URL(process.env.DATABASE_URL??'postgresql://localhost/invalid');
if(process.env.CI!=='true'||process.env.PCC_BROWSER_TEST_ONLY!=='true'||db.protocol!=='postgresql:'||!['localhost','127.0.0.1'].includes(db.hostname)||db.pathname!=='/echogrid_pcc_browser_test'||db.search||db.hash||!process.env.PCC_BROWSER_FIXTURE_KEY||process.env.PCC_BROWSER_FIXTURE_KEY.length<32)throw Error('Disposable PCC CI fixture only.');
export default defineConfig({
 testDir:'./e2e',testMatch:'platform-console.spec.ts',workers:1,retries:0,timeout:240000,expect:{timeout:30000},reporter:'list',
 use:{...devices['Desktop Chrome'],baseURL:'http://localhost:3000',trace:'off',screenshot:'off',video:'off',...(process.env.PCC_BROWSER_EXECUTABLE?{launchOptions:{executablePath:process.env.PCC_BROWSER_EXECUTABLE}}:{})},
 webServer:[
  {command:'pnpm --filter @echo-grid-feedback/api exec node --import tsx/esm scripts/pcc-browser-fixture.ts',url:'http://127.0.0.1:8796/health',reuseExistingServer:false,timeout:60000,stdout:'pipe',stderr:'pipe'},
  {command:'pnpm dev',url:'http://localhost:3000',reuseExistingServer:false,timeout:90000,stdout:'pipe',stderr:'pipe',env:{API_BASE_URL:'http://127.0.0.1:8796',GOV_ENG_SUPPORT_WEB_ENABLED:'false',CUSTOMER_DELETION_ENABLED:'false',CUSTOMER_EMAIL_AUTH_ENABLED:'false'}},
 ],
});
