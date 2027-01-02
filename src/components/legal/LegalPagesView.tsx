import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Coins,
  Database,
  FileText,
  Mail,
  Send,
  Server,
  ShieldCheck,
} from 'lucide-react';

export type LegalPageSlug =
  | 'privacy'
  | 'terms'
  | 'contact'
  | 'third-party-services'
  | 'data-retention';

interface PublicMetadataPayload {
  policyVersions: Record<string, string>;
  operatorIdentity: {
    legalOperatorName: string;
    registeredAddress: string;
    officialContactEmail: string;
    grievanceOfficerName: string;
    isPublishedIdentityComplete: boolean;
    legalReviewNotice: string;
  };
  dpdpPhasedCommencement: Array<{
    phase: string;
    effectiveDate: string;
    statusAsOf2027Jan: 'in_force' | 'scheduled_future';
    gazetteReference: string;
    provisions: string[];
  }>;
  certInObligation: {
    authority: string;
    direction: string;
    status: string;
    reportingWindowHours: number;
    note: string;
  };
  thirdPartyServices: Array<{
    id: string;
    name: string;
    purpose: string;
    dataProcessed: string[];
    whyShared: string;
    privacyPolicyUrl: string;
    integrationStatus: string;
    crossBorderTransferNote: string;
  }>;
  dataRetentionSchedule: Array<{
    category: string;
    retentionPeriod: string;
    deletionTrigger: string;
    legalOrOperationalBasis: string;
    backupHandling: string;
  }>;
  virtualStoreRules: {
    coinRules: string[];
    allowedVirtualItems: string[];
  };
}

interface LegalPagesViewProps {
  slug: LegalPageSlug;
  onNavigate: (path: string) => void;
}

const NAV_ITEMS: Array<{ slug: LegalPageSlug; path: string; label: string }> = [
  { slug: 'privacy', path: '/privacy', label: 'Privacy Notice' },
  { slug: 'terms', path: '/terms', label: 'Terms & Conditions' },
  { slug: 'contact', path: '/contact', label: 'Contact & Grievance' },
  { slug: 'third-party-services', path: '/third-party-services', label: 'Third-Party Services' },
  { slug: 'data-retention', path: '/data-retention', label: 'Data Retention' },
];

