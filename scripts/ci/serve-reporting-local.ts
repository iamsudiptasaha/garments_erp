import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import reports from '../../supabase/functions/reporting/reports.json' with { type: 'json' };
import { createReportingHandler } from '../../supabase/functions/reporting/gateway.js';
const runtime = JSON.parse(await Deno.readTextFile('/tmp/erp-test-runtime.json'));
const url = new URL(runtime.API_URL);
if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw Error('Local test API required');
const client = createClient(url.href, runtime.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
Deno.serve(
  { hostname: '127.0.0.1', port: 55426 },
  createReportingHandler({
    reports,
    token: () => 'synthetic-reporting-test',
    rpc: (name: string, args: Record<string, unknown>) => client.rpc(name, args),
  }),
);
