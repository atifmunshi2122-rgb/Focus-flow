import React, { useEffect, useState } from 'react';
import { Cookie, Settings2, ShieldCheck, X } from 'lucide-react';
import {
  COOKIE_CONSENT_EVENT,
  loadCookiePreferences,
  saveCookiePreferences,
  type ClientCookiePreferences,
} from '../../lib/cookieConsent.ts';
import { getFirebaseIdToken } from '../../lib/firebase.ts';

interface CookieConsentBannerProps {
  forceOpen?: boolean;
  onCloseForceOpen?: () => void;
}

export const CookieConsentBanner: React.FC<CookieConsentBannerProps> = ({
  forceOpen = false,
  onCloseForceOpen,
}) => {
  const [prefs, setPrefs] = useState<ClientCookiePreferences>(() => loadCookiePreferences());
  const [showCustomize, setShowCustomize] = useState(false);
  const [analyticsDraft, setAnalyticsDraft] = useState(false);
  const [advertisingDraft, setAdvertisingDraft] = useState(false);

  useEffect(() => {
    const sync = () => {
      const latest = loadCookiePreferences();
      setPrefs(latest);
      setAnalyticsDraft(latest.analytics);
      setAdvertisingDraft(latest.advertising);
    };
    window.addEventListener(COOKIE_CONSENT_EVENT, sync);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, sync);
  }, []);

  useEffect(() => {
    if (forceOpen) {
      setAnalyticsDraft(prefs.analytics);
      setAdvertisingDraft(prefs.advertising);
      setShowCustomize(true);
    }
  }, [forceOpen, prefs.analytics, prefs.advertising]);

  const isVisible = forceOpen || !prefs.decided;
  if (!isVisible) return null;

  const persistChoice = async (analytics: boolean, advertising: boolean) => {
    const next = saveCookiePreferences({ analytics, advertising, decided: true });
    setPrefs(next);
    setShowCustomize(false);
    onCloseForceOpen?.();
    try {
      const token = await getFirebaseIdToken();
      if (token) {
        await fetch('/api/compliance/cookies', {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ analytics, advertising }),
        });
      }
    } catch {
      // Local choice already persisted
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Cookie and Analytics Preferences"
      className={
        forceOpen
          ? 'fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-lg z-[110] rounded-2xl border border-slate-700/80 bg-[#0B1120]/95 text-slate-100 shadow-2xl backdrop-blur-xl p-4 sm:p-5 text-xs space-y-3'
          : 'relative z-0 border-t border-slate-800/80 bg-[#0B1120]/95 text-slate-100 px-4 py-3 pb-24 lg:pb-3 text-xs'
      }
    >
      <div className={forceOpen ? 'space-y-3' : 'max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5'}>
      <div className={forceOpen ? 'space-y-3' : 'space-y-1'}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 font-bold text-sm text-white">
          <Cookie className="w-4 h-4 text-sky-400 shrink-0" />
          <span>Cookie &amp; Analytics Preferences</span>
        </div>
        {forceOpen && (
          <button
            type="button"
            onClick={() => onCloseForceOpen?.()}
            aria-label="Close cookie preferences"
            className="text-slate-400 hover:text-white p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <p className="text-slate-300 leading-relaxed">
        FocusFlow uses strictly essential storage for sign-in, security, and offline sync. Optional analytics and advertising cookies are <strong>off by default</strong> and never load without your affirmative choice.
      </p>
      </div>

      {showCustomize && (
        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/75 p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-white flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Essential Cookies &amp; Security
              </div>
              <div className="text-[11px] text-slate-400">Required for authentication, session security, and preferences.</div>
            </div>
            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
              Always Active
            </span>
          </div>

          <label className="flex items-start justify-between gap-3 pt-2 border-t border-slate-800 cursor-pointer">
            <div>
              <div className="font-semibold text-white">Analytics Cookies (Optional)</div>
              <div className="text-[11px] text-slate-400">Helps measure feature reliability and performance. Unticked by default.</div>
            </div>
            <input
              type="checkbox"
              checked={analyticsDraft}
              onChange={(e) => setAnalyticsDraft(e.target.checked)}
              className="mt-1 w-4 h-4 rounded"
            />
          </label>

          <label className="flex items-start justify-between gap-3 pt-2 border-t border-slate-800 cursor-pointer">
            <div>
              <div className="font-semibold text-white">Advertising Cookies (Optional)</div>
              <div className="text-[11px] text-slate-400">Distinguished separately from analytics; disabled for under-18 Child Safe Mode.</div>
            </div>
            <input
              type="checkbox"
              checked={advertisingDraft}
              onChange={(e) => setAdvertisingDraft(e.target.checked)}
              className="mt-1 w-4 h-4 rounded"
            />
          </label>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1 shrink-0">
        <button
          type="button"
          onClick={() => void persistChoice(false, false)}
          className="px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 text-slate-200 font-semibold hover:bg-slate-800 cursor-pointer"
        >
          Reject All
        </button>
        {!showCustomize ? (
          <button
            type="button"
            onClick={() => setShowCustomize(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 text-slate-200 font-semibold hover:bg-slate-800 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Customize
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void persistChoice(analyticsDraft, advertisingDraft)}
            className="px-3 py-2 rounded-xl border border-sky-400/50 bg-sky-500/20 text-sky-200 font-semibold hover:bg-sky-500/30 cursor-pointer"
          >
            Save Preferences
          </button>
        )}
        <button
          type="button"
          onClick={() => void persistChoice(true, true)}
          className="px-3.5 py-2 rounded-xl bg-sky-500 text-slate-950 font-bold hover:bg-sky-400 cursor-pointer"
        >
          Accept All
        </button>
      </div>
      </div>
    </div>
  );
};
