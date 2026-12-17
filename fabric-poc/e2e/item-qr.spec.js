import { sessionObservation } from './fixtures/session-observation.js';
import { test, expect } from '@playwright/test';
import { productionFixture } from '../tests/fixtures/production-live.js';
const itemId = '9007199254740993';
const entry = `/fabric.html?live=1&qrItem=${itemId}`;
async function qrWorkspace(
  page,
  { authenticated = true, disabled = false, reject = false, denied = false } = {},
) {
  const snapshot = productionFixture();
  const actor = '00000000-0000-4000-8000-000000000003';
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const session = {
    access_token: `${encode({ alg: 'HS256' })}.${encode({ sub: actor, role: 'authenticated', aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600 })}.synthetic`,
    refresh_token: 'synthetic-refresh',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: {
      id: actor,
      email: 'operator@example.invalid',
      aud: 'authenticated',
      role: 'authenticated',
    },
  };
  if (authenticated)
    await page.addInitScript((session) => {
      if (!sessionStorage.getItem('fixture-auth-seeded')) {
        localStorage.setItem('sb-example-auth-token', JSON.stringify(session));
        sessionStorage.setItem('fixture-auth-seeded', '1');
      }
    }, session);
  let signedOut = false;
  const calls = [];
  const receipts = new Map();
  snapshot.item_part.push({ id: '23', item_id: itemId, part_list_id: '24' });
  snapshot.part_list.push({ id: '24', part: 'Sleeve' });
  await page.context().route('https://example.invalid/**', async (route) => {
    if (await sessionObservation(route)) return;
    let name = new URL(route.request().url()).pathname.split('/').at(-1);
    let args = route.request().postDataJSON();
    const requestId = name === 'erp_production_command' ? args.p_request : null;
    if (name === 'erp_production_request_status')
      return route.fulfill({
        json: receipts.has(args.p_request)
          ? { status: 'committed', response: receipts.get(args.p_request) }
          : { status: 'unknown' },
      });
    if (name === 'erp_production_command') {
      expect(args.p_request).toMatch(/^[0-9a-f-]{36}$/);
      name = {
        board: 'erp_save_production_board',
        task: 'erp_edit_production_task',
        move: 'erp_move_production',
      }[args.p_command];
      args = args.p_args;
    }
    calls.push({ name, args });
    let body = {};
    if (name === 'settings') body = { external: {} };
    else if (name === 'token') {
      body = session;
    } else if (name === 'erp_account_security') body = { enabled: !disabled, ready: !disabled };
    else if (name === 'erp_access_snapshot')
      body = {
        enabled: !disabled,
        reason: disabled ? 'Employee is inactive' : undefined,
        actor,
        administrator: false,
        permissions: {
          productionJobs: { view: !denied, edit: !denied },
          productionItems: { view: !denied },
        },
      };
    else if (name === 'erp_item_qr_workspace') {
      expect(args.p_item).toBe(itemId);
      if (denied)
        return route.fulfill({
          status: 403,
          json: { code: '42501', message: 'Item access required' },
        });
      body = snapshot;
    } else if (name === 'erp_move_production') {
      if (reject || signedOut)
        return route.fulfill({
          status: 403,
          json: {
            code: '42501',
            message: signedOut
              ? 'Active ERP session required'
              : 'Current visit changed. Reload before handing over.',
          },
        });
      body = snapshot;
    }
    if (requestId) receipts.set(requestId, structuredClone(body));
    return route.fulfill({ json: body });
  });
  return {
    calls,
    snapshot,
    revoke: () => {
      signedOut = true;
    },
  };
}

