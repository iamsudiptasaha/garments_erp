import { isSessionObservation } from './session-observation.mjs';
// Real local Auth/RBAC and the actual ERP page. Production fixtures are opt-in paths,
// never copied into Git. No mocked authentication, engine or validation results.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  openSync,
  closeSync,
  ftruncateSync,
  unlinkSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { totp } from './billing-totp.mjs';
import { verifyFirstcryDiagnostics } from '../../scripts/ci/verify-firstcry-diagnostics.mjs';

const runtime = JSON.parse(
  readFileSync(process.env.TEST_RUNTIME_FILE || '/tmp/erp-test-runtime.json'),
);
assert.match(runtime.API_URL, /^http:\/\/127\.0\.0\.1:55421$/);
assert.match(runtime.DB_URL, /^postgresql?:\/\/[^@]+@127\.0\.0\.1:55422\/postgres$/);
const app = process.env.FIRSTCRY_APP || 'http://127.0.0.1:18687';
assert.match(app, /^http:\/\/127\.0\.0\.1:\d+$/);
const apiOrigin = process.env.FIRSTCRY_PUBLIC_API || 'https://erp-local.invalid';
const storageKey = 'sb-' + new URL(apiOrigin).hostname.split('.')[0] + '-auth-token';
const output = process.env.FIRSTCRY_RESULTS || '/tmp/firstcry-erp-acceptance';
mkdirSync(output, { recursive: true });
const db = new pg.Client({ connectionString: runtime.DB_URL });
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(runtime.API_URL, runtime.SERVICE_ROLE_KEY, options);
const user = createClient(runtime.API_URL, runtime.ANON_KEY, options);
const suffix = randomBytes(6).toString('hex');
const email = 'firstcry-' + suffix + '@example.invalid',
  password = randomBytes(24).toString('hex');
