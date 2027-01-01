import type { VaultWithdrawalRequest } from '../types/vault.ts';

export interface PendingWithdrawAttempt {
  requestId: string;
  amountInput: string;
  reason: string;
  updatedAt: string;
}

const STORAGE_KEY_PREFIX = 'ff_pending_withdraw_v1';

export function buildPendingWithdrawStorageKey(uid: string, vaultId: string): string {
  return `${STORAGE_KEY_PREFIX}:${uid}:${vaultId}`;
}

export function loadPendingWithdrawAttempt(
  uid: string,
  vaultId: string,
  storage: Pick<Storage, 'getItem'> | null | undefined = typeof localStorage !== 'undefined' ? localStorage : null
): PendingWithdrawAttempt | null {
  if (!uid || !vaultId || !storage) return null;
  try {
    const raw = storage.getItem(buildPendingWithdrawStorageKey(uid, vaultId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingWithdrawAttempt>;
    if (!parsed || typeof parsed.requestId !== 'string' || !parsed.requestId.trim()) {
      return null;
    }
    return {
      requestId: parsed.requestId.trim(),
      amountInput: typeof parsed.amountInput === 'string' ? parsed.amountInput : '',
      reason: typeof parsed.reason === 'string' ? parsed.reason : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function savePendingWithdrawAttempt(
  uid: string,
  vaultId: string,
  attempt: PendingWithdrawAttempt,
  storage: Pick<Storage, 'setItem'> | null | undefined = typeof localStorage !== 'undefined' ? localStorage : null
): void {
  if (!uid || !vaultId || !storage || !attempt.requestId.trim()) return;
  try {
    storage.setItem(buildPendingWithdrawStorageKey(uid, vaultId), JSON.stringify(attempt));
  } catch {
    // Ignore storage quota/availability errors
  }
}

export function clearPendingWithdrawAttempt(
  uid: string,
  vaultId: string,
  storage: Pick<Storage, 'removeItem'> | null | undefined = typeof localStorage !== 'undefined' ? localStorage : null
): void {
  if (!uid || !vaultId || !storage) return;
  try {
    storage.removeItem(buildPendingWithdrawStorageKey(uid, vaultId));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Returns true only for HTTP errors where the server definitively rejected the request
 * before creating a withdrawal record. Timeouts (408), rate limits (429), 5xx, and
 * network failures (undefined status) are ambiguous and MUST preserve the requestId.
 */
export function isDefinitiveWithdrawalRejection(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  return status === 400 || status === 403 || status === 404 || status === 409;
}

export function hasConfirmedWithdrawalRequest(
  withdrawalRequests: readonly VaultWithdrawalRequest[] | undefined,
  requestId: string | null | undefined
): boolean {
  if (!requestId || !Array.isArray(withdrawalRequests)) return false;
  return withdrawalRequests.some((r) => r.requestId === requestId);
}
