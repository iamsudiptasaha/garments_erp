export function summarize(samples, failures, elapsedMs) {
  if (!samples.length || samples.some((n) => !Number.isFinite(n) || n < 0))
    throw Error('Latency samples must be finite nonnegative durations');
  if (!Number.isInteger(failures) || failures < 0 || !Number.isFinite(elapsedMs) || elapsedMs <= 0)
    throw Error('Invalid benchmark counts or duration');
  const sorted = [...samples].sort((a, b) => a - b);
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
