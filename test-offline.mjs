// Offline parser tests against saved real HTML. No network. `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { extractInPage, extractMapsInPage } from './dist/index.js';

const rso = readFileSync(new URL('./test/fixtures/google-cat-rso.html', import.meta.url), 'utf8');
const mapsHtml = readFileSync(new URL('./test/fixtures/google-maps-coffee.html', import.meta.url), 'utf8');

async function withPage(html, url, fn) {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // serve saved HTML offline for `url`, so location + <a href> resolution work without network
    await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: html }));
    await page.goto(url);
    return await page.evaluate(fn);
  } finally {
    await browser.close();
  }
}

test('extractInPage parses saved Google results HTML offline', async () => {
  const { results, page } = await withPage(rso, 'https://www.google.com/search?q=cat&hl=en', extractInPage);
  assert.ok(results.length >= 3, `expected >=3 results, got ${results.length}`);
  const r = results[0];
  assert.ok(r.title.length > 0);
  assert.ok(r.url.startsWith('http'));
  assert.ok(Array.isArray(r.images));
  assert.ok(typeof page.title === 'string');
  assert.ok(Array.isArray(page.images));

});

test('extractMapsInPage parses saved Google Maps HTML offline', async () => {
  const places = await withPage(mapsHtml, 'https://www.google.com/maps/search/coffee', extractMapsInPage);
  assert.ok(places.length >= 3, `expected >=3 places, got ${places.length}`);
  const p = places[0];
  assert.ok(p.name.length > 0);
  assert.ok(p.url.includes('/maps/place'));
  assert.ok(p.latitude != null && p.longitude != null);
  assert.ok(p.featureId?.startsWith('0x'));
});
