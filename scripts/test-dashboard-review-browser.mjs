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
  const businessSnapshot = page.getByRole('region', { name: 'Business snapshot' });
  for (const label of ['Active orders', 'Delayed items', 'Ready handoff', 'Delivered items', 'Today cash', 'Receivables', 'Payables']) {
    await businessSnapshot.getByText(label, { exact: true }).waitFor();
  }
  await businessSnapshot.getByText('₹600', { exact: true }).waitFor();
  assert.equal(await businessSnapshot.getByRole('link', { name: /Delayed items/ }).getAttribute('href'), '/production?queue=delayed');
  assert.equal(await businessSnapshot.getByRole('link', { name: /Ready handoff/ }).getAttribute('href'), '/production?queue=completed');
  assert.equal(await businessSnapshot.getByRole('link', { name: /Delivered items/ }).getAttribute('href'), '/production?queue=delivered');
  for (const heading of ['Sales', 'Worker Productivity', 'Attendance', 'Finance Pressure', 'Stale / At-Risk Items', 'Attention Queue']) {
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
  }
  assert.equal(await page.getByRole('link', { name: 'Blocked items', exact: true }).getAttribute('href'), '/production?queue=blocked');
  assert.equal(await page.getByRole('link', { name: 'Due soon or late', exact: true }).getAttribute('href'), '/production?queue=due_soon');
  await page.getByText('Blocked item · Ref PT-2420 · Fit confirmation pending', { exact: true }).waitFor();
  await page.getByText('Ready handoff · Ref PT-2412 · Store pickup', { exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Open Embroidered kurta', exact: true }).getAttribute('href'), '/production/items/blocked/workflow');
  await page.getByText('Overdue payable', { exact: true }).waitFor();
  await page.getByText('Attendance not marked', { exact: true }).waitFor();
  await page.getByText('Attendance alerts', { exact: true }).waitFor();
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
  const totals = page.locator('[aria-label="Report totals"]');
  await totals.getByText('Rate coverage', { exact: true }).waitFor();
  await totals.getByText('100%', { exact: true }).waitFor();
  const categories = page.getByRole('region', { name: 'By item category' });
  await categories.getByRole('link', { name: 'Cutting', exact: true }).waitFor();
  const trend = page.getByRole('heading', { name: 'Weekly worker trend' });
  assert.ok((await totals.boundingBox()).y < (await categories.boundingBox()).y);
  assert.ok((await categories.boundingBox()).y < (await comparison.boundingBox()).y);
  assert.ok((await comparison.boundingBox()).y < (await trend.boundingBox()).y);
  await page.getByRole('link', { name: 'Last week', exact: true }).click();
  await page.waitForURL((url) => url.searchParams.get('range') === 'last_week');
  await comparison.getByRole('cell', { name: '24', exact: true }).waitFor();
  assert.equal(await page.getByLabel('From', { exact: true }).inputValue(), href.searchParams.get('start'));
  assert.equal(await page.getByLabel('To', { exact: true }).inputValue(), href.searchParams.get('end'));
  await page.getByLabel('Sort workers', { exact: true }).selectOption('lowest');
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await page.waitForURL((url) => url.searchParams.get('sort') === 'lowest');
  assert.equal(await comparison.getByRole('rowheader').first().innerText(), 'Amir');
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
  await businessSnapshot.waitFor();
  await noOverflow();
  await page.getByRole('link', { name: 'Alerts', exact: true }).click();
  await page.waitForURL((url) => url.searchParams.get('tab') === 'alerts');
  await page.getByRole('heading', { name: 'Attention Queue' }).waitFor();
  await page.getByRole('link', { name: 'Workers', exact: true }).click();
  await page.getByRole('heading', { name: 'Attendance' }).waitFor();
  await noOverflow();
  assert.deepEqual(errors, []);
  console.log('PASS dashboard metrics, charts, production, finance and attendance alerts, weekly ranking, report hierarchy, filters and narrow mobile layout');
} finally {
  await browser.close();
}
