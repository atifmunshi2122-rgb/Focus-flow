import { getEmailProviderConfig } from './emailNotificationService.js';
import { hasServiceAccountCredentials } from '../firebaseAdmin.js';

export const POLICY_VERSIONS = {
  privacyNotice: '2027-01-02-draft-v1',
  termsAndConditions: '2027-01-02-draft-v1',
  cookiePolicy: '2027-01-02-draft-v1',
  dataRetentionPolicy: '2027-01-02-draft-v1',
  childSafetyNotice: '2027-01-02-draft-v1',
} as const;

export interface LegalOperatorIdentity {
  legalOperatorName: string;
  registeredAddress: string;
  officialContactEmail: string;
  grievanceOfficerName: string;
  isPublishedIdentityComplete: boolean;
  unpublishedPlaceholders: string[];
  legalReviewNotice: string;
}

export function getLegalOperatorIdentity(): LegalOperatorIdentity {
  const legalOperatorName =
    process.env.FOCUSFLOW_LEGAL_OPERATOR_NAME?.trim() ||
    '[UNPUBLISHED PLACEHOLDER — LEGAL OPERATOR NAME REQUIRED]';
  const registeredAddress =
    process.env.FOCUSFLOW_REGISTERED_ADDRESS?.trim() ||
    '[UNPUBLISHED PLACEHOLDER — GENUINE BUSINESS/CONTACT ADDRESS REQUIRED]';
  const officialContactEmail =
    process.env.FOCUSFLOW_OFFICIAL_CONTACT_EMAIL?.trim() ||
    '[UNPUBLISHED PLACEHOLDER — ONE COMMON OFFICIAL CONTACT EMAIL REQUIRED]';
  const grievanceOfficerName =
    process.env.FOCUSFLOW_GRIEVANCE_CONTACT_NAME?.trim() ||
    '[UNPUBLISHED PLACEHOLDER — GRIEVANCE OFFICER / CONTACT PERSON REQUIRED]';

  const unpublishedPlaceholders: string[] = [];
  if (!process.env.FOCUSFLOW_LEGAL_OPERATOR_NAME?.trim()) unpublishedPlaceholders.push('FOCUSFLOW_LEGAL_OPERATOR_NAME');
  if (!process.env.FOCUSFLOW_REGISTERED_ADDRESS?.trim()) unpublishedPlaceholders.push('FOCUSFLOW_REGISTERED_ADDRESS');
  if (!process.env.FOCUSFLOW_OFFICIAL_CONTACT_EMAIL?.trim()) unpublishedPlaceholders.push('FOCUSFLOW_OFFICIAL_CONTACT_EMAIL');
  if (!process.env.FOCUSFLOW_GRIEVANCE_CONTACT_NAME?.trim()) unpublishedPlaceholders.push('FOCUSFLOW_GRIEVANCE_CONTACT_NAME');

  return {
    legalOperatorName,
    registeredAddress,
    officialContactEmail,
    grievanceOfficerName,
    isPublishedIdentityComplete: unpublishedPlaceholders.length === 0,
    unpublishedPlaceholders,
    legalReviewNotice:
      'DRAFT LEGAL CONTENT — Generated from repository audit. Must be reviewed and approved by a qualified Indian privacy/legal professional and populated with verified operator identity before public publication.',
  };
}

export interface DpdpPhaseInfo {
  phase: string;
  effectiveDate: string;
  statusAsOf2027Jan: 'in_force' | 'scheduled_future';
  gazetteReference: string;
  provisions: string[];
}

/**
 * Phased commencement under:
 * - Digital Personal Data Protection Act, 2023 (Act No. 22 of 2023)
 * - Commencement Notification G.S.R. 843(E) dated 13 November 2025
 * - Digital Personal Data Protection Rules, 2025, G.S.R. 846(E) dated 13 November 2025
 *   (read with Corrigendum G.S.R. 892(E) dated 10 December 2025)
 *
 * Do NOT represent scheduled future provisions as already legally in force before their commencement date.
 */
