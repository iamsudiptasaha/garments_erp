import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { verifyFirstcryDiagnostics } from '../../scripts/ci/verify-firstcry-diagnostics.mjs';
const fixture = fileURLToPath(new URL('./fixtures/firstcry-synthetic.zip', import.meta.url));

test('FirstCry ERP page retains repeat downloads until a new run starts', async ({ page }) => {
  test.setTimeout(90000);
  await page.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    const urls = new Set();
    window.firstcryDownloadURLs = urls;
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revoke(url);
    };
  });
  await page.goto('/fabric.html#firstcryPOValidator');
  await expect(
    page.getByRole('heading', { name: 'Firstcry PO Validator', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(fixture);
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toBeVisible({
    timeout: 60000,
  });
  await expect(page.getByRole('row', { name: 'Passed 1', exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Output ZIP' }).click();
  expect((await download).suggestedFilename()).toBe('Output.zip');
  const results = page.getByRole('region', { name: 'Validation results' });
  await expect(results.getByRole('button', { name: 'Download Output ZIP' })).toBeVisible();
  await expect(page.getByLabel('Input ZIP', { exact: true })).toHaveValue('');
  const firstPath = await (await download).path();
  expect(verifyFirstcryDiagnostics(firstPath, 1).replay).toBe(true);
  const again = page.waitForEvent('download');
  await results.getByRole('button', { name: 'Download Output ZIP' }).click();
  expect(readFileSync(await (await again).path()).equals(readFileSync(firstPath))).toBe(true);
  expect(await page.evaluate(() => window.firstcryDownloadURLs.size)).toBe(1);
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(fixture);
  expect(await page.evaluate(() => window.firstcryDownloadURLs.size)).toBe(1);
  await expect(results.getByRole('button', { name: 'Download Output ZIP' })).toBeVisible();
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const button = await results.getByRole('button', { name: 'Download Output ZIP' }).boundingBox();
    expect(button.x).toBeGreaterThanOrEqual(0);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `/tmp/firstcry-download-${width}.png`, fullPage: true });
  }
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toHaveCount(0);
  expect(await page.evaluate(() => window.firstcryDownloadURLs.size)).toBe(0);
  await page.getByRole('button', { name: 'Cancel processing' }).click();
  await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toHaveCount(0);
});

test('shared ERP engine accounts for ambiguous inputs and preserves every validation rule', async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  const matrix = fileURLToPath(new URL('./fixtures/firstcry-reconciliation.zip', import.meta.url));
  const counts = JSON.parse(
    readFileSync(new URL('./fixtures/firstcry-reconciliation-counts.json', import.meta.url)),
  );
  await page.goto('/fabric.html#firstcryPOValidator');
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(matrix);
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toBeVisible({
    timeout: 60000,
  });
  for (const [label, count] of Object.entries(counts))
    await expect(page.getByRole('row', { name: label + ' ' + count, exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Output ZIP' }).click();
  await (
    await download
  ).saveAs(process.env.FIRSTCRY_MATRIX_OUTPUT || testInfo.outputPath('Output.zip'));
});
