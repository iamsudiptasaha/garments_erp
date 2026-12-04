import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import reports from './reports.json' with { type: 'json' };
import { createReportingHandler } from './gateway.js';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
Deno.serve(
  createReportingHandler({
    reports,
    token: () => Deno.env.get('REPORTING_ACCESS_TOKEN'),
    rpc: (name: string, args: Record<string, unknown>) => supabase.rpc(name, args),
  }),
);