export const DPDP_PHASED_COMMENCEMENT: DpdpPhaseInfo[] = [
  {
    phase: 'Phase 1 — Board & Definitions',
    effectiveDate: '2025-11-13',
    statusAsOf2027Jan: 'in_force',
    gazetteReference: 'G.S.R. 843(E) & G.S.R. 846(E) (13 Nov 2025)',
    provisions: [
      'DPDP Act ss. 1(2), 2 (Definitions), 18–26 (Data Protection Board of India), 35, 38–43, 44(1) & 44(3)',
      'DPDP Rules 1, 2, and 17–21',
    ],
  },
  {
    phase: 'Phase 2 — Consent Manager Framework',
    effectiveDate: '2026-11-13',
    statusAsOf2027Jan: 'in_force',
    gazetteReference: 'G.S.R. 843(E) & G.S.R. 846(E) — 1 year from publication',
    provisions: [
      'DPDP Act ss. 6(9) and 27(1)(d)',
      'DPDP Rule 4 and First Schedule (Consent Manager registration and obligations)',
    ],
  },
  {
    phase: 'Phase 3 — Substantive Data Fiduciary Duties, Children’s Data & Data Principal Rights',
    effectiveDate: '2027-05-13',
    statusAsOf2027Jan: 'scheduled_future',
    gazetteReference: 'G.S.R. 843(E) & G.S.R. 846(E) — 18 months from publication (verify Gazette for amendments)',
    provisions: [
      'Privacy Notice (s. 5 / Rule 3) & Consent Requirements (s. 6)',
      'Reasonable Security Safeguards (s. 8(5) / Rule 6)',
      'Personal Data Breach Intimation to Board (72h detailed report) & Affected Data Principals (s. 8(6) / Rule 7)',
      'Data Retention & Erasure + 1-year minimum log retention (s. 8(7) / Rule 8)',
      'Children’s Personal Data & Verifiable Parental Consent (s. 9 / Rules 10–12)',
      'Data Principal Rights & Grievance Redressal up to 90-day statutory ceiling (ss. 11–14 / Rule 14)',
      'Cross-border Transfer Framework (s. 16 / Rule 15) & Penalty Schedule (s. 33)',
    ],
  },
];

export const CERT_IN_CURRENT_OBLIGATION = {
  authority: 'CERT-In (Indian Computer Emergency Response Team)',
  direction: 'Cyber Security Directions dated 28 April 2022 under s. 70B(6) of the IT Act, 2000',
  status: 'in_force',
  reportingWindowHours: 6,
  note: 'Applicable cyber security incidents must be reported to CERT-In within 6 hours of noticing or being brought to notice.',
} as const;

export interface ThirdPartyProcessorEntry {
  id: string;
  name: string;
  purpose: string;
  dataProcessed: string[];
  whyShared: string;
  privacyPolicyUrl: string;
  integrationStatus: 'active' | 'optional_user_initiated' | 'configured' | 'not_configured';
  crossBorderTransferNote: string;
}

/**
 * Decision 29 — Audited Third-Party Services & Data Sharing inventory.
 * Reflects actual repository integrations and live runtime configuration.
 * Never lists inactive or unconfigured providers as active.
 */
