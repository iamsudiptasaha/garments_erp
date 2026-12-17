// Shared Auth maintenance is independent of document processing. Keep this
// exception exact: neither document identity/bytes nor arbitrary writes qualify.
export function isSessionObservation(request, origin) {
  const url = new URL(request.url);
  if (url.origin !== origin || url.pathname !== '/rest/v1/rpc/erp_observe_session') return false;
  const body = request.body;
  const valid =
    !url.search &&
    !url.hash &&
    !url.username &&
    !url.password &&
    request.method === 'POST' &&
    body &&
    !Array.isArray(body) &&
    Object.keys(body).sort().join(',') === 'p_browser,p_os,p_type' &&
    ['browser', 'computer', 'mobile', 'tablet'].includes(body.p_type) &&
    ['Unknown', 'Android', 'iPadOS', 'iOS', 'Windows', 'macOS', 'Linux'].includes(body.p_os) &&
    ['Unknown browser', 'Edge', 'Firefox', 'Chrome', 'Safari'].includes(body.p_browser);
  if (!valid) throw Error('Invalid shared session-observation payload; document data is forbidden');
  return true;
}
