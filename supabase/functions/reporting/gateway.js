/** @typedef {{type: 'string'|'integer', required?: boolean, acceptedValues?: (string|number)[], description: string}} Input */
/** @typedef {{rpc: string, parameters: Record<string, Input>, columns: {key: string, header: string, type: string}[]}} Report */
/** Preserve the hosted CSV contract, including string-only formula protection. */
export function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
function errorResponse(message, status) {
  return new Response(message, { status, headers: { 'Cache-Control': 'no-store' } });
}
/**
 * Only predefined RPCs and typed parameters from the reviewed registry are reachable.
 * @param {{reports: Record<string, Report>, token: ()=>string|undefined, rpc: (name:string, args:Record<string, unknown>)=>PromiseLike<{data:unknown,error:unknown}>}} dependencies
 */
export function createReportingHandler({ reports, token, rpc }) {
  return async (req) => {
    if (req.method !== 'GET') return errorResponse('Method not allowed', 405);
    const url = new URL(req.url);
    const supplied = url.searchParams.get('token');
    const expected = token();
    if (!expected || !supplied || supplied !== expected) return errorResponse('Unauthorized', 401);
    const name = url.searchParams.get('report');
    if (!name || !Object.hasOwn(reports, name)) return errorResponse('Unknown report', 404);
    const report = reports[name];
    const args = {};
    for (const [key, input] of Object.entries(report.parameters)) {
      const raw = url.searchParams.get(key);
      if (raw === null) {
        if (input.required) return errorResponse('Invalid report parameters', 400);
        continue;
      }
      let value = raw;
      if (input.type === 'integer') {
        if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))
          return errorResponse('Invalid report parameters', 400);
        value = Number(raw);
      } else if (input.type !== 'string') return errorResponse('Invalid report parameters', 400);
      if (input.acceptedValues && !input.acceptedValues.includes(value))
        return errorResponse('Invalid report parameters', 400);
      args[key] = value;
    }
    // Extra query parameters remain ignored, as in the hosted gateway.
    try {
      const { data, error } = await rpc(report.rpc, args);
      if (error || !Array.isArray(data)) return errorResponse('Report execution failed', 500);
      const csv = [
        report.columns.map(({ header }) => csvCell(header)).join(','),
        ...data.map((row) => report.columns.map(({ key }) => csvCell(row[key])).join(',')),
      ].join('\r\n');
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return errorResponse('Report execution failed', 500);
    }
  };
}
