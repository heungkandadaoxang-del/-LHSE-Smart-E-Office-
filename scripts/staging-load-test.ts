/**
 * LHSE Smart E-Office Enterprise V4.1 — Staging Concurrency & Latency Load Test.
 *
 * Simulates concurrent traffic for a 103-employee enterprise staging deployment against
 * the locally running Express server (default http://127.0.0.1:3000) without mutating
 * any business records.
 */

const BASE_URL = (process.env.LOAD_TEST_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const CONCURRENCY = Number(process.env.LOAD_TEST_CONCURRENCY || 20);
const TOTAL_REQUESTS = Number(process.env.LOAD_TEST_REQUESTS || 100);

interface EndpointSpec {
  name: string;
  path: string;
  expectedStatuses: number[];
}

const ENDPOINTS: EndpointSpec[] = [
  { name: 'SPA Root', path: '/', expectedStatuses: [200] },
  { name: 'Liveness /api/health', path: '/api/health', expectedStatuses: [200, 429] },
  { name: 'Readiness /api/ready', path: '/api/ready', expectedStatuses: [200, 429] },
  { name: 'Protected /api/erp/finance/dashboard (unauth)', path: '/api/erp/finance/dashboard', expectedStatuses: [401, 429] },
];

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function runBenchmark() {
  const latencies: number[] = [];
  const statusCounts = new Map<number, number>();
  let unexpectedErrors = 0;
  let nextIndex = 0;

  const startedAt = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= TOTAL_REQUESTS) break;
      const spec = ENDPOINTS[idx % ENDPOINTS.length];
      const t0 = performance.now();
      try {
        const res = await fetch(`${BASE_URL}${spec.path}`);
        await res.arrayBuffer();
        const elapsed = performance.now() - t0;
        latencies.push(elapsed);
        statusCounts.set(res.status, (statusCounts.get(res.status) ?? 0) + 1);
        if (!spec.expectedStatuses.includes(res.status)) {
          unexpectedErrors += 1;
        }
      } catch {
        unexpectedErrors += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const totalElapsedMs = performance.now() - startedAt;
  latencies.sort((a, b) => a - b);

  const summary = {
    target: BASE_URL,
    concurrency: CONCURRENCY,
    totalRequests: TOTAL_REQUESTS,
    completedRequests: latencies.length,
    unexpectedErrors,
    totalElapsedMs: Number(totalElapsedMs.toFixed(1)),
    throughputReqPerSec: Number(((latencies.length / totalElapsedMs) * 1000).toFixed(1)),
    latencyMs: {
      min: Number((latencies[0] ?? 0).toFixed(1)),
      p50: Number(percentile(latencies, 50).toFixed(1)),
      p95: Number(percentile(latencies, 95).toFixed(1)),
      p99: Number(percentile(latencies, 99).toFixed(1)),
      max: Number((latencies[latencies.length - 1] ?? 0).toFixed(1)),
    },
    httpStatusBreakdown: Object.fromEntries([...statusCounts.entries()].sort((a, b) => a[0] - b[0])),
  };

  console.log(JSON.stringify(summary, null, 2));
  if (unexpectedErrors > 0 || latencies.length === 0) {
    console.error(`FAILED [load:staging] unexpectedErrors=${unexpectedErrors}`);
    process.exit(1);
  }
  console.log('PASS [load:staging] Staging concurrency benchmark completed with zero unexpected errors.');
}

runBenchmark().catch((err) => {
  console.error('FAILED [load:staging]:', err);
  process.exit(1);
});
