// Run with npm run preview:shopify and Playwright available in Node's module path.
// All browser requests are limited to the fictional loopback application.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = 'http://127.0.0.1:' + (process.env.OSPLUS_ORDER_PREVIEW_PORT || '4111');
const browser = await chromium.launch({ headless: true, channel: process.env.OSPLUS_BROWSER_CHANNEL || 'msedge' });
const errors = [];
const context = await browser.newContext({ viewport: { width: 1440, height: 940 } });
await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
await context.route('https://cdn.shopify.com/s/files/1/fictional.png', route => route.fulfill({
  contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#ddd"/></svg>',
}));
const page = await context.newPage();
page.on('pageerror', error => errors.push(error.message));
const button = name => page.getByRole('button', { name, exact: true });
const text = name => page.getByText(name, { exact: true });
const heading = name => page.getByRole('heading', { name, exact: true });
const summary = name => page.locator('summary').filter({ hasText: name });
const label = name => page.getByLabel(name, { exact: true });
const start = button('Start production');
const receipt = page.getByTestId('manual-receipt');

async function open(path, title) {
  await page.goto(origin + path);
  await heading(title).waitFor();
}

async function noOverflow() {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
}

try {
  await open('/manual', 'Choose a customer');
  assert.equal(await label('Garment name').isVisible(), false);
  await button('Continue to items').click();
  await page.getByRole('alert').getByText(/Choose a customer/).waitFor();
  await label('Customer').fill('Fictional');
  await label('Customer').press('ArrowDown');
  await page.getByRole('button', { name: /Fictional buyer/ }).press('Enter');
  await label('Reference ID (optional)').fill('RETRY');
  await button('Continue to items').click();

  await heading('Add garments').waitFor();
  assert.equal(await label('Customization').isVisible(), false);
  await label('Garment name').fill('Fictional trousers');
  await label('Garment type').selectOption({ label: 'Pants' });
  assert.match(await label('Workflow').inputValue(), /0007$/);
  await label('Unit price').fill('1000');
  await summary('Fit, customization and item details').click();
  await label('Customization').fill('Hem to 38 inches');
  await label('Discount').fill('100');
  await label('Fit reference').selectOption({ index: 1 });
  assert.match(await label('Fit reference').inputValue(), /^customer:/);
  await button('Add another garment').click();
  await label('Garment name 2').fill('Fictional shirt');
  await button('Continue to delivery').click();
  await page.getByRole('alert').getByText('Choose a garment type.').waitFor();
  await label('Garment type').nth(1).selectOption({ label: 'Shirt' });
  await label('Workflow').nth(1).selectOption({ label: 'Express shirt' });
  await label('Unit price').nth(1).fill('500');
  await button('Continue to delivery').click();

  await heading('Set delivery').waitFor();
  assert.equal(await label('Delivery address (optional)').isVisible(), false);
  await label('Delivery method').selectOption('courier');
  await label('Delivery address (optional)').fill('Fictional studio address');
  await label('Promised date (optional)').fill('2026-12-04');
  await button('Review order').click();
  await heading('Review order').waitFor();
  await text('Fictional studio address').waitFor();
  await text('Hem to 38 inches').waitFor();
  await page.locator('aside dl > div').filter({ has: text('Total') }).getByText('₹1,652.00', { exact: true }).waitFor();
  assert.equal(await label('Amount paid').isVisible(), false);
  await label('Record a payment').check();
  await label('Amount paid').fill('2000');
  await button('Create order').click();
  await text('The payment cannot exceed the order total.').waitFor();
  await label('Amount paid').fill('600');
  await label('Payment mode').selectOption({ label: 'UPI' });
  await text('₹1,052.00').waitFor();
  await button('Change garments').click();
  assert.equal(await label('Customization').first().inputValue(), 'Hem to 38 inches');
  assert.match(await label('Workflow').nth(1).inputValue(), /0021$/);
  assert.match(await label('Fit reference').first().inputValue(), /^customer:/);
  await button('Return to review').click();
  assert.equal(await label('Amount paid').inputValue(), '600');
  await button('Create order').click();
  await text('Fictional server validation error').waitFor();
  await button('Change customer').click();
  await label('Reference ID (optional)').fill('FIXTURE-101');
  await button('Return to review').click();
  await button('Create order').click();
  await receipt.waitFor();
  const manual = new FormData();
  for (const [key, value] of JSON.parse(await receipt.textContent())) manual.append(key, value);
  assert.equal(manual.get('referenceOrderId'), 'FIXTURE-101');
  assert.equal(manual.get('deliveryType'), 'courier');
  assert.equal(manual.get('deliveryAddress'), 'Fictional studio address');
  assert.equal(manual.get('initialPaymentAmount'), '600');
  assert.equal(manual.get('orderGstRate'), '18');
  const [pants, shirt] = manual.getAll('itemRowId');
  assert.equal(manual.get('itemDescription_' + pants), 'Hem to 38 inches');
  assert.match(manual.get('fitReference_' + pants), /^customer:/);
  assert.match(manual.get('workflowId_' + shirt), /0021$/);
  console.log('PASS desktop manual order, dependent choices, GST, deposit, backtracking and validation recovery');

  await page.setViewportSize({ width: 390, height: 844 });
  await open('/manual', 'Choose a customer');
  await button('Add customer').click();
  const dialog = page.getByRole('dialog', { name: 'Add customer' });
  await dialog.getByLabel('Name', { exact: true }).fill('Fictional walk-in');
  await dialog.getByRole('button', { name: 'Create customer', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await label('Customer').inputValue(), 'Fictional walk-in');
  await button('Continue to items').click();
  await label('Garment name').fill('Simple shirt');
  await label('Garment type').selectOption({ label: 'Shirt' });
  await button('Continue to delivery').click();
  await button('Review order').click();
  await heading('Review order').waitFor();
  await noOverflow();
  await button('Create order').click();
  await receipt.waitFor();
  const walkIn = Object.fromEntries(JSON.parse(await receipt.textContent()));
  assert.match(walkIn.customerId, /0099$/);
  assert.equal(walkIn.deliveryType, 'store_pickup');
  assert.equal(walkIn.initialPaymentAmount, undefined);
  console.log('PASS mobile walk-in with inline customer and payment fields skipped');

  await open('/manager?scenario=needs-workflow', 'Review order');
  await text('1 section needs attention').waitFor();
  await text('Fictional test note').waitFor();
  assert.equal(await start.isDisabled(), true);
  const pant = page.getByRole('group', { name: 'Fictional test pants × 1', exact: true });
  assert.equal(await pant.getByLabel('Workflow', { exact: true }).isVisible(), true);
  const preview = pant.getByRole('img', { name: 'Fictional garment preview' });
  await preview.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => [...document.images].some(image => image.alt === 'Fictional garment preview' && image.naturalWidth === 96));
  assert.equal(await preview.getAttribute('referrerpolicy'), 'no-referrer');
  assert.equal(await page.getByRole('group', { name: 'Fictional test shirt × 1', exact: true }).isVisible(), false);
  await noOverflow();
  await button('Save draft').click();
  await text('Draft saved. No workflow has started.').waitFor();
  const pantWorkflow = pant.getByLabel('Workflow', { exact: true });
  const pantSize = pant.getByLabel('Standard size (optional)', { exact: true });
  const pantType = pant.getByLabel('Garment type', { exact: true });
  await pantWorkflow.selectOption({ label: 'Pant default workflow' });
  await pantSize.selectOption({ label: '38' });
  await pantType.selectOption({ label: 'Shirt' });
  assert.match(await pantWorkflow.inputValue(), /0017$/);
  assert.equal(await pantSize.inputValue(), '');
  await pantType.selectOption({ label: 'Pant' });
  assert.equal(await pantWorkflow.inputValue(), '');
  await pantWorkflow.selectOption({ label: 'Pant default workflow' });
  await text('Ready to start production').waitFor();
  await start.click();
  await text('Production started. Delivery not assigned.').waitFor();
  assert.equal(await start.isDisabled(), true);
  console.log('PASS Shopify review starts at the unresolved garment, saves a draft and starts without delivery');

  await open('/manager?scenario=unlinked', 'Review order');
  assert.equal(await start.isDisabled(), true);
  await button('Choose a customer').click();
  await label('Search customer').fill('different');
  await button('Search customer choices').click();
  await label('Customer').selectOption({ label: 'Fictional different 0' });
  await page.getByText(/The selected OS PLUS customer has a different name/).waitFor();
  await button('More results').click();
  await button('Previous results').waitFor();
  assert.match(await label('Customer').inputValue(), /0020$/);
  await label('Search customer').fill('fail');
  await button('Search customer choices').click();
  await text('Fictional search unavailable. Retry.').waitFor();
  assert.match(await label('Customer').inputValue(), /0020$/);
  console.log('PASS Shopify buyer resolution preserves the selection across later pages and search errors');

  await page.setViewportSize({ width: 1440, height: 940 });
  await open('/manager?scenario=lost-start', 'Review order');
  await text('Ready to start production').waitFor();
  assert.equal(await start.isEnabled(), true);
  await start.click();
  await page.getByRole('alert').getByText(/Could not confirm the result/).waitFor();
  await start.click();
  await text('Recovered the original fictional production result.').waitFor();
  await open('/manager?scenario=stale', 'Review order');
  await start.click();
  await page.getByRole('alert').getByText(/Shopify changed since this draft/).waitFor();
  await open('/manager?scenario=held', 'Review order');
  await text('Production needs review').waitFor();
  assert.equal(await start.isDisabled(), true);
  await noOverflow();
  assert.deepEqual(errors, []);
  console.log('PASS ready Shopify one-click, exact retry recovery, stale source rejection and owner review hold');
} finally {
  await browser.close();
}