for (const width of [320, 360, 390, 768, 1440])
  test(`shared QR screens fit ${width}px and preserve review quantities`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { calls } = await qrWorkspace(page);
    await page.goto(entry);
    const fit = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    await fit();
    await expect(page.getByRole('dialog', { name: 'View Item', exact: true })).toBeVisible();
    const viewer = page.getByRole('dialog', { name: 'View Item', exact: true });
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole('link', { name: /qrItem=/ })).toHaveAttribute(
      'href',
      /qrItem=9007199254740993$/,
    );
    await expect
      .poll(() => viewer.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
      .toBe(true);
    if ([390, 1440].includes(width))
      await page.screenshot({
        path: `../review-artifacts/item-qr/viewer-${width}.png`,
        fullPage: true,
      });
    await viewer.getByRole('button', { name: 'Back to Item', exact: true }).click();
    await page.getByRole('button', { name: 'Update Tasks', exact: true }).click();
    await expect(
      page.getByRole('button', { name: /Sleeve.*Production not started/ }),
    ).toBeDisabled();
    if ([390, 1440].includes(width))
      await page.screenshot({
        path: `../review-artifacts/item-qr/parts-${width}.png`,
        fullPage: true,
      });
    await page.getByRole('button', { name: /Body.*Cutting/ }).click();
    await page
      .getByLabel('Handed over by', { exact: true })
      .selectOption({ label: 'Asha Das (EMP-71)' });
    await page.getByLabel('Next stage').selectOption('Printing');
    const inputs = page.locator('.size-entry-grid input');
    await inputs.nth(0).fill('0');
    await inputs.nth(1).fill('19');
    await fit();
    if ([390, 1440].includes(width))
      await page.screenshot({
        path: `../review-artifacts/item-qr/handover-${width}.png`,
        fullPage: true,
      });
    await page.getByRole('button', { name: 'Hand over to Printing', exact: true }).click();
    const review = page.getByRole('dialog', { name: 'Review handover', exact: true });
    await expect(review).toContainText('19 pieces');
    await expect
      .poll(() => review.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
      .toBe(true);
    expect(calls.filter((call) => call.name === 'erp_move_production')).toHaveLength(0);
    await review.getByRole('button', { name: 'Back to edit' }).click();
    await expect(inputs.nth(1)).toHaveValue('19');
    await page.getByRole('button', { name: 'Hand over to Printing', exact: true }).click();
    await review.getByRole('button', { name: 'Confirm handover', exact: true }).dblclick();
    await expect(page.getByRole('heading', { name: 'Handed over', exact: true })).toBeVisible();
    expect(calls.filter((call) => call.name === 'erp_move_production')).toHaveLength(1);
    expect(
      calls.find((call) => call.name === 'erp_move_production').args.p_payload.verified_by,
    ).toBe('71');
    expect(
      calls.some(
        (call) => call.name === 'erp_production_workspace' || call.name === 'erp_production_page',
      ),
    ).toBe(false);
    await page.getByRole('button', { name: 'Back to Item Parts', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Choose an Item Part' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Choose an Item Part' })).toBeVisible();
  });
