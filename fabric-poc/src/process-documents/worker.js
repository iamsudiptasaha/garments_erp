import engine from './engine-lock.json';

async function readAsset(url) {
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok) throw Error('The document processor could not load. Reload and try again.');
  return new Uint8Array(await response.arrayBuffer());
}

self.onmessage = async ({ data: { file, generateDiagnostics = false } }) => {
  let py;
  const progress = (value) => self.postMessage({ type: 'progress', progress: value });
  try {
    progress({ stage: 'Loading document processor', completed: 0, total: 0 });
    const indexURL = new URL(`/firstcry/runtime/${engine.pyodideVersion}/`, self.location.origin)
      .href;
    const { loadPyodide } = await import(/* @vite-ignore */ indexURL + 'pyodide.mjs');
    py = await loadPyodide({ indexURL });
    await py.loadPackage(['python-calamine', 'pillow', 'charset-normalizer']);
    py.FS.mkdirTree('/wheels');
    for (const wheel of engine.wheels) {
      py.FS.writeFile(
        '/wheels/' + wheel.filename,
        await readAsset('/firstcry/wheels/' + wheel.filename),
      );
    }
    const engineBytes = await readAsset('/firstcry/engine-' + engine.sha256 + '.zip');
    const digest = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', engineBytes)),
      (n) => n.toString(16).padStart(2, '0'),
    ).join('');
    if (digest !== engine.sha256)
      throw Error('Document processor integrity check failed. Reload and try again.');
    py.FS.writeFile('/engine.zip', engineBytes);
    py.runPython(`
import sys, zipfile
from pathlib import Path
for wheel in Path('/wheels').glob('*.whl'):
    with zipfile.ZipFile(wheel) as archive:
        archive.extractall('/extra')
with zipfile.ZipFile('/engine.zip') as archive:
    archive.extractall('/engine')
sys.path[:0] = ['/engine', '/extra']
`);
    py.FS.mkdir('/mounted');
    py.FS.mount(py.FS.filesystems.WORKERFS, { files: [file] }, '/mounted');
    py.globals.set('_input_name', file.name);
    py.globals.set('_diagnostics_enabled', generateDiagnostics);
    py.globals.set('_diagnostic_checkpoint', (text) =>
      self.postMessage({ type: 'diagnostic', text }),
    );
    py.globals.set('_progress', (json) => progress(JSON.parse(json)));
    const result = JSON.parse(
      py.runPython(`
import json
from browser_adapter import process_zip
result = process_zip('/mounted/' + _input_name, '/run', lambda value: _progress(json.dumps(value)),
                     generate_diagnostics=bool(_diagnostics_enabled), diagnostic_callback=_diagnostic_checkpoint)
json.dumps(result)
`),
    );
    const bytes = py.FS.readFile(result.output_path);
    py.runPython("import shutil\nshutil.rmtree('/run')");
    py.FS.unmount('/mounted');
    self.postMessage(
      { type: 'complete', counts: result.counts, resources: result.resources, bytes: bytes.buffer },
      [bytes.buffer],
    );
  } catch (error) {
    const message =
      String(error).split('\n').filter(Boolean).at(-1) || 'Document processing failed.';
    self.postMessage({ type: 'error', message });
  } finally {
    // The parent always terminates this dedicated worker, including on timeout,
    // navigation, revoked access or cancellation. MEMFS is never synced to disk.
    self.close();
  }
};
