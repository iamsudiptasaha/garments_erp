import { createElement as h, useEffect, useId, useRef, useState } from 'react';
import { RecordPageHeading } from '../fabric/record-page.js';
import { createDocumentRun } from './controller.js';
import './styles.css';

export function FirstcryPOValidator({ canExport, authorize }) {
  const inputId = useId(),
    progressId = useId();
  const input = useRef(null),
    run = useRef(null),
    download = useRef(null),
    generation = useRef(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [progress, setProgress] = useState(null),
    [counts, setCounts] = useState(null);
  const [output, setOutput] = useState(null),
    [notice, setNotice] = useState('');
  function releaseDownload() {
    if (download.current) URL.revokeObjectURL(download.current);
    download.current = null;
  }
  function clearInput() {
    if (input.current) input.current.value = '';
  }
  useEffect(
    () => () => {
      generation.current++;
      run.current?.dispose();
      releaseDownload();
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
    setNotice('Processing cancelled. Temporary data released.');
  }
  async function process(event) {
    event.preventDefault();
    if (busy) return;
    const file = input.current?.files?.[0];
    const ticket = ++generation.current;
    releaseDownload();
    setOutput(null);
    setCounts(null);
    setError('');
    setNotice('');
    setBusy(true);
    setProgress({ stage: 'Checking access', completed: 0, total: 0 });
    try {
      if (!(await authorize('view')))
        throw Error('Your account no longer has access to this utility.');
      if (ticket !== generation.current) return;
      run.current = createDocumentRun({
        createWorker: () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
        onProgress: setProgress,
        onComplete: (result) => {
          clearInput();
          setBusy(false);
          setProgress(null);
          setCounts(result.counts);
          if (canExport) {
            download.current = URL.createObjectURL(
              new Blob([result.bytes], { type: 'application/zip' }),
            );
            setOutput(download.current);
          }
          setNotice(
            canExport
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
          setError(message);
        },
      });
      run.current.start(file);
    } catch (e) {
      if (ticket !== generation.current) return;
      run.current?.dispose();
      clearInput();
      setBusy(false);
      setProgress(null);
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
