import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Cookie,
  FileText,
  Send,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { getFirebaseIdToken } from '../../lib/firebase.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';
import { loadCookiePreferences, saveCookiePreferences } from '../../lib/cookieConsent.ts';

interface ConsentEntry {
  id: string;
  purpose: string;
  status: string;
  policyVersion: string;
  timestamp: string;
  withdrawnAt?: string | null;
}

interface TicketItem {
  ticketId: string;
  category: string;
  subject: string;
  status: string;
  priority: string;
  submittedAt: string;
  internalResponseTargetDays: number;
}

interface GuardianChildSummary {
  childUserId: string;
  accountAgeStatus: string;
  childSafeModeActive: boolean;
  guardianVerifiedAt: string | null;
  guardianVerificationMethod: string | null;
  privacyBoundaryNotice: string;
}

interface ProfileStatusResponse {
  profile: {
    accountAgeStatus: string;
    dateOfBirth: string | null;
    guardianEmail: string | null;
    marketingEmailOptIn: boolean;
    marketingWhatsAppOptIn: boolean;
  };
  childSafePolicy: {
    childSafeModeActive: boolean;
    accountAgeStatus: string;
    allowedModules: string[];
    disabledTrackingFeatures: string[];
    notice: string;
  };
  age18TransitionDetected: boolean;
}

