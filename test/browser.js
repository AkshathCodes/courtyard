import { chromium } from 'playwright';
import { build } from '../app.js';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const app = await build({ demo: true, testing: true });
const address = await app.listen({ host: '127.0.0.1', port: 0 });
const systemChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let browser, passQr, passNumber;
try {
  browser = await chromium.launch({ executablePath: existsSync(systemChrome) ? systemChrome : undefined });
  const errors = [];
  async function localPage() {
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(6000);
    await page.context().route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === address || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
      errors.push('External browser request blocked: ' + url.origin);
      return route.abort();
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
    });
    return page;
  }
  const page = await localPage();
  await page.goto(address);
  await page.locator('.stat').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  if (process.env.CAPTURE)
    await page.screenshot({ animations: 'disabled', path: process.env.CAPTURE + '/home.png' });
  for (const slug of ['gate', 'vehicles', 'amenities', 'bills', 'help', 'community', 'household', 'home']) {
    await page.goto(address + '/#' + slug);
    const section = page.locator('.pg-' + slug);
    await section.locator('h1,h2').first().waitFor();
    await section.locator('.skel-wrap').first().waitFor({ state: 'hidden' });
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
      const casey = section.locator('.row').filter({ hasText: 'Casey Rider' }).first();
      await casey.locator('[data-act=show-pass]').click();
      passQr = await page.locator('dialog .qr img').getAttribute('src');
      passNumber = (await casey.locator('.num').innerText()).slice(1);
      await page.keyboard.press('Escape');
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
      await page.fill('dialog [name=duration]', '2');
      await page.fill('dialog [name=weeks]', '2');
      await page.fill('dialog [name=comment]', 'Weekend practice');
      await page.click('dialog [type=submit]');
      await page.locator('dialog').waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.querySelectorAll('[data-act=cancel]').length >= 3);
    }
    if (slug === 'help') {
      await page.click('[data-act=newReq]');
      await page.check('dialog [name=urgent]');
      for (const [name, value] of Object.entries({
        title: 'Pool lamp',
        category: 'Electrical',
        location: 'Pool',
        description: 'Light out',
      }))
        await page.fill('dialog [name=' + name + ']', value);
      await page.click('dialog [type=submit]');
      await section.getByText('Pool lamp').first().waitFor();
      await section.getByText('Urgent', { exact: true }).first().waitFor();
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
  // Replace the camera with a canvas showing a QR image, then use the real scanner.
  const scan = async (src) => {
    await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 400 });
      const paint = () => {
        const g = canvas.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, 400, 400);
        g.drawImage(img, 50, 50, 300, 300);
      };
      paint();
      setInterval(paint, 50);
      navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(20);
    }, src);
    await page.locator('[data-act=scan]').click();
  };
  await scan('/api/qr?text=' + encodeURIComponent('courtyard-pass:' + passNumber));
  await page.getByText('QR code not recognized').waitFor();
  await scan(passQr);
  await page.locator('.row.hl').filter({ hasText: 'Casey Rider' }).waitFor();
  assert.equal(await page.locator('.row.hl').count(), 1);
  console.log('Gate scanner refused a numbered code and found the pass from its real QR code');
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
  await page.keyboard.press('Escape');
  await page.goto(address + '/#gate');
  await page.locator('[data-act=new-pass]').first().waitFor();
  const guard = await localPage();
  await guard.request.post(address + '/api/demo', { data: { id: 3 }, headers: { 'x-courtyard': '1' } });
  await guard.goto(address + '/#gate');
  await guard.locator('[data-act=walkin]').first().click();
  await guard.fill('dialog [name=visitor_name]', 'Jordan Lake');
  await guard.fill('dialog [name=purpose]', 'Drop off');
  await guard.selectOption('dialog [name=unit_id]', '1');
  await guard.click('dialog [type=submit]');
  await page.locator('[data-act=decide][data-decision=approve]').first().click();
  await guard
    .locator('.row')
    .filter({ hasText: 'Jordan Lake' })
    .locator('[data-act=check-in]')
    .first()
    .click();
  await page
    .locator('.row')
    .filter({ hasText: 'Jordan Lake' })
    .getByText('Checked in', { exact: false })
    .first()
    .waitFor();
  await guard.close();
  console.log('Live two-browser walk-in, resident approval and guard arrival passed without refresh');
  const admin = await localPage();
  await admin.request.post(address + '/api/demo', { data: { id: 2 }, headers: { 'x-courtyard': '1' } });
  await admin.goto(address + '/#bills');
  await admin.click('[data-tab=meters]');
  for (const value of ['20', '23']) {
    await admin.locator('[data-act=meter-add]').first().click();
    await admin.selectOption('dialog [name=unit_id]', '1');
    await admin.selectOption('dialog [name=kind]', 'gas');
    await admin.fill('dialog [name=reading]', value);
    if (value === '20') await admin.fill('dialog [name=rate_cents]', '125');
    await admin.click('dialog [type=submit]');
    await admin.locator('dialog[open]').waitFor({ state: 'hidden' });
  }
  await page.goto(address + '/#bills');
  const gas = page.locator('[data-act=open-bill]').filter({ hasText: 'gas meter' });
  await gas.click();
  await page.getByText('$3.75', { exact: true }).filter({ visible: true }).first().waitFor();
  await page.click('dialog [data-act=transfer]');
  await page.fill('dialog [name=reference]', 'DEMO-318');
  await page.click('dialog [type=submit]');
  await page
    .locator('dialog')
    .getByText(/awaiting verification/)
    .waitFor();
  await page.keyboard.press('Escape');
  await admin.click('[data-tab=transfers]');
  await admin.click('[data-act=decide][data-approve=true]');
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
  await admin
    .locator('[role=tabpanel]')
    .getByText(/approved/i)
    .first()
    .waitFor();
  await gas.click();
  await page.click('dialog [data-act=receipt]');
  await page
    .locator('dialog')
    .getByText(/DEMO-318/)
    .first()
    .waitFor();
  await page.keyboard.press('Escape');
  console.log('Meter usage, $3.75 claim, administrator approval and resident receipt passed');
  await page.goto(address + '/#vehicles');
  await page.locator('[data-act=register]').first().click();
  await page.fill('dialog [name=plate]', 'NEW 77');
  await page.fill('dialog [name=model]', 'Hatchback');
  await page.click('dialog [type=submit]');
  await page.locator('.veh').filter({ hasText: 'NEW 77' }).getByText('Awaiting approval').waitFor();
  await admin.goto(address + '/#vehicles');
  const request = admin.locator('.veh').filter({ hasText: 'NEW 77' });
  await request.locator('[data-act=approve]').click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
  await request.locator('[data-act=move]').first().waitFor();
  await request.locator('[data-act=remove]').click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await request.waitFor({ state: 'detached' });
  console.log('Vehicle registration, administrator approval and removal passed');
  const pdf = await page.pdf();
  await admin.goto(address + '/#community');
  await admin.click('#tab-documents');
  await admin.locator('[data-act=new-doc]').first().click();
  await admin.fill('dialog [name=title]', 'Meeting notes');
  await admin.setInputFiles('#doc-file', { name: 'notes.pdf', mimeType: 'application/pdf', buffer: pdf });
  await admin.click('dialog [type=submit]');
  await admin.locator('.doc-link').filter({ hasText: 'Meeting notes' }).waitFor();
  await page.goto(address + '/#community');
  await page.click('#tab-documents');
  const link = page.locator('.doc-link').filter({ hasText: 'Meeting notes' });
  const response = await page.request.get(
    await link.getAttribute('href').then((path) => new URL(path, address).href),
  );
  assert.equal(response.status(), 200);
  assert.deepEqual(await response.body(), pdf);
  await page.click('#tab-discussions');
  const image = await page.screenshot({ clip: { x: 0, y: 0, width: 90, height: 90 } });
  await page.locator('[data-act=new-discussion]').first().click();
  await page.fill('dialog [name=title]', 'Community garden');
  await page.fill('dialog [name=body]', 'A photo from our garden.');
  await page.setInputFiles('dialog [name=photo]', {
    name: 'garden.png',
    mimeType: 'image/png',
    buffer: image,
  });
  await page.click('dialog [type=submit]');
  await page.waitForFunction(() => document.querySelector('img.disc-photo')?.naturalWidth === 90);
  await admin.close();
  console.log('PDF upload and exact download, discussion photo rendering passed');
  assert.deepEqual(errors, []);
  console.log('External browser requests: 0');
  console.log('Browser passed: eight resident pages, mobile widths, persisted pass and vehicle lock');
} finally {
  await browser?.close();
  await app.close();
}
