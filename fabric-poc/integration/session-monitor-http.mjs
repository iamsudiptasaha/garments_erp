import assert from 'node:assert/strict';
import pg from 'pg';
import { chromium, expect } from '@playwright/test';
import { totp } from './billing-totp.mjs';
const {
  SESSION_AUTH_HOST: authHost,
  SESSION_REST_HOST: restHost,
  SESSION_PASSWORD: password,
  SESSION_TEST_DB: dbUrl,
} = process.env;
for (const host of [authHost, restHost]) assert.match(host, /^127\.0\.0\.1:\d+$/);
const target = new URL(dbUrl);
assert.equal(target.hostname, '127.0.0.1');
assert.equal(target.port, '55422');
assert.match(target.pathname, /^\/session_monitor_test_\d+$/);
const db = new pg.Client({ connectionString: dbUrl });
await db.connect();
async function post(host, path, body, token) {
  const response = await fetch(`http://${host}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}
async function auth(path, body, token) {
  const r = await post(authHost, path, body, token);
  assert.ok(
    r.status >= 200 && r.status < 300,
    `Auth ${path}: ${r.status} ${r.data?.msg || r.data?.error_description || ''}`,
  );
  return r.data;
}
const rpc = (name, body, token) => post(restHost, '/rpc/erp_' + name, body, token);
const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
async function login(account, factor) {
  const first = await auth('/token?grant_type=password', {
    email: account + '@example.invalid',
    password,
  });
  factor ||= await auth(
    '/factors',
    { factor_type: 'totp', friendly_name: 'Session tests' },
    first.access_token,
  );
  const challenge = await auth(`/factors/${factor.id}/challenge`, {}, first.access_token);
  const session = await auth(
    `/factors/${factor.id}/verify`,
    { challenge_id: challenge.id, code: totp(factor.totp.secret) },
    first.access_token,
  );
  return { session, factor };
}
try {
  const a = await login('admin');
  // GoTrue prevents reuse of a TOTP time step; use the next step for the other device.
  await new Promise((resolve) => setTimeout(resolve, 31000 - (Date.now() % 30000)));
  const b = await login('admin', a.factor);
  const viewer = await login('viewer');
  assert.notEqual(
    claims(a.session.access_token).session_id,
    claims(b.session.access_token).session_id,
  );
  assert.equal(
    (
      await rpc(
        'observe_session',
        { p_type: 'computer', p_os: 'Linux', p_browser: 'Firefox' },
        a.session.access_token,
      )
    ).status,
    204,
  );
  assert.equal((await rpc('session_monitor', {}, viewer.session.access_token)).status, 403);
  assert.equal(
    (
      await rpc(
        'revoke_sessions',
        { p_user_id: claims(a.session.access_token).sub },
        viewer.session.access_token,
      )
    ).status,
    403,
  );
  const uiTarget = (
    await db.query(
      "insert into auth.sessions(id,user_id,created_at,updated_at,aal) values(gen_random_uuid(),$1,now(),now(),'aal2') returning id",
      [claims(a.session.access_token).sub],
    )
  ).rows[0].id;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const proxyFailures = [];
    let closing = false;
    await context.route('https://erp-session-local.invalid/**', async (route) => {
      const url = new URL(route.request().url());
      const isAuth = url.pathname.startsWith('/auth/v1/');
      const endpoint =
        `http://${isAuth ? authHost : restHost}` +
        url.pathname.replace(isAuth ? '/auth/v1' : '/rest/v1', '') +
        url.search;
      try {
        const response = await route.fetch({ url: endpoint });
        await route.fulfill({ response });
      } catch {
        // Playwright transport errors include request Authorization headers. Never log them.
        if (!closing) proxyFailures.push(url.pathname);
        await route.abort().catch(() => {});
      }
    });
    await context.addInitScript(
      (session) => localStorage.setItem('sb-erp-session-local-auth-token', JSON.stringify(session)),
      a.session,
    );
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://127.0.0.1:18778/access.html#adminSessions');
    await expect(page.getByRole('heading', { name: 'Session Monitor', exact: true })).toBeVisible();
    await expect(page.getByText('This device', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
    await expect(page.locator('.sm-session')).toHaveCount(4);
    await page.screenshot({ path: '/tmp/session-monitor-desktop-live.png', fullPage: true });
    for (const width of [1024, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
    }
    await page.getByRole('button', { name: 'Hide menu', exact: true }).click();
    await page.screenshot({ path: '/tmp/session-monitor-mobile-live.png', fullPage: true });
    const revoke = page
      .locator('.sm-session')
      .filter({ has: page.getByText('This device', { exact: true }) })
      .getByRole('button', { name: /Revoke/ });
    await revoke.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: new RegExp(`Revoke .* ${uiTarget} `) }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm revocation', exact: true }).click();
    await expect(page.locator('.sm-session')).toHaveCount(3);
    assert.equal(
      (await db.query('select count(*) n from auth.sessions where id=$1', [uiTarget])).rows[0].n,
      '0',
    );
    await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('revoked');
    await expect(page.locator('.sm-session')).toHaveCount(1);
    await expect(page.locator('.sm-session .sm-status')).toHaveText('Revoked');
    assert.deepEqual(errors, []);
    assert.deepEqual(proxyFailures, []);
    closing = true;
    await context.unrouteAll({ behavior: 'wait' });
    await context.close();
    console.log(
      'PASS real-session desktop/tablet/mobile layout, current device, refresh, confirmation cancellation and real confirmed revocation',
    );
  } finally {
    await browser.close();
  }
  const refresh = await auth('/token?grant_type=refresh_token', {
    refresh_token: b.session.refresh_token,
  });
  assert.equal(claims(refresh.access_token).session_id, claims(b.session.access_token).session_id);
  const [revoke, racingRefresh] = await Promise.all([
    rpc(
      'revoke_sessions',
      {
        p_user_id: claims(refresh.access_token).sub,
        p_session_id: claims(refresh.access_token).session_id,
      },
      a.session.access_token,
    ),
    post(authHost, '/token?grant_type=refresh_token', { refresh_token: refresh.refresh_token }),
  ]);
  assert.ok([200, 400].includes(racingRefresh.status));
  if (racingRefresh.status === 200) {
    assert.equal((await rpc('session_monitor', {}, racingRefresh.data.access_token)).status, 403);
    assert.equal(
      (
        await post(authHost, '/token?grant_type=refresh_token', {
          refresh_token: racingRefresh.data.refresh_token,
        })
      ).status,
      400,
    );
  }
  assert.equal(revoke.status, 200);
  assert.equal(revoke.data, 1);
  assert.equal((await rpc('session_monitor', {}, refresh.access_token)).status, 403);
  assert.equal(
    (
      await post(authHost, '/token?grant_type=refresh_token', {
        refresh_token: refresh.refresh_token,
      })
    ).status,
    400,
  );
  assert.equal((await rpc('session_monitor', {}, a.session.access_token)).status, 200);
  const still = await auth('/token?grant_type=refresh_token', {
    refresh_token: a.session.refresh_token,
  });
  assert.equal((await rpc('session_monitor', {}, still.access_token)).status, 200);
  await db.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1", [
    claims(still.access_token).session_id,
  ]);
  const expired = await rpc('account_security', {}, still.access_token);
  assert.equal(expired.data.ready, false);
  await db.query('update auth.sessions set not_after=null where id=$1', [
    claims(still.access_token).session_id,
  ]);
  const linked = (
    await db.query('select employee_id,version from garments_access.app_user where user_id=$1', [
      claims(viewer.session.access_token).sub,
    ])
  ).rows[0];
  const disable = await rpc(
    'change_account_lifecycle',
    {
      p_action: 'deactivate',
      p_user_id: claims(viewer.session.access_token).sub,
      p_employee_id: linked.employee_id,
      p_expected_version: linked.version,
    },
    still.access_token,
  );
  assert.equal(disable.status, 204);
  assert.equal((await rpc('account_security', {}, viewer.session.access_token)).data.ready, false);
  assert.equal(
    (
      await db.query('select count(*) n from auth.sessions where user_id=$1', [
        claims(viewer.session.access_token).sub,
      ])
    ).rows[0].n,
    '0',
  );
  const all = await rpc(
    'revoke_sessions',
    { p_user_id: claims(still.access_token).sub },
    still.access_token,
  );
  assert.equal(all.status, 200);
  assert.ok(all.data >= 1);
  assert.equal((await rpc('session_monitor', {}, still.access_token)).status, 403);
  await db.query('update garments_access.app_user set is_active=false where user_id=$1', [
    claims(viewer.session.access_token).sub,
  ]);
  assert.equal((await rpc('account_security', {}, viewer.session.access_token)).data.ready, false);
  console.log(
    'PASS real multi-device password/TOTP, stable refresh session ID, individual revocation, unaffected sibling refresh, stale JWT denial, refresh-token denial, expiry, account-wide revocation and disabled-account denial',
  );
} finally {
  await db.end();
}
