import React, { useMemo } from 'react';
import { ShieldCheck } from 'lucide-react';

export interface SignupConsentState {
  dateOfBirth: string;
  guardianEmail: string;
  termsAccepted: boolean;
  privacyNoticeAcknowledged: boolean;
  coreServiceConsent: boolean;
  marketingEmailOptIn: boolean;
  marketingWhatsAppOptIn: boolean;
}

export const INITIAL_SIGNUP_CONSENT_STATE: SignupConsentState = {
  dateOfBirth: '',
  guardianEmail: '',
  termsAccepted: false,
  privacyNoticeAcknowledged: false,
  coreServiceConsent: false,
  marketingEmailOptIn: false,
  marketingWhatsAppOptIn: false,
};

interface SignupConsentPanelProps {
  value: SignupConsentState;
  onChange: (next: SignupConsentState) => void;
  isLightMode?: boolean;
}

function computeClientAge(dob: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob.trim());
  if (!m) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - Number(m[1]);
  const monthDiff = now.getUTCMonth() + 1 - Number(m[2]);
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < Number(m[3]))) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

export const SignupConsentPanel: React.FC<SignupConsentPanelProps> = ({
  value,
  onChange,
  isLightMode = false,
}) => {
  const age = useMemo(() => computeClientAge(value.dateOfBirth), [value.dateOfBirth]);
  const isUnder18 = age !== null && age < 18;

  const openLegal = (path: string) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div
      className={`rounded-2xl border p-3.5 space-y-3 text-xs ${
        isLightMode
          ? 'border-slate-200 bg-slate-50/90 text-slate-700'
          : 'border-slate-300/12 bg-slate-900/50 text-slate-300'
      }`}
    >
      <div className="flex items-center gap-1.5 font-semibold text-[11px] uppercase tracking-wider text-sky-400">
        <ShieldCheck className="w-3.5 h-3.5" />
        <span>Age Verification &amp; Consent (Data Minimization)</span>
      </div>

      <label className="block space-y-1">
        <span className="font-medium block">
          Date of Birth <span className="text-rose-400">*</span>
        </span>
        <input
          type="date"
          required
          value={value.dateOfBirth}
          onChange={(e) => onChange({ ...value, dateOfBirth: e.target.value })}
          className={`w-full rounded-xl border px-3 py-2 text-xs ${
            isLightMode
              ? 'border-slate-300 bg-white text-slate-900'
              : 'border-slate-700 bg-[#070B13] text-slate-100'
          }`}
        />
        <span className="text-[11px] opacity-75 block">
          Collected solely for age determination and India DPDP under-18 Child Safe Mode protection. Phone number, full address, and gender are not required.
        </span>
      </label>

      {isUnder18 && (
        <label className="block space-y-1 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3">
          <span className="font-semibold text-amber-300 block">
            Parent / Lawful Guardian Email (Required for Under-18 Accounts) *
          </span>
          <input
            type="email"
            required
            value={value.guardianEmail}
            onChange={(e) => onChange({ ...value, guardianEmail: e.target.value })}
            placeholder="parent@example.com"
            className="w-full rounded-lg border border-amber-400/40 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <span className="text-[11px] text-amber-100/90 block">
            Your account will remain in Pending Parental Consent until your guardian explicitly approves and completes adult identity verification.
          </span>
        </label>
      )}

      <div className="space-y-2 pt-1">
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={value.termsAccepted}
            onChange={(e) => onChange({ ...value, termsAccepted: e.target.checked })}
            className="mt-0.5 w-4 h-4 rounded"
          />
          <span>
            I accept the{' '}
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                openLegal('/terms');
              }}
              className="text-sky-400 underline"
            >
              Terms and Conditions
            </a>{' '}
            <span className="text-rose-400">*</span>
          </span>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={value.privacyNoticeAcknowledged}
            onChange={(e) => onChange({ ...value, privacyNoticeAcknowledged: e.target.checked })}
            className="mt-0.5 w-4 h-4 rounded"
          />
          <span>
            I have reviewed the{' '}
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                openLegal('/privacy');
              }}
              className="text-sky-400 underline"
            >
              Privacy Notice
            </a>{' '}
            explaining what personal data is collected and how it is used <span className="text-rose-400">*</span>
          </span>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={value.coreServiceConsent}
            onChange={(e) => onChange({ ...value, coreServiceConsent: e.target.checked })}
            className="mt-0.5 w-4 h-4 rounded"
          />
          <span>
            I consent to FocusFlow processing my account data for core workspace functionality <span className="text-rose-400">*</span>
          </span>
        </label>

        {!isUnder18 && (
          <div className="pt-2 border-t border-slate-700/40 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider opacity-75">
              Optional Marketing Preferences (Declining never blocks registration)
            </div>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={value.marketingEmailOptIn}
                onChange={(e) => onChange({ ...value, marketingEmailOptIn: e.target.checked })}
                className="mt-0.5 w-4 h-4 rounded"
              />
              <span>Optional: Receive product news and updates by Email</span>
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={value.marketingWhatsAppOptIn}
                onChange={(e) => onChange({ ...value, marketingWhatsAppOptIn: e.target.checked })}
                className="mt-0.5 w-4 h-4 rounded"
              />
              <span>Optional: Receive product updates via WhatsApp (if enabled)</span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
