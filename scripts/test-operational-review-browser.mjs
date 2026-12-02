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
  assert.equal(await text('Current step').isVisible(), false);
  await page.getByRole('link', { name: 'Board', exact: true }).click();
  const board = page.getByRole('region', { name: 'Production board' });
  const boardItem = board.getByRole('link', { name: /Wide-leg trousers.*PT-2418/ });
  await boardItem.getByText('ready to start', { exact: true }).waitFor();
  await boardItem.getByText('Worker unassigned', { exact: true }).waitFor();
  assert.equal(await search.inputValue(), 'PT-2418');
  assert.equal(await board.evaluate((element) => element.scrollWidth > element.clientWidth), true);
  await boardItem.click();
  await page.waitForURL(url => url.searchParams.get('workflowItemId') === 'ready');
  await page.getByRole('region', { name: 'Current work' }).getByRole('button', { name: 'Start Cutting', exact: true }).waitFor();
  await page.getByRole('link', { name: 'Close', exact: true }).click();
  await page.waitForURL(url => !url.searchParams.has('workflowItemId') && url.searchParams.get('view') === 'board' && url.searchParams.get('q') === 'PT-2418');
  await boardItem.waitFor();
  await noOverflow();

  await visit('production?queue=blocked', 'Production');
  const blockedRow = page.getByRole('link', { name: /^Embroidered kurta/ }).first();
  await blockedRow.getByText('Measurements are missing', { exact: true }).waitFor();
  await blockedRow.getByText('blocked', { exact: true }).waitFor();
  await blockedRow.getByText(/days late/).waitFor();
  await page.setViewportSize({ width: 320, height: 844 });
  await noOverflow();
  await page.getByRole('navigation', { name: 'Filter production queue' }).getByRole('link', { name: /^Production complete/ }).click();
  const pickupRow = page.getByRole('link', { name: /^Cotton trousers/ }).first();
  await pickupRow.getByText('ready for pickup', { exact: true }).waitFor();
  await pickupRow.getByText('Store pickup', { exact: true }).waitFor();
  assert.equal(await pickupRow.getByText(/days late/).count(), 0);
  const dispatchRow = page.getByRole('link', { name: /^Linen blazer/ }).first();
  await dispatchRow.getByText('ready for dispatch', { exact: true }).waitFor();
  await dispatchRow.getByText('Courier', { exact: true }).waitFor();
  const unassignedRow = page.getByRole('link', { name: /^Silk waistcoat/ }).first();
  await unassignedRow.getByText('Delivery not assigned', { exact: true }).waitFor();
  assert.equal(await unassignedRow.getByText(/ready for pickup|ready for dispatch/i).count(), 0);
  await page.getByRole('link', { name: 'Board', exact: true }).click();
  await board.getByRole('link', { name: /^Cotton trousers/ }).getByText('Store pickup', { exact: true }).waitFor();
  await board.getByRole('link', { name: /^Silk waistcoat/ }).getByText('Delivery not assigned', { exact: true }).waitFor();
  assert.deepEqual(await board.getByRole('heading', { level: 3 }).allTextContents(), ['Production complete']);
  await page.getByRole('navigation', { name: 'Filter production queue' }).getByRole('link', { name: /^Delivered/ }).click();
  await board.getByRole('link', { name: /^Delivered jacket/ }).waitFor();
  assert.deepEqual(await board.getByRole('heading', { level: 3 }).allTextContents(), ['Delivered']);
  await noOverflow();
  await page.setViewportSize({ width: 390, height: 844 });

  await visit('ready', 'Wide-leg trousers');
  const work = page.getByRole('region', { name: 'Current work' });
  await work.getByText('Cutting', { exact: true }).waitFor();
  await work.getByText('4 Dec', { exact: true }).waitFor();
  await work.getByText('Worker · Unassigned', { exact: true }).waitFor();
  const timeline = page.getByRole('region', { name: 'Workflow stages' });
  await timeline.getByText('1 of 3 stages complete', { exact: true }).waitFor();
  await timeline.getByRole('listitem').filter({ hasText: 'Design' }).getByText('completed', { exact: true }).waitFor();
  await timeline.locator('[aria-current="step"]').getByText('Cutting', { exact: true }).waitFor();
  await timeline.getByRole('listitem').filter({ hasText: 'Stitching' }).getByText('Next', { exact: true }).waitFor();
  await page.getByText(/Standard fit · Chest 38 in/).waitFor();
  await summary('View measurements').click();
  await page.getByText(/Fictional fit record/).waitFor();
  await work.getByRole('button', { name: 'Start Cutting', exact: true }).click();
  const start = page.getByRole('dialog', { name: 'Start Cutting' });
  await start.getByRole('combobox', { name: 'Worker 1' }).waitFor();
  await start.getByRole('button', { name: 'Close', exact: true }).last().click();
  await start.waitFor({ state: 'hidden' });
  await summary('Stage records and contributions').click();
  await text('2. Cutting').waitFor();
  await summary('History').click();
  await text('No history yet.').waitFor();
  assert.equal(await button('Start Cutting').count(), 1);
  await noOverflow();

  await visit('running', 'Wide-leg trousers');
  await work.getByText('Worker · Fictional Cutter', { exact: true }).waitFor();
  await page.getByText('M standard size · Waist 32 in', { exact: true }).waitFor();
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
  await visit('production?view=board', 'Production', detail);
  const desktopBoard = detail.getByRole('region', { name: 'Production board' });
  assert.deepEqual((await desktopBoard.getByRole('heading', { level: 3 }).allTextContents()).map(title => title.trim()),
    ['Design', 'Cutting', 'Stitching', 'Production complete', 'Delivered']);
  await desktopBoard.getByRole('link', { name: /^Linen shirt/ }).getByText('Fictional Cutter, Fictional Assistant', { exact: true }).waitFor();
  await desktopBoard.getByRole('link', { name: /^Hold for Shopify review/ }).getByText('Owner review required', { exact: true }).waitFor();
  await noOverflow(detail);
  await detail.getByRole('link', { name: 'List', exact: true }).click();
  const runningRow = detail.getByRole('link', { name: /^Linen shirt/ }).first();
  await runningRow.getByText('Fictional Cutter, Fictional Assistant', { exact: true }).waitFor();
  await runningRow.getByText('1/3 stages complete', { exact: true }).waitFor();
  await detail.getByText('Current step', { exact: true }).waitFor();
  await noOverflow(detail);
  console.log('PASS Production queue cards, status and blockers, handoff, mobile layout, and filter and drawer continuity');

  await visit('local-order', 'Order ORD-000141', detail);
  await detail.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Orders' }).waitFor();
  await detail.getByText('Reference PH-141', { exact: true }).waitFor();
  const totals = detail.getByRole('complementary', { name: 'Order summary' });
  await totals.getByText('Balance due', { exact: true }).waitFor();
  await totals.getByText('GST', { exact: true }).filter({ visible: true }).waitFor();
  await totals.getByText(/Last payment.*₹2,000.00 via UPI/).waitFor();
  await totals.locator('summary').filter({ hasText: 'View payment history' }).click();
  await totals.getByRole('cell', { name: 'UPI', exact: true }).waitFor();
  assert.match(await totals.getByText('partially paid', { exact: true }).getAttribute('class'), /\bbg-amber-50\b/);
  const garments = detail.getByRole('region', { name: 'Garments' });
  const garmentBounds = await garments.boundingBox();
  const summaryBounds = await totals.boundingBox();
  assert.ok(summaryBounds.x >= garmentBounds.x + garmentBounds.width, 'Order summary sits alongside garments on desktop');
  assert.ok(summaryBounds.width >= 340, 'Order summary has enough room for its totals');
  await garments.getByText('1 of 3 stages complete', { exact: true }).waitFor();
  await garments.getByText('Assigned to Fictional Cutter', { exact: true }).waitFor();
  await garments.getByText('Fit · Standard fit', { exact: true }).waitFor();
  const viewWorkflow = garments.getByRole('button', { name: 'View workflow', exact: true });
  await viewWorkflow.click();
  const pane = detail.getByRole('dialog', { name: 'Linen shirt workflow' });
  await pane.getByRole('heading', { name: 'Linen shirt', exact: true }).waitFor();
  await pane.getByRole('link', { name: 'Open full page' }).waitFor();
  await pane.getByRole('region', { name: 'Workflow stages' }).getByText('Next', { exact: true }).waitFor();
  await pane.getByRole('button', { name: 'Complete Cutting', exact: true }).click();
  const nested = detail.getByRole('dialog', { name: 'Complete Cutting', exact: true });
  await nested.getByRole('button', { name: 'Complete stage', exact: true }).waitFor();
  await detail.keyboard.press('Escape');
  await nested.waitFor({ state: 'hidden' });
  await detail.keyboard.press('Escape');
  await pane.waitFor({ state: 'hidden' });
  const delivery = detail.getByRole('region', { name: 'Delivery' });
  await delivery.getByText(/Promised date not set/).waitFor();
  await delivery.getByRole('link', { name: 'Open tracking' }).waitFor();
  await delivery.getByRole('button', { name: 'Set promised date', exact: true }).click();
  const dateDialog = detail.getByRole('dialog', { name: 'Set promised date' });
  await dateDialog.getByLabel('Promised delivery date').waitFor();
  await dateDialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await dateDialog.waitFor({ state: 'hidden' });
  const messages = detail.locator('summary').filter({ hasText: 'Customer messages' });
  assert.ok((await messages.boundingBox()).x + (await messages.boundingBox()).width <= summaryBounds.x, 'Messages follow delivery in the main column');
  await messages.getByText('Last update · Tracking link · queued', { exact: true }).waitFor();
  await messages.click();
  await detail.getByRole('button', { name: 'Email tracking link', exact: true }).waitFor();
  await detail.getByRole('button', { name: 'Payment reminder via WhatsApp', exact: true }).waitFor();
  await noOverflow(detail);
  await detail.setViewportSize({ width: 1024, height: 800 });
  await noOverflow(detail);
  await visit('local-order', 'Order ORD-000141');
  await page.getByRole('button', { name: 'Set promised date', exact: true }).waitFor();
  await noOverflow();
  const record = totals.getByRole('button', { name: 'Record payment', exact: true });
  await record.click();
  await detail.getByRole('dialog', { name: 'Record payment' }).getByLabel('Amount received').waitFor();
  await visit('paid-order', 'Order ORD-000141', detail);
  assert.equal(await record.count(), 0);
  await totals.locator('summary').filter({ hasText: 'View payment history' }).click();
  assert.match(await totals.getByText('paid', { exact: true }).getAttribute('class'), /\bbg-emerald-50\b/);
  await visit('unpaid-order', 'Order ORD-000141', detail);
  await totals.locator('summary').filter({ hasText: 'View payment history' }).click();
  assert.match(await totals.getByText('unpaid', { exact: true }).getAttribute('class'), /\bbg-amber-50\b/);
  await totals.getByText('No payments recorded yet.', { exact: true }).waitFor();
  await visit('shopify-order', 'Shopify order PT-2418', detail);
  await detail.getByRole('heading', { name: 'Shopify customizations' }).waitFor();
  await detail.getByRole('region', { name: 'Garments' }).getByText('38 inches', { exact: true }).filter({ visible: true }).waitFor();
  await totals.getByText('Shopify total', { exact: true }).waitFor();
  assert.equal(await totals.getByText('Balance due', { exact: true }).count(), 0);
  assert.equal(await record.count(), 0);
  const shortTitle = garments.getByRole('heading', { name: /^Wide-leg trousers/ });
  const longTitle = garments.getByRole('heading', { name: /^Long garment with contrast hand embroidery/ });
  const workflowActions = garments.getByText('View workflow', { exact: true });
  assert.equal(await workflowActions.count(), 2);
  for (const width of [1440, 1024, 390, 320]) {
    await detail.setViewportSize({ width, height: 940 });
    const [short, long, firstAction, secondAction] = await Promise.all([
      shortTitle.boundingBox(),
      longTitle.boundingBox(),
      workflowActions.first().boundingBox(),
      workflowActions.last().boundingBox()
    ]);
    assert.ok(long.height > short.height, `The long garment name wraps at ${width}px`);
    assert.ok(long.x + long.width <= secondAction.x, `Title and action have separate space at ${width}px`);
    assert.ok(Math.abs(firstAction.x - secondAction.x) <= 1, `Workflow actions align at ${width}px`);
    assert.ok(Math.abs(long.y - secondAction.y) <= 1, `Workflow action stays beside the garment name at ${width}px`);
    await noOverflow(detail);
  }
  await detail.setViewportSize({ width: 1024, height: 800 });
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
