import { sessionObservation } from './fixtures/session-observation.js';
import { test, expect } from '@playwright/test';
import { productionContract } from '../src/production-task-board/live-contract.js';
import { productionFixture } from '../tests/fixtures/production-live.js';

async function liveWorkspace(
  page,
  {
    rejectMovement = false,
    rejectSetup = false,
    itemPermissions = { view: true, edit: true, create: true },
    authenticated = true,
    rejectBoard = false,
    rejectTask = false,
    productionPermissions = { view: true, edit: true, create: true },
    actor = '00000000-0000-4000-8000-000000000003',
    overviewPreferences = new Map(),
    extraPermissions = {},
  } = {},
) {
  const snapshot = productionFixture(),
    calls = [];
  let studioPreferences = {};
  const encode = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
  const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: actor, role: 'authenticated', aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600 })}.synthetic`;
  const session = {
    access_token: token,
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
    await page.addInitScript(
      (session) => localStorage.setItem('sb-example-auth-token', JSON.stringify(session)),
      session,
    );
  const receipts = new Map();
  const requests = [];
  await page.route('https://example.invalid/**', async (route) => {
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
      requests.push(structuredClone(args));
      expect(args.p_request).toMatch(/^[0-9a-f-]{36}$/);
      name = {
        board: 'erp_save_production_board',
        task: 'erp_edit_production_task',
        move: 'erp_move_production',
      }[args.p_command];
      args = args.p_args;
    }
    calls.push({ name, args });
    let body;
    if (name === 'settings') body = { external: {} };
    else if (name === 'token') body = session;
    else if (name === 'erp_account_security') body = { enabled: true, ready: true };
    else if (name === 'erp_access_snapshot')
      body = {
        actor,
        enabled: true,
        administrator: false,
        permissions: {
          ...Object.fromEntries(
            [
              'productionJobs',
              'productionItems',
              'productionDesigns',
              'productionStages',
              'productionFlags',
              'productionGenders',
              'productionStatuses',
            ].map((k) => [
              k,
              k === 'productionItems'
                ? itemPermissions
                : k === 'productionJobs'
                  ? productionPermissions
                  : { view: true, edit: true, create: true },
            ]),
          ),
          ...extraPermissions,
        },
      };
    else if (name === 'erp_production_setup_page') {
      const table = Object.keys(productionContract[args.p_screen])[0];
      const matches = snapshot[table].filter(
        (row) =>
          !args.p_search || JSON.stringify(row).toLowerCase().includes(args.p_search.toLowerCase()),
      );
      const offset = args.p_offset || 0;
      body = {
        ...snapshot,
        [table]: matches.slice(offset, offset + 50),
        _setup_page: {
          screen: args.p_screen,
          total: matches.length,
          offset,
          hasNext: offset + 50 < matches.length,
        },
      };
    } else if (
      [
        'erp_production_workspace',
        'erp_production_page',
        'erp_production_setup_page',
        'erp_production_item_choices',
        'erp_item_qr_workspace',
      ].includes(name)
    )
      body = snapshot;
    else if (name === 'erp_production_part_details') {
      const part = snapshot.item_part.find((part) => part.id === args.p_part);
      body = {
        item_part: [part],
        production_records: snapshot.production_records.filter(
          (record) => record.item_part.id === part.id,
        ),
        details: {
          hierarchy: [
            {
              id: '101',
              name: 'Navy',
              parts: snapshot.item_part.map((part) => ({
                id: part.id,
                name:
                  snapshot.part_list.find((row) => row.id === part.part_list_id)?.part || 'Body',
              })),
            },
          ],
          sizes: [
            { id: '91', name: 'M', planned: 50 },
            { id: '94', name: 'L', planned: 50 },
          ],
          fabrics: [
            {
              id: 'fabric-1',
              name: 'Main fabric',
              fabric: 'Piqué',
              consumption: 0.3,
              labDipId: 'dip-1',
              edition: 2,
              version: 1,
              status: 'Approved',
            },
            {
              id: 'fabric-2',
              name: 'Trim',
              fabric: 'Rib',
              consumption: 0.1,
              labDipId: null,
              edition: null,
              version: null,
              status: 'Lab dip not selected',
            },
          ],
          visits: [
            {
              id: 'current',
              jobId: '41',
              code: 'CUT/0001',
              stageId: '1',
              stage: 'Cutting',
              sequence: 1,
              tracked: true,
              current: true,
              incoming: [{ item_size_list_id: '91', pieces_stock_in: 50 }],
              outgoing: null,
            },
          ],
        },
      };
    } else if (name === 'erp_save_production_board') {
      if (rejectBoard)
        return route.fulfill({
          status: 409,
          json: { code: '40001', message: 'Production changed. Reload before saving.' },
        });
      snapshot.production_records[0].assignees = args.p_assignees;
      snapshot.production_records[0].flags = args.p_flags;
      snapshot.production_records[0].revision += '-chips';
      body = snapshot;
    } else if (name === 'erp_grid_preferences' && args.p_grid === 'workspace-navigation') body = {};
    else if (name === 'erp_grid_preferences' && args.p_grid === 'overview-production-statuses') {
      expect(args.p_owner).toBe(actor);
      body = { ...overviewPreferences.get(actor), ...args.p_patch };
      if (args.p_patch) overviewPreferences.set(actor, body);
    } else if (name === 'erp_grid_preferences' && args.p_grid === 'overview-productionItems') {
      expect(args.p_owner).toBe(actor);
      body = {};
    } else if (name === 'erp_grid_preferences') {
      expect(args).toMatchObject({ p_grid: 'production-studio', p_owner: actor });
      if (args.p_patch) studioPreferences = { ...studioPreferences, ...args.p_patch };
      body = studioPreferences;
    } else if (name === 'erp_edit_production_task') {
      if (rejectTask)
        return route.fulfill({
          status: 409,
          json: { code: '40001', message: 'Production changed. Reload and review again.' },
        });
      snapshot.production_records[0].assignees = args.p_assignees;
      snapshot.production_records[0].flags = args.p_flags;
      snapshot.production_records[0].statuses[0].item_status_list_id = args.p_status;
      snapshot.production_records[0].revision += '-saved';
      snapshot.job[0].due_date = args.p_due;
      snapshot.production_checklist = [
        { id: '141', item_id: snapshot.item[0].id, ...args.p_checklist },
      ];
      body = snapshot;
    } else if (name === 'erp_move_production') {
      if (rejectMovement)
        return route.fulfill({
          status: 409,
          json: { code: '40001', message: 'Current visit changed. Reload before handing over.' },
        });
      const payload = args.p_payload;
      if (payload.confirm_structure_lock) snapshot.item[0].is_locked = true;
      if (payload.action === 'start') {
        const production = { id: '31', item_part_id: payload.item_part_id };
        const job = {
          id: '42',
          production_id: '31',
          stage_id: payload.to_stage_id,
          latest: true,
          job_code: 'RFP/0001',
        };
        snapshot.production.push(production);
        snapshot.job.push(job);
        snapshot.production_records.push({
          production,
          item: snapshot.item[0],
          item_part: snapshot.item_part.find((part) => part.id === payload.item_part_id),
          jobs: [job],
          statuses: [],
          assignees: [],
          flags: [],
          movements: [],
          current_path: [job.id],
          revision: 'created',
        });
        return route.fulfill({
          json: snapshot,
        });
      }
      snapshot.job[0].stage_id = payload.to_stage_id;
      snapshot.stage_pieces.forEach((p) => {
        const v = snapshot.variant_item_per_job.find((v) => v.id === p.variant_item_per_job_id);
        p.pieces_stock_in = payload.pieces.find(
          (q) =>
            q.variant_item_id === v.variant_item_id && q.item_size_list_id === p.item_size_list_id,
        ).pieces_stock_out;
      });
      snapshot.production_records[0].movements = [
        { id: '151', action: 'advance', created_at: '2026-11-06T00:00:00Z' },
      ];
      body = snapshot;
    } else if (name === 'erp_save_production_setup') {
      if (rejectSetup)
        return route.fulfill({
          status: 409,
          json: { code: '40001', message: 'Setup changed. Reload before saving.' },
        });
      // Synthetic persistence only; database CI exercises the actual transactional RPC.
      const mapped = new Map(
        args.p_changes.filter((c) => !c.before).map((c, i) => [c.id, String(800000 + i)]),
      );
      for (const change of args.p_changes) {
        const rows = (snapshot[change.table] ||= []);
        const id = mapped.get(change.id) || change.id;
        const index = rows.findIndex((r) => r.id === id);
        if (!change.values) {
          if (index >= 0) rows.splice(index, 1);
          continue;
        }
        const values = Object.fromEntries(
          Object.entries(change.values).map(([key, value]) => [key, mapped.get(value) || value]),
        );
        if (index >= 0) Object.assign(rows[index], values);
        else rows.push({ id, ...values });
      }
      body = snapshot;
    } else if (['erp_file_registry', 'erp_file_routes', 'erp_file_list'].includes(name)) body = [];
    else throw Error(`Unexpected live request: ${name}`);
    if (requestId) receipts.set(requestId, structuredClone(body));
    await route.fulfill({ json: body });
  });
  return { snapshot, calls, requests };
}
test.beforeEach(async ({ baseURL }) => {
  test.skip(
    !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname),
    'Synthetic transport is local-only',
  );
});
test('live Task Board loads without Fabric permission and saves shared status across all views', async ({
  page,
}) => {
  const { calls } = await liveWorkspace(page);
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await expect(page.getByRole('heading', { name: 'Task Board', exact: true })).toBeVisible();
  await expect(page.getByText('This section is not connected yet')).toHaveCount(0);
  for (const mode of ['List', 'Table', 'Kanban'])
    await page.getByRole('tab', { name: mode, exact: true }).click();
  await page.getByText('Cotton polo · Body', { exact: true }).first().click();
  await page.getByLabel('Detail job status', { exact: true }).selectOption('Complete');
  expect(calls.filter((call) => call.name === 'erp_edit_production_task')).toHaveLength(0);
  await page
    .getByRole('button', { name: 'Review Job and checklist changes', exact: true })
    .first()
    .click();
  expect(calls.filter((call) => call.name === 'erp_edit_production_task')).toHaveLength(0);
  await page.getByRole('button', { name: 'Confirm save', exact: true }).click();

  await expect
    .poll(() => calls.filter((c) => c.name === 'erp_edit_production_task').length)
    .toBe(1);
  await expect
    .poll(() =>
      calls.some(
        ({ name, args }) =>
          name === 'erp_grid_preferences' && args.p_patch?.config?.mode === 'kanban',
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Kanban', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText('Complete', { exact: true }).first()).toBeVisible();
  expect(calls.some((c) => c.name === 'erp_fabric_snapshot')).toBe(false);
  expect(
    await page.evaluate(() => localStorage.getItem('garments-fabric-workspace-v1')),
  ).toBeNull();
});
test('live Update Tasks sends every variant once, including zero, and permits stage skipping', async ({
  page,
}) => {
  const { calls } = await liveWorkspace(page);
  await page.goto('/fabric.html?live=1#productionUpdateTaskStatus');
  await expect(page.getByLabel('Next stage')).toBeVisible();
  await page.getByLabel('Next stage').selectOption('Stitching');
  const inputs = page.locator('.size-entry-grid input');
  await expect(inputs).toHaveCount(2);
  await inputs.nth(0).fill('0');
  await page
    .getByLabel('Handed over by', { exact: true })
    .selectOption({ label: 'Asha Das (EMP-72)' });
  await expect(
    page.getByRole('button', { name: 'Hand over to Stitching', exact: true }),
  ).toBeDisabled();
  await inputs.nth(1).fill('19');
  await page.getByRole('button', { name: 'Hand over to Stitching', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm handover', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Handed over', exact: true })).toBeVisible();
  const moves = calls.filter((c) => c.name === 'erp_move_production');
  expect(moves).toHaveLength(1);
  expect(moves[0].args.p_payload).toMatchObject({
    to_stage_id: '3',
    expected_transition_id: '0',
    verified_by: '72',
    pieces: [
      { variant_item_id: '111', item_size_list_id: '91', pieces_stock_out: 0 },
      { variant_item_id: '111', item_size_list_id: '94', pieces_stock_out: 19 },
    ],
  });
  await page.reload();
  await expect(page.locator('.operator-context')).toContainText('Stitching');
  await expect(page.locator('.size-entry-grid small').first()).toHaveText('In: 0');
});
test('failed live handover keeps entered numbers and reports the server error', async ({
  page,
}) => {
  await liveWorkspace(page, { rejectMovement: true });
  await page.goto('/fabric.html?live=1#productionUpdateTaskStatus');
  const inputs = page.locator('.size-entry-grid input');
  await inputs.nth(0).fill('7');
  await inputs.nth(1).fill('9');
  await page
    .getByLabel('Handed over by', { exact: true })
    .selectOption({ label: 'Asha Das (EMP-71)' });
  await page.getByRole('button', { name: 'Hand over to Printing', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm handover', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Current visit changed');
  await expect(page.getByRole('heading', { name: 'Handed over', exact: true })).toHaveCount(0);
  await expect(inputs.nth(0)).toHaveValue('7');
  await expect(
    page.getByRole('button', { name: 'Hand over to Printing', exact: true }),
  ).toBeEnabled();
});
test('live Items edits owned variants and persists batch number through the setup command', async ({
  page,
}) => {
  const { calls } = await liveWorkspace(page);
  await page.goto('/fabric.html?live=1#productionItems');
  await page
    .getByRole('table', { name: 'Items', exact: true })
    .getByRole('row')
    .nth(1)
    .getByRole('button')
    .first()
    .click();
  await expect(page.getByRole('heading', { name: /^Edit Item ·/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload item image' })).toBeVisible();
  await expect(
    page.getByLabel('Variant name · belongs to this Item', { exact: true }).first(),
  ).toHaveValue('Navy');
  await page.getByLabel('Batch number', { exact: true }).fill('000987');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm save' }).click();
  await expect
    .poll(() => calls.filter((c) => c.name === 'erp_save_production_setup').length)
    .toBe(1);
  const changes = calls.find((c) => c.name === 'erp_save_production_setup').args.p_changes;
  expect(changes.some((c) => c.table === 'variant')).toBe(false);
  expect(changes.find((c) => c.table === 'item').values.batch_number).toBe('000987');
});

test('a late bounded Item list cannot replace the complete editor save baseline', async ({
  page,
}) => {
  const { calls, snapshot } = await liveWorkspace(page);
  snapshot.production_checklist = [
    {
      id: '941',
      item_id: snapshot.item[0].id,
      fpt_gpt_status_id: null,
      photoshoot_sample_status_id: null,
      shipment_sample_status_id: null,
      techpack_aqcuired_status_id: null,
      ordersheet_acquired_status_id: null,
    },
  ];
  let releasePage;
  const delayed = new Promise((resolve) => {
    releasePage = resolve;
  });
  let latePage = false;
  await page.route('**/rest/v1/rpc/erp_production_setup_page', async (route) => {
    if (route.request().postDataJSON().p_search) {
      latePage = true;
      await delayed;
    }
    await route.fulfill({
      json: {
        ...snapshot,
        variant: [],
        variant_item: [],
        item_size_list: [],
        item_cut_ratio: [],
        production_checklist: [],
        item_part_fabric: [],
        _setup_page: { screen: 'productionItems', total: 1, offset: 0, hasNext: false },
      },
    });
  });
  await page.goto('/fabric.html?live=1#productionItems');
  await page.getByRole('searchbox', { name: 'Search Items', exact: true }).fill('Navy');
  await page
    .getByRole('table', { name: 'Items', exact: true })
    .getByRole('row')
    .nth(1)
    .getByRole('button')
    .first()
    .click();
  await expect(page.getByRole('heading', { name: /^Edit Item ·/ })).toBeVisible();
  await expect.poll(() => latePage).toBe(true);
  releasePage();
  await expect(page.getByRole('status').filter({ hasText: 'Loading records' })).toHaveCount(0);
  await page.getByLabel('Batch number', { exact: true }).fill('SAFE-BASELINE');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm save' }).click();
  await expect
    .poll(() => calls.filter((call) => call.name === 'erp_save_production_setup').length)
    .toBe(1);
  const changes = calls.find((call) => call.name === 'erp_save_production_setup').args.p_changes;
  expect(changes.every((change) => change.before !== null || !/^\d+$/.test(change.id))).toBe(true);
  expect(changes.filter((change) => change.table !== 'item')).toEqual([]);
});

test('opening a linked Contact fetches its data without eagerly loading Production', async ({
  page,
}) => {
  const { calls } = await liveWorkspace(page, {
    extraPermissions: {
      materialContacts: { view: true },
      contactCategories: { view: true },
    },
  });
  let contactReads = 0;
  await page.route('**/rest/v1/rpc/erp_grid_preferences', (route) => route.fulfill({ json: {} }));
  await page.route('**/rest/v1/rpc/erp_contact_purpose_workspace', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/rest/v1/rpc/erp_contact_purpose_contacts', (route) =>
    route.fulfill({
      json: {
        rows: [],
        role_records: 0,
        relationships: 0,
        contacts: 0,
        total: 0,
      },
    }),
  );
  await page.route('**/rest/v1/rpc/erp_contacts_workspace', (route) => {
    contactReads++;
    return route.fulfill({
      json: { contacts: [{ id: '123', company_name: 'On demand Contact' }] },
    });
  });
  await page.goto('/fabric.html?live=1#contactCategories');
  await expect(page.getByRole('heading', { name: 'Contact Purpose', exact: true })).toBeVisible();
  expect(contactReads).toBe(0);
  await page.evaluate(() => {
    history.pushState(
      null,
      '',
      '/fabric.html?live=1&contactPurpose=1&contactRecord=123#contactCategories',
    );
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('dialog', { name: 'On demand Contact', exact: true })).toBeVisible();
  expect(contactReads).toBe(1);
  expect(calls.filter((call) => call.name.startsWith('erp_production_'))).toEqual([]);
});

test('live floor QR enters directly and shares the authenticated Update Tasks form', async ({
  page,
  context,
}, testInfo) => {
  const { calls } = await liveWorkspace(page);
  const updateUrl = '/fabric.html?live=1#productionUpdateTaskStatus';
  const floorUrl = '/fabric.html?live=1&floor=1&task=31#productionUpdateTaskStatus';
  await page.goto(updateUrl);
  const picker = page.getByRole('combobox', { name: 'Design / task', exact: true });
  await expect(picker).toBeVisible();
  const documents = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'document' && request.frame() === page.mainFrame())
      documents.push(request.url());
  });
  const shell = await page.locator('.fabric-shell').elementHandle();
  const sidebar = await page.locator('#workspace-sidebar').elementHandle();
  const link = page.getByRole('link', { name: /Open standalone floor form/ });
  await expect(link).toHaveAttribute('href', floorUrl);
  await link.click();
  await expect(page).toHaveURL(new RegExp('floor=1&task=31'));
  await expect(picker).toHaveCount(0);
  await expect(page.locator('.operator-context')).toContainText('Cotton polo');
  await page.goBack();
  await expect(picker).toBeVisible();
  await page.goForward();
  await expect(picker).toHaveCount(0);
  await expect(page.locator('.size-entry-grid input')).toHaveCount(2);
  expect(documents).toEqual([]);
  expect(await shell.evaluate((node) => node === document.querySelector('.fabric-shell'))).toBe(
    true,
  );
  expect(
    await sidebar.evaluate((node) => node === document.querySelector('#workspace-sidebar')),
  ).toBe(true);

  const direct = await context.newPage();
  try {
    await liveWorkspace(direct);
    await direct.setViewportSize({ width: 390, height: 844 });
    await direct.goto(floorUrl);
    await expect(direct.locator('.operator-context')).toContainText('Cotton polo');
    await expect(direct.getByRole('combobox', { name: 'Design / task', exact: true })).toHaveCount(
      0,
    );
    expect(await direct.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await direct.screenshot({
      path: testInfo.outputPath('floor-qr-mobile.png'),
      animations: 'disabled',
    });
    await direct.reload();
    await expect(direct.locator('.size-entry-grid input')).toHaveCount(2);
    await direct.goto(floorUrl.replace('task=31', 'task=unknown'));
    await expect(direct.getByRole('heading', { name: 'Task unavailable' })).toBeVisible();
  } finally {
    await direct.close();
  }

  const inputs = page.locator('.size-entry-grid input');
  await inputs.nth(0).fill('7');
  await page
    .getByLabel('Handed over by', { exact: true })
    .selectOption({ label: 'Asha Das (EMP-71)' });
  const submit = page.getByRole('button', { name: 'Hand over to Printing', exact: true });
  await expect(submit).toBeDisabled();
  await inputs.nth(1).fill('9');
  await submit.click();
  await page.getByRole('button', { name: 'Confirm handover', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Handed over', exact: true })).toBeVisible();
  expect(calls.filter((call) => call.name === 'erp_move_production')).toHaveLength(1);
});

test('signed-out live floor QR retains the task URL through the sign-in document', async ({
  page,
}) => {
  const { calls } = await liveWorkspace(page, { authenticated: false });
  const path = '/fabric.html?live=1&floor=1&task=31#productionUpdateTaskStatus';
  await page.goto(path);
  const signIn = page.getByRole('heading', { name: 'Sign in', exact: true });
  await expect(signIn).toBeVisible();
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe(path);
  expect(
    calls.some(({ name }) => name === 'erp_production_workspace' || name === 'erp_production_page'),
  ).toBe(false);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill('operator@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('fixture-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(new URL(path, page.url()).href);
  await expect(page.locator('.operator-context')).toContainText('Cotton polo');
  await expect(page.getByRole('combobox', { name: 'Design / task', exact: true })).toHaveCount(0);
});

test('Job statuses restores existing account preferences across browsers and isolates another account', async ({
  browser,
}) => {
  const overviewPreferences = new Map();
  const actor = '00000000-0000-4000-8000-000000000003';
  const first = await browser.newPage();
  const second = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const other = await browser.newPage();
  try {
    const url = '/fabric.html?live=1#productionStatuses';
    await liveWorkspace(first, { actor, overviewPreferences });
    await first.goto(url);
    await first.getByRole('searchbox', { name: 'Search Job statuses' }).fill('complete');
    await expect.poll(() => overviewPreferences.get(actor)?.search).toBe('complete');
    await expect(first.getByRole('table', { name: 'Job statuses' }).getByRole('row')).toHaveCount(
      2,
    );
    await liveWorkspace(second, { actor, overviewPreferences });
    await second.goto(url);
    await expect(second.getByRole('searchbox', { name: 'Search Job statuses' })).toHaveValue(
      'complete',
    );
    await expect(second.getByRole('table', { name: 'Job statuses' }).getByRole('row')).toHaveCount(
      2,
    );
    await liveWorkspace(other, {
      actor: '00000000-0000-4000-8000-000000000004',
      overviewPreferences,
    });
    await other.goto(url);
    await expect(other.getByRole('searchbox', { name: 'Search Job statuses' })).toHaveValue('');
    await expect(other.getByRole('table', { name: 'Job statuses' }).getByRole('row')).toHaveCount(
      3,
    );
  } finally {
    await Promise.all([first.close(), second.close(), other.close()]);
  }
});

test('Item owns editable variants and nested catalogue parts and fabric consumption', async ({
  page,
}, testInfo) => {
  const { snapshot, calls } = await liveWorkspace(page);
  snapshot.fabric_type = [{ id: '201', name: 'Cotton jersey' }];
  snapshot.sub_part_list = [{ id: '202', part: 'Main fabric' }];
  snapshot.item_part_fabric = [];
  snapshot.item_part_fabric_status = [];
  await page.goto('/fabric.html?live=1#productionItems');
  await page
    .getByRole('table', { name: 'Items', exact: true })
    .getByRole('row')
    .nth(1)
    .getByRole('button')
    .first()
    .click();
  await page
    .getByLabel('Variant name · belongs to this Item', { exact: true })
    .first()
    .fill('Royal Navy');
  await page.getByRole('button', { name: '+ Add Variant', exact: true }).click();
  await page
    .getByLabel('Variant name · belongs to this Item', { exact: true })
    .last()
    .fill('Black');
  const part = page.locator('.production-editor .item-part-card:visible').first();
  await part.getByRole('button', { name: '+ Add Fabric Sub Part', exact: true }).click();
  await part.getByLabel('Sub-part type', { exact: true }).selectOption('202');
  await part.getByLabel('Sub-part name', { exact: true }).fill('Body panels');
  await part.getByLabel('Fabric type', { exact: true }).selectOption('201');
  await part.getByLabel('Consumption per piece · kg', { exact: true }).fill('0.185');
  await expect(
    page.getByText(/Parent Item Part|Make Root Part|Associate shared variant/),
  ).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('item-variant-part-fabric.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const box = await page.locator('dialog.production-editor').boundingBox();
  expect(box.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath('item-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  expect(calls.filter((c) => c.name === 'erp_save_production_setup')).toHaveLength(0);
  await expect(page.getByText('Black · Body · Name: Body panels', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Back to edit', exact: true }).click();
  await expect(page.getByLabel('Consumption per piece · kg', { exact: true })).toHaveValue('0.185');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm save', exact: true }).click();
  await expect
    .poll(() => calls.filter((c) => c.name === 'erp_save_production_setup').length)
    .toBe(1);
  const changes = calls.find((c) => c.name === 'erp_save_production_setup').args.p_changes;
  expect(changes.filter((c) => c.table === 'variant')).toHaveLength(2);
  expect(
    changes.find((c) => c.table === 'variant' && c.values.variant_name === 'Black').values.item_id,
  ).toBe(snapshot.item[0].id);
  expect(changes.filter((c) => c.table === 'item_part')).toHaveLength(0);
  expect(changes.filter((c) => c.table === 'variant_item')).toHaveLength(1);
  expect(changes.find((c) => c.table === 'item_part_fabric').values.consumption_per_piece_kg).toBe(
    0.185,
  );
  expect(changes.some((c) => Object.hasOwn(c.values || {}, 'parent_item_part_id'))).toBe(false);
});

test('unstarted production parts stay visible in every existing Board view', async ({
  page,
}, testInfo) => {
  const { snapshot, calls } = await liveWorkspace(page);
  snapshot.variant.push({
    id: '102',
    item_id: snapshot.item[0].id,
    variant_name: 'Black',
    share_weight: 1,
  });
  snapshot.part_list.push({ id: '224', part: 'Collar' });
  snapshot.item_part.push({ id: '23', item_id: snapshot.item[0].id, part_list_id: '224' });
  snapshot.variant_item.push({ id: '112', item_part_id: '23', variant_id: '102' });
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  for (const mode of ['List', 'Table', 'Kanban']) {
    await page.getByRole('tab', { name: mode, exact: true }).click();
    await expect(page.getByText('Cotton polo · Collar', { exact: false }).first()).toBeVisible();
  }
  await page.getByText('Cotton polo · Collar', { exact: false }).first().click();
  await expect(
    page.getByText('Production has not started for this Item Part.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Current stage', exact: true })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Current stage', exact: true })).toHaveValue(
    'Not started',
  );
  await page.screenshot({
    path: testInfo.outputPath('board-unstarted-detail.png'),
    fullPage: true,
  });
  expect(
    calls.some((c) => ['erp_move_production', 'erp_edit_production_task'].includes(c.name)),
  ).toBe(false);
});

test('legacy Production QR IDs cannot collide with Item Part picker IDs', async ({ page }) => {
  const { snapshot } = await liveWorkspace(page);
  snapshot.part_list.push({ id: '224', part: 'Collar' });
  const part = { id: '31', item_id: snapshot.item[0].id, part_list_id: '224' };
  const production = { id: '32', item_part_id: part.id };
  const job = { ...snapshot.job[0], id: '42', production_id: production.id, job_code: 'CUT/0002' };
  const status = { ...snapshot.job_item_status_list[0], id: '52', job_id: job.id };
  snapshot.item_part.push(part);
  snapshot.production.push(production);
  snapshot.job.push(job);
  snapshot.job_item_status_list.push(status);
  snapshot.variant.push({
    id: '102',
    item_id: part.item_id,
    variant_name: 'Black',
    share_weight: 1,
  });
  snapshot.variant_item.push({ id: '112', item_part_id: part.id, variant_id: '102' });
  snapshot.variant_item_per_job.push({ id: '122', variant_item_id: '112', job_id: job.id });
  snapshot.production_records.push({
    ...snapshot.production_records[0],
    production,
    item_part: part,
    jobs: [job],
    statuses: [status],
    current_path: [job.id],
    revision: 'revision-2',
  });
  await page.goto('/fabric.html?live=1&floor=1&task=31#productionUpdateTaskStatus');
  await expect(page.locator('.operator-context')).toContainText('Body');
  await page.goto('/fabric.html?live=1#productionUpdateTaskStatus');
  await page.getByRole('combobox', { name: 'Design / task', exact: true }).fill('Collar');
  await page.getByRole('option', { name: /Cotton polo · Collar/ }).click();
  await expect(page.locator('.operator-context')).toContainText('Collar');
});

async function openItem(page) {
  await page.goto('/fabric.html?live=1#productionItems');
  await page
    .getByRole('table', { name: 'Items', exact: true })
    .getByRole('row')
    .nth(1)
    .getByRole('button')
    .first()
    .click();
}
function nestedItem(snapshot) {
  snapshot.part_list.push({ id: '223', part: 'Pant' });
  snapshot.variant.push({
    id: '102',
    item_id: snapshot.item[0].id,
    variant_name: 'Ecru',
    share_weight: 1,
  });
  snapshot.item_part.push({ id: '23', item_id: snapshot.item[0].id, part_list_id: '223' });
  for (const [id, variant, part] of [
    ['23', '101', '23'],
    ['24', '102', '21'],
    ['25', '102', '23'],
  ])
    snapshot.variant_item.push({ id: 'link-' + id, item_part_id: part, variant_id: variant });
  snapshot.fabric_type = [{ id: '201', name: 'Cotton jersey' }];
  snapshot.sub_part_list = [
    { id: '202', part: 'Body' },
    { id: '203', part: 'Lining' },
  ];
  snapshot.item_part_fabric_status = [
    { id: '4', type: 'On hold' },
    { id: '5', type: 'Reused' },
  ];
  snapshot.item_part_fabric = snapshot.variant_item.flatMap((link, i) =>
    [0, 1].map((n) => ({
      id: 'req-' + i + '-' + n,
      variant_item_id: link.id,
      sub_part_list_id: n ? '203' : '202',
      sub_part_name: n ? 'Pocket lining' : 'Body panels',
      fabric_type_id: '201',
      lab_dip_id: null,
      consumption_per_piece_kg: 0.125,
      item_part_fabric_status_id: null,
    })),
  );
}

test('approved Item nesting preserves IDs, independent requirements and responsive keyboard access', async ({
  page,
}, testInfo) => {
  const { snapshot, calls } = await liveWorkspace(page);
  nestedItem(snapshot);
  const original = structuredClone(snapshot);
  await openItem(page);
  const editor = page.getByRole('dialog', { name: 'Edit Item', exact: true });
  await expect(editor.locator('.item-part-card')).toHaveCount(4);
  await expect(editor.locator('.item-part-card:visible')).toHaveCount(1);
  await expect(editor.locator('.item-part-card').first().locator('.requirement-row')).toHaveCount(
    2,
  );
  await expect(editor.getByLabel('Shared Part master').first()).toBeDisabled();
  await expect(
    editor.getByRole('button', { name: 'Remove Part', exact: true }).first(),
  ).toBeDisabled();
  await editor.getByLabel('Fabric context · Item Part').selectOption('23');
  const pant = editor.locator('.item-part-card:visible');
  await pant.getByRole('button', { name: '+ Add Fabric Sub Part', exact: true }).click();
  await expect(pant.locator('.requirement-row')).toHaveCount(3);
  await pant.getByRole('button', { name: 'Remove Fabric Sub Part 3', exact: true }).click();
  await expect(pant.locator('.requirement-row')).toHaveCount(2);
  const summary = pant.locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(pant).not.toHaveAttribute('open');
  await page.keyboard.press('Enter');
  await expect(pant).toHaveAttribute('open');
  await expect(pant.getByLabel('Sub-part type').first()).toHaveValue('202');
  await editor.getByLabel('Fabric context · Item Part').selectOption('21');
  await expect(
    editor.locator('.item-part-card:visible').getByLabel('Sub-part type').first(),
  ).toHaveValue('202');
  await editor.getByLabel('Variant name · belongs to this Item').first().fill('Royal Navy');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect
      .poll(() => editor.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      .toBe(true);
    await editor.locator('.creator-main').screenshot({
      path: testInfo.outputPath('approved-integration-' + width + '.png'),
      style:
        '.approved-item-editor{height:auto!important;max-height:none!important;position:absolute!important;overflow:visible!important}.approved-item-editor .sticky-actions{position:static!important}.approved-item-editor .creator-main{background:#fff}',
    });
  }
  await editor.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  expect(calls.filter((c) => c.name === 'erp_save_production_setup')).toHaveLength(0);
  await editor.getByRole('button', { name: 'Back to edit', exact: true }).click();
  await expect(editor.getByLabel('Variant name · belongs to this Item').first()).toHaveValue(
    'Royal Navy',
  );
  await editor.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await editor.getByRole('button', { name: 'Confirm save', exact: true }).click();
  await expect(editor).not.toBeVisible();
  const command = calls.find((c) => c.name === 'erp_save_production_setup').args;
  expect(command.p_action).toBe('edit');
  expect(command.p_root.id).toBe(original.item[0].id);
  expect(
    command.p_changes.every((c) => ['item', 'variant', 'production_checklist'].includes(c.table)),
  ).toBe(true);
  expect(command.p_changes.find((c) => c.table === 'variant')).toMatchObject({
    table: 'variant',
    id: '101',
    before: original.variant[0],
    values: { variant_name: 'Royal Navy' },
  });
  for (const table of [
    'item_part',
    'variant_item',
    'item_size_list',
    'item_cut_ratio',
    'item_part_fabric',
  ])
    expect(snapshot[table]).toEqual(original[table]);
  await page.reload();
  await page
    .getByRole('table', { name: 'Items', exact: true })
    .getByRole('row')
    .nth(1)
    .getByRole('button')
    .first()
    .click();
  await expect(page.getByLabel('Variant name · belongs to this Item').first()).toHaveValue(
    'Royal Navy',
  );
});

test('Item save conflict retains review and draft, cancel never writes', async ({ page }) => {
  const { calls } = await liveWorkspace(page, { rejectSetup: true });
  await openItem(page);
  await page.getByLabel('Variant name · belongs to this Item').first().fill('Changed Navy');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm save', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Setup changed. Reload before saving.');
  await page.getByRole('button', { name: 'Back to edit', exact: true }).click();
  await expect(page.getByLabel('Variant name · belongs to this Item').first()).toHaveValue(
    'Changed Navy',
  );
  await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
  await expect(page.getByLabel('Variant name · belongs to this Item').first()).toHaveValue('Navy');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  expect(calls.filter((c) => c.name === 'erp_save_production_setup')).toHaveLength(1);
});

test('Item creation, empty setup variants, size validation and permitted removal', async ({
  page,
}) => {
  const { snapshot, calls } = await liveWorkspace(page);
  await page.goto('/fabric.html?live=1#productionItems');
  await page.getByRole('button', { name: /^\+ Create item$/i }).click();
  await page.getByLabel('Style code', { exact: true }).fill('NEW-APPROVED');
  await page.getByRole('button', { name: '+ Add Size', exact: true }).click();
  await page.getByLabel('Size 1', { exact: true }).selectOption('92');
  await page.getByLabel('Planned Pieces 1', { exact: true }).fill('25');
  await page.getByRole('button', { name: '+ Add Variant', exact: true }).click();
  await page.getByLabel('Variant name · belongs to this Item').first().fill('Setup');
  await page.getByRole('button', { name: '+ Add Item Part', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Part', exact: true }).click();
  await page.getByRole('button', { name: '+ Add Size', exact: true }).click();
  await page.getByLabel('Size 2', { exact: true }).selectOption('92');
  await page.getByLabel('Planned Pieces 2', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Select each size once.');
  await page.getByRole('button', { name: 'Remove size 2', exact: true }).click();
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm save', exact: true })).toBeVisible();
  expect(calls.filter((c) => c.name === 'erp_save_production_setup')).toHaveLength(0);
  await page.getByRole('button', { name: 'Confirm save', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Create Item', exact: true })).not.toBeVisible();
  const command = calls.find((c) => c.name === 'erp_save_production_setup').args;
  expect(command.p_action).toBe('create');
  expect(
    command.p_changes.some((c) => c.table === 'variant' && c.values.variant_name === 'Setup'),
  ).toBe(true);
  expect(command.p_changes.some((c) => c.table === 'item_part')).toBe(false);
  expect(snapshot.item.some((i) => i.style_code === 'NEW-APPROVED')).toBe(true);
});

test('Item RBAC restricts mutation entry points', async ({ page }) => {
  const { calls } = await liveWorkspace(page, {
    itemPermissions: { view: true, create: false, edit: false },
  });
  await page.goto('/fabric.html?live=1#productionItems');
  await expect(page.getByRole('button', { name: /^\+ Create item$/i })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(calls.filter((c) => c.name === 'erp_save_production_setup')).toHaveLength(0);
});

test('locked Item protects design while retaining authorized planning edits', async ({ page }) => {
  const { snapshot, calls } = await liveWorkspace(page);
  nestedItem(snapshot);
  snapshot.item[0].is_locked = true;
  await openItem(page);
  await expect(page.getByLabel('Style code', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '+ Add Variant', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Planned Pieces 1', { exact: true })).toBeEnabled();
  await expect(page.getByLabel('Size 1', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '+ Add Size', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Remove size 1', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Consumption per piece · kg').first()).toBeEnabled();
  await expect(page.getByLabel('Fabric type').first()).toBeDisabled();
  await expect(page.getByLabel('Component lab dip').first()).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Review Item changes', exact: true }),
  ).toBeEnabled();
  await page.getByLabel('Planned Pieces 1', { exact: true }).fill('60');
  await page.getByLabel('Consumption per piece · kg').first().fill('0.31');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm save', exact: true }).click();
  await expect
    .poll(() => calls.filter((c) => c.name === 'erp_save_production_setup').length)
    .toBe(1);
  const changes = calls.find((c) => c.name === 'erp_save_production_setup').args.p_changes;
  expect(
    changes.every(
      (c) =>
        ['item_cut_ratio', 'item_part_fabric', 'production_checklist'].includes(c.table) ||
        (c.table === 'item' &&
          Object.entries(c.values).every(
            ([key, value]) => key === 'base_price' || value === c.before[key],
          )),
    ),
  ).toBe(true);
});

test('Item image previews are local before review and viewer closes independently', async ({
  page,
}) => {
  const { calls } = await liveWorkspace(page);
  await page.route('https://example.invalid/rest/v1/rpc/erp_file_routes', (route) =>
    route.fulfill({
      json: [{ key: 'itemImage', enabled: true, mime: ['image/png'], group: 'images' }],
    }),
  );
  await openItem(page);
  const picker = page.getByLabel('Upload item image', { exact: true });
  await picker.setInputFiles({
    name: 'preview.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uoAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  const preview = page.getByRole('img', { name: 'Item image preview', exact: true });
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute('src', /^blob:/);
  await page.getByRole('button', { name: 'Expand item image', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: 'Item image viewer', exact: true });
  await expect(viewer).toBeVisible();
  await viewer.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(viewer.getByLabel('Image zoom')).toHaveText('150%');
  await viewer.getByRole('button', { name: 'Reset zoom' }).click();
  await expect(viewer.getByLabel('Image zoom')).toHaveText('100%');
  await page.keyboard.press('Escape');
  await expect(viewer).not.toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Edit Item', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Expand item image' })).toBeFocused();
  await page.getByRole('button', { name: 'Expand item image' }).click();
  await viewer.getByRole('button', { name: 'Close viewer', exact: true }).click();
  await expect(viewer).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Expand item image' })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await preview.boundingBox()).width).toBeLessThan(390);
  await page.getByRole('button', { name: 'Undo attachment change' }).click();
  await expect(preview).toHaveCount(0);
  expect(calls.filter((c) => c.name === 'erp_save_production_setup')).toHaveLength(0);
});
for (const width of [1440, 768, 390]) {
  test(`V5 detail navigation and immediate chips at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const { calls, snapshot } = await liveWorkspace(page, {
      itemPermissions: { view: true, edit: false, create: false },
    });
    snapshot.item_part.push({ id: '23', item_id: snapshot.item[0].id, part_list_id: '24' });
    snapshot.part_list.push({ id: '24', part: 'Sleeve' });
    snapshot.variant_item.push({ id: '112', item_part_id: '23', variant_id: '101' });
    await page.goto('/fabric.html?live=1#productionTaskBoard');
    await page.getByRole('textbox', { name: 'Search productions' }).fill('Body');
    await page
      .getByRole('button', { name: /^Filter/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Add filter rule', exact: true }).click();
    await page.getByLabel('Filter field', { exact: true }).selectOption('stage');
    await page.getByLabel('Filter value', { exact: true }).selectOption('Cutting');
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    await page
      .getByRole('button', { name: /^Group/ })
      .first()
      .click();
    await page.getByLabel('Grouping level 1', { exact: true }).selectOption('part');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.getByRole('button', { name: /^Sort/ }).first().click();
    await page.getByRole('button', { name: 'Add sort rule', exact: true }).click();
    await page.getByLabel('Sort field 1', { exact: true }).selectOption('style');
    await page.getByLabel('Sort direction 1', { exact: true }).selectOption('desc');
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    await page
      .getByRole('button', { name: 'Cotton polo · Body LIVE-101', exact: true })
      .first()
      .click();
    const drawer = page.getByRole('dialog', { name: 'Production details' });
    await expect(drawer.getByRole('heading', { name: 'LIVE-101 — Body' })).toBeVisible();
    await expect(drawer.locator('.detail-accordion')).toHaveCount(8);
    await expect(drawer.locator('.drawer-heading h2')).toHaveCSS('color', 'rgb(36, 62, 83)');
    const employeeHeader = drawer
      .locator('.detail-accordion > summary')
      .filter({ hasText: /^Assigned Employees$/ });
    await employeeHeader.focus();
    await employeeHeader.press('Enter');
    await expect(drawer.getByRole('combobox', { name: 'Assigned Employees' })).toBeHidden();
    await expect(drawer.getByRole('combobox', { name: 'Flags', exact: true })).toBeVisible();
    await employeeHeader.press('Enter');

    await page.screenshot({ path: test.info().outputPath(`v5-drawer-${width}.png`) });
    await expect(drawer.getByText('Main fabric', { exact: true }).last()).toBeVisible();
    const assigned = drawer.getByRole('combobox', { name: 'Assigned Employees' });
    await assigned.fill('EMP-72');
    await assigned.press('ArrowDown');
    await assigned.press('Enter');
    await expect(drawer.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    expect(calls.filter((call) => call.name === 'erp_save_production_board')).toHaveLength(1);
    expect(
      calls.find((call) => call.name === 'erp_save_production_board').args.p_assignees,
    ).toEqual(['72']);
    const flag = drawer.getByRole('combobox', { name: 'Flags' });
    await flag.fill('Rush');
    await flag.press('ArrowDown');
    await flag.press('Enter');
    await expect
      .poll(() => calls.filter((call) => call.name === 'erp_save_production_board').length)
      .toBe(2);
    await expect(drawer.getByText('Saved', { exact: true })).toBeVisible();
    await assigned.focus();
    await assigned.press('Backspace');
    await expect
      .poll(() => calls.filter((call) => call.name === 'erp_save_production_board').length)
      .toBe(3);
    await expect(drawer.getByText('Saved', { exact: true })).toBeVisible();
    await drawer.getByRole('button', { name: 'Sleeve', exact: true }).click();
    await expect(drawer.getByRole('heading', { name: 'LIVE-101 — Sleeve' })).toBeVisible();
    await page.goBack();
    await expect(drawer.getByRole('heading', { name: 'LIVE-101 — Body' })).toBeVisible();
    const link = drawer.getByRole('link', { name: 'LIVE-101', exact: true });
    await link.focus();
    const scroll = await drawer.locator('.drawer-body').evaluate((node) => node.scrollTop);
    await link.press('Enter');
    const viewer = page.getByRole('dialog', { name: 'View Item', exact: true });
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole('heading', { name: 'LIVE-101', exact: true })).toBeVisible();
    await expect(viewer.locator('input,select,textarea')).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: /save|review/i })).toHaveCount(0);
    await page.goBack();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('heading', { name: 'LIVE-101 — Body' })).toBeVisible();
    await page.goForward();
    await expect(viewer).toBeVisible();
    await viewer.getByRole('button', { name: 'Back to Task Board' }).click();
    await expect(drawer).toBeVisible();
    await expect
      .poll(() => drawer.locator('.drawer-body').evaluate((node) => node.scrollTop))
      .toBe(scroll);
    await drawer.getByRole('button', { name: 'Job history', exact: false }).click();
    await expect(
      drawer.getByRole('region', { name: 'Historical size-wise quantities' }).locator('thead th'),
    ).toHaveText(['Variant', 'Size', 'Planned', 'Stock In', 'Stock Out']);

    await drawer.getByRole('button', { name: 'Close production details' }).click();
    await expect(page.getByRole('textbox', { name: 'Search productions' })).toHaveValue('Body');
    await page
      .getByRole('button', { name: /^Filter/ })
      .first()
      .click();
    await expect(page.getByLabel('Filter field', { exact: true })).toHaveValue('stage');
    await expect(page.getByLabel('Filter value', { exact: true })).toHaveValue('Cutting');
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    await page
      .getByRole('button', { name: /^Group/ })
      .first()
      .click();
    await expect(page.getByLabel('Grouping level 1', { exact: true })).toHaveValue('part');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.getByRole('button', { name: /^Sort/ }).first().click();
    await expect(page.getByLabel('Sort field 1', { exact: true })).toHaveValue('style');
    await expect(page.getByLabel('Sort direction 1', { exact: true })).toHaveValue('desc');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    expect(errors).toEqual([]);
  });
}
test('V5 chip save failure rolls back and refreshes without retrying or editing Item/Job', async ({
  page,
}) => {
  const { calls } = await liveWorkspace(page, { rejectBoard: true });
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await page
    .getByRole('button', { name: 'Cotton polo · Body LIVE-101', exact: true })
    .first()
    .click();
  const drawer = page.getByRole('dialog', { name: 'Production details' });
  const flags = drawer.getByRole('combobox', { name: 'Flags' });
  await flags.fill('Rush');
  await flags.press('ArrowDown');
  await flags.press('Enter');
  await expect(drawer.getByText(/Not saved: Production changed/)).toBeVisible();
  await expect(drawer.locator('.task-select__multi-value')).toHaveCount(0);
  expect(calls.filter((call) => call.name === 'erp_save_production_board')).toHaveLength(1);
  expect(
    calls.filter(
      (call) =>
        call.name === 'erp_edit_production_task' || call.name === 'erp_save_production_setup',
    ),
  ).toHaveLength(0);
});
test('V5 read-only Production cannot mutate chips or open an unauthorized Item', async ({
  page,
}) => {
  const { calls } = await liveWorkspace(page, {
    productionPermissions: { view: true, edit: false, create: false },
    itemPermissions: { view: false, edit: false, create: false },
  });
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await page.getByRole('button', { name: 'Cotton polo · Body LIVE-101', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Production details' });
  await expect(drawer.getByRole('combobox', { name: 'Assigned Employees' })).toBeDisabled();
  await expect(drawer.getByRole('combobox', { name: 'Flags', exact: true })).toBeDisabled();
  await expect(drawer.getByRole('link', { name: 'LIVE-101', exact: true })).toHaveCount(0);
  await page.evaluate(() => {
    const url = new URL(location.href);
    url.searchParams.set('item', '9007199254740993');
    history.pushState(null, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('dialog', { name: 'View Item', exact: true })).toHaveCount(0);
  expect(
    calls.filter(
      ({ name }) => name === 'erp_save_production_board' || name === 'erp_save_production_setup',
    ),
  ).toHaveLength(0);
});
test.describe('V5 mobile touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('tile and Item navigation reuse one drawer and return on touch', async ({ page }) => {
    await liveWorkspace(page, { itemPermissions: { view: true, edit: false, create: false } });
    await page.goto('/fabric.html?live=1#productionTaskBoard');
    await page.getByRole('button', { name: 'Cotton polo · Body LIVE-101', exact: true }).tap();
    const drawer = page.getByRole('dialog', { name: 'Production details' });
    await expect(drawer.locator('.relation-part-tile')).toHaveCount(1);
    expect(
      (await drawer.locator('.relation-part-tile').boundingBox()).height,
    ).toBeGreaterThanOrEqual(44);
    await drawer.getByRole('link', { name: 'LIVE-101', exact: true }).tap();
    const viewer = page.getByRole('dialog', { name: 'View Item', exact: true });
    await expect(viewer).toBeVisible();
    await viewer.getByRole('button', { name: 'Back to Task Board' }).tap();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('heading', { name: 'LIVE-101 — Body' })).toBeVisible();
  });
});
test('V5 Job/checklist review retains drafts on Back and failure and writes once only on confirmation', async ({
  page,
}) => {
  const { calls } = await liveWorkspace(page, { rejectTask: true });
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await page.getByRole('button', { name: 'Cotton polo · Body LIVE-101', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Production details' });
  await drawer.getByLabel('Detail job status', { exact: true }).selectOption('Complete');
  await drawer.getByLabel('Detail due date', { exact: true }).fill('2026-12-12');
  await drawer.getByLabel('FPT / GPT', { exact: true }).selectOption('Complete');
  expect(calls.filter(({ name }) => name === 'erp_edit_production_task')).toHaveLength(0);
  await drawer
    .getByRole('button', { name: 'Review Job and checklist changes', exact: true })
    .last()
    .click();
  const review = drawer.getByRole('region', { name: 'Review Job and Item checklist' });
  await expect(review).toBeVisible();
  expect(calls.filter(({ name }) => name === 'erp_edit_production_task')).toHaveLength(0);
  await review.getByRole('button', { name: 'Back to edit' }).click();
  await expect(
    drawer.getByRole('button', { name: 'Review Job and checklist changes', exact: true }).first(),
  ).toBeFocused();
  await expect(drawer.getByLabel('Detail job status', { exact: true })).toHaveValue('Complete');
  await expect(drawer.getByLabel('Detail due date', { exact: true })).toHaveValue('2026-12-12');
  await expect(drawer.getByLabel('FPT / GPT', { exact: true })).toHaveValue('Complete');
  await drawer
    .getByRole('button', { name: 'Review Job and checklist changes', exact: true })
    .first()
    .click();
  await review.getByRole('button', { name: 'Confirm save' }).click();
  await expect(review.getByRole('alert')).toContainText('Production changed');
  expect(calls.filter(({ name }) => name === 'erp_edit_production_task')).toHaveLength(1);
  const payload = calls.find(({ name }) => name === 'erp_edit_production_task').args;
  expect(payload.p_status).toBe('62');
  expect(payload.p_due).toBe('2026-12-12');
  expect(payload.p_checklist.fpt_gpt_status_id).toBe('62');
  await review.getByRole('button', { name: 'Back to edit' }).click();
  await drawer.getByRole('button', { name: 'Discard Job/checklist changes' }).click();
  await expect(drawer.getByLabel('Detail job status', { exact: true })).toHaveValue('In process');
  expect(calls.filter(({ name }) => name === 'erp_edit_production_task')).toHaveLength(1);
});
test('V5 draft cannot be silently applied to a different current Job or visit', async ({
  page,
}) => {
  const { calls, snapshot } = await liveWorkspace(page);
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await page.getByRole('button', { name: 'Cotton polo · Body LIVE-101', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Production details' });
  await drawer.getByLabel('Detail job status', { exact: true }).selectOption('Complete');
  snapshot.job[0].id = '42';
  snapshot.job_item_status_list[0].job_id = '42';
  snapshot.variant_item_per_job[0].job_id = '42';
  const flags = drawer.getByRole('combobox', { name: 'Flags', exact: true });
  await flags.fill('Rush');
  await flags.press('ArrowDown');
  await flags.press('Enter');
  await expect(drawer.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await drawer
    .getByRole('button', { name: 'Review Job and checklist changes', exact: true })
    .first()
    .click();
  await expect(drawer.getByRole('alert')).toContainText('Current Job or visit changed');
  expect(calls.filter(({ name }) => name === 'erp_edit_production_task')).toHaveLength(0);
  await drawer.getByRole('button', { name: 'Discard Job/checklist changes' }).click();
  await expect(drawer.getByLabel('Detail job status', { exact: true })).toHaveValue('In process');
});
test('V5 configured custom status uses the ERP status fallback', async ({ page }) => {
  const { snapshot } = await liveWorkspace(page);
  snapshot.item_status_list.push({ id: '63', status: 'Awaiting inspection' });
  snapshot.production_records[0].statuses[0].item_status_list_id = '63';
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await page.getByRole('button', { name: 'Cotton polo · Body LIVE-101', exact: true }).click();
  const status = page
    .getByRole('dialog', { name: 'Production details' })
    .locator('.drawer-heading .status-pill');
  await expect(status).toHaveText('Awaiting inspection');
  await expect(status).toHaveCSS('color', 'rgb(34, 107, 155)');
  await expect(status).toHaveCSS('background-color', 'rgb(220, 237, 252)');
});

test('first Ready handover requires explicit irreversible confirmation and cancellation writes nothing', async ({
  page,
}) => {
  const { snapshot, calls } = await liveWorkspace(page);
  snapshot.item[0].structure_revision = '7';
  snapshot.item[0].is_locked = false;
  snapshot.stage.unshift({
    id: '0',
    name: 'Pre Production Sample',
    sort_order: 0,
    track_pieces: false,
    stage_type_id: '10',
  });
  snapshot.stage.splice(1, 0, {
    id: 'ready',
    name: 'Ready for Production',
    sort_order: 0.5,
    track_pieces: true,
    stage_type_id: '10',
    locks_item_structure: true,
  });
  snapshot.job[0].stage_id = '0';
  snapshot.stage_pieces = [];
  await page.goto('/fabric.html?live=1#productionUpdateTaskStatus');
  await page.getByLabel('Next stage', { exact: true }).selectOption('Ready for Production');
  await expect(
    page.getByLabel('Next stage', { exact: true }).locator('option', { hasText: 'Printing' }),
  ).toHaveCount(0);
  await page
    .getByLabel('Handed over by', { exact: true })
    .selectOption({ label: 'Asha Das (EMP-71)' });
  await page
    .getByRole('button', { name: 'Hand over to Ready for Production', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Permanently lock this Item?', exact: true });
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole('button', { name: 'Confirm handover & lock Item', exact: true });
  await expect(confirm).toBeDisabled();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() => dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
      .toBe(true);
    await dialog.screenshot({ path: test.info().outputPath(`structure-lock-${width}.png`) });
  }
  await dialog.getByRole('button', { name: 'Back to edit', exact: true }).click();
  expect(calls.filter((c) => c.name === 'erp_move_production')).toHaveLength(0);
  await page
    .getByRole('button', { name: 'Hand over to Ready for Production', exact: true })
    .click();
  await dialog.getByRole('checkbox').check();
  await confirm.click();
  await expect.poll(() => calls.filter((c) => c.name === 'erp_move_production').length).toBe(1);
  expect(calls.find((c) => c.name === 'erp_move_production').args.p_payload).toMatchObject({
    confirm_structure_lock: true,
    expected_structure_revision: '7',
    pieces: [],
  });
});

test('starting directly at Ready also requires irreversible Item confirmation', async ({
  page,
}) => {
  const { snapshot, calls } = await liveWorkspace(page);
  snapshot.item[0].structure_revision = '3';
  snapshot.item[0].is_locked = false;
  Object.assign(snapshot.stage[0], { name: 'Ready for Production', locks_item_structure: true });
  for (const table of [
    'production',
    'production_records',
    'job',
    'stage_pieces',
    'variant_item_per_job',
    'production_job_counts',
  ])
    snapshot[table] = [];
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await page.getByRole('button', { name: '+ Start production', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Start production', exact: true });
  await dialog.getByRole('combobox', { name: 'Start item / part', exact: true }).fill('LIVE-101');
  await page.getByRole('option', { name: /LIVE-101.*Body/ }).click();
  await dialog.getByLabel('Started by', { exact: true }).selectOption('71');
  const start = dialog.getByRole('button', { name: 'Start production & lock Item', exact: true });
  await expect(start).toBeDisabled();
  expect(calls.filter((c) => c.name === 'erp_move_production')).toHaveLength(0);
  await dialog.getByRole('checkbox').check();
  await start.click();
  await expect(dialog).not.toBeVisible();
  expect(calls.find((c) => c.name === 'erp_move_production').args.p_payload).toMatchObject({
    action: 'start',
    confirm_structure_lock: true,
    expected_structure_revision: '3',
    item_part_id: '21',
  });
});

test('independent masters maintain complete membership, IDs and explicit save review', async ({
  page,
}) => {
  const { snapshot, calls } = await liveWorkspace(page);
  nestedItem(snapshot);
  snapshot.production_job_counts = [];
  // An unused existing Variant and Part can be removed without altering used identities.
  snapshot.variant.push({
    id: '103',
    item_id: snapshot.item[0].id,
    variant_name: 'Sample',
    share_weight: 1,
  });
  snapshot.part_list.push(
    { id: '224', part: 'Trim' },
    { id: '225', part: 'Cuff' },
    { id: '226', part: 'Sleeve' },
  );
  snapshot.item_part.push({ id: '26', item_id: snapshot.item[0].id, part_list_id: '224' });
  for (const v of snapshot.variant)
    for (const p of snapshot.item_part)
      if (!snapshot.variant_item.some((l) => l.variant_id === v.id && l.item_part_id === p.id))
        snapshot.variant_item.push({
          id: `unused-${v.id}-${p.id}`,
          variant_id: v.id,
          item_part_id: p.id,
        });
  const original = structuredClone(snapshot);
  await openItem(page);
  const names = page.getByLabel('Variant name · belongs to this Item');
  await names.first().fill('Royal Navy');
  await names
    .nth(2)
    .locator('..')
    .locator('..')
    .getByRole('button', { name: 'Remove Variant', exact: true })
    .click();
  await page
    .getByLabel('Shared Part master')
    .nth(2)
    .locator('..')
    .locator('..')
    .getByRole('button', { name: 'Remove Part', exact: true })
    .click();
  await page.getByRole('button', { name: '+ Add Variant', exact: true }).click();
  await names.last().fill('Black');
  await page.getByRole('button', { name: '+ Add Item Part', exact: true }).click();
  await page.getByLabel('Shared Part master').last().selectOption('225');
  await page.getByLabel('Shared Part master').nth(1).selectOption('226');
  await page.getByLabel('Fabric context · Variant').selectOption('101');
  await page.getByLabel('Fabric context · Item Part').selectOption('21');
  const card = page.locator('.item-part-card:visible');
  await card.getByLabel('Consumption per piece · kg').first().fill('0.333');
  await card.getByRole('button', { name: 'Remove Fabric Sub Part 2', exact: true }).click();
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  const review = page.getByRole('region', { name: 'Review production item' });
  for (const text of [
    'Edited Variant',
    'Added Variant',
    'Removed Variant',
    'Added Item Part',
    'Edited Item Part',
    'Removed Item Part',
    'Edited fabric requirement',
    'Removed fabric requirement',
  ])
    await expect(review.getByText(text, { exact: true }).first()).toBeVisible();
  await expect(review.getByText('Navy → Royal Navy', { exact: true })).toBeVisible();
  await expect(review.getByText('Trim → —', { exact: true })).toBeVisible();
  await expect(
    review.getByText(
      /Navy · Body · Name: Body panels.*0.125 kg \/ piece.* → Royal Navy · Body.*0.333 kg \/ piece/,
    ),
  ).toBeVisible();
  expect(calls.filter((c) => c.name === 'erp_save_production_setup')).toHaveLength(0);
  await page.getByRole('button', { name: 'Back to edit', exact: true }).click();
  await expect(card.getByLabel('Consumption per piece · kg').first()).toHaveValue('0.333');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm save', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit Item', exact: true })).not.toBeVisible();
  const command = calls.find((c) => c.name === 'erp_save_production_setup').args;
  const retained = original.variant_item.filter(
    (l) => l.variant_id !== '103' && l.item_part_id !== '26',
  );
  for (const link of retained)
    expect(command.p_changes.filter((c) => c.table === 'variant_item' && c.id === link.id)).toEqual(
      [],
    );
  expect(command.p_changes.filter((c) => c.table === 'variant_item' && !c.before)).toHaveLength(5);
  for (const f of original.item_part_fabric.filter((f) => f.id !== 'req-0-1'))
    expect(snapshot.item_part_fabric.some((row) => row.id === f.id)).toBe(true);
});

test('fabric context isolation and hidden-error navigation work on mobile and keyboard', async ({
  page,
}) => {
  const { snapshot, calls } = await liveWorkspace(page);
  nestedItem(snapshot);
  await page.setViewportSize({ width: 390, height: 844 });
  await openItem(page);
  const card = page.locator('.item-part-card:visible');
  await card.getByLabel('Consumption per piece · kg').first().fill('0.333');
  const variant = page.getByLabel('Fabric context · Variant');
  await variant.focus();
  await page.keyboard.press('e');
  await page.keyboard.press('Tab');
  await expect(variant).toHaveValue('102');
  await expect(card.getByLabel('Consumption per piece · kg').first()).toHaveValue('0.125');
  await page.getByLabel('Fabric context · Item Part').selectOption('23');
  await card.getByLabel('Fabric type').first().selectOption('');
  await card.locator('summary').click();
  await variant.selectOption('101');
  await page.getByLabel('Fabric context · Item Part').selectOption('21');
  await expect(card.getByLabel('Consumption per piece · kg').first()).toHaveValue('0.333');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await expect(variant).toHaveValue('102');
  await expect(page.getByLabel('Fabric context · Item Part')).toHaveValue('23');
  await expect(card.getByLabel('Fabric type').first()).toBeFocused();
  await expect(card).toHaveAttribute('open');
  await card.getByLabel('Fabric type').first().selectOption('201');
  await card.getByLabel('Consumption per piece · kg').first().fill('0');
  await variant.selectOption('101');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await expect(variant).toHaveValue('102');
  await expect(card.getByLabel('Consumption per piece · kg').first()).toBeFocused();
  await card.getByLabel('Consumption per piece · kg').first().fill('0.222');
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm save', exact: true })).toBeVisible();
  expect(calls.filter((c) => c.name === 'erp_save_production_setup')).toHaveLength(0);
});

test('draft Parts survive removing every Variant and create memberships when Variants return', async ({
  page,
}) => {
  const { snapshot, calls } = await liveWorkspace(page);
  await page.goto('/fabric.html?live=1#productionItems');
  await page.getByRole('button', { name: /^\+ Create item$/i }).click();
  await page.getByLabel('Style code', { exact: true }).fill('PART-FIRST');
  await page.getByRole('button', { name: '+ Add Size', exact: true }).click();
  await page.getByLabel('Size 1', { exact: true }).selectOption('95');
  await page.getByLabel('Size 1', { exact: true }).selectOption('92');
  await page.getByLabel('Planned Pieces 1', { exact: true }).fill('12');
  await page.getByRole('button', { name: '+ Add Item Part', exact: true }).click();
  await page.getByLabel('Shared Part master').selectOption('22');
  await page.getByRole('button', { name: '+ Add Variant', exact: true }).click();
  await page.getByLabel('Variant name · belongs to this Item').fill('Discarded');
  await page.getByRole('button', { name: 'Remove Variant', exact: true }).click();
  await expect(page.getByLabel('Shared Part master')).toHaveValue('22');
  await expect(page.locator('.item-part-card:visible')).toHaveCount(0);
  await page.getByRole('button', { name: '+ Add Variant', exact: true }).click();
  await page.getByLabel('Variant name · belongs to this Item').fill('Navy');
  await expect(page.locator('.item-part-card:visible')).toHaveCount(1);
  await page.getByRole('button', { name: 'Review Item changes', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm save', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Create Item', exact: true })).not.toBeVisible();
  const command = calls.find((c) => c.name === 'erp_save_production_setup').args;
  const inserted = command.p_changes.filter((c) => !c.before);
  expect(inserted.filter((c) => c.table === 'variant')).toHaveLength(1);
  expect(inserted.filter((c) => c.table === 'item_part')).toHaveLength(1);
  expect(inserted.filter((c) => c.table === 'variant_item')).toHaveLength(1);
  expect(snapshot.variant.some((v) => v.variant_name === 'Discarded')).toBe(false);
});

test('ordinary ERP retains production start and existing employee verification', async ({
  page,
}) => {
  await liveWorkspace(page);
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await expect(page.getByRole('button', { name: '+ Start production', exact: true })).toBeVisible();
  await page.goto('/fabric.html?live=1#productionUpdateTaskStatus');
  await page
    .getByLabel('Handed over by', { exact: true })
    .selectOption({ label: 'Asha Das (EMP-71)' });
  await expect(page.getByLabel('Handed over by', { exact: true })).toHaveValue('Asha Das (EMP-71)');
});

test('bounded Production pages use server queries and retain complete-scope summaries', async ({
  page,
}) => {
  const { snapshot } = await liveWorkspace(page);
  const reads = [];
  await page.route('https://example.invalid/rest/v1/rpc/erp_production_page', async (route) => {
    const args = route.request().postDataJSON();
    reads.push(args);
    const second = args.p_offset === 50;
    const body = structuredClone(snapshot);
    if (second) {
      body.part_list.push({ id: '172', part: 'Sleeve' });
      body.item_part = [{ id: '22', item_id: body.item[0].id, part_list_id: '172' }];
      body.production = [];
      body.production_records = [];
    }
    body._page = {
      total: 51,
      offset: args.p_offset || 0,
      limit: 50,
      hasNext: !second,
      partIds: [second ? '22' : '21'],
      stats: { pieces: 5100, progress: 20, attention: 3, styles: 51, parts: 2 },
    };
    await route.fulfill({ json: body });
  });
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await expect(page.getByRole('heading', { name: 'Task Board', exact: true })).toBeVisible();
  await expect(page.getByText('5,100', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(
    page.getByRole('checkbox', { name: 'Select Cotton polo · Sleeve', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'Select Cotton polo · Body', exact: true }),
  ).toHaveCount(0);
  expect(reads.some((args) => args.p_offset === 50)).toBe(true);
  await page.getByLabel('Search productions', { exact: true }).fill('Sleeve');
  await expect.poll(() => reads.at(-1)?.p_search).toBe('Sleeve');
  expect(reads.at(-1).p_offset).toBe(0);
  await expect(page.getByText('5,100', { exact: true })).toBeVisible();
});

test('unresolved confirmed Production request can be inspected and retried once after reload', async ({
  page,
}) => {
  const actor = '00000000-0000-4000-8000-000000000003';
  const { requests } = await liveWorkspace(page, { actor });
  const id = '11111111-2222-4333-8444-555555555555';
  await page.addInitScript(
    ({ actor, id }) => {
      if (sessionStorage.getItem('seeded-confirmed-request')) return;
      sessionStorage.setItem('seeded-confirmed-request', '1');
      sessionStorage.setItem(
        `erp.production.pending.${actor}.fixture`,
        JSON.stringify({
          id,
          command: 'board',
          args: { p_id: '31', p_expected: 'revision-1', p_assignees: ['71'], p_flags: [] },
        }),
      );
    },
    { actor, id },
  );
  await page.goto('/fabric.html?live=1#productionTaskBoard');
  await expect(
    page.getByRole('heading', { name: 'Check submitted Production transaction', exact: true }),
  ).toBeVisible();
  expect(requests).toHaveLength(0);
  await page.getByRole('button', { name: 'Check transaction status', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('No committed receipt is visible yet');
  expect(requests).toHaveLength(0);
  await page.getByRole('button', { name: 'Retry submitted request', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Task Board', exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    p_request: id,
    p_command: 'board',
    p_args: { p_id: '31', p_expected: 'revision-1', p_assignees: ['71'], p_flags: [] },
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Task Board', exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
});
