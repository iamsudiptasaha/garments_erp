export function summarize(samples, failures, elapsedMs) {
  if (!samples.length || samples.some((n) => !Number.isFinite(n) || n < 0))
    throw Error('Latency samples must be finite nonnegative durations');
  if (!Number.isInteger(failures) || failures < 0 || !Number.isFinite(elapsedMs) || elapsedMs <= 0)
    throw Error('Invalid benchmark counts or duration');
  const sorted = samples.toSorted((a, b) => a - b);
  const percentile = (p) => sorted[Math.ceil(sorted.length * p) - 1];
  return {
    successes: samples.length,
    failures,
    failureRate: failures / (samples.length + failures),
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    throughputPerSecond: (samples.length * 1000) / elapsedMs,
  };
}

// Owner-approved operational policy, 6 December 2026. Preserve strict latency
// results separately; stress latency alone is diagnostic, never integrity errors.
export function capacityAcceptance(results, thinkMs, resourceSamplingErrors = 0) {
  if (![100, 1000].includes(thinkMs)) throw Error('Unknown workload profile');
  const complete =
    results.length === 4 &&
    results.every(
      (phase, index) =>
        phase.users === [15, 30, 50, 15][index] &&
        phase.requestedDurationMs === [30000, 30000, 30000, 300000][index] &&
        [
          'fabricRead',
          'productionRead',
          'billingRead',
          'stockRead',
          'colourWrite',
          'productionWrite',
        ].every((key) => Object.hasOwn(phase.metrics, key)) &&
        Object.keys(phase.reconciliation).length > 0,
    );
  const integrity =
    complete &&
    !resourceSamplingErrors &&
    results.every(
      (phase) =>
        Object.values(phase.metrics).every((m) => m.successes > 0 && m.failures === 0) &&
        Object.values(phase.reconciliation).every((value) => value === 0),
    );
  const strictLatency =
    complete && results.every((phase) => Object.values(phase.metrics).every((m) => m.pass));
  const operationalLatency =
    thinkMs === 100 ||
    (complete &&
      results.every(
        (phase) => phase.users === 50 || Object.values(phase.metrics).every((m) => m.pass),
      ));
  return { integrity, strictLatency, operationalPass: integrity && operationalLatency };
}