let identity, employee, contact, role, context;
const extra = [];
const browser = await chromium.launch();
const ok = (result) => {
  if (result.error) throw result.error;
  return result.data;
};
const metrics = [];
await db.connect();
async function permission(view, exp) {
  await db.query(
    `update garments_access.app_role_resource_permission set can_view=$2,can_export=$3 where app_role_id=$1`,
    [role, view, exp],
  );
}
async function open(session) {
  context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1440, height: 1000 },
  });
  await context.route(apiOrigin + '/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({ url: runtime.API_URL + url.pathname + url.search }),
    });
  });
  if (session)
    await context.addInitScript(
      ({ value, key }) => localStorage.setItem(key, JSON.stringify(value)),
      { value: session, key: storageKey },
    );
  await context.addInitScript(() => {
    window.documentLifecycle = { workers: 0, urls: 0 };
    window.documentProgress = 0;
    window.documentEvidenceCount = 0;
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        window.documentLifecycle.workers++;
        this.addEventListener('message', ({ data }) => {
          if (data.type === 'progress') window.documentProgress++;
          if (data.type === 'diagnostic') {
            const document = JSON.parse(data.text);
            const evidence = document.diagnostics;
            if (Array.isArray(evidence.documents))
              window.documentEvidenceCount = evidence.documents.length;
          }
        });
        this.released = false;
      }
      terminate() {
        if (!this.released) window.documentLifecycle.workers--;
        this.released = true;
        super.terminate();
      }
    };
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL),
      urls = new Set();
    URL.createObjectURL = (value) => {
      const url = create(value);
      urls.add(url);
      window.documentLifecycle.urls = urls.size;
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      window.documentLifecycle.urls = urls.size;
      revoke(url);
    };
  });
  return context.newPage();
}
async function idle(page, urls = 0) {
  await expect
    .poll(() => page.evaluate(() => window.documentLifecycle))
    .toEqual({ workers: 0, urls });
}
async function processBatch(page, fixture, name, expected, diagnosticMode = true) {
  const context = page.context();
  const requests = [];
  let peakRSSMiB = 0;
  const cdp = await browser.newBrowserCDPSession();
  const sample = async () => {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    const ids = new Set(processInfo.map((p) => p.id));
    const rows = execFileSync('ps', ['-axo', 'pid,rss'], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .slice(1);
    peakRSSMiB = Math.max(
      peakRSSMiB,
      rows.reduce((sum, row) => {
        const [pid, rss] = row.trim().split(/\s+/).map(Number);
        return sum + (ids.has(pid) ? rss / 1024 : 0);
      }, 0),
    );
  };
  await sample();
  const sampler = setInterval(() => void sample().catch(() => {}), 250);
  const listener = (req) =>
    requests.push({
      method: req.method(),
      url: req.url(),
      size: req.postDataBuffer()?.length || 0,
      body: req.postDataJSON(),
    });
  context.on('request', listener);
  await page.getByLabel('Generate diagnostic log file').setChecked(diagnosticMode);
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(fixture);
  const previousProgress = await page.evaluate(() => window.documentProgress);
  const started = performance.now();
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.documentProgress))
    .toBeGreaterThan(previousProgress);
  try {
    await expect(
      page.getByRole('button', { name: 'Download Output ZIP' }).or(page.getByRole('alert')),
    ).toBeVisible({ timeout: 180000 });
    if (await page.getByRole('alert').count())
      throw Error(await page.getByRole('alert').textContent());
  } catch {
    clearInterval(sampler);
    await cdp.detach();
    const detail = {
      name,
      peakRSSMiB,
      log: (await page.getByLabel('Processing log', { exact: true }).inputValue())
        .split('\n')
        .slice(-30),
      error: (await page.getByRole('alert').count())
        ? await page.getByRole('alert').textContent()
        : '',
    };
    writeFileSync(output + '/' + name + '-failure.json', JSON.stringify(detail, null, 2));
    throw Error(
      'Integrated batch failed: ' +
        name +
        '. See local failure.json for retained log and resource evidence.',
    );
  }
  const seconds = (performance.now() - started) / 1000;
  await sample();
  clearInterval(sampler);
  await cdp.detach();
  await expect(page.getByRole('row', { name: 'Passed ' + expected, exact: true })).toBeVisible();
  await idle(page, 1);
  await page.screenshot({ path: output + '/' + name + '.png' });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Output ZIP' }).click();
  await (await download).saveAs(output + '/' + name + '-Output.zip');
  await idle(page, 1);
  await page.goto(app + '/fabric.html#colours');
  await idle(page);
  // Leave the helper ready for the caller's next validator scenario.
  await page.goto(app + '/fabric.html?live=1#firstcryPOValidator');
  await expect(page.getByLabel('Input ZIP', { exact: true })).toBeVisible();
  // A fresh authenticated page can render before its final Auth/access reads settle.
  await page.waitForLoadState('networkidle');
  context.off('request', listener);
  const sharedAuth = new Set(
    requests.filter((r) => isSessionObservation(r, 'https://erp-local.invalid')),
  );
  const writes = requests.filter(
    (r) =>
      r.method !== 'GET' &&
      !sharedAuth.has(r) &&
      !(r.url.endsWith('/rpc/erp_grid_preferences') && r.body?.p_patch === null) &&
      !/\/rest\/v1\/rpc\/erp_(account_security|access_snapshot)$/.test(r.url),
  );
  assert.deepEqual(
    writes,
    [],
    'Document processing must not upload documents or issue business writes',
  );
  assert.ok(
    requests.every((r) => r.size < 1000),
    'No document bytes in requests',
  );
  const diagnostics = diagnosticMode
    ? verifyFirstcryDiagnostics(output + '/' + name + '-Output.zip', expected)
    : null;
  if (!diagnosticMode)
    execFileSync('python3', [
      '-c',
      'import sys,zipfile; assert "Validation Diagnostics.json" not in zipfile.ZipFile(sys.argv[1]).namelist()',
      output + '/' + name + '-Output.zip',
    ]);
  metrics.push({
    diagnostics,
    name,
    seconds,
    peakAggregateBrowserRSSMiB: peakRSSMiB,
    requests: requests.length,
  });
  writeFileSync(output + '/metrics.json', JSON.stringify(metrics, null, 2));
  console.log('PASS integrated ' + name + ': ' + seconds.toFixed(2) + 's');
}
try {
  await db.query(
    readFileSync(
      new URL(
        '../../supabase/migrations/20261216135310_firstcry_document_utility_access.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  identity = ok(await service.auth.admin.createUser({ email, password, email_confirm: true })).user;
  contact = (
    await db.query('insert into garments_erp.contacts(company_name) values($1) returning id', [
      'FirstCry disposable ' + suffix,
    ])
  ).rows[0].id;
  employee = (
    await db.query(
      'insert into garments_erp.employee(employee_code,contacts_id,contact_purpose_id) values(null,$1,900001) returning id',
      [contact],
    )
  ).rows[0].id;
  await db.query(
    'update garments_erp.employee_status set is_verified=true,verified_by_employee_id=900001 where employee_id=$1',
    [employee],
  );
  await db.query(
    'insert into garments_access.app_user(user_id,employee_id,is_active) values($1,$2,true)',
    [identity.id, employee],
  );
  role = (
    await db.query('insert into garments_access.app_role(key,name) values($1,$1) returning id', [
      'firstcry-' + suffix,
    ])
  ).rows[0].id;
  await db.query('insert into garments_access.app_user_role(user_id,role_id) values($1,$2)', [
    identity.id,
    role,
  ]);
  await db.query(
    `insert into garments_access.app_role_resource_permission(app_role_id,app_resource_id,can_view,can_export) select $1,id,true,true from garments_access.app_resource where key='firstcryPOValidator'`,
    [role],
  );
  // Sign in and enroll MFA through the actual ERP interface.
  const page = await open();
  await page.goto(app + '/fabric.html?live=1#firstcryPOValidator');
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Set up Google Authenticator' }).click();
  await page.getByText('Enter setup key manually').click();
  const secret = (await page.locator('.access-login code').textContent()).trim();
  await page.getByLabel('Authenticator code').fill(totp(secret));
  await page.getByRole('button', { name: 'Verify authenticator' }).click();
  await page.waitForURL('**/fabric.html?live=1', { timeout: 15000 });
  await page.goto(app + '/fabric.html?live=1#firstcryPOValidator');
  await expect(
    page.getByRole('heading', { name: 'Firstcry PO Validator', exact: true }),
  ).toBeVisible();
  const session = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), storageKey);
  ok(await user.auth.setSession(session));
  console.log('PASS ERP password, real TOTP, authenticated navigation');
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(
      page.getByRole('heading', { name: 'Firstcry PO Validator', exact: true }),
    ).toHaveCSS('font-size', '29px');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: output + '/layout-' + width + '.png' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const fixture = process.env.FIRSTCRY_FIXTURE;
  assert.ok(fixture, 'FIRSTCRY_FIXTURE must point to an external regression ZIP');
  const controlFixture = process.env.FIRSTCRY_CONTROL_FIXTURE || fixture;
  if (process.env.FIRSTCRY_ONLY_CONCURRENT !== '1') {
    await page.getByLabel('Generate diagnostic log file').check();
    const productionCancellation = Number(process.env.FIRSTCRY_EXPECTED || 1) >= 10;
    await page
      .getByLabel('Input ZIP', { exact: true })
      .setInputFiles(productionCancellation ? fixture : controlFixture);
    await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
    if (productionCancellation)
      await expect
        .poll(() => page.evaluate(() => window.documentEvidenceCount), { timeout: 60000 })
        .toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Cancel processing' }).click();
    await expect(
      page.getByText(
        'Processing cancelled. Temporary documents released. Available diagnostic evidence can be downloaded.',
      ),
    ).toBeVisible();
    await idle(page);
    await expect(
      page.getByRole('button', { name: 'Download Validation Diagnostics.json' }),
    ).toBeVisible();
    const cancelledDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Validation Diagnostics.json' }).click();
    const cancelledEvidence = JSON.parse(readFileSync(await (await cancelledDownload).path()));
    assert.equal(cancelledEvidence.termination.reason, 'cancelled');
    if (productionCancellation) assert.ok(cancelledEvidence.diagnostics.documents.length > 0);
    console.log('PASS cancel, independent partial diagnostics and worker cleanup');
    const oversized = output + '/resource-limit.zip';
    const fd = openSync(oversized, 'w');
    ftruncateSync(fd, 385 * 1024 ** 2);
    closeSync(fd);
    try {
      await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(oversized);
      await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('384 MiB input limit');
      await idle(page);
    } finally {
      unlinkSync(oversized);
    }
    console.log('PASS oversized ZIP rejected before worker allocation');

    await page.getByLabel('Input ZIP', { exact: true }).setInputFiles({
      name: 'bad.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('corrupt'),
    });
    await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 60000 });
    await idle(page);
    console.log('PASS malformed ZIP and failure cleanup');
    await permission(false, false);
    await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(controlFixture);
    await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('no longer has access');
    await idle(page);
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    await expect(
      page.getByRole('heading', { name: 'Firstcry PO Validator access restricted' }),
    ).toBeVisible();
    console.log('PASS live View revocation and route denial');
    await permission(true, true);
    await page.reload();
    await processBatch(
      page,
      fixture,
      process.env.FIRSTCRY_LABEL || 'production-10',
      Number(process.env.FIRSTCRY_EXPECTED || 10),
    );
    await processBatch(
      page,
      fixture,
      'production-10-off',
      Number(process.env.FIRSTCRY_EXPECTED || 10),
      false,
    );
    // Revoke Export after processing, before download: live RPC must deny it.
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Generate diagnostic log file').check();
    await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(controlFixture);
    await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toBeVisible({
      timeout: 180000,
    });
    await permission(true, false);
    await page.getByRole('button', { name: 'Download Validation Diagnostics.json' }).click();
    await expect(page.getByRole('alert')).toContainText('Export permission is required');
    await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Download Validation Diagnostics.json' }),
    ).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Export permission is required');
    await idle(page);
    await page.reload();
    await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(controlFixture);
    await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
    await expect(
      page.getByText(
        'Validation complete. Export permission is required to download the Output ZIP.',
      ),
    ).toBeVisible({ timeout: 180000 });
    await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toHaveCount(0);
    await idle(page);
    console.log('PASS Export revocation, View-only summary and output cleanup');
    await permission(true, true);
    await page.reload();
    if (process.env.FIRSTCRY_FIXTURE_100) {
      await processBatch(page, process.env.FIRSTCRY_FIXTURE_100, 'production-100', 100);
      await processBatch(page, process.env.FIRSTCRY_FIXTURE_100, 'production-100-off', 100, false);
    }
    await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(controlFixture);
    await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
    await expect(page.getByRole('progressbar')).toBeVisible();
    await page.goto(app + '/fabric.html#colours');
    await idle(page);
    await page.goto(app + '/fabric.html?live=1#firstcryPOValidator');
    await expect(
      page.getByRole('button', { name: 'Process and validate', exact: true }),
    ).toBeVisible();
    console.log('PASS navigation interrupts processing and releases worker');
  }
  const secondEmail = 'firstcry-second-' + suffix + '@example.invalid';
  const second = ok(
    await service.auth.admin.createUser({ email: secondEmail, password, email_confirm: true }),
  ).user;
  const secondContact = (
    await db.query('insert into garments_erp.contacts(company_name) values($1) returning id', [
      'FirstCry second ' + suffix,
    ])
  ).rows[0].id;
  const secondEmployee = (
    await db.query(
      'insert into garments_erp.employee(employee_code,contacts_id,contact_purpose_id) values(null,$1,900001) returning id',
      [secondContact],
    )
  ).rows[0].id;
  extra.push({ id: second.id, contact: secondContact, employee: secondEmployee });
  await db.query(
    'update garments_erp.employee_status set is_verified=true,verified_by_employee_id=900001 where employee_id=$1',
    [secondEmployee],
  );
  await db.query(
    'insert into garments_access.app_user(user_id,employee_id,is_active) values($1,$2,true)',
    [second.id, secondEmployee],
  );
  await db.query('insert into garments_access.app_user_role(user_id,role_id) values($1,$2)', [
    second.id,
    role,
  ]);
  const secondUser = createClient(runtime.API_URL, runtime.ANON_KEY, options);
  ok(await secondUser.auth.signInWithPassword({ email: secondEmail, password }));
  const factor = ok(await secondUser.auth.mfa.enroll({ factorType: 'totp' }));
  ok(
    await secondUser.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code: totp(factor.totp.secret),
    }),
  );
  const secondPage = await open(ok(await secondUser.auth.getSession()).session);
  await secondPage.goto(app + '/fabric.html?live=1#firstcryPOValidator');
  await Promise.all([
    processBatch(page, fixture, 'concurrent-first', Number(process.env.FIRSTCRY_EXPECTED || 10)),
    processBatch(
      secondPage,
      fixture,
      'concurrent-second',
      Number(process.env.FIRSTCRY_EXPECTED || 10),
    ),
  ]);
  console.log('PASS two distinct authenticated users process independently');

  writeFileSync(output + '/metrics.json', JSON.stringify(metrics, null, 2));
} finally {
  for (const item of browser.contexts()) {
    await item.unrouteAll({ behavior: 'wait' });
    await item.close();
  }
  await browser.close();
  if (identity) {
    await db.query('delete from garments_access.app_user_role where user_id=$1', [identity.id]);
    await db.query('delete from garments_access.app_user where user_id=$1', [identity.id]);
    ok(await service.auth.admin.deleteUser(identity.id));
  }
  for (const account of extra) {
    await db.query('delete from garments_access.app_user_role where user_id=$1', [account.id]);
    await db.query('delete from garments_access.app_user where user_id=$1', [account.id]);
    ok(await service.auth.admin.deleteUser(account.id));
    await db.query('delete from garments_erp.employee where id=$1', [account.employee]);
    await db.query('delete from garments_erp.contacts where id=$1', [account.contact]);
  }
  if (role) {
    await db.query(
      'delete from garments_access.app_role_resource_permission where app_role_id=$1',
      [role],
    );
    await db.query('delete from garments_access.app_role where id=$1', [role]);
  }
  if (employee) await db.query('delete from garments_erp.employee where id=$1', [employee]);
  if (contact) await db.query('delete from garments_erp.contacts where id=$1', [contact]);
  await db.end();
}
