// Run against npm run preview:shopify. Browser traffic is confined to synthetic loopback data.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = 'http://127.0.0.1:' + (process.env.OSPLUS_ORDER_PREVIEW_PORT || '4111');
const browser = await chromium.launch({ headless: true, channel: process.env.OSPLUS_BROWSER_CHANNEL || 'msedge' });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const button = name => page.getByRole('button', { name, exact: true });
const heading = name => page.getByRole('heading', { name, exact: true });
const text = name => page.getByText(name, { exact: true });
const summary = name => page.locator('summary').filter({ hasText: name });

async function visit(surface, title, activePage = page) {
  await activePage.goto(origin + '/operations/' + surface);
  await activePage.getByRole('heading', { name: title, exact: true }).waitFor();
}

async function noOverflow(activePage = page) {
  assert.equal(await activePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
}

try {
  await visit('production', 'Production');
  const search = page.getByRole('search').getByRole('textbox');
  await search.fill('PT-2418');
  await page.getByRole('search').getByRole('button', { name: 'Search' }).click();
  await page.getByRole('link', { name: /Wide-leg trousers.*PT-2418/ }).first().waitFor();
  assert.equal(await page.getByRole('link', { name: /Linen shirt/ }).count(), 0);
  await noOverflow();

  await visit('ready', 'Wide-leg trousers');
  const work = page.getByRole('region', { name: 'Current work' });
  await work.getByText('Cutting', { exact: true }).waitFor();
  await work.getByText('4 Dec', { exact: true }).waitFor();
  await work.getByRole('button', { name: 'Start Cutting', exact: true }).click();
  const start = page.getByRole('dialog', { name: 'Start Cutting' });
  await start.getByRole('combobox', { name: 'Worker 1' }).waitFor();
  await start.getByRole('button', { name: 'Close', exact: true }).last().click();
  await start.waitFor({ state: 'hidden' });
  await summary('View all stages').click();
  await text('1. Cutting').waitFor();
  assert.equal(await button('Start Cutting').count(), 1);
  await noOverflow();

  await visit('running', 'Wide-leg trousers');
  await button('Complete Cutting').click();
  const complete = page.getByRole('dialog', { name: 'Complete Cutting' });
  await complete.getByRole('button', { name: 'Complete stage', exact: true }).waitFor();
  await complete.getByRole('button', { name: 'Save contributions', exact: true }).waitFor();
  await visit('blocked', 'Wide-leg trousers');
  await text('Measurements are missing').waitFor();
  assert.equal(await button('Start Cutting').count(), 0);
  assert.equal(await button('Complete Cutting').count(), 0);
  await page.getByRole('link', { name: 'Review measurements' }).click();
  await text('No measurements available for this item.').waitFor();
  await visit('held', 'Wide-leg trousers');
  await page.getByRole('alert').getByText(/owner review required/).waitFor();
  assert.equal(await button('Start Cutting').count(), 0);
  await visit('readonly', 'Wide-leg trousers');
  assert.equal(await button('Start Cutting').count(), 0);
  console.log('PASS mobile production search, ready, running, blocked, held, and read-only states');

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 940 } });
  await desktop.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const detail = await desktop.newPage();
  detail.on('pageerror', error => errors.push(error.message));
  await visit('local-order', 'ORD-000141', detail);
  const totals = detail.getByRole('complementary', { name: 'Order summary' });
  await totals.getByText('Balance due', { exact: true }).waitFor();
  await totals.getByText('GST', { exact: true }).filter({ visible: true }).waitFor();
  await totals.getByText(/Last payment.*₹2,000.00 via UPI/).waitFor();
  await totals.locator('summary').filter({ hasText: 'View payment history' }).click();
  await totals.getByRole('cell', { name: 'UPI', exact: true }).waitFor();
  const garments = detail.getByRole('region', { name: 'Garments' });
  await garments.getByText('1/2 stages complete', { exact: true }).waitFor();
  await garments.getByText('Fictional Cutter', { exact: true }).filter({ visible: true }).waitFor();
  await garments.getByText(/Fit reference · Standard fit/).waitFor();
  const delivery = detail.getByRole('region', { name: 'Delivery' });
  await delivery.getByText(/Promised date not set/).waitFor();
  await delivery.getByRole('link', { name: 'Open tracking' }).waitFor();
  await delivery.getByRole('button', { name: 'Set promised date', exact: true }).click();
  const dateDialog = detail.getByRole('dialog', { name: 'Set promised date' });
  await dateDialog.getByLabel('Promised delivery date').waitFor();
  await dateDialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await dateDialog.waitFor({ state: 'hidden' });
  const messages = detail.locator('summary').filter({ hasText: 'Customer messages' });
  await messages.getByText('Tracking link · queued', { exact: true }).waitFor();
  await messages.click();
  await detail.getByRole('button', { name: 'Email tracking link', exact: true }).waitFor();
  await detail.getByRole('button', { name: 'Payment reminder via WhatsApp', exact: true }).waitFor();
  await noOverflow(detail);
  await detail.setViewportSize({ width: 1024, height: 800 });
  await noOverflow(detail);
  await visit('local-order', 'ORD-000141');
  await page.getByRole('button', { name: 'Set promised date', exact: true }).waitFor();
  await noOverflow();
  const record = totals.getByRole('button', { name: 'Record payment', exact: true });
  await record.click();
  await detail.getByRole('dialog', { name: 'Record payment' }).getByLabel('Amount received').waitFor();
  await visit('paid-order', 'ORD-000141', detail);
  assert.equal(await record.count(), 0);
  await visit('shopify-order', 'Shopify order PT-2418', detail);
  await detail.getByRole('heading', { name: 'Shopify customizations' }).waitFor();
  await detail.getByRole('region', { name: 'Garments' }).getByText('38 inches', { exact: true }).filter({ visible: true }).waitFor();
  await totals.getByText('Shopify total', { exact: true }).waitFor();
  assert.equal(await totals.getByText('Balance due', { exact: true }).count(), 0);
  assert.equal(await record.count(), 0);
  await delivery.getByText('Not assigned', { exact: true }).waitFor();
  assert.equal(await delivery.getByRole('button', { name: 'Set promised date', exact: true }).count(), 0);
  await delivery.getByRole('button', { name: 'Assign delivery', exact: true }).click();
  await detail.getByRole('dialog', { name: 'Assign delivery' }).getByLabel('Delivery method').selectOption('store_pickup');
  await visit('held-order', 'Shopify order PT-2418', detail);
  assert.equal(await delivery.getByRole('button', { name: 'Assign delivery', exact: true }).count(), 0);
  await noOverflow(detail);
  console.log('PASS order detail balances, payment, Shopify source and assignment states');

  await visit('returning', 'Mira Shah');
  const active = page.getByRole('region', { name: 'Active orders' });
  await active.getByRole('link', { name: 'View order ORD-000141' }).waitFor();
  await active.getByText(/Linen shirt.*In production/).waitFor();
  await heading('Saved measurements').waitFor();
  await page.getByText(/Chest 38 in.*Sleeve 23 in/).waitFor();
  await summary('View measurements').click();
  await text('Fictional fit record.').waitFor();
  assert.match(await page.getByRole('link', { name: 'Create order' }).getAttribute('href'), /customerId=returning$/);
  await visit('new', 'Nila Rao');
  await text('No active orders').waitFor();
  await text('No measurements saved.').waitFor();
  await button('Add measurements').click();
  await page.getByRole('dialog', { name: 'Add measurements' }).waitFor();
  await noOverflow();
  assert.deepEqual(errors, []);
  console.log('PASS returning and new customer profiles, saved fit, and repeat-order entry');
} finally {
  await browser.close();
}
