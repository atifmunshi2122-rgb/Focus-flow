export type AuthLifecycleStatus = 'loading' | 'guest' | 'authenticated';

export type PopupIneligibilityReason =
  | 'auth_loading'
  | 'guest_visitor'
  | 'public_route'
  | 'missing_uid'
  | 'eligible';

export interface PopupEligibilityResult {
  eligible: boolean;
  reason: PopupIneligibilityReason;
}

/**
 * Returns true when `uid` is missing or represents a guest/anonymous local session.
 */
export function isGuestOrEmptyUid(uid: string | null | undefined): boolean {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return (
    !clean ||
    clean === 'usr_guest' ||
    clean === 'default_user' ||
    clean === 'usr_atif_default' ||
    clean.startsWith('gst_') ||
    clean.startsWith('guest_')
  );
}

/**
 * Matches public, unauthenticated routes such as `/passport/:token`.
 */
export function isPublicPassportRoute(pathname?: string | null): boolean {
  if (typeof pathname !== 'string') return false;
  return /^\/passport\/[^/?#]+\/?$/.test(pathname.trim());
}

/**
 * Central eligibility gate for personalized System / Quest / Daily Briefing popups.
 * - Blocks while auth state is unresolved (`loading`).
 * - Blocks for guest visitors (`guest`) or guest UIDs (`usr_guest`, `gst_*`).
 * - Blocks on public unauthenticated routes (`/passport/:token`).
 * - Allows only resolved `authenticated` sessions with a non-guest UID.
 */
export function evaluateSystemPopupEligibility(params: {
  authStatus: AuthLifecycleStatus;
  firebaseUid?: string | null;
  pathname?: string | null;
}): PopupEligibilityResult {
  if (isPublicPassportRoute(params.pathname)) {
    return { eligible: false, reason: 'public_route' };
  }
  if (params.authStatus === 'loading') {
    return { eligible: false, reason: 'auth_loading' };
  }
  if (params.authStatus === 'guest') {
    return { eligible: false, reason: 'guest_visitor' };
  }
  if (isGuestOrEmptyUid(params.firebaseUid)) {
    return { eligible: false, reason: 'missing_uid' };
  }
  return { eligible: true, reason: 'eligible' };
}
