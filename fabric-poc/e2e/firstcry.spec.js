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
  await expect(page.getByLabel('Generate diagnostic log file')).not.toBeChecked();
  await page.getByLabel('Generate diagnostic log file').check();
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
  for (const diagnosticMode of [false, true]) {
    await page.getByLabel('Generate diagnostic log file').setChecked(diagnosticMode);
    await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(matrix);
    await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toBeVisible({
      timeout: 60000,
    });
    for (const [label, count] of Object.entries(counts))
      await expect(page.getByRole('row', { name: label + ' ' + count, exact: true })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Output ZIP' }).click();
    const downloaded = await download;
    if (diagnosticMode)
      expect(verifyFirstcryDiagnostics(await downloaded.path(), counts['POs found']).replay).toBe(
        true,
      );
    await downloaded.saveAs(
      process.env.FIRSTCRY_MATRIX_OUTPUT ||
        testInfo.outputPath(diagnosticMode ? 'On-Output.zip' : 'Off-Output.zip'),
    );
    await expect(page.getByLabel('Processing log', { exact: true })).toHaveValue(/FAILED:/);
    await expect(page.getByLabel('Processing log', { exact: true })).toHaveValue(/WARNING:/);
  }
});

test('optional diagnostics, live logs and independent partial downloads', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/fabric.html#firstcryPOValidator');
  const option = page.getByLabel('Generate diagnostic log file');
  const consoleBox = page.getByLabel('Processing log', { exact: true });
  const jsonButton = page.getByRole('button', { name: 'Download Validation Diagnostics.json' });
  await expect(option).not.toBeChecked();
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(fixture);
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toBeVisible({
    timeout: 60000,
  });
  await expect(consoleBox).toHaveValue(/PASSED:.*order/i);
  await expect(jsonButton).toHaveCount(0);
  const offDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Output ZIP' }).click();
  const { execFileSync } = await import('node:child_process');
  execFileSync('python3', [
    '-c',
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert "Validation Diagnostics.json" not in z.namelist()',
    await (await offDownload).path(),
  ]);
  await option.check();
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(fixture);
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await expect(jsonButton).toBeVisible({ timeout: 60000 });
  let downloaded = page.waitForEvent('download');
  await jsonButton.click();
  let doc = JSON.parse(readFileSync(await (await downloaded).path(), 'utf8'));
  expect(doc.schema).toBe('firstcry.validation-diagnostics/1');
  expect(doc.diagnostics.complete).toBe(true);
  await expect(jsonButton).toBeVisible();
  // Read-only native textarea remains selectable/copyable, and new logs do not force scroll.
  await expect(consoleBox).toHaveAttribute('readonly', '');
  await consoleBox.evaluate((box) => {
    box.style.height = '40px';
  });
  expect(await consoleBox.evaluate((box) => box.scrollHeight > box.clientHeight)).toBe(true);
  await consoleBox.evaluate((box) => {
    box.scrollTop = 0;
    box.dispatchEvent(new Event('scroll', { bubbles: true }));
    box.select();
  });
  expect(await consoleBox.evaluate((box) => box.selectionEnd)).toBeGreaterThan(0);
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles({
    name: 'corrupt.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('bad'),
  });
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible({ timeout: 60000 });
  await expect(jsonButton).toBeVisible();
  downloaded = page.waitForEvent('download');
  await jsonButton.click();
  doc = JSON.parse(readFileSync(await (await downloaded).path(), 'utf8'));
  expect(doc.diagnostics.complete).toBe(false);
  expect(doc.termination.partial).toBe(true);
  await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toHaveCount(0);
  // Cancellation while loading retains the initial checkpoint without requiring worker packaging.
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(fixture);
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel processing' }).click();
  await expect(jsonButton).toBeVisible();
  downloaded = page.waitForEvent('download');
  await jsonButton.click();
  doc = JSON.parse(readFileSync(await (await downloaded).path(), 'utf8'));
  expect(doc.termination.reason).toBe('cancelled');
});