export function getAuditedThirdPartyServices(): ThirdPartyProcessorEntry[] {
  const emailCfg = getEmailProviderConfig();
  const hasFirebaseAdmin = hasServiceAccountCredentials();
  const hasRedis = Boolean(
    process.env.UPSTASH_REDIS_REST_URL?.trim() && process.env.UPSTASH_REDIS_REST_TOKEN?.trim()
  );
  const hasGoogleCalendarOAuth = Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
  );

  return [
    {
      id: 'firebase',
      name: 'Google Firebase (Authentication, Cloud Firestore, Cloud Messaging, Cloud Storage)',
      purpose: 'User authentication, primary cloud database storage, push notification delivery, and user-uploaded media storage.',
      dataProcessed: [
        'Account identifiers (UID, display name, email address, FocusFlow ID)',
        'Productivity, study, personal finance, and fitness records stored by the user',
        'FCM device registration tokens (only when push notifications are enabled)',
        'Consent logs, security audit logs, and preference records',
      ],
      whyShared: 'Core application hosting infrastructure for authentication, database persistence, and push notifications.',
      privacyPolicyUrl: 'https://firebase.google.com/support/privacy',
      integrationStatus: hasFirebaseAdmin ? 'active' : 'configured',
      crossBorderTransferNote: 'Processed on Google Cloud / Firebase infrastructure; may involve transfer outside India depending on Firebase project region.',
    },
    {
      id: 'google_workspace_apis',
      name: 'Google APIs (Google Sign-In, Google Sheets, Google Drive, Google Calendar)',
      purpose: 'Optional Google OAuth sign-in and user-authorized two-way Google Sheets sync, Drive backup, and Calendar sync.',
      dataProcessed: [
        'Google account email and profile (during Google Sign-In)',
        'User-selected FocusFlow module rows synchronized to the user’s own Google Sheets workbook',
        'Calendar event metadata (only when Google Calendar sync is explicitly connected)',
      ],
      whyShared: 'Only invoked when the user explicitly signs in with Google or authorizes Sheets/Drive/Calendar sync.',
      privacyPolicyUrl: 'https://policies.google.com/privacy',
      integrationStatus: hasGoogleCalendarOAuth ? 'optional_user_initiated' : 'optional_user_initiated',
      crossBorderTransferNote: 'Processed by Google LLC globally under Google Privacy Policy and OAuth least-privilege scopes.',
    },
    {
      id: 'vercel',
      name: 'Vercel Inc. (Web Hosting & Serverless API Runtime)',
      purpose: 'Serves the FocusFlow web application and executes backend API serverless functions.',
      dataProcessed: [
        'HTTP request metadata (IP address, user-agent, request path, rate-limit headers)',
        'In-transit API payloads protected over HTTPS/TLS',
      ],
      whyShared: 'Primary web hosting and API execution platform.',
      privacyPolicyUrl: 'https://vercel.com/legal/privacy-policy',
      integrationStatus: process.env.VERCEL === '1' ? 'active' : 'configured',
      crossBorderTransferNote: 'Global edge network and serverless execution regions; may involve processing outside India.',
    },
    {
      id: 'email_provider',
      name:
        emailCfg.provider === 'resend'
          ? 'Resend (Transactional Email Delivery)'
          : emailCfg.provider === 'webhook'
            ? 'Configured Transactional Email Webhook Provider'
            : 'Transactional Email Provider (Not Yet Configured)',
      purpose: 'Delivers mandatory security notices, account deletion confirmations, parental consent invitations, and user-enabled milestone emails.',
      dataProcessed: [
        'Recipient verified email address',
        'Notification subject, event category, and email body content',
      ],
      whyShared: 'Required to send real backend emails independently of FCM push notifications.',
      privacyPolicyUrl: 'https://resend.com/legal/privacy-policy',
      integrationStatus: emailCfg.configured ? 'active' : 'not_configured',
      crossBorderTransferNote: emailCfg.configured
        ? 'Processed by the configured email delivery provider over TLS.'
        : 'Not currently sending external emails until provider credentials are configured.',
    },
    {
      id: 'upstash_redis',
      name: 'Upstash Redis (Distributed Rate Limiting)',
      purpose: 'Shared request rate-limiting and brute-force abuse protection across serverless instances.',
      dataProcessed: [
        'Hashed/anonymized rate-limit keys and short-lived TTL counters (no personal profile content)',
      ],
      whyShared: 'Prevents credential stuffing and API abuse when configured.',
      privacyPolicyUrl: 'https://upstash.com/trust/privacy.pdf',
      integrationStatus: hasRedis ? 'active' : 'not_configured',
      crossBorderTransferNote: hasRedis
        ? 'Short-lived rate-limit keys stored in configured Upstash region.'
        : 'Not currently active; local/Firestore fallback is used.',
    },
  ];
}

export interface DataRetentionRule {
  category: string;
  retentionPeriod: string;
  deletionTrigger: string;
  legalOrOperationalBasis: string;
  backupHandling: string;
}

/**
 * Decision 31 — Documented Data Retention Policy per category.
 */
