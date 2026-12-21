import { chromium } from 'playwright';
import { build } from '../app.js';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const app = await build({ demo: true, testing: true });
const address = await app.listen({ host: '127.0.0.1', port: 0 });
const systemChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let browser;
try {
  browser = await chromium.launch({ executablePath: existsSync(systemChrome) ? systemChrome : undefined });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
  });
  await page.goto(address);
  await page.locator('.stat').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  if (process.env.CAPTURE)
    await page.screenshot({ animations: 'disabled', path: process.env.CAPTURE + '/home.png' });
  for (const slug of ['gate', 'vehicles', 'amenities', 'bills', 'help', 'community', 'household', 'home']) {
    await page.goto(address + '/#' + slug);
    const section = page.locator('.pg-' + slug);
    await section.locator('h1,h2').first().waitFor();
    await page.waitForLoadState('networkidle');
    assert.doesNotMatch(
      await section.innerText(),
      /Couldn't load|Unexpected server error|undefined|Invalid Date|NaN|due by —/,
    );
    console.log(slug, (await section.innerText()).slice(0, 100).replaceAll('\n', ' '));
    if (slug === 'gate') {
      await section.locator('[data-act=new-pass]').first().click();
      await page.fill('dialog [name=visitor_name]', 'Casey Rider');
      await page.fill('dialog [name=purpose]', 'Dinner');
      await page.locator('dialog [type=submit]').click();
      await section.getByText('Casey Rider', { exact: false }).first().waitFor();
      await page.reload();
      await page.getByText('Casey Rider', { exact: false }).first().waitFor();
    }
    if (slug === 'vehicles') {
      await section.locator('[data-act=lock]').first().click();
      await section.locator('[data-locked=true]').first().waitFor();
    }
    if (slug === 'bills') {
      await section.locator('[data-act=open-bill]').filter({ hasNotText: 'Demo' }).first().click();
      await page.click('dialog [data-act=pay]');
      await page.click('dialog [type=submit]');
      await page.click('dialog [data-act=receipt]');
      await page.locator('dialog [data-act=print]').waitFor();
      await page.keyboard.press('Escape');
    }
    if (slug === 'amenities') {
      const date = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/amenities?date=' + date)),
        page.fill('#am-date', date),
      ]);
      await section.locator('[data-act=book]:enabled').first().click();
      await page.click('dialog [type=submit]');
      await page.locator('dialog').waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.querySelectorAll('[data-act=cancel]').length >= 2);
    }
    if (slug === 'help') {
      await page.click('[data-act=newReq]');
      for (const [name, value] of Object.entries({
        title: 'Pool lamp',
        category: 'Electrical',
        location: 'Pool',
        description: 'Light out',
      }))
        await page.fill('dialog [name=' + name + ']', value);
      await page.click('dialog [type=submit]');
      await section.getByText('Pool lamp').first().waitFor();
    }
    if (slug === 'community') {
      await page.getByRole('tab', { name: 'Polls' }).click();
      await page.locator('[data-act=vote]').first().click();
      await page.getByText('Vote recorded').first().waitFor();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelector('.rail').getBoundingClientRect().right <= 0);
    if (process.env.CAPTURE)
      await page.screenshot({
        animations: 'disabled',
        path: process.env.CAPTURE + '/' + slug + '-mobile.png',
      });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
      errors.push(slug + ' overflows mobile viewport');
    await page.setViewportSize({ width: 1440, height: 940 });
    await page.waitForFunction(() => document.querySelector('.rail').getBoundingClientRect().left === 0);
  }
  await page.click('#acctBtn');
  await page.click('[data-act=demo][data-id="3"]');
  await page.getByText('Now viewing as', { exact: false }).waitFor();
  await page.goto(address + '/#gate');
  const checkIn = page.locator('[data-act=check-in]').first();
  await checkIn.click();
  await page.locator('[data-act=check-out]').first().waitFor();
  console.log('Guard recorded the resident’s visitor arrival');
  for (const [id, slug, selector] of [
    [4, 'help', '[data-act=open]'],
    [2, 'bills', '[data-act=new-bill]'],
    [1, 'household', '[data-act=invite]'],
  ]) {
    await page.click('#acctBtn');
    const swapped = page.waitForResponse((r) => r.url().endsWith('/api/session'));
    await page.click('[data-act=demo][data-id="' + id + '"]');
    await swapped;
    await page.goto(address + '/#' + slug);
    await page.locator(selector).first().waitFor();
    console.log('Role ' + id + ' opened ' + slug);
  }
  await page.goto(address + '/#help?location=East%20Pool');
  await page.locator('dialog [name=location]').waitFor();
  assert.equal(await page.inputValue('dialog [name=location]'), 'East Pool');
  assert.deepEqual(errors, []);
  console.log('Browser passed: eight resident pages, mobile widths, persisted pass and vehicle lock');
} finally {
  await browser?.close();
  await app.close();
}