test('live console preserves manual scrolling and worker exceptions retain checkpoints', async ({
  page,
}) => {
  await page.goto('/fabric.html#firstcryPOValidator');
  await page.getByLabel('Generate diagnostic log file').check();
  await page.evaluate(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        window.processingTestWorker = this;
      }
    };
  });
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(fixture);
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await page.evaluate(() => {
    const worker = window.processingTestWorker;
    for (let i = 0; i < 100; i++)
      worker.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'progress',
            progress: {
              stage: 'Testing console',
              message: `PO ${i}: PASSED`,
              completed: i,
              total: 100,
            },
          },
        }),
      );
    worker.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'diagnostic',
          text: JSON.stringify({
            schema: 'firstcry.validation-diagnostics/1',
            values: [],
            diagnostics: {
              complete: false,
              stage: 'po_validation',
              documents: [{ source: 'order.xlsx' }],
            },
            termination: { error: { stage: 'output_packaging', type: 'OSError' } },
          }),
        },
      }),
    );
  });
  const consoleBox = page.getByLabel('Processing log', { exact: true });
  await expect(consoleBox).toHaveValue(/PO 99: PASSED/);
  await consoleBox.evaluate((box) => {
    box.scrollTop = 0;
    box.dispatchEvent(new Event('scroll', { bubbles: true }));
  });
  await page.evaluate(() =>
    window.processingTestWorker.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'progress',
          progress: {
            stage: 'Testing console',
            message: 'WARNING: unmatched hangtags',
            completed: 99,
            total: 100,
          },
        },
      }),
    ),
  );
  await expect(consoleBox).toHaveValue(/WARNING: unmatched hangtags/);
  expect(await consoleBox.evaluate((box) => box.scrollTop)).toBe(0);
  await page.evaluate(() =>
    window.processingTestWorker.dispatchEvent(
      new ErrorEvent('error', { message: 'Worker stopped' }),
    ),
  );
  await expect(page.getByRole('alert')).toContainText('Browser processing stopped');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Validation Diagnostics.json' }).click();
  const document = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  expect(document.diagnostics.documents[0].source).toBe('order.xlsx');
  expect(document.termination.partial).toBe(true);
  expect(document.termination.error.stage).toBe('output_packaging');
  await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toHaveCount(0);
});

test('worker startup failure independently downloads initial evidence', async ({ page }) => {
  await page.goto('/fabric.html#firstcryPOValidator');
  await page.getByLabel('Generate diagnostic log file').check();
  await page.evaluate(() => {
    window.Worker = class {
      constructor() {
        throw Error('Worker unavailable');
      }
    };
  });
  await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(fixture);
  await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Worker unavailable');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Validation Diagnostics.json' }).click();
  const document = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  expect(document.diagnostics.complete).toBe(false);
  expect(document.diagnostics.source_archive.filename).toBe('firstcry-synthetic.zip');
  expect(document.termination.reason).toBe('Worker unavailable');
  await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toHaveCount(0);
});

test('recursive discovery, renamed duplicates and colour evidence agree in both diagnostic modes', async ({
  page,
}) => {
  test.setTimeout(90000);
  const input = fileURLToPath(new URL('./fixtures/firstcry-discovery.zip', import.meta.url));
  const { execFileSync } = await import('node:child_process');
  await page.goto('/fabric.html#firstcryPOValidator');
  for (const enabled of [false, true]) {
    await page.getByLabel('Generate diagnostic log file').setChecked(enabled);
    await page.getByLabel('Input ZIP', { exact: true }).setInputFiles(input);
    await page.getByRole('button', { name: 'Process and validate', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Download Output ZIP' })).toBeVisible({
      timeout: 60000,
    });
    await expect(page.getByRole('row', { name: 'Passed 2', exact: true })).toBeVisible();
    const logs = page.getByLabel('Processing log', { exact: true });
    await expect(logs).toHaveValue(/DUPLICATE:/);
    await expect(logs).toHaveValue(/ASSOCIATED PO PDF:/);
    await expect(logs).toHaveValue(/COLOUR:.*Match=Yes/);
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Output ZIP' }).click();
    const path = await (await downloaded).path();
    if (enabled)
      expect(verifyFirstcryDiagnostics(path, 2, { pin1: '120', pin2: '125.50' }).replay).toBe(true);
    execFileSync('python3', [
      '-c',
      `
import sys,zipfile,json,io
with zipfile.ZipFile(sys.argv[1]) as z:
    names=z.namelist()
    assert sum('/PO/' in n and n.lower().endswith('.pdf') for n in names)==2
    assert sum('/Hangtags/' in n and n.lower().endswith('.pdf') for n in names)==2
    with zipfile.ZipFile(io.BytesIO(z.read('Unresolved Inputs/tags.zip'))) as original:
        assert original.read('pin9_100_corrupt.zip')==b'corrupt identified orphan'
    assert ('Validation Diagnostics.json' in names)==(sys.argv[2]=='true')
    if sys.argv[2]=='true':
        doc=json.loads(z.read('Validation Diagnostics.json'))
        assert doc['diagnostics']['execution_log']
`,
      path,
      String(enabled),
    ]);
  }
});

