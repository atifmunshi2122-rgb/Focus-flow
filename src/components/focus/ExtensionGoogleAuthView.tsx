import React, { useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, signInWithPopup, type User } from 'firebase/auth';
import { auth, basicGoogleProvider } from '../../lib/firebase.ts';
import { createBridgeEnvelope, isAllowedWellbeingOrigin } from '../../lib/wellbeing/protocol.ts';

async function hashOwnerUidForExtension(uid: string): Promise<string> {
  const bytes = new TextEncoder().encode(`ff_ext_owner:${uid}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

type AuthStatus = 'checking' | 'ready' | 'signing_in' | 'syncing' | 'done' | 'error';

export const ExtensionGoogleAuthView: React.FC = () => {
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [sentSession, setSentSession] = useState(false);

  const [pendingSessionPayload, setPendingSessionPayload] = useState<Record<string, unknown> | null>(null);

  const dispatchSessionToExtension = useCallback(async (user: User) => {
    setStatus('syncing');
    setErrorMsg(null);
    setUserEmail(user.email || user.displayName || 'Google Account');
    try {
      const [idToken, ownerUidHash] = await Promise.all([
        user.getIdToken(true),
        hashOwnerUidForExtension(user.uid),
      ]);
      const refreshToken = (user as unknown as { refreshToken?: string }).refreshToken || '';
      if (!isAllowedWellbeingOrigin(window.location.origin)) {
        setStatus('error');
        setErrorMsg('Untrusted origin for FocusFlow extension authentication.');
        return;
      }

      setPendingSessionPayload({
        uid: user.uid,
        ownerUidHash,
        email: user.email || '',
        displayName: user.displayName || user.email || 'FocusFlow User',
        idToken,
        refreshToken,
        expiresAtMs: Date.now() + 55 * 60 * 1000,
      });
      setSentSession(true);
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to prepare Google session.');
    }
  }, []);

  // Retry posting the session until content.js acknowledges (handles document_idle race)
  useEffect(() => {
    if (!pendingSessionPayload || status === 'done') return;
    let attempts = 0;
    const postNow = () => {
      attempts += 1;
      const envelope = createBridgeEnvelope({
        type: 'FF_WB_GOOGLE_AUTH_SESSION',
        sender: 'focusflow_app',
        payload: pendingSessionPayload,
      });
      window.postMessage(envelope, window.location.origin);
      if (attempts >= 12) {
        setStatus('error');
        setErrorMsg('Extension did not respond. Please reload the FocusFlow extension in chrome://extensions and try again.');
        setPendingSessionPayload(null);
      }
    };
    postNow();
    const timer = window.setInterval(postNow, 400);
    return () => window.clearInterval(timer);
  }, [pendingSessionPayload, status]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as { type?: string; payload?: { ok?: boolean; error?: string } } | null;
      if (data?.type === 'FF_WB_GOOGLE_AUTH_ACK') {
        setPendingSessionPayload(null);
        if (data.payload?.ok) {
          setStatus('done');
          setTimeout(() => {
            window.close();
          }, 700);
        } else {
          setStatus('error');
          setErrorMsg(data.payload?.error || 'Failed to save Google session in extension.');
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const forceSwitch = params.get('switch') === '1';

    const fallbackTimer = window.setTimeout(() => {
      setStatus((prev) => (prev === 'checking' ? 'ready' : prev));
    }, 2500);

    const unsub = onAuthStateChanged(auth, (user) => {
      window.clearTimeout(fallbackTimer);
      if (user && !forceSwitch && !sentSession) {
        void dispatchSessionToExtension(user);
      } else {
        setStatus('ready');
      }
    });
    return () => {
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, [dispatchSessionToExtension, sentSession]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setStatus('signing_in');
    try {
      const result = await signInWithPopup(auth, basicGoogleProvider);
      if (result.user) {
        await dispatchSessionToExtension(result.user);
      }
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
    }
  };

  return (
    <div className="min-h-screen bg-[#0c0d14] text-slate-100 flex items-center justify-center p-5">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#141624] p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white font-bold text-lg shadow-lg">
            FF
          </div>
          <div>
            <h1 className="text-base font-bold text-white leading-tight">FocusFlow Extension</h1>
            <p className="text-xs text-slate-400">Direct Google Account Sync</p>
          </div>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          Sign in with your Google account to sync Digital Wellbeing stats &amp; Focus Shield rules directly with your FocusFlow cloud account — even when the FocusFlow tab is closed.
        </p>

        {status === 'checking' && (
          <div className="py-4 text-center text-xs text-slate-400">Checking existing session...</div>
        )}

        {(status === 'ready' || status === 'error') && (
          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-white text-slate-900 font-semibold text-sm py-2.5 px-4 hover:bg-slate-100 transition cursor-pointer shadow"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
              <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
            </svg>
            Continue with Google
          </button>
        )}

        {status === 'signing_in' && (
          <div className="py-3 text-center text-xs text-indigo-300 font-medium">
            Complete sign-in in the Google popup...
          </div>
        )}

        {status === 'syncing' && (
          <div className="py-3 text-center text-xs text-emerald-300 font-medium">
            Linking {userEmail} to extension...
          </div>
        )}

        {status === 'done' && (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-3 text-center space-y-1">
            <div className="text-xs font-bold text-emerald-300">Connected as {userEmail}</div>
            <div className="text-[11px] text-emerald-200/80">You can close this window if it does not close automatically.</div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}
      </div>
    </div>
  );
};
