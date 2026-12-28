import type { UnifiedServerHydrationSnapshot } from './unifiedRpgStore.ts';

export interface ReconcileBaselineResponse {
  reconciled: boolean;
  xpDelta: number;
  previousOverallXp: number;
  currentOverallXp: number;
  authoritativeBaselineXp: number;
  profile?: UnifiedServerHydrationSnapshot;
}

export type ReconcileErrorCategory =
  | 'auth_required'
  | 'ownership_mismatch'
  | 'conflict'
  | 'server_unavailable'
  | 'invalid_response'
  | 'network_failed'
  | 'temporary_server_error';

export interface ClassifiedReconcileError {
  category: ReconcileErrorCategory;
  userMessage: string;
  retryable: boolean;
}

export function classifyReconcileError(err: unknown): ClassifiedReconcileError {
  const anyErr = (err && typeof err === 'object' ? err : {}) as {
    status?: number;
    code?: string;
    category?: string;
    message?: string;
  };
  const status = typeof anyErr.status === 'number' ? anyErr.status : undefined;
  const code = typeof anyErr.code === 'string' ? anyErr.code : '';
  const category = typeof anyErr.category === 'string' ? anyErr.category : '';
  const msg = err instanceof Error ? err.message : typeof anyErr.message === 'string' ? anyErr.message : '';
  const lower = msg.toLowerCase();

  if (status === 401 || code === 'AUTH_REQUIRED' || lower.includes('authentication required')) {
    return {
      category: 'auth_required',
      userMessage: 'Authentication required. Please sign in again and retry.',
      retryable: false,
    };
  }

  if (status === 403 || code === 'OWNERSHIP_MISMATCH' || lower.includes('ownership mismatch') || lower.includes('account mismatch')) {
    return {
      category: 'ownership_mismatch',
      userMessage: 'Account mismatch detected. Please sign out and sign in with the matching account.',
      retryable: false,
    };
  }

  if (status === 409 || code === 'RECONCILIATION_CONFLICT' || lower.includes('conflict')) {
    return {
      category: 'conflict',
      userMessage: 'Reconciliation conflict with a concurrent server update. Please retry.',
      retryable: true,
    };
  }

  if (status === 503 || code === 'SERVER_STATE_UNAVAILABLE' || lower.includes('unavailable')) {
    return {
      category: 'server_unavailable',
      userMessage: 'Server state is temporarily unavailable. Please retry.',
      retryable: true,
    };
  }

  if (code === 'API_PARSE_ERROR' || code === 'INVALID_SERVER_RESPONSE' || category === 'PARSE') {
    return {
      category: 'invalid_response',
      userMessage: 'Received an invalid server response. Please retry.',
      retryable: true,
    };
  }

  if (
    category === 'NETWORK' ||
    category === 'TIMEOUT' ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('timed out') ||
    lower.includes('network request failed')
  ) {
    return {
      category: 'network_failed',
      userMessage: 'Network request failed. Check your connection and retry.',
      retryable: true,
    };
  }

  return {
    category: 'temporary_server_error',
    userMessage: 'Temporary server error while reconciling. Please retry.',
    retryable: true,
  };
}

export function validateReconcileResponse(
  res: unknown,
  expectedUid: string
): ReconcileBaselineResponse {
  if (!res || typeof res !== 'object') {
    const err = new Error('Unexpected empty server response.') as Error & { code?: string };
    err.code = 'INVALID_SERVER_RESPONSE';
    throw err;
  }
  const obj = res as Partial<ReconcileBaselineResponse>;
  if (
    typeof obj.reconciled !== 'boolean' ||
    typeof obj.currentOverallXp !== 'number' ||
    !Number.isFinite(obj.currentOverallXp)
  ) {
    const err = new Error('Unexpected reconciliation payload shape.') as Error & { code?: string };
    err.code = 'INVALID_SERVER_RESPONSE';
    throw err;
  }

  if (obj.profile && obj.profile.ownerUid && obj.profile.ownerUid !== expectedUid) {
    const err = new Error('Reconciled profile ownerUid does not match authenticated user.') as Error & {
      code?: string;
      status?: number;
    };
    err.code = 'OWNERSHIP_MISMATCH';
    err.status = 403;
    throw err;
  }

  return obj as ReconcileBaselineResponse;
}

export async function executeCoalescedReconcile(
  inFlightMap: Map<string, Promise<ReconcileBaselineResponse>>,
  uid: string,
  fetcher: () => Promise<unknown>
): Promise<ReconcileBaselineResponse> {
  const existing = inFlightMap.get(uid);
  if (existing) return existing;

  const promise = (async () => {
    const raw = await fetcher();
    return validateReconcileResponse(raw, uid);
  })().finally(() => {
    if (inFlightMap.get(uid) === promise) {
      inFlightMap.delete(uid);
    }
  });

  inFlightMap.set(uid, promise);
  return promise;
}
