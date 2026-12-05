// Retain a request identity until a definite response; the database owns replay validation.
const pendingByClient = new WeakMap();
export async function reviewedRequest(client, method, args) {
  let pending = pendingByClient.get(client);
  if (!pending) pendingByClient.set(client, (pending = new Map()));
  const session = client.auth ? await client.auth.getSession() : null;
  const actor = session?.data?.session?.user?.id;
  const signature = JSON.stringify([actor || null, method, args]);
  const digest = [
    ...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature))),
  ]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  const storageKey = actor ? `erp.reviewed-request.${actor}.${digest}` : null;
  let stored;
  try {
    stored = storageKey && sessionStorage.getItem(storageKey);
  } catch {
    /* Storage may be unavailable. */
  }
  const id = pending.get(signature) || stored || crypto.randomUUID();
  pending.set(signature, id);
  try {
    if (storageKey) sessionStorage.setItem(storageKey, id);
  } catch {
    /* In-memory retries remain available. */
  }
  let result;
  try {
    result = await client.rpc(method, { ...args, p_request_id: id });
  } catch (error) {
    result = { error: { message: error.message } };
  }
  if (!result.error) {
    pending.delete(signature);
    try {
      if (storageKey) sessionStorage.removeItem(storageKey);
    } catch {
      /* No storage. */
    }
  } else if (!/^[0-9A-Z]{5}$/.test(result.error.code || ''))
    result.error = {
      ...result.error,
      message: `${result.error.message} Outcome uncertain (request ${id}). Retry the same submitted values to reconcile safely.`,
    };
  return result;
}
