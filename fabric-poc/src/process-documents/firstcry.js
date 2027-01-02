import { createElement as h, useEffect, useId, useRef, useState } from 'react';
import { RecordPageHeading } from '../fabric/record-page.js';
import { createDocumentRun } from './controller.js';
import engine from './engine-lock.json';
import './styles.css';

export function FirstcryPOValidator({ canExport, authorize }) {
  const inputId = useId(),
    progressId = useId(),
    diagnosticId = useId(),
    logId = useId();
  const input = useRef(null),
    run = useRef(null),
    download = useRef(null),
    diagnosticDownload = useRef(null),
    generation = useRef(0),
    evidence = useRef(null),
    exportAllowed = useRef(canExport),
    consoleBox = useRef(null),
    followLogs = useRef(true),
    logBuffer = useRef([]),
    logTimer = useRef(null);
  const [generateDiagnostics, setGenerateDiagnostics] = useState(false),
    [diagnosticReady, setDiagnosticReady] = useState(false),
    [logRun, setLogRun] = useState(0),
    [logs, setLogs] = useState([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [progress, setProgress] = useState(null),
    [counts, setCounts] = useState(null);
  const [output, setOutput] = useState(null),
    [notice, setNotice] = useState('');
  exportAllowed.current = canExport;
  function appendLog(message) {
    logBuffer.current.push(String(message));
    if (logTimer.current !== null) return;
    // Hundreds of file messages must not trigger a textarea layout per message.
    logTimer.current = setTimeout(() => {
      logTimer.current = null;
      const messages = logBuffer.current;
      logBuffer.current = [];
      setLogs((previous) => [...previous, ...messages].slice(-5000));
    }, 100);
  }
  function finishEvidence(reason) {
    if (evidence.current && reason) {
      const document = JSON.parse(evidence.current);
      document.termination = {
        ...document.termination,
        reason,
        partial: true,
        evidence: 'Last received checkpoint; later work may be absent.',
      };
      evidence.current = JSON.stringify(document);
    }
    setDiagnosticReady(Boolean(evidence.current));
  }
  useEffect(() => {
    if (consoleBox.current && followLogs.current)
      consoleBox.current.scrollTop = consoleBox.current.scrollHeight;
  }, [logs]);
  useEffect(() => {
    if (!canExport) {
      evidence.current = null;
      setDiagnosticReady(false);
      releaseDownload();
      setOutput(null);
    }
  }, [canExport]);
  function releaseDownload() {
    if (diagnosticDownload.current) URL.revokeObjectURL(diagnosticDownload.current);
    diagnosticDownload.current = null;
    if (download.current) URL.revokeObjectURL(download.current);
    download.current = null;
  }
  function clearInput() {
    if (input.current) input.current.value = '';
  }
  useEffect(
    () => () => {
      generation.current++;
      clearTimeout(logTimer.current);
      logBuffer.current = [];
      run.current?.dispose();
      releaseDownload();
      evidence.current = null;
      clearInput();
    },
    [],
  );
  function cancel() {
    generation.current++;
    run.current?.dispose();
    run.current = null;
    clearInput();
    releaseDownload();
    setOutput(null);
    setBusy(false);
    setProgress(null);
    finishEvidence('cancelled');
    appendLog('CANCELLED: Processing stopped. Temporary documents released.');
    setNotice(
      'Processing cancelled. Temporary documents released. Available diagnostic evidence can be downloaded.',
    );
  }
  async function process(event) {
    event.preventDefault();
    if (busy) return;
    const file = input.current?.files?.[0];
    const ticket = ++generation.current;
    releaseDownload();
    setOutput(null);
    setCounts(null);
    evidence.current = null;
    setDiagnosticReady(false);
    if (generateDiagnostics && canExport)
      evidence.current = JSON.stringify({
        schema: 'firstcry.validation-diagnostics/1',
        values: [],
        reference_format: 'An object containing only $ref is an index into values.',
        diagnostics: {
          software: { version: engine.version, revision: engine.revision },
          source_archive: { filename: file?.name, size: file?.size },
          stage: 'processor_loading',
          complete: false,
          documents: [],
          errors: [],
        },
      });
    clearTimeout(logTimer.current);
    logTimer.current = null;
    logBuffer.current = [];
    setLogs([]);
    // Reset native textarea state as well as React's text and pending log batch.
    setLogRun(ticket);
    followLogs.current = true;
    setError('');
    setNotice('');
    setBusy(true);
    setProgress({ stage: 'Checking access', completed: 0, total: 0 });
    let viewAuthorized = false;
    try {
      if (!(await authorize('view')))
        throw Error('Your account no longer has access to this utility.');
      viewAuthorized = true;
      if (ticket !== generation.current) return;
      run.current = createDocumentRun({
        createWorker: () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
        onProgress: (value) => {
          setProgress((previous) =>
            previous &&
            previous.stage === value.stage &&
            previous.completed === value.completed &&
            previous.total === value.total
              ? previous
              : value,
          );
          appendLog(value.message || `${value.stage} ${value.completed || 0}/${value.total || 0}`);
        },
        onDiagnostic: (text) => {
          if (exportAllowed.current) evidence.current = text;
        },
        onComplete: (result) => {
          clearInput();
          setBusy(false);
          setProgress(null);
          setCounts(result.counts);
          finishEvidence();
          appendLog('COMPLETE: Validation and reporting finished.');
          if (exportAllowed.current) {
            download.current = URL.createObjectURL(
              new Blob([result.bytes], { type: 'application/zip' }),
            );
            setOutput(download.current);
          }
          setNotice(
            exportAllowed.current
              ? 'Validation complete. Download the Output ZIP before leaving this page.'
              : 'Validation complete. Export permission is required to download the Output ZIP.',
          );
        },
        onError: (message) => {
          clearInput();
          releaseDownload();
          setOutput(null);
          setBusy(false);
          setProgress(null);
          finishEvidence(message);
          appendLog(`ERROR: ${message}`);
          setError(message);
        },
      });
      run.current.start(file, generateDiagnostics);
    } catch (e) {
      if (ticket !== generation.current) return;
      run.current?.dispose();
      if (viewAuthorized) finishEvidence(e.message);
      else evidence.current = null;
      clearInput();
      setBusy(false);
      setProgress(null);
      appendLog(`ERROR: ${e.message}`);
      setError(e.message);
    }
  }
  async function saveDiagnostics() {
    const ticket = generation.current;
    try {
      if (!canExport || !(await authorize('export')))
        throw Error('Export permission is required. Temporary downloads have been released.');
      if (ticket !== generation.current || !evidence.current) return;
      const url = URL.createObjectURL(new Blob([evidence.current], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Validation Diagnostics.json';
      link.click();
      // Keep the URL until a new run/unmount so the browser can consume the bytes.
      diagnosticDownload.current && URL.revokeObjectURL(diagnosticDownload.current);
      diagnosticDownload.current = url;
    } catch (e) {
      evidence.current = null;
      setDiagnosticReady(false);
      releaseDownload();
      setOutput(null);
      setError(e.message);
    }
  }
  async function saveOutput() {
    const ticket = generation.current;
    try {
      if (!canExport || !(await authorize('export')))
        throw Error('Export permission is required. The temporary download has been released.');
      if (ticket !== generation.current || !download.current) return;
      const link = document.createElement('a');
      link.href = download.current;
      link.download = 'Output.zip';
      link.click();
      setNotice('Output ZIP downloaded. You can download it again until you start another run.');
    } catch (e) {
      evidence.current = null;
      setDiagnosticReady(false);
      releaseDownload();
      setOutput(null);
      setError(e.message);
    }
  }
  return h(
    'section',
    { 'aria-label': 'Firstcry PO Validator' },
    h(RecordPageHeading, {
      eyebrow: 'Process Documents',
      title: 'Firstcry PO Validator',
      description: 'Validate purchase orders and hangtags, then download organized documents.',
    }),
    h(
      'form',
      { onSubmit: process, className: 'fabric-line', 'aria-label': 'Validate Firstcry documents' },
      h(
        'div',
        { className: 'fabric-fields' },
        h(
          'label',
          { htmlFor: inputId },
          'Input ZIP',
          h('input', {
            ref: input,
            id: inputId,
            name: 'inputZip',
            type: 'file',
            accept: '.zip,application/zip',
            required: true,
            disabled: busy,
            'aria-describedby': inputId + '-help',
            onChange: () => {
              setError('');
            },
          }),
        ),
      ),
      h(
        'p',
        { id: inputId + '-help', className: 'phase-note' },
        'Up to 100 POs and 384 MiB per ZIP. Large batches need desktop-class memory. Files stay in this browser; each run starts fresh.',
      ),
      h(
        'label',
        { htmlFor: diagnosticId, className: 'firstcry-diagnostic-option' },
        h('input', {
          id: diagnosticId,
          type: 'checkbox',
          checked: generateDiagnostics,
          disabled: busy,
          onChange: (event) => setGenerateDiagnostics(event.target.checked),
        }),
        'Generate diagnostic log file',
      ),
      h(
        'div',
        { className: 'editor-actions' },
        h(
          'button',
          { type: 'submit', className: output ? '' : 'primary', disabled: busy },
          busy ? 'Processing…' : 'Process and validate',
        ),
        busy && h('button', { type: 'button', onClick: cancel }, 'Cancel processing'),
      ),
    ),
    progress &&
      h(
        'div',
        { className: 'fabric-line' },
        h('label', { htmlFor: progressId }, progress.stage),
        h('progress', {
          id: progressId,
          max: progress.total || 1,
          value: progress.total ? progress.completed : undefined,
        }),
        h(
          'p',
          { role: 'status' },
          progress.total ? `${progress.completed} of ${progress.total}` : progress.stage,
        ),
      ),
    h('label', { htmlFor: logId }, 'Processing log'),
    h('textarea', {
      key: logRun,
      id: logId,
      ref: consoleBox,
      className: 'firstcry-console',
      readOnly: true,
      rows: 10,
      value: logs.join('\n'),
      spellCheck: false,
      onScroll: (event) => {
        const box = event.currentTarget;
        followLogs.current = box.scrollHeight - box.scrollTop - box.clientHeight < 8;
      },
    }),
    diagnosticReady &&
      canExport &&
      !busy &&
      h(
        'div',
        { className: 'editor-actions' },
        h(
          'button',
          { type: 'button', onClick: saveDiagnostics },
          'Download Validation Diagnostics.json',
        ),
      ),
    error && h('p', { role: 'alert', className: 'form-error' }, error),
    notice && !counts && h('p', { role: 'status' }, notice),
    counts &&
      h(
        'div',
        {
          role: 'region',
          'aria-label': 'Validation results',
          className: 'firstcry-results',
          tabIndex: 0,
        },
        h(
          'div',
          { className: 'fabric-line firstcry-result-heading' },
          h(
            'div',
            null,
            h('h2', null, 'Validation complete'),
            h('p', { role: 'status', className: 'phase-note' }, notice),
          ),
          output &&
            h(
              'button',
              { type: 'button', className: 'primary', onClick: saveOutput },
              'Download Output ZIP',
            ),
        ),
        h(
          'div',
          { className: 'lab-record-table-wrap' },
          h(
            'table',
            { className: 'lab-record-table' },
            h('caption', null, 'Validation summary'),
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                h('th', { scope: 'col' }, 'Measure'),
                h('th', { scope: 'col' }, 'Count'),
              ),
            ),
            h(
              'tbody',
              null,
              Object.entries(counts).map(([label, value]) =>
                h('tr', { key: label }, h('th', { scope: 'row' }, label), h('td', null, value)),
              ),
            ),
          ),
        ),
      ),
  );
}