export const LegalPagesView: React.FC<LegalPagesViewProps> = ({ slug, onNavigate }) => {
  const [meta, setMeta] = useState<PublicMetadataPayload | null>(null);
  const [loading, setLoading] = useState(true);

  // Contact & Grievance form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState('grievance');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<{
    ticketId: string;
    category: string;
    status: string;
    routedInbox: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch('/api/compliance/public-metadata')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setMeta(data as PublicMetadataPayload);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmitGrievance = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    setSubmittedTicket(null);
    try {
      const res = await fetch('/api/compliance/contact-grievance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, category, subject, description }),
      });
      const json = (await res.json()) as {
        ticket?: { ticketId: string; category: string; status: string; routedInbox: string };
        error?: string;
      };
      if (!res.ok || !json.ticket) {
        setSubmitError(json.error || 'Could not submit request. Please check all fields.');
      } else {
        setSubmittedTicket(json.ticket);
        setSubject('');
        setDescription('');
      }
    } catch {
      setSubmitError('Network error while submitting request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/80 bg-[#0B1020]/90 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-400/50 hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to FocusFlow
            </button>
            <div className="text-sm font-bold tracking-tight text-white">FocusFlow Legal &amp; Privacy Center</div>
          </div>
          <nav aria-label="Legal sections" className="flex flex-wrap gap-1.5">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.slug}
                type="button"
                onClick={() => onNavigate(item.path)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  slug === item.slug
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-8 space-y-6">
        {/* Mandatory Legal Review & Unpublished Placeholder Banner */}
        <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-100">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold text-amber-200">
              DRAFT LEGAL NOTICE — QUALIFIED INDIAN LEGAL REVIEW REQUIRED BEFORE PUBLIC RELEASE
            </div>
            <p className="leading-relaxed">
              {meta?.operatorIdentity.legalReviewNotice ||
                'Draft generated from the actual FocusFlow repository and vendor audit. Requires review by a qualified Indian privacy/legal professional and verified operator identity before public publication.'}
            </p>
          </div>
        </div>

        {loading && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-xs text-slate-400 animate-pulse">
            Loading live compliance &amp; vendor audit metadata...
          </div>
        )}

        {slug === 'privacy' && (
          <article className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 sm:p-8 text-sm leading-relaxed text-slate-300">
            <div className="flex items-center gap-2 text-sky-400 text-xs font-bold uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>Privacy Policy &amp; DPDP Privacy Notice</span>
            </div>
            <h1 className="text-2xl font-bold text-white">FocusFlow Privacy Notice (India DPDP Readiness Draft)</h1>
            <p className="text-xs text-slate-400">
              Policy Version: {meta?.policyVersions.privacyNotice || '2027-01-02-draft-v1'} · Application Type: Signup-based Web Application (No real-money e-commerce or paid subscriptions).
            </p>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-white">1. What Personal Data We Collect &amp; Why (Data Minimization)</h2>
              <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                <li><strong>Name &amp; Email Address (Required):</strong> Used for authentication, account identification, and mandatory security/deletion notices.</li>
                <li><strong>Date of Birth (Required at Signup):</strong> Used strictly for age determination to apply under-18 parental consent and Child Safe Mode protections.</li>
                <li><strong>Workspace Content (User-Entered):</strong> Tasks, focus sessions, study syllabus, personal finance entries, and fitness logs you choose to save.</li>
                <li><strong>Optional Preferences:</strong> Email/WhatsApp marketing consent (unticked by default, optional, never required for registration) and optional Google Sheets/Calendar OAuth sync.</li>
                <li><strong>Not Required at Signup:</strong> We do not require phone numbers, full postal addresses, gender, or government ID document uploads at signup.</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-white">2. India DPDP Act, 2023 &amp; DPDP Rules, 2025 Phased Commencement</h2>
              <p className="text-xs text-slate-400">
                FocusFlow tracks the official phased commencement under G.S.R. 843(E) and G.S.R. 846(E) (dated 13 November 2025, read with corrigendum G.S.R. 892(E)) without misrepresenting future provisions as already in force:
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                {(meta?.dpdpPhasedCommencement || []).map((p) => (
                  <div key={p.phase} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">{p.phase}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          p.statusAsOf2027Jan === 'in_force'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {p.statusAsOf2027Jan === 'in_force' ? 'In Force' : 'Scheduled'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">Effective: {p.effectiveDate}</div>
                    <div className="text-[11px] text-slate-500">{p.gazetteReference}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-white">3. Under-18 Users, Verifiable Parental Consent &amp; Child Safe Mode</h2>
              <p className="text-xs sm:text-sm">
                Users under 18 may register only subject to verifiable parental consent. Accounts remain in <strong>Pending Parental Consent</strong> until a parent or lawful guardian explicitly approves and completes adult age and identity verification through an authorized verification method (an email click alone is never treated as proof of adult identity). Active under-18 accounts run in <strong>Child Safe Mode</strong> (basic Study Planner and Notes only; no targeted advertising, no behavioral monitoring, no engagement profiling, and no tracking-based XP/streak/camera progression). Parental consent does not grant access to the child’s private notes, personal messages, or private financial records. Upon turning 18, automatic Parent Dashboard access is revoked and the user completes their own adult consent transition.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-white">4. Your Data Rights, Permanent Deletion &amp; Shared Records</h2>
              <p className="text-xs sm:text-sm">
                Inside <strong>Settings → Privacy &amp; Security → Data Rights Center</strong>, you can view your personal data, export a copy, request corrections, withdraw consent as easily as giving it, submit grievances, or request <strong>Complete Permanent Account Deletion</strong> (irreversible, no 30-day recovery period). Personal profile data, private files, personal finance/fitness data, and notification tokens are deleted; shared Couple Vault and Study Squad history is preserved for remaining members with your identity replaced by <strong>&ldquo;Deleted User&rdquo;</strong>.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-white">5. Security Safeguards &amp; Cross-Border Processing</h2>
              <p className="text-xs sm:text-sm">
                FocusFlow protects data with HTTPS/TLS in transit, Firebase Authentication, server-side authorization checks, progressive FocusFlow ID login lockout, rate limiting, and restricted audit logs. Core infrastructure (Firebase, Google APIs, Vercel) may process data outside India in accordance with applicable Indian cross-border transfer rules.
              </p>
            </section>
          </article>
        )}

        {slug === 'terms' && (
          <article className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 sm:p-8 text-sm leading-relaxed text-slate-300">
            <div className="flex items-center gap-2 text-sky-400 text-xs font-bold uppercase tracking-wider">
              <FileText className="w-4 h-4" />
              <span>Terms and Conditions</span>
            </div>
            <h1 className="text-2xl font-bold text-white">FocusFlow Terms and Conditions (Draft)</h1>
            <p className="text-xs text-slate-400">
              Version: {meta?.policyVersions.termsAndConditions || '2027-01-02-draft-v1'} · FocusFlow is a signup-based productivity, study, and personal finance web application with no real-money e-commerce or paid subscriptions.
            </p>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-white">1. Account Responsibilities &amp; Eligibility</h2>
              <p className="text-xs sm:text-sm">
                You are responsible for keeping your credentials and 6-character FocusFlow ID confidential. Users under 18 require verified parental or lawful guardian consent and operate within Child Safe Mode.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-white">2. Acceptable Use &amp; Prohibited Misuse</h2>
              <p className="text-xs sm:text-sm">
                You may not attempt unauthorized access, bypass rate limits or login lockout protections, scrape other users’ data, abuse shared Couple Vaults or Study Squads, or manipulate virtual XP/Coin balances.
              </p>
            </section>

            <section className="space-y-2 rounded-xl border border-indigo-400/25 bg-indigo-500/10 p-4">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Coins className="w-4 h-4 text-amber-400" />
                <span>3. Virtual Store &amp; Virtual Coins Rules (No Real-Money Value)</span>
              </h2>
              <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm">
                {(meta?.virtualStoreRules.coinRules || [
                  'FocusFlow Coins can only be earned and spent inside FocusFlow.',
                  'Coins cannot be purchased using real money.',
                  'Coins cannot be withdrawn to a bank account or UPI.',
                  'Coins cannot be transferred to another user.',
                  'Coins have zero monetary or cash value.',
                  'Personal coin balance is removed on permanent account deletion while shared records remain anonymized.',
                ]).map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-white">4. Account Termination &amp; Service Availability</h2>
              <p className="text-xs sm:text-sm">
                You may permanently delete your account at any time in Settings. FocusFlow may suspend accounts that violate security or acceptable use rules. Service is provided on a best-effort basis subject to applicable Indian law.
              </p>
            </section>
          </article>
        )}

        {slug === 'contact' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4 text-xs">
              <div className="flex items-center gap-2 text-sky-400 font-bold uppercase tracking-wider">
                <Mail className="w-4 h-4" />
                <span>Official Contact &amp; Grievance Office</span>
              </div>
              <h1 className="text-xl font-bold text-white">Contact &amp; Grievance Redressal</h1>
              <p className="text-slate-400 leading-relaxed">
                FocusFlow uses ONE common official contact inbox for Support, Privacy, Data Rights, and Grievances, with internal ticket categorization and priority routing.
              </p>
              <dl className="space-y-3 pt-2">
                <div>
                  <dt className="text-slate-500 uppercase text-[10px] font-bold">Legal Operator Name</dt>
                  <dd className="text-slate-100 font-medium mt-0.5">{meta?.operatorIdentity.legalOperatorName || '[UNPUBLISHED PLACEHOLDER — LEGAL OPERATOR NAME REQUIRED]'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500 uppercase text-[10px] font-bold">Business / Contact Address</dt>
                  <dd className="text-slate-100 font-medium mt-0.5">{meta?.operatorIdentity.registeredAddress || '[UNPUBLISHED PLACEHOLDER — GENUINE BUSINESS/CONTACT ADDRESS REQUIRED]'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500 uppercase text-[10px] font-bold">Common Official Email (Support / Privacy / Grievance)</dt>
                  <dd className="text-sky-300 font-mono mt-0.5">{meta?.operatorIdentity.officialContactEmail || '[UNPUBLISHED PLACEHOLDER — ONE COMMON OFFICIAL CONTACT EMAIL REQUIRED]'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500 uppercase text-[10px] font-bold">Grievance Contact Person</dt>
                  <dd className="text-slate-100 font-medium mt-0.5">{meta?.operatorIdentity.grievanceOfficerName || '[UNPUBLISHED PLACEHOLDER — GRIEVANCE OFFICER / CONTACT PERSON REQUIRED]'}</dd>
                </div>
              </dl>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-[11px] text-slate-400">
                Internal response target: <strong>30 days</strong>. Statutory DPDP Rule 14 grievance ceiling (up to 90 days) applies once Phase 3 commences on 13 May 2027.
              </div>
            </section>

            <section className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
              <h2 className="text-lg font-bold text-white">Submit Support, Privacy, Data Rights, or Grievance Ticket</h2>
              {submittedTicket && (
                <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-4 text-xs text-emerald-100 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Ticket Registered: <span className="font-mono">{submittedTicket.ticketId}</span>
                  </div>
                  <div>Category: {submittedTicket.category} · Status: {submittedTicket.status}</div>
                </div>
              )}
              {submitError && (
                <div className="rounded-xl border border-rose-400/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {submitError}
                </div>
              )}
              <form onSubmit={handleSubmitGrievance} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-slate-300 font-semibold">Your Name</span>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                      placeholder="Full name"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-slate-300 font-semibold">Email Address</span>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                      placeholder="you@example.com"
                    />
                  </label>
                </div>
                <label className="space-y-1 block">
                  <span className="text-slate-300 font-semibold">Request Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  >
                    <option value="general_support">General Support</option>
                    <option value="privacy_request">Privacy Request</option>
                    <option value="data_correction">Data Correction</option>
                    <option value="data_export">Data Export</option>
                    <option value="consent_withdrawal">Consent Withdrawal</option>
                    <option value="account_deletion">Account Deletion</option>
                    <option value="security_incident">Security Incident</option>
                    <option value="grievance">Formal Grievance</option>
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className="text-slate-300 font-semibold">Subject</span>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                    placeholder="Brief summary of your request"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-slate-300 font-semibold">Details</span>
                  <textarea
                    required
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                    placeholder="Provide details so we can process your request promptly"
                  />
                </label>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submitting ? 'Submitting Ticket...' : 'Submit Request & Generate Ticket ID'}
                </button>
              </form>
            </section>
          </div>
        )}

        {slug === 'third-party-services' && (
          <article className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 sm:p-8 text-xs">
            <div className="flex items-center gap-2 text-sky-400 font-bold uppercase tracking-wider">
              <Server className="w-4 h-4" />
              <span>Third-Party Services &amp; Data Sharing Transparency</span>
            </div>
            <h1 className="text-2xl font-bold text-white">Audited Data Processors &amp; Integrations</h1>
            <p className="text-slate-400">
              Every service listed below reflects FocusFlow’s live repository and runtime configuration. Unconfigured providers are explicitly shown as Not Configured.
            </p>
            <div className="space-y-3">
              {(meta?.thirdPartyServices || []).map((svc) => (
                <div key={svc.id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-white">{svc.name}</h2>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        svc.integrationStatus === 'active'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : svc.integrationStatus === 'not_configured'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {svc.integrationStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-slate-300"><strong>Purpose:</strong> {svc.purpose}</p>
                  <p className="text-slate-400"><strong>Why Shared:</strong> {svc.whyShared}</p>
                  <div>
                    <strong className="text-slate-300">Data Processed:</strong>
                    <ul className="list-disc pl-5 mt-1 space-y-0.5 text-slate-400">
                      {svc.dataProcessed.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </div>
                  <p className="text-slate-400"><strong>Transfer Note:</strong> {svc.crossBorderTransferNote}</p>
                  <a
                    href={svc.privacyPolicyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block text-sky-400 hover:underline font-semibold"
                  >
                    Vendor Privacy Policy →
                  </a>
                </div>
              ))}
            </div>
          </article>
        )}

        {slug === 'data-retention' && (
          <article className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 sm:p-8 text-xs">
            <div className="flex items-center gap-2 text-sky-400 font-bold uppercase tracking-wider">
              <Database className="w-4 h-4" />
              <span>Data Retention Policy</span>
            </div>
            <h1 className="text-2xl font-bold text-white">Category-Level Data Retention &amp; Backup Lifecycle</h1>
            <p className="text-slate-400">
              Personal data is never retained indefinitely without an active purpose or statutory obligation. Records retained under law are isolated and access-restricted.
            </p>
            <div className="space-y-3">
              {(meta?.dataRetentionSchedule || []).map((row) => (
                <div key={row.category} className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1.5">
                  <h2 className="text-sm font-bold text-white">{row.category}</h2>
                  <p className="text-slate-300"><strong>Retention:</strong> {row.retentionPeriod}</p>
                  <p className="text-slate-400"><strong>Deletion Trigger:</strong> {row.deletionTrigger}</p>
                  <p className="text-slate-400"><strong>Basis:</strong> {row.legalOrOperationalBasis}</p>
                  <p className="text-slate-400"><strong>Backup Handling:</strong> {row.backupHandling}</p>
                </div>
              ))}
            </div>
          </article>
        )}
      </main>
    </div>
  );
};
