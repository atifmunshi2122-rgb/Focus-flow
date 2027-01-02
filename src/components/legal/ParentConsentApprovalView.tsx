import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck } from 'lucide-react';

interface ParentConsentApprovalViewProps {
  token: string;
  onBackHome: () => void;
}

interface InviteDetails {
  childDisplayName: string;
  guardianEmail: string;
  status: string;
  requestedPurposes: string[];
  policyVersion: string;
  createdAt: string;
  expiresAt: string;
  verificationStatus: string;
}

export const ParentConsentApprovalView: React.FC<ParentConsentApprovalViewProps> = ({
  token,
  onBackHome,
}) => {
  const [invite, setInvite] = useState<InviteDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [explicitApprove, setExplicitApprove] = useState(false);
  const [guardianDob, setGuardianDob] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resultMessage, setResultMessage] = useState<{ type: 'success' | 'blocked'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/compliance/parent-consent/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = (await res.json()) as { invite?: InviteDetails; error?: string };
        if (!res.ok || !json.invite) {
          throw new Error(json.error || 'Invitation not found.');
        }
        return json.invite;
      })
      .then((data) => {
        if (active) setInvite(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load invitation.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setResultMessage(null);
    try {
      const res = await fetch(`/api/compliance/parent-consent/${encodeURIComponent(token)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          explicitApprove,
          guardianDateOfBirth: guardianDob,
          verificationToken: verificationToken.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        childAccountActivated?: boolean;
        verification?: { status: string; reason?: string };
        error?: string;
      };
      if (json.childAccountActivated) {
        setResultMessage({
          type: 'success',
          text: 'Verifiable parental consent recorded. The child account is now active in Child Safe Mode.',
        });
      } else {
        setResultMessage({
          type: 'blocked',
          text:
            json.verification?.reason ||
            json.error ||
            'Adult identity verification could not be completed. The child account remains safely in Pending Parental Consent.',
        });
      }
    } catch {
      setResultMessage({ type: 'blocked', text: 'Network error while verifying parental consent.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900/80 p-6 sm:p-8 space-y-5 text-xs">
        <div className="flex items-center gap-2 text-sky-400 font-bold uppercase tracking-wider">
          <ShieldCheck className="w-4 h-4" />
          <span>Verifiable Parental Consent Portal</span>
        </div>
        <h1 className="text-xl font-bold text-white">Review &amp; Verify Under-18 FocusFlow Account</h1>

        {loading && <div className="text-slate-400 animate-pulse">Loading invitation details...</div>}
        {error && (
          <div className="rounded-xl border border-rose-400/35 bg-rose-500/10 p-4 text-rose-200">{error}</div>
        )}

        {invite && (
          <>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2">
              <div><strong>Account Applicant:</strong> {invite.childDisplayName}</div>
              <div><strong>Guardian Email:</strong> {invite.guardianEmail}</div>
              <div><strong>Current Status:</strong> {invite.status} ({invite.verificationStatus})</div>
              <div>
                <strong>Requested Purposes (Child Safe Mode):</strong>
                <ul className="list-disc pl-5 mt-1 space-y-1 text-slate-300">
                  {invite.requestedPurposes.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
              <p className="text-[11px] text-slate-400 pt-1">
                Privacy Guarantee: Parental consent does NOT grant access to the child’s private notes, personal messages, or private financial records. Targeted advertising, behavioral monitoring, and tracking-based progression remain disabled.
              </p>
            </div>

            {resultMessage && (
              <div
                className={`rounded-xl border p-4 flex items-start gap-2.5 ${
                  resultMessage.type === 'success'
                    ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-100'
                    : 'border-amber-400/35 bg-amber-500/10 text-amber-100'
                }`}
              >
                {resultMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <span>{resultMessage.text}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-200">Guardian Date of Birth (Adult Age Check)</span>
                <input
                  type="date"
                  required
                  value={guardianDob}
                  onChange={(e) => setGuardianDob(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-200">
                  Authorized Identity Verification Token (Required — Email Link Alone Is Not Verification)
                </span>
                <input
                  type="text"
                  value={verificationToken}
                  onChange={(e) => setVerificationToken(e.target.value)}
                  placeholder="Provided by configured adult identity verification service"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
                <span className="text-[11px] text-slate-400 block">
                  FocusFlow never stores raw government ID documents or full ID numbers. Only a non-reversible verification reference is recorded.
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={explicitApprove}
                  onChange={(e) => setExplicitApprove(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded"
                />
                <span className="text-slate-200">
                  I am the parent or lawful guardian of <strong>{invite.childDisplayName}</strong> and I explicitly <strong>Allow / Approve</strong> account activation in FocusFlow Child Safe Mode.
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={onBackHome}
                  className="px-4 py-2 rounded-xl border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
                >
                  Return to FocusFlow
                </button>
                <button
                  type="submit"
                  disabled={submitting || !explicitApprove || !guardianDob}
                  className="px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 font-bold hover:bg-sky-400 disabled:opacity-45 cursor-pointer"
                >
                  {submitting ? 'Verifying...' : 'Allow & Verify Parental Consent'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
