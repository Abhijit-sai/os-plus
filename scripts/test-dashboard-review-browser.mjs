// Run against the isolated Shopify preview. No external browser requests are allowed.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = 'http://127.0.0.1:' + (process.env.OSPLUS_ORDER_PREVIEW_PORT || '4111');
const browser = await chromium.launch({ headless: true, channel: process.env.OSPLUS_BROWSER_CHANNEL || 'msedge' });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));

async function noOverflow() {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
}

try {
  await page.goto(origin + '/dashboard');
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  const today = page.getByRole('region', { name: 'Today', exact: true });
  assert.equal(await today.getByRole('link', { name: /Blocked/ }).getAttribute('href'), '/production?queue=blocked');
  assert.equal(await today.getByRole('link', { name: /Due soon or late/ }).getAttribute('href'), '/production?queue=due_soon');
  assert.equal(await today.getByRole('link', { name: /Ready handoff/ }).getAttribute('href'), '/production?queue=completed');
  await page.getByRole('link', { name: /Embroidered kurta.*PT-2420.*Fit confirmation pending/ }).waitFor();
  await page.getByRole('link', { name: /Cotton trousers.*PT-2412.*Store pickup.*ready for pickup/i }).waitFor();
  const businessSnapshot = page.getByRole('region', { name: 'Business snapshot' });
  await businessSnapshot.getByText('Receivables', { exact: true }).waitFor();
  await businessSnapshot.getByText('₹600', { exact: true }).waitFor();
  const salesMeasure = page.getByRole('navigation', { name: 'Sales measure' });
  await salesMeasure.getByRole('link', { name: 'Count', exact: true }).click();
  await page.waitForURL((url) => url.searchParams.get('salesMode') === 'count');
  const leaderboard = page.locator('[aria-labelledby="weekly-worker-leaderboard"]');
  await leaderboard.getByText('Cutting · Shirts · Tailors', { exact: true }).waitFor();
  assert.match(await leaderboard.innerText(), /Maya\s+24 units[\s\S]*Reena\s+19 units[\s\S]*Amir\s+17 units/);
  assert.equal(await leaderboard.getByText(/₹|salary/i).count(), 0);
  await noOverflow();

  const reportLink = leaderboard.getByRole('link', { name: 'View worker contributions' });
  const href = new URL(await reportLink.getAttribute('href'), origin);
  assert.equal(href.searchParams.get('metric'), 'units');
  assert.equal(href.searchParams.get('stage'), 'cutting');
  assert.equal(href.searchParams.get('itemType'), 'shirt');
  assert.equal(href.searchParams.get('workgroup'), 'tailors');
  assert.equal((Date.parse(href.searchParams.get('end')) - Date.parse(href.searchParams.get('start'))) / 86400000, 6);
  await reportLink.click();
  const comparison = page.locator('[aria-labelledby="worker-comparison"]');
  await comparison.getByRole('cell', { name: '24', exact: true }).waitFor();
  await comparison.getByRole('cell', { name: '19', exact: true }).waitFor();
  await comparison.getByRole('cell', { name: '17', exact: true }).waitFor();
  await comparison.getByText('60 credited units · 3 workers with completed work', { exact: true }).waitFor();
  await page.getByRole('button', { name: /Item categories Shirts/ }).waitFor();
  await page.getByRole('button', { name: /Work stages Cutting/ }).waitFor();
  await page.getByRole('button', { name: /Workgroups Tailors/ }).waitFor();
  await page.getByRole('heading', { name: 'By item category' }).waitFor();
  await page.getByRole('heading', { name: 'Weekly worker trend' }).waitFor();
  await page.getByRole('link', { name: 'Last week', exact: true }).click();
  await page.waitForURL((url) => url.searchParams.get('range') === 'last_week');
  await comparison.getByRole('cell', { name: '24', exact: true }).waitFor();
  assert.equal(await page.getByLabel('From', { exact: true }).isVisible(), false);
  await page.locator('summary').filter({ hasText: 'Custom dates and sort' }).click();
  await page.getByLabel('From', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Credited hours', exact: true }).click();
  await comparison.getByText('Time credited to each worker on completed stages.', { exact: true }).waitFor();
  await noOverflow();

  await page.setViewportSize({ width: 320, height: 900 });
  await comparison.getByText('3 workers with completed work', { exact: true }).waitFor();
  await noOverflow();
  await page.goto(origin + '/dashboard/workers?range=last_week&itemType=trouser');
  await comparison.getByText('No completed worker contributions in this range.', { exact: true }).waitFor();
  await noOverflow();

  await page.goto(origin + '/dashboard');
  await today.waitFor();
  await noOverflow();
  await page.getByRole('link', { name: 'All alerts' }).click();
  await page.getByRole('heading', { name: 'Attention Queue' }).waitFor();
  await page.getByRole('link', { name: 'Workers', exact: true }).click();
  await page.getByRole('heading', { name: 'Attendance' }).waitFor();
  await noOverflow();
  assert.deepEqual(errors, []);
  console.log('PASS dashboard priority links, weekly ranking, exact report filters, retained detail views and narrow mobile layout');
} finally {
  await browser.close();
}