for (const diagnostics of [false, true]) {
  test(`processing console starts fresh for consecutive runs (diagnostics ${diagnostics})`, async ({
    page,
  }) => {
    await page.goto('/fabric.html#firstcryPOValidator');
    await page.evaluate(() => {
      window.logTestWorkers = [];
      window.Worker = class {
        constructor() {
          window.logTestWorkers.push(this);
        }
        postMessage() {}
        terminate() {}
      };
    });
    await page.getByLabel('Generate diagnostic log file').setChecked(diagnostics);
    const consoleBox = page.getByLabel('Processing log', { exact: true });
    const upload = page.getByLabel('Input ZIP', { exact: true });
    const start = page.getByRole('button', { name: 'Process and validate', exact: true });
    for (const outcome of ['complete', 'error', 'cancel']) {
      await upload.setInputFiles(fixture);
      await start.click();
      await page.waitForFunction(() => window.logTestWorkers.at(-1)?.onmessage);
      await page.evaluate((outcome) => {
        const worker = window.logTestWorkers.at(-1);
        worker.onmessage({
          data: { type: 'progress', progress: { stage: 'Validating', message: `OLD-${outcome}` } },
        });
      }, outcome);
      await expect(consoleBox).toHaveValue(new RegExp(`OLD-${outcome}`));
      await page.evaluate(() => {
        window.previousConsole = document.querySelector('.firstcry-console');
        window.previousConsole.select();
      });
      if (outcome === 'cancel') {
        await page.getByRole('button', { name: 'Cancel processing' }).click();
      } else {
        await page.evaluate((outcome) => {
          window.logTestWorkers.at(-1).onmessage({
            data:
              outcome === 'complete'
                ? { type: 'complete', counts: { PASS: 1 }, bytes: new Uint8Array([1]) }
                : { type: 'error', message: 'OLD-ERROR' },
          });
        }, outcome);
      }
      // Selecting a replacement keeps the previous evidence until processing starts.
      await upload.setInputFiles({
        name: 'next.zip',
        mimeType: 'application/zip',
        buffer: Buffer.from('test'),
      });
      await expect(consoleBox).toHaveValue(new RegExp(`OLD-${outcome}`));
      await start.click();
      await expect(consoleBox).toHaveValue('');
      expect(await page.evaluate(() => window.previousConsole.isConnected)).toBe(false);
      await page.waitForFunction(() => window.logTestWorkers.at(-1)?.onmessage);
      await page.evaluate(() => {
        const workers = window.logTestWorkers;
        // Late messages from the prior run and its buffered terminal log must stay out.
        workers.at(-2).onmessage({ data: { type: 'progress', progress: { message: 'STALE' } } });
        workers.at(-1).onmessage({ data: { type: 'progress', progress: { message: 'NEW-RUN' } } });
      });
      await expect(consoleBox).toHaveValue('NEW-RUN');
      await page.getByRole('button', { name: 'Cancel processing' }).click();
    }
  });
}
