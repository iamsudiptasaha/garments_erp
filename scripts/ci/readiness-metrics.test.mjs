import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, capacityAcceptance } from './readiness-metrics.mjs';
test('readiness metrics use nearest-rank percentiles and include failures in failure rate', () => {
  const samples = Array.from({ length: 100 }, (_, i) => 100 - i);
  const result = summarize(samples, 25, 2000);
  assert.deepEqual(result, {
    successes: 100,
    failures: 25,
    failureRate: 0.2,
    p50Ms: 50,
    p95Ms: 95,
    p99Ms: 99,
    throughputPerSecond: 50,
  });
  assert.equal(samples[0], 100);
});
test('invalid or absent measurements cannot become passing benchmark evidence', () => {
  for (const samples of [[], [NaN], [-1], [Infinity]])
    assert.throws(() => summarize(samples, 0, 100));
  assert.throws(() => summarize([1], -1, 100));
  assert.throws(() => summarize([1], 0, 0));
});

test('operational capacity preserves stress failures and rejects integrity or recovery failures', () => {
  const phases = [15, 30, 50, 15].map((users, index) => ({
    users,
    requestedDurationMs: index === 3 ? 300000 : 30000,
    metrics: Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [String(i), { successes: 10, failures: 0, pass: true }]),
    ),
    reconciliation: { unexpectedStates: 0, reloadFailures: 0 },
  }));
  phases[2].metrics[0].pass = false;
  assert.deepEqual(capacityAcceptance(phases, 1000), {
    integrity: true,
    strictLatency: false,
    operationalPass: true,
  });
  phases[1].metrics[0].pass = false;
  assert.equal(capacityAcceptance(phases, 1000).operationalPass, false);
  assert.equal(capacityAcceptance(phases, 100).operationalPass, true);
  phases[2].metrics[0].failures = 1;
  assert.equal(capacityAcceptance(phases, 100).operationalPass, false);
  phases[2].metrics[0].failures = 0;
  phases[3].reconciliation.reloadFailures = 1;
  assert.equal(capacityAcceptance(phases, 100).operationalPass, false);
  phases[3].reconciliation.reloadFailures = 0;
  assert.equal(capacityAcceptance(phases, 100, 1).operationalPass, false);
  assert.equal(capacityAcceptance(phases.slice(0, 3), 100).operationalPass, false);
});
