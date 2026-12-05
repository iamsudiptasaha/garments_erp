import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from './readiness-metrics.mjs';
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
