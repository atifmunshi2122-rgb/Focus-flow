/**
 * Strict pure decision guard for single-shot Local-to-Cloud AI failover.
 *
 * Cloud fallback is permitted AT MOST ONCE and ONLY when ALL hold:
 * 1. Local AI is paired and selected (`usedLocalBridge === true`).
 * 2. Fallback has not already been attempted (`fallbackAttempted === false`).
 * 3. User has not cancelled (`aborted === false`).
 * 4. No assistant content has arrived (`hasPartialContent === false`).
 * 5. NO HTTP Response was received from the local bridge (`receivedHttpResponse === false`).
 * 6. Failure is positively identified as a bridge connection/network error (`isConnectionError === true`).
 *
 * NEVER falls back for HTTP 400, 401, 403, 404, 422, 502, 503, 504,
 * post-response stream disconnects, partial streams, or ambiguous errors.
 */
export function isLocalBridgeConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  if (e.name === 'AbortError') return false;
  // Standard browser fetch() rejects with TypeError when a loopback endpoint is unreachable
  // or connection is refused before any HTTP Response is received.
  if (err instanceof TypeError) return true;
  if (e.name === 'TypeError') return true;
  const msg = String(e.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('econnrefused') ||
    msg.includes('load failed')
  );
}

export function shouldFallbackLocalToCloud(params: {
  usedLocalBridge: boolean;
  fallbackAttempted: boolean;
  aborted: boolean;
  hasPartialContent: boolean;
  receivedHttpResponse: boolean;
  isConnectionError: boolean;
}): boolean {
  if (!params.usedLocalBridge) return false;
  if (params.fallbackAttempted) return false;
  if (params.aborted) return false;
  if (params.hasPartialContent) return false;
  if (params.receivedHttpResponse) return false;
  return params.isConnectionError === true;
}
