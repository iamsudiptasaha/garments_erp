// Best-effort categories only: no hardware names, fingerprint or interaction history.
export function deviceMetadata(agent = navigator.userAgent) {
  const type = /iPad|Tablet|Android(?!.*Mobile)/i.test(agent)
    ? 'tablet'
    : /Mobi|iPhone/i.test(agent)
      ? 'mobile'
      : /Windows|Macintosh|X11|Linux/i.test(agent)
        ? 'computer'
        : 'browser';
  const os = /Android/i.test(agent)
    ? 'Android'
    : /iPad/i.test(agent)
      ? 'iPadOS'
      : /iPhone/i.test(agent)
        ? 'iOS'
        : /Windows/i.test(agent)
          ? 'Windows'
          : /Macintosh/i.test(agent)
            ? 'macOS'
            : /Linux/i.test(agent)
              ? 'Linux'
              : 'Unknown';
  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /Firefox\/|FxiOS\//.test(agent)
      ? 'Firefox'
      : /Chrome\/|CriOS\//.test(agent)
        ? 'Chrome'
        : /Safari\//.test(agent)
          ? 'Safari'
          : 'Unknown browser';
  return { p_type: type, p_os: os, p_browser: browser };
}
export function startSessionActivity(client) {
  let last = 0,
    pending = false,
    stopped = false;
  const observe = async () => {
    if (stopped || pending || document.visibilityState !== 'visible' || Date.now() - last < 300000)
      return;
    pending = true;
    try {
      const { error } = await client.rpc('erp_observe_session', deviceMetadata());
      if (!error) last = Date.now();
    } catch {
      // Activity must not interrupt the requested ERP workflow; retry on the next navigation.
    } finally {
      pending = false;
    }
  };
  // Observe navigation and return to the workspace; no periodic presence heartbeat.
  const navigation = () => void observe();
  window.addEventListener('focus', navigation);
  window.addEventListener('popstate', navigation);
  window.addEventListener('hashchange', navigation);
  window.addEventListener('erp-navigation', navigation);
  document.addEventListener('visibilitychange', navigation);
  void observe();
  return () => {
    stopped = true;
    window.removeEventListener('focus', navigation);
    window.removeEventListener('popstate', navigation);
    window.removeEventListener('hashchange', navigation);
    window.removeEventListener('erp-navigation', navigation);
    document.removeEventListener('visibilitychange', navigation);
  };
}