export const DATA_RETENTION_SCHEDULE: DataRetentionRule[] = [
  {
    category: 'Personal Account Profile, Private Finance, Personal Tasks, Study Notes & Fitness Logs',
    retentionPeriod: 'Retained while account is active; purged immediately upon Permanent Account Deletion (no 30-day recovery window).',
    deletionTrigger: 'User-initiated Permanent Account Deletion or verified Guardian deletion request.',
    legalOrOperationalBasis: 'User-requested service delivery and DPDP s. 8(7) purpose limitation.',
    backupHandling: 'Deletion tombstones prevent deleted personal data from reappearing after any backup restore; encrypted rolling backups expire on a defined lifecycle.',
  },
  {
    category: 'Shared Workspace Records (Couple Vaults, Study Squads, Shared Transactions & Group History)',
    retentionPeriod: 'Retained for remaining active members’ continuity; departing user’s identity is irreversibly replaced with "Deleted User".',
    deletionTrigger: 'Account deletion anonymizes contributor identity without cascade-deleting shared records.',
    legalOrOperationalBasis: 'Preservation of co-members’ legitimate shared records and financial audit integrity.',
    backupHandling: 'Anonymized contributor reference ("Deleted User") persists across restores.',
  },
  {
    category: 'Consent Logs & Parental Verification Audit Records',
    retentionPeriod: 'Minimum 1 year (or longer where required by applicable law/dispute resolution) after consent withdrawal or account deletion.',
    deletionTrigger: 'Isolated in restricted legal-retention collection and purged once statutory retention expires.',
    legalOrOperationalBasis: 'Proof of lawful consent and verifiable parental consent (DPDP Act s. 6 & s. 9; DPDP Rule 8 minimum 1-year log retention when effective).',
    backupHandling: 'Access-restricted and segregated from active user profile collections.',
  },
  {
    category: 'Security Audit Logs, Login Lockout Logs & Breach Incident Records',
    retentionPeriod: 'Minimum 1 year (or statutory CERT-In / DPDP Rule 8 period in force, whichever is longer).',
    deletionTrigger: 'Automated expiry after statutory retention period ends.',
    legalOrOperationalBasis: 'Security safeguards, fraud prevention, CERT-In Directions, and DPDP Rule 8.',
    backupHandling: 'Restricted admin-only access; isolated from active user operational tables.',
  },
  {
    category: 'Email & Notification Delivery Logs / Outbox',
    retentionPeriod: '90 days for operational delivery diagnostics (1 year for mandatory security & deletion confirmations).',
    deletionTrigger: 'Rolling TTL cleanup; personal notification tokens deleted immediately on account deletion.',
    legalOrOperationalBasis: 'Delivery reliability, idempotency, and security notice proof.',
    backupHandling: 'Expired automatically on retention schedule.',
  },
  {
    category: 'Data Rights & Grievance Tickets',
    retentionPeriod: '3 years from ticket resolution (or longer if required by active regulatory inquiry).',
    deletionTrigger: 'Purged once legal/grievance audit period expires.',
    legalOrOperationalBasis: 'Grievance redressal auditability (DPDP s. 13 & Rule 14).',
    backupHandling: 'Access-restricted to authorized privacy/grievance handlers.',
  },
];

/**
 * Decisions 34 & 35 — Virtual Rewards Only & Virtual Coins Rules.
 */
export const VIRTUAL_STORE_AND_COINS_RULES = {
  websiteType: 'signup_web_application_no_ecommerce',
  realMoneyPurchasesAllowed: false,
  paidSubscriptionsAllowed: false,
  paymentGatewayPresent: false,
  cashValueRepresentation: false,
  realMoneyWithdrawalAllowed: false,
  userToUserCoinTransferAllowed: false,
  allowedVirtualItems: [
    'XP',
    'Coins',
    'Badges',
    'Achievements',
    'Cosmetic items',
    'Virtual unlocks',
    'Approved in-app rewards',
  ],
  coinRules: [
    'FocusFlow Coins can only be earned and spent inside FocusFlow.',
    'Coins cannot be purchased using real money.',
    'Coins cannot be withdrawn to a bank account or UPI.',
    'Coins cannot be transferred to another user.',
    'Coins have zero monetary or cash value.',
    'Personal coin balances are permanently removed when an account is deleted; shared records remain preserved and anonymized.',
  ],
} as const;

/**
 * Decision 36 — Data Minimization Signup Field Specification.
 */
export const SIGNUP_DATA_MINIMIZATION_SPEC = {
  requiredFields: [
    {
      field: 'name',
      required: true,
      purpose: 'Displays your chosen name inside your workspace and shared squads/vaults.',
    },
    {
      field: 'email',
      required: true,
      purpose: 'Account authentication, account recovery, and mandatory security/deletion notices.',
    },
    {
      field: 'dateOfBirth',
      required: true,
      purpose: 'Age determination solely to apply India DPDP under-18 parental consent and Child Safe Mode protections.',
    },
  ],
  optionalFields: [
    {
      field: 'marketingEmailOptIn',
      required: false,
      defaultValue: false,
      purpose: 'Optional product updates via email (never required for registration).',
    },
    {
      field: 'marketingWhatsAppOptIn',
      required: false,
      defaultValue: false,
      purpose: 'Optional product updates via WhatsApp if/when WhatsApp channel is enabled (never required for registration).',
    },
  ],
  notCollectedAtSignup: ['phone_number', 'full_postal_address', 'gender', 'government_id_document'],
} as const;
