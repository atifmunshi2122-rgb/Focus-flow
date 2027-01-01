/**
 * Pure validation, sanitization, and error-mapping helpers for FocusFlow authentication.
 * Keeps client-side validation aligned with server/services/focusFlowIdService.ts
 * without relaxing or bypassing backend security checks.
 */

export const FOCUSFLOW_ID_LENGTH = 6;
export const FOCUSFLOW_ID_REGEX = /^[A-Z0-9]{6}$/;

export interface FocusFlowIdValidationResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

/**
 * Normalizes user input to uppercase ASCII alphanumeric characters, capped at 6 characters.
 */
export function sanitizeFocusFlowIdInput(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, FOCUSFLOW_ID_LENGTH);
}

/**
 * Detects whether the raw string contained characters outside A-Z / 0-9 (excluding whitespace).
 */
export function hasDisallowedFocusFlowIdChars(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  return /[^A-Za-z0-9\s]/.test(raw);
}

/**
 * Validates a FocusFlow ID prior to submitting to the backend exchange endpoint.
 */
export function validateFocusFlowIdInput(raw: string): FocusFlowIdValidationResult {
  const normalized = sanitizeFocusFlowIdInput(raw);
  if (normalized.length === 0) {
    return {
      valid: false,
      normalized,
      error: 'Enter your 6-character FocusFlow ID to continue.',
    };
  }
  if (normalized.length < FOCUSFLOW_ID_LENGTH || !FOCUSFLOW_ID_REGEX.test(normalized)) {
    const remaining = FOCUSFLOW_ID_LENGTH - normalized.length;
    return {
      valid: false,
      normalized,
      error: `Enter ${remaining} more character${remaining === 1 ? '' : 's'} — FocusFlow IDs are 6 letters or numbers.`,
    };
  }
  return {
    valid: true,
    normalized,
    error: null,
  };
}

/**
 * Maps authentication errors (including offline/network failures) to clear, safe user-facing messages.
 */
export function mapAuthErrorMessage(
  err: unknown,
  method: 'google' | 'id' | 'legacy'
): string {
  const rawMessage = err instanceof Error ? err.message.trim() : '';
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network-request-failed') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('err_internet_disconnected')
  ) {
    return 'Network connection unavailable. Check your internet connection and try again.';
  }

  if (lower.includes('too many') || lower.includes('429') || lower.includes('rate limit')) {
    return rawMessage || 'Too many attempts. Please wait a moment before trying again.';
  }

  if (rawMessage) {
    return rawMessage;
  }

  if (method === 'google') {
    return 'Unable to sign in with Google. Please try again.';
  }
  if (method === 'legacy') {
    return 'Unable to sign in with email and password.';
  }
  return 'Invalid FocusFlow ID';
}
