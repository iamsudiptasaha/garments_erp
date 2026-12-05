import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const headerFile = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
const policy = headerFile.match(/^ {2}Content-Security-Policy: (.+)$/m)[1];
const framePolicy = headerFile.match(/^ {2}X-Frame-Options: (.+)$/m)[1];
test.beforeEach(async ({ page }) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Uses only local documents and synthetic responses');
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    return route.fulfill({
      response,
      headers: {
        ...response.headers(),
        'content-security-policy': policy,
        'x-frame-options': framePolicy,
      },
    });
  });
});

test('shipping CSP permits the existing grid and project API while blocking injected scripts and foreign connections', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.policyViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.policyViolations.push(event.effectiveDirective);
    });
  });
  await page.goto('/fabric.html#colours');
  await expect(page.getByRole('heading', { name: 'Colour library', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sheet', exact: true }).click();
  await expect(page.locator('.fortune-sheet-canvas').first()).toBeVisible();
  expect(await page.evaluate(() => window.policyViolations)).toEqual([]);
  await page.route('https://kidvckaicclqvtlddeyz.supabase.co/rest/v1/rpc/policy_probe', (route) =>
    route.fulfill({ json: { synthetic: true }, headers: { 'access-control-allow-origin': '*' } }),
  );
  expect(
    await page.evaluate(async () => {
      const response = await fetch(
        'https://kidvckaicclqvtlddeyz.supabase.co/rest/v1/rpc/policy_probe',
      );
      return response.ok && (await response.json()).synthetic;
    }),
  ).toBe(true);
  await page.evaluate(async () => {
    const script = document.createElement('script');
    script.textContent = 'window.injectedPolicyProbe = true';
    document.body.append(script);
    await fetch('https://unapproved.example.invalid/private').catch(() => {});
  });
  await expect.poll(() => page.evaluate(() => window.policyViolations)).toContain('connect-src');
  expect(await page.evaluate(() => window.injectedPolicyProbe)).toBeUndefined();
  expect(await page.evaluate(() => window.policyViolations)).toContain('script-src-elem');
});

test('shipping frame policy permits same-origin preview and blocks a foreign embedder', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await page.evaluate(() => {
    const frame = document.createElement('iframe');
    frame.title = 'Same origin acceptance';
    frame.src = '/fabric.html';
    document.body.append(frame);
  });
  await expect(
    page.frameLocator('iframe').getByRole('heading', { name: 'Overview', exact: true }),
  ).toBeVisible();
  const target = new URL('/fabric.html', page.url()).href;
  await page.route('http://127.0.0.2:18872/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<html><body><iframe title="Foreign embed" src="${target}"></iframe></body></html>`,
    }),
  );
  let served = 0;
  await page.route(target, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        'content-security-policy': policy,
        'x-frame-options': framePolicy,
      },
    });
    served++;
  });
  await page.goto('http://127.0.0.2:18872/', { waitUntil: 'domcontentloaded' });
  // Firefox does not emit a successful response event for a refused frame.
  // Prove the real policy-bearing response was supplied before testing refusal.
  await expect.poll(() => served).toBe(1);
  await expect.poll(() => page.frames().filter((frame) => frame.parentFrame()).length).toBe(1);
  if (testInfo.project.name === 'firefox') {
    // Refused Firefox frames have no document execution context.
    expect(
      page
        .frames()
        .filter((frame) => frame.parentFrame())
        .map((frame) => frame.url()),
    ).not.toContain(target);
  } else {
    await expect(
      page.frameLocator('iframe').getByRole('heading', { name: 'Overview', exact: true }),
    ).not.toBeVisible();
  }
});
