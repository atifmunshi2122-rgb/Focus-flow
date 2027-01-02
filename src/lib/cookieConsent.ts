export interface ClientCookiePreferences {
  essential: true;
  analytics: boolean;
  advertising: boolean;
  decided: boolean;
  updatedAt: string;
}

const STORAGE_KEY = 'ff_cookie_consent_v1';
export const COOKIE_CONSENT_EVENT = 'ff:cookie-consent-changed';

export function getDefaultCookiePreferences(): ClientCookiePreferences {
  return {
    essential: true,
    analytics: false,
    advertising: false,
    decided: false,
    updatedAt: '',
  };
}

export function loadCookiePreferences(): ClientCookiePreferences {
  if (typeof window === 'undefined') return getDefaultCookiePreferences();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultCookiePreferences();
    const parsed = JSON.parse(raw) as Partial<ClientCookiePreferences>;
    return {
      essential: true,
      analytics: parsed.analytics === true,
      advertising: parsed.advertising === true,
      decided: parsed.decided === true,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return getDefaultCookiePreferences();
  }
}

export function saveCookiePreferences(patch: {
  analytics: boolean;
  advertising: boolean;
  decided?: boolean;
}): ClientCookiePreferences {
  const next: ClientCookiePreferences = {
    essential: true,
    analytics: Boolean(patch.analytics),
    advertising: Boolean(patch.advertising),
    decided: patch.decided ?? true,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT, { detail: next }));
  }
  return next;
}

/**
 * Decision 28 — Non-essential analytics/tracking SDKs must NOT start before explicit opt-in.
 */
export function canLoadAnalyticsSdk(): boolean {
  const prefs = loadCookiePreferences();
  return prefs.decided && prefs.analytics === true;
}

export function canLoadAdvertisingSdk(): boolean {
  const prefs = loadCookiePreferences();
  return prefs.decided && prefs.advertising === true;
}
