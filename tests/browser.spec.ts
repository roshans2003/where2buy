import { expect,test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

async function search(page: import('@playwright/test').Page) {
  await page.getByRole('textbox',{name:'Product'}).fill('USB-C charger');
  await page.getByRole('combobox',{name:'Where?'}).fill('Bengaluru');
  await page.getByRole('option',{name:'Bengaluru, Karnataka'}).click();
  await page.getByRole('button',{name:'Find stores'}).click();
  await expect(page.getByRole('heading',{name:'Stores for “USB-C charger”'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Circuit Lane Electronics'})).toBeVisible();
}
test('mobile guest search, evidence, sorting and demo map',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.getByText('Demo mode').first()).toBeVisible();
  await expect(page.getByRole('link',{name:'Administration'})).toHaveCount(0);
  await search(page);
  await expect(page.getByText('Contact store for price').first()).toBeVisible();
  await page.getByRole('combobox',{name:'Store type'}).selectOption('wholesale');
  await expect(page.getByRole('link',{name:'Copperline Wholesale'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Circuit Lane Electronics'})).toHaveCount(0);
  await page.getByRole('button',{name:'Map view'}).click();
  await expect(page.getByText('Demo store map')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await page.getByRole('link',{name:'Copperline Wholesale'}).click();
  await expect(page.getByRole('heading',{name:'Why this result?'})).toBeVisible();
  await expect(page.getByText('Synthetic catalog fixture')).toBeVisible();
});
test('shopper signup, save, reload, admin denial and shared admin sign-in',async({page,context})=>{
  await page.goto('/signup');
  await page.getByLabel('Name',{exact:true}).fill('Browser shopper');
  await page.getByLabel('Email address').fill('browser-'+randomUUID()+'@example.test');
  await page.getByLabel('Password',{exact:true}).fill('browser test passphrase');
  await page.getByLabel('Confirm password',{exact:true}).fill('browser test passphrase');
  await page.getByRole('button',{name:'Create account'}).click();
  await expect(page).toHaveURL('/');
  await search(page);
  const first=page.getByRole('article').filter({hasText:'Circuit Lane Electronics'});
  await first.getByRole('button',{name:'Save store',exact:true}).click();
  await expect(first.getByRole('button',{name:'Remove saved store'})).toBeVisible();
  await page.goto('/saved');
  await expect(page.getByRole('link',{name:'Circuit Lane Electronics'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link',{name:'Circuit Lane Electronics'})).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('heading',{name:'Access denied'})).toBeVisible();
  await context.clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email address').fill('browser-admin@example.test');
  await page.getByLabel('Password',{exact:true}).fill('browser test only passphrase');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Users',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Users',exact:true})).toBeVisible();
});
