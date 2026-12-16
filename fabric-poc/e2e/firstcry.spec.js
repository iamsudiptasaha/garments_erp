import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
const fixture = fileURLToPath(new URL('./fixtures/firstcry-synthetic.zip', import.meta.url));

test('FirstCry ERP page runs the shared engine and releases its download', async ({ page }) => {
  test.setTimeout(90000);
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
  await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toHaveCount(0);
  await expect(page.getByLabel('Input ZIP', { exact: true })).toHaveValue('');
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
