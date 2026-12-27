import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const origin = 'http://127.0.0.1:'+Number(process.env.CLICKO_LAYOUT_PORT || 3036);
const routes = ['about','privacy','terms','data-deletion','support','integrations','client-portal','login','signup','forgot-password','reset-password','verify-email','accept-invite'];
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ reducedMotion: 'reduce' });
const errors = [];
let cases = 0;
page.on('pageerror', error => errors.push(error.name));
await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
try {
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    for (const route of routes) {
      const response = await page.goto(origin + '/' + route, { waitUntil: 'domcontentloaded' });
      assert.equal(response?.status(), 200, route);
      await page.locator('main :is(h1,h2)').first().waitFor({ state: 'visible' });
      assert.equal(new URL(page.url()).pathname, '/' + route);
      if (route === 'client-portal') await page.getByRole('alert').waitFor({ state: 'visible' });
      await page.locator('main img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), route + ' overflow at ' + width);
      if (route === 'privacy') {
        await page.getByRole('link', { name: 'Termos', exact: true }).click();
        await page.waitForURL(origin + '/terms');
      }
      cases++;
    }
    console.log('OK', width, routes.length, 'routes');
  }
  assert.deepEqual(errors, []);
  console.log('PASS', cases);
} finally { await browser.close(); }
