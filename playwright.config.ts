import { defineConfig } from '@playwright/test';

const db = process.env.W2B_E2E_MONGODB_URI ?? 'mongodb://localhost:27017/where2buy_e2e?replicaSet=rs0';
const env = {
  NODE_ENV:'test',MONGODB_URI:db,DEMO_MODE:'true',CLIENT_ORIGIN:'http://localhost:5188',PORT:'5188',
  ADMIN_EMAIL:'browser-admin@example.test',ADMIN_BOOTSTRAP_PASSWORD:'browser test only passphrase',EMAIL_API_KEY:'',EMAIL_FROM:''
};
export default defineConfig({
  testDir:'tests',testMatch:'browser.spec.ts',workers:1,use:{
    baseURL:'http://localhost:5188',
    launchOptions: process.env.W2B_CHROME_PATH ? {executablePath:process.env.W2B_CHROME_PATH,args:['--no-sandbox']} : {},
    trace:'retain-on-failure'
  },
  webServer:{
    command:'npm run build && npm run seed:admin && npm start',
    url:'http://localhost:5188/api/v1/health',stdout:'pipe',stderr:'pipe',env,reuseExistingServer:false,timeout:60000
  }
});