export const DataRightsCenterPanel: React.FC<{ onOpenDataExport?: () => void }> = ({
  onOpenDataExport,
}) => {
  const [profileStatus, setProfileStatus] = useState<ProfileStatusResponse | null>(null);
  const [consents, setConsents] = useState<ConsentEntry[]>([]);
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [guardianChildren, setGuardianChildren] = useState<GuardianChildSummary[]>([]);
  const [cookiePrefs, setCookiePrefs] = useState(() => loadCookiePreferences());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // New Data Rights / Grievance ticket form
  const [ticketCategory, setTicketCategory] = useState('privacy_request');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDescription, setTicketDescription] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  // Age-18 transition checkboxes
  const [adultTerms, setAdultTerms] = useState(false);
  const [adultPrivacyAck, setAdultPrivacyAck] = useState(false);
  const [adultCoreConsent, setAdultCoreConsent] = useState(false);

  const authFetch = async (url: string, init?: RequestInit) => {
    const token = await getFirebaseIdToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(url, { ...init, headers });
  };

  const loadAll = async () => {
    try {
      const [statusRes, consentRes, ticketRes, guardianRes] = await Promise.all([
        authFetch('/api/compliance/profile-status'),
        authFetch('/api/compliance/consents'),
        authFetch('/api/compliance/data-rights/tickets'),
        authFetch('/api/compliance/guardian/dashboard'),
      ]);
      if (statusRes.ok) setProfileStatus((await statusRes.json()) as ProfileStatusResponse);
      if (consentRes.ok) {
        const c = (await consentRes.json()) as { consents?: ConsentEntry[] };
        setConsents(c.consents || []);
      }
      if (ticketRes.ok) {
        const t = (await ticketRes.json()) as { tickets?: TicketItem[] };
        setTickets(t.tickets || []);
      }
      if (guardianRes.ok) {
        const g = (await guardianRes.json()) as { linkedChildren?: GuardianChildSummary[] };
        setGuardianChildren(g.linkedChildren || []);
      }
    } catch {
      // Guest or offline fallback
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleWithdrawConsent = async (purpose: string) => {
    const res = await authFetch(`/api/compliance/consents/${encodeURIComponent(purpose)}/withdraw`, {
      method: 'POST',
    });
    if (res.ok) {
      setStatusMessage(`Consent withdrawn for "${purpose}". Associated non-essential processing has been stopped.`);
      void loadAll();
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketDescription.trim()) return;
    setSubmittingTicket(true);
    try {
      const res = await authFetch('/api/compliance/data-rights/tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: ticketCategory,
          subject: ticketSubject,
          description: ticketDescription,
        }),
      });
      const json = (await res.json()) as { ticket?: TicketItem; error?: string };
      if (res.ok && json.ticket) {
        setStatusMessage(`Data Rights request submitted — Ticket ID: ${json.ticket.ticketId}`);
        setTicketSubject('');
        setTicketDescription('');
        void loadAll();
      } else {
        setStatusMessage(json.error || 'Could not submit data rights request.');
      }
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleCompleteAdultTransition = async () => {
    const res = await authFetch('/api/compliance/adult-transition/complete', {
      method: 'POST',
      body: JSON.stringify({
        termsAccepted: adultTerms,
        privacyNoticeAcknowledged: adultPrivacyAck,
        adultCoreConsent,
      }),
    });
    if (res.ok) {
      setStatusMessage('Adult transition completed. You now have full independent control of your account.');
      void loadAll();
    }
  };

  const handleGuardianWithdraw = async (childUserId: string) => {
    const res = await authFetch('/api/compliance/guardian/withdraw', {
      method: 'POST',
      body: JSON.stringify({ childUserId, reason: 'Guardian withdrew consent via Parent Dashboard' }),
    });
    if (res.ok) {
      setStatusMessage('Parental consent withdrawn. The child account is now Restricted.');
      void loadAll();
    }
  };

  const handleCookieUpdate = async (analytics: boolean, advertising: boolean) => {
    const next = saveCookiePreferences({ analytics, advertising, decided: true });
    setCookiePrefs(next);
    await authFetch('/api/compliance/cookies', {
      method: 'PUT',
      body: JSON.stringify({ analytics, advertising }),
    }).catch(() => {});
    setStatusMessage('Cookie & analytics preferences updated.');
  };

  return (
    <div className="space-y-5">
      {statusMessage && (
        <div className="p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Child Safe Mode / Age-18 Transition Status */}
      {profileStatus?.childSafePolicy.childSafeModeActive && (
        <ThemeCard className="space-y-3 border border-amber-500/40 bg-amber-500/10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
              <ShieldAlert className="w-4 h-4" />
              <span>Child Safe Mode &amp; Age Protection</span>
            </div>
            <ThemeBadge tone="warning">{profileStatus.childSafePolicy.accountAgeStatus}</ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-secondary)]">{profileStatus.childSafePolicy.notice}</p>

          {profileStatus.childSafePolicy.accountAgeStatus === 'adult_transition_required' && (
            <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface)] space-y-2 text-xs">
              <div className="font-bold text-[var(--ff-text-primary)]">Complete Age-18 Adult Account Transition</div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={adultTerms} onChange={(e) => setAdultTerms(e.target.checked)} />
                <span>I accept the current FocusFlow Terms &amp; Conditions.</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={adultPrivacyAck} onChange={(e) => setAdultPrivacyAck(e.target.checked)} />
                <span>I have reviewed and acknowledge the FocusFlow Privacy Notice.</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={adultCoreConsent} onChange={(e) => setAdultCoreConsent(e.target.checked)} />
                <span>I provide my independent adult consent for core account processing.</span>
              </label>
              <ThemeButton
                type="button"
                variant="primary"
                size="sm"
                disabled={!adultTerms || !adultPrivacyAck || !adultCoreConsent}
                onClick={() => void handleCompleteAdultTransition()}
              >
                Activate Independent Adult Account
              </ThemeButton>
            </div>
          )}
        </ThemeCard>
      )}

      {/* Privacy & Data Rights Center */}
      <ThemeCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
            <ShieldCheck className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <span>Privacy &amp; Data Rights Center (DPDP Readiness)</span>
          </div>
          {onOpenDataExport && (
            <ThemeButton type="button" variant="secondary" size="xs" onClick={onOpenDataExport}>
              Download / Export Personal Data
            </ThemeButton>
          )}
        </div>

        {/* Consent Log & Easy Withdrawal */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-[var(--ff-text-primary)]">Consent Records &amp; Withdrawal</div>
          {consents.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)]">
              No consent log entries recorded yet for this session.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {consents.map((c) => (
                <div
                  key={c.id}
                  className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[var(--ff-text-primary)]">{c.purpose}</span>
                    <span className="text-[11px] text-[var(--ff-text-muted)] block">
                      Status: {c.status} · Version: {c.policyVersion} · {new Date(c.timestamp).toLocaleString()}
                    </span>
                  </div>
                  {c.status === 'granted' && (
                    <ThemeButton
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => void handleWithdrawConsent(c.purpose)}
                    >
                      Withdraw Consent
                    </ThemeButton>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Cookie & Analytics Preferences */}
        <div className="pt-3 border-t border-[var(--ff-border-color)] space-y-2 text-xs">
          <div className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Cookie className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
            <span>Cookie &amp; Analytics Consent</span>
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cookiePrefs.analytics}
                disabled={Boolean(profileStatus?.childSafePolicy.childSafeModeActive)}
                onChange={(e) => void handleCookieUpdate(e.target.checked, cookiePrefs.advertising)}
              />
              <span>Analytics Cookies (Optional)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cookiePrefs.advertising}
                disabled={Boolean(profileStatus?.childSafePolicy.childSafeModeActive)}
                onChange={(e) => void handleCookieUpdate(cookiePrefs.analytics, e.target.checked)}
              />
              <span>Advertising Cookies (Optional)</span>
            </label>
          </div>
        </div>

        {/* Submit Data Rights / Correction / Grievance Ticket */}
        <form onSubmit={handleSubmitTicket} className="pt-3 border-t border-[var(--ff-border-color)] space-y-3 text-xs">
          <div className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
            <span>Submit Data Rights Request or Grievance (Unique Ticket ID)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={ticketCategory}
              onChange={(e) => setTicketCategory(e.target.value)}
              className="rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface)] px-3 py-2 text-xs"
            >
              <option value="privacy_request">Privacy Request</option>
              <option value="data_correction">Data Correction</option>
              <option value="data_export">Data Export Assistance</option>
              <option value="consent_withdrawal">Consent Withdrawal</option>
              <option value="account_deletion">Account Deletion Request</option>
              <option value="grievance">Formal Grievance</option>
              <option value="general_support">General Support</option>
            </select>
            <ThemeInput
              type="text"
              required
              value={ticketSubject}
              onChange={(e) => setTicketSubject(e.target.value)}
              placeholder="Request subject"
            />
          </div>
          <textarea
            required
            rows={3}
            value={ticketDescription}
            onChange={(e) => setTicketDescription(e.target.value)}
            placeholder="Describe your correction, privacy, or grievance request..."
            className="w-full rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface)] px-3 py-2 text-xs"
          />
          <ThemeButton type="submit" variant="primary" size="sm" loading={submittingTicket}>
            <Send className="w-3.5 h-3.5" />
            <span>Submit Ticket (30-Day Target)</span>
          </ThemeButton>
        </form>

        {/* Ticket History */}
        {tickets.length > 0 && (
          <div className="pt-2 space-y-1.5 text-xs">
            <div className="font-bold text-[var(--ff-text-primary)]">Your Submitted Tickets</div>
            {tickets.map((t) => (
              <div
                key={t.ticketId}
                className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="font-mono font-bold text-[var(--ff-accent-text)]">{t.ticketId}</span>{' '}
                  <span className="font-semibold text-[var(--ff-text-primary)]">{t.subject}</span>
                  <span className="block text-[11px] text-[var(--ff-text-muted)]">
                    {t.category} · {new Date(t.submittedAt).toLocaleDateString()}
                  </span>
                </div>
                <ThemeBadge tone="neutral">{t.status}</ThemeBadge>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>

      {/* Parent / Guardian Dashboard (Only when linked children exist) */}
      {guardianChildren.length > 0 && (
        <ThemeCard className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
            <Users className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <span>Parent / Guardian Consent Dashboard</span>
          </div>
          <div className="space-y-2.5 text-xs">
            {guardianChildren.map((child) => (
              <div
                key={child.childUserId}
                className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ff-text-primary)]">
                    Linked Child Account · Status: {child.accountAgeStatus}
                  </span>
                  <ThemeBadge tone={child.childSafeModeActive ? 'success' : 'neutral'}>
                    {child.childSafeModeActive ? 'Child Safe Mode ON' : 'Inactive'}
                  </ThemeBadge>
                </div>
                <p className="text-[11px] text-[var(--ff-text-muted)] flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>{child.privacyBoundaryNotice}</span>
                </p>
                {child.accountAgeStatus !== 'restricted_consent_withdrawn' && (
                  <ThemeButton
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => void handleGuardianWithdraw(child.childUserId)}
                  >
                    Withdraw Parental Consent
                  </ThemeButton>
                )}
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {/* Virtual Coins & Store Rules Summary (Decisions 34 & 35) */}
      <ThemeCard className="space-y-2 text-xs">
        <div className="flex items-center gap-2 font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
          <Coins className="w-4 h-4 text-amber-400" />
          <span>Virtual Store &amp; Coins Policy</span>
        </div>
        <p className="text-[var(--ff-text-secondary)] leading-relaxed">
          FocusFlow is virtual-rewards only: Coins have zero monetary value, cannot be bought with real money, cannot be withdrawn to bank/UPI, and cannot be transferred to other users. Personal coin balances are removed upon permanent account deletion.
        </p>
      </ThemeCard>
    </div>
  );
};