test('unauthenticated entry preserves Item URL through login', async ({ page }) => {
  await qrWorkspace(page, { authenticated: false });
  await page.goto(entry + '#productionUpdateTaskStatus');
  await expect(page).toHaveURL(/access.html\?returnTo=/);
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe(
    entry + '#productionUpdateTaskStatus',
  );
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill('operator@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('fixture-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('qrItem=' + itemId));
  await expect(page.getByRole('heading', { name: 'Choose an Item Part' })).toBeVisible();
});
test('ERP session opens the existing Item viewer directly and restores on reload', async ({
  page,
}) => {
  const { calls } = await qrWorkspace(page);
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await expect(page.getByRole('heading', { name: 'Task Board', exact: true })).toBeVisible();
  await page.goto(entry);
  await expect(page.getByRole('dialog', { name: 'View Item', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'View Item', exact: true })).toBeVisible();
  expect(calls.some((call) => call.name === 'token' || call.name === 'erp_bind_qr_session')).toBe(
    false,
  );
});
test('logout in another ERP tab removes Item access through the shared Auth lifecycle', async ({
  page,
}) => {
  await qrWorkspace(page);
  await page.goto(entry);
  await expect(page.getByRole('dialog', { name: 'View Item', exact: true })).toBeVisible();
  const other = await page.context().newPage();
  await other.goto('/access.html');
  await other.getByLabel('Personal account', { exact: true }).click();
  await other.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/access.html\?returnTo=/);
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'View Item', exact: true })).toHaveCount(0);
});
test('inactive employee receives the same ERP activation gate before Item data loads', async ({
  page,
}) => {
  const { calls } = await qrWorkspace(page, { disabled: true });
  await page.goto(entry);
  await expect(page.getByRole('heading', { name: 'Account awaiting activation' })).toBeVisible();
  expect(calls.some((call) => call.name === 'erp_item_qr_workspace')).toBe(false);
});
test('insufficient Item permissions do not reveal a Viewer or task form', async ({ page }) => {
  await qrWorkspace(page, { denied: true });
  await page.goto(entry);
  await expect(page.getByRole('alert')).toContainText('Item access required');
  await expect(page.getByRole('button', { name: 'View Item' })).toHaveCount(0);
});

test('revoked session submission fails through the shared form and retains its quantities', async ({
  page,
}) => {
  const { revoke } = await qrWorkspace(page);
  await page.goto(entry + '#productionUpdateTaskStatus');
  await page.getByRole('button', { name: /Body.*Cutting/ }).click();
  await page
    .getByLabel('Handed over by', { exact: true })
    .selectOption({ label: 'Asha Das (EMP-71)' });
  const inputs = page.locator('.size-entry-grid input');
  await inputs.nth(0).fill('8');
  await inputs.nth(1).fill('0');
  await page.getByRole('button', { name: 'Hand over to Printing', exact: true }).click();
  revoke();
  await page.getByRole('button', { name: 'Confirm handover', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Active ERP session required');
  await expect(inputs.nth(0)).toHaveValue('8');
});
test('invalid Item URL is rejected before loading business records', async ({ page }) => {
  const { calls } = await qrWorkspace(page);
  await page.goto('/fabric.html?qrItem=invalid');
  await expect(page.getByRole('alert')).toContainText('Invalid Item URL');
  expect(
    calls.some(
      (call) =>
        call.name === 'erp_production_workspace' ||
        call.name === 'erp_production_page' ||
        call.name === 'erp_item_qr_workspace',
    ),
  ).toBe(false);
});

test('background Job refresh invalidates an open handover review without writing', async ({
  page,
}) => {
  const { calls, snapshot } = await qrWorkspace(page);
  await page.goto(entry + '#productionUpdateTaskStatus');
  await page.getByRole('button', { name: /Body.*Cutting/ }).click();
  await page
    .getByLabel('Handed over by', { exact: true })
    .selectOption({ label: 'Asha Das (EMP-71)' });
  const inputs = page.locator('.size-entry-grid input');
  await inputs.nth(0).fill('8');
  await inputs.nth(1).fill('0');
  await page.getByRole('button', { name: 'Hand over to Printing', exact: true }).click();
  const loads = calls.filter((call) => call.name === 'erp_item_qr_workspace').length;
  snapshot.production_records[0].jobs[0].id = '42';
  snapshot.production_records[0].current_path = ['42'];
  snapshot.item[0].product_description = 'Refreshed context';
  snapshot.production_records[0].revision = 'new-job';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect
    .poll(() => calls.filter((call) => call.name === 'erp_item_qr_workspace').length)
    .toBeGreaterThan(loads);
  await expect(page.locator('.operator-context')).toContainText('Refreshed context');
  await page.getByRole('button', { name: 'Confirm handover', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Production changed while reviewing');
  expect(calls.filter((call) => call.name === 'erp_move_production')).toHaveLength(0);
  await expect(inputs.nth(0)).toHaveValue('8');
});
