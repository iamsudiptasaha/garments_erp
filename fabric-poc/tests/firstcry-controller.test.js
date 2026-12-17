import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentRun } from '../src/process-documents/controller.js';

function fixture(timeoutMs = 10000) {
  const workers = [],
    events = [];
  const run = createDocumentRun({
    timeoutMs,
    createWorker: () => {
      const worker = {
        terminated: 0,
        terminate() {
          this.terminated++;
        },
        postMessage(value) {
          this.input = value;
        },
      };
      workers.push(worker);
      return worker;
    },
    onProgress: (value) => events.push(['progress', value]),
    onComplete: (value) => events.push(['complete', value]),
    onError: (value) => events.push(['error', value]),
  });
  return { run, workers, events };
}
const input = { name: 'input.zip', size: 100 };
test('validates input before allocating a worker', () => {
  const { run, workers } = fixture();
  for (const file of [
    null,
    { name: 'input.pdf', size: 10 },
    { name: 'input.zip', size: 385 * 1024 ** 2 },
  ])
    assert.throws(() => run.start(file));
  assert.equal(workers.length, 0);
});
test('progress, completion and independent runs release their workers', () => {
  const { run, workers, events } = fixture();
  run.start(input);
  assert.throws(() => run.start(input));
  assert.equal(workers[0].input.file, input);
  workers[0].onmessage({ data: { type: 'progress', progress: { completed: 1 } } });
  workers[0].onmessage({ data: { type: 'complete', counts: { PASS: 1 } } });
  assert.equal(workers[0].terminated, 1);
  run.start(input);
  workers[0].onmessage({ data: { type: 'error', message: 'stale' } });
  assert.equal(events.length, 2);
  run.dispose();
  assert.equal(workers[1].terminated, 1);
});
test('cancel, Python failure and browser failure release resources', () => {
  for (const event of ['cancel', 'python', 'browser']) {
    const { run, workers, events } = fixture();
    run.start(input);
    if (event === 'cancel') run.dispose();
    if (event === 'python') workers[0].onmessage({ data: { type: 'error', message: 'bad ZIP' } });
    if (event === 'browser') workers[0].onerror();
    assert.equal(workers[0].terminated, 1);
    workers[0].onmessage({ data: { type: 'complete' } });
    assert.equal(events.length, event === 'cancel' ? 0 : 1);
  }
});
test('watchdog terminates a stalled worker', async () => {
  const { run, workers, events } = fixture(5);
  run.start(input);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(workers[0].terminated, 1);
  assert.match(events[0][1], /3-minute/);
});

test('diagnostic checkpoints arrive independently of completion and stop after disposal', () => {
  const workers = [],
    evidence = [];
  const run = createDocumentRun({
    createWorker: () => {
      const worker = {
        postMessage(data) {
          this.input = data;
        },
        terminate() {},
      };
      workers.push(worker);
      return worker;
    },
    onProgress() {},
    onComplete() {},
    onError() {},
    onDiagnostic: (text) => evidence.push(text),
  });
  run.start(input, true);
  assert.equal(workers[0].input.generateDiagnostics, true);
  workers[0].onmessage({ data: { type: 'diagnostic', text: '{"partial":true}' } });
  run.dispose();
  workers[0].onmessage({ data: { type: 'diagnostic', text: 'stale' } });
  assert.deepEqual(evidence, ['{"partial":true}']);
});

test('timeout keeps the last independently delivered evidence and rejects late results', async () => {
  const evidence = [],
    errors = [];
  const worker = {
    postMessage() {},
    terminate() {
      this.terminated = true;
    },
  };
  const run = createDocumentRun({
    createWorker: () => worker,
    timeoutMs: 5,
    onProgress() {},
    onComplete() {
      assert.fail('late result');
    },
    onDiagnostic: (text) => evidence.push(text),
    onError: (message) => errors.push(message),
  });
  run.start(input, true);
  worker.onmessage({ data: { type: 'diagnostic', text: '{"complete":false}' } });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(worker.terminated, true);
  assert.match(errors[0], /3-minute/);
  assert.deepEqual(evidence, ['{"complete":false}']);
  worker.onmessage({ data: { type: 'complete' } });
});

test('unreadable worker messages are explicit failures and release the worker', () => {
  const { run, workers, events } = fixture();
  run.start(input);
  workers[0].onmessageerror();
  assert.equal(workers[0].terminated, 1);
  assert.match(events[0][1], /Browser processing stopped/);
});
