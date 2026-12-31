/**
 * FocusFlow Frontend API Request Policy
 *
 * Centralizes bounded timeouts, caller AbortSignal composition, listener/timer cleanup,
 * and typed error normalization without breaking existing callers' `status` / `code` contract.
 * Non-idempotent mutations (POST/PUT/PATCH/DELETE) are NEVER auto-retried.
 */

export const DEFAULT_API_TIMEOUT_MS = 10_000;
export const INTEGRATION_API_TIMEOUT_MS = 20_000;

export type ApiErrorCategory = 'TIMEOUT' | 'ABORTED' | 'NETWORK' | 'HTTP' | 'PARSE';

export interface ApiRequestPolicy {
  timeoutMs?: number;
  signal?: AbortSignal;
  retry?: 'never' | 'safe-read-only';
  requestId?: string;
}

export interface ApiRequestError extends Error {
  status?: number;
  code?: string;
  data?: unknown;
  category: ApiErrorCategory;
  requestId?: string;
  timeoutMs?: number;
}

const LONG_RUNNING_ENDPOINT_PREFIXES = [
  '/sheets/',
  '/sheet-hub/',
  '/son-gemini/',
  '/backup/',
  '/google-calendar/',
];

export function resolveEndpointTimeoutMs(endpoint: string, explicitTimeoutMs?: number): number {
  if (typeof explicitTimeoutMs === 'number' && Number.isFinite(explicitTimeoutMs) && explicitTimeoutMs > 0) {
    return explicitTimeoutMs;
  }
  const normalized = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  if (LONG_RUNNING_ENDPOINT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return INTEGRATION_API_TIMEOUT_MS;
  }
  return DEFAULT_API_TIMEOUT_MS;
}

export function createApiRequestError(
  message: string,
  details: {
    category: ApiErrorCategory;
    status?: number;
    code?: string;
    data?: unknown;
    requestId?: string;
    timeoutMs?: number;
  }
): ApiRequestError {
  const err = new Error(message) as ApiRequestError;
  err.name = 'ApiRequestError';
  err.category = details.category;
  if (details.status !== undefined) err.status = details.status;
  if (details.code !== undefined) err.code = details.code;
  if (details.data !== undefined) err.data = details.data;
  if (details.requestId !== undefined) err.requestId = details.requestId;
  if (details.timeoutMs !== undefined) err.timeoutMs = details.timeoutMs;
  return err;
}

function isSafeRetryableMethod(method?: string): boolean {
  const normalized = (method || 'GET').toUpperCase();
  return normalized === 'GET' || normalized === 'HEAD';
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(
        createApiRequestError('Request was cancelled.', {
          category: 'ABORTED',
          code: 'API_ABORTED',
        })
      );
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(
        createApiRequestError('Request was cancelled.', {
          category: 'ABORTED',
          code: 'API_ABORTED',
        })
      );
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function executeSingleFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  callerSignal?: AbortSignal
): Promise<Response> {
  if (callerSignal?.aborted) {
    throw createApiRequestError('Request was cancelled.', {
      category: 'ABORTED',
      code: 'API_ABORTED',
    });
  }

  const controller = new AbortController();
  let timedOut = false;
  let callerAborted = false;

  const onCallerAbort = () => {
    callerAborted = true;
    controller.abort();
  };

  if (callerSignal) {
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (callerAborted || callerSignal?.aborted) {
      throw createApiRequestError('Request was cancelled.', {
        category: 'ABORTED',
        code: 'API_ABORTED',
      });
    }
    if (timedOut) {
      throw createApiRequestError(`Request timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`, {
        category: 'TIMEOUT',
        code: 'API_TIMEOUT',
        timeoutMs,
      });
    }
    const message = err instanceof Error && err.message ? err.message : 'Network request failed.';
    throw createApiRequestError(message, {
      category: 'NETWORK',
      code: 'API_NETWORK_ERROR',
    });
  } finally {
    clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

/**
 * Executes `fetch` with bounded timeout and composed caller AbortSignal.
 * Never retries non-idempotent mutations (POST/PUT/PATCH/DELETE).
 */
export async function fetchWithPolicy(
  url: string,
  init: RequestInit = {},
  policy: ApiRequestPolicy = {}
): Promise<Response> {
  const callerSignal = policy.signal ?? init.signal ?? undefined;
  const timeoutMs =
    typeof policy.timeoutMs === 'number' && Number.isFinite(policy.timeoutMs) && policy.timeoutMs > 0
      ? policy.timeoutMs
      : DEFAULT_API_TIMEOUT_MS;

  const canRetryOnce = policy.retry === 'safe-read-only' && isSafeRetryableMethod(init.method);

  const attempt = async (): Promise<Response> =>
    executeSingleFetch(url, init, timeoutMs, callerSignal);

  try {
    const response = await attempt();
    if (canRetryOnce && response.status >= 500 && response.status < 600) {
      const jitterMs = 150 + Math.floor(Math.random() * 150);
      await sleepWithAbort(jitterMs, callerSignal);
      return await attempt();
    }
    return response;
  } catch (err) {
    const apiErr = err as Partial<ApiRequestError>;
    if (canRetryOnce && (apiErr.category === 'NETWORK' || apiErr.category === 'TIMEOUT')) {
      const jitterMs = 150 + Math.floor(Math.random() * 150);
      await sleepWithAbort(jitterMs, callerSignal);
      return await attempt();
    }
    throw err;
  }
}
