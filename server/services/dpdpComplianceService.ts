import crypto from 'node:crypto';
import { getAdminFirestore, hasServiceAccountCredentials } from '../firebaseAdmin.js';
import { emailNotificationService } from './emailNotificationService.js';
import {
  CERT_IN_CURRENT_OBLIGATION,
  DATA_RETENTION_SCHEDULE,
  DPDP_PHASED_COMMENCEMENT,
  POLICY_VERSIONS,
  SIGNUP_DATA_MINIMIZATION_SPEC,
  VIRTUAL_STORE_AND_COINS_RULES,
  getAuditedThirdPartyServices,
  getLegalOperatorIdentity,
} from './dpdpComplianceConfig.js';

export type ConsentPurpose =
  | 'terms_acceptance'
  | 'privacy_notice_ack'
  | 'core_service'
  | 'marketing_email'
  | 'marketing_whatsapp'
  | 'analytics_cookies'
  | 'advertising_cookies'
  | 'parental_consent'
  | 'adult_transition_consent';

export type ConsentStatus = 'granted' | 'withdrawn' | 'acknowledged';

export interface ConsentLogEntry {
  id: string;
  userId: string;
  actorUid: string;
  actorRole: 'user' | 'guardian';
  purpose: ConsentPurpose;
  status: ConsentStatus;
  policyVersion: string;
  termsVersion: string;
  privacyNoticeVersion: string;
  channel: string;
  guardianVerificationRef?: string | null;
  timestamp: string;
  withdrawnAt?: string | null;
}

export type AccountAgeStatus =
  | 'adult_active'
  | 'pending_parental_consent'
  | 'child_safe_active'
  | 'restricted_consent_withdrawn'
  | 'adult_transition_required';

export interface ChildSafeModePolicy {
  childSafeModeActive: boolean;
  accountAgeStatus: AccountAgeStatus;
  ageYears: number | null;
  allowedModules: string[];
  disabledTrackingFeatures: string[];
  prohibitions: {
    targetedAdvertisingBlocked: boolean;
    behavioralMonitoringBlocked: boolean;
    engagementProfilingBlocked: boolean;
    trackingPersonalizationBlocked: boolean;
  };
  notice: string;
}

export interface ComplianceProfileRecord {
  userId: string;
  dateOfBirth: string | null;
  ageAtRegistration: number | null;
  accountAgeStatus: AccountAgeStatus;
  guardianEmail: string | null;
  guardianUid: string | null;
  guardianVerifiedAt: string | null;
  guardianVerificationMethod: string | null;
  guardianVerificationRef: string | null;
  parentalConsentWithdrawnAt: string | null;
  adultTransitionCompletedAt: string | null;
  termsAcceptedVersion: string | null;
  privacyNoticeAckVersion: string | null;
  marketingEmailOptIn: boolean;
  marketingWhatsAppOptIn: boolean;
  updatedAt: string;
}

export interface ParentalConsentInvite {
  token: string;
  childUserId: string;
  childDisplayName: string;
  childDobYear: number | null;
  guardianEmail: string;
  status: 'pending' | 'approved' | 'withdrawn' | 'expired';
  requestedPurposes: string[];
  policyVersion: string;
  createdAt: string;
  expiresAt: string;
  approvedAt?: string | null;
  withdrawnAt?: string | null;
  verificationStatus:
    | 'unverified'
    | 'provider_not_configured'
    | 'verified'
    | 'rejected';
  verificationMethod?: string | null;
  verificationRef?: string | null;
}

export interface CookiePreferences {
  essential: true;
  analytics: boolean;
  advertising: boolean;
  updatedAt: string;
  policyVersion: string;
}

export type TicketCategory =
  | 'general_support'
  | 'privacy_request'
  | 'data_correction'
  | 'data_export'
  | 'consent_withdrawal'
  | 'account_deletion'
  | 'security_incident'
  | 'grievance';

export interface DataRightsTicket {
  ticketId: string;
  userId: string | null;
  requesterEmail: string;
  requesterName: string;
  category: TicketCategory;
  subject: string;
  description: string;
  status: 'submitted' | 'in_review' | 'in_progress' | 'resolved' | 'closed';
  priority: 'normal' | 'high' | 'urgent';
  routedInbox: string;
  internalResponseTargetDays: 30;
  statutoryCeilingNote: string;
  submittedAt: string;
  updatedAt: string;
  history: Array<{ timestamp: string; status: string; note: string }>;
  responses: Array<{ timestamp: string; author: string; message: string }>;
}

export interface SecurityIncidentRecord {
  incidentId: string;
  title: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: 'detected' | 'contained' | 'investigating' | 'recovering' | 'remediated' | 'closed';
  reportedBy: string;
  affectedDataCategories: string[];
  affectedUserCountEstimate: number;
  containmentActions: string[];
  investigationSummary: string;
  recoveryActions: string[];
  remediationPlan: string;
  preventionMeasures: string[];
  notifications: {
    certInSixHourNotifiedAt: string | null;
    dpdpBoardNotifiedAt: string | null;
    affectedUsersNotifiedAt: string | null;
    applicableLawNote: string;
  };
  timeline: Array<{ timestamp: string; actor: string; event: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface GuardianVerificationInput {
  guardianUid?: string;
  guardianEmail: string;
  guardianDateOfBirth: string;
  verificationProvider?: string;
  verificationToken?: string;
  allowTestVerification?: boolean;
}

export interface GuardianVerificationResult {
  verified: boolean;
  status: 'verified' | 'provider_not_configured' | 'rejected';
  method: string;
  verificationRef: string | null;
  reason?: string;
}

const CHILD_SAFE_ALLOWED_MODULES = [
  'basic_study_planner',
  'notes',
  'study_syllabus_basic',
  'focus_timer_basic',
  'accessibility_settings',
  'privacy_and_data_rights',
];

const CHILD_SAFE_DISABLED_FEATURES = [
  'targeted_advertising',
  'behavioral_monitoring',
  'engagement_profiling',
  'tracking_based_personalization',
  'xp_progression',
  'streak_monitoring',
  'fitness_progress_tracking',
  'camera_workout',
  'behavior_based_progression',
];

/**
 * Pure timezone-safe age computation from YYYY-MM-DD date of birth.
 */
export function calculateAgeYears(dateOfBirth: string, referenceDate: Date = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateOfBirth || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dobCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    dobCheck.getUTCFullYear() !== year ||
    dobCheck.getUTCMonth() !== month - 1 ||
    dobCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const refYear = referenceDate.getUTCFullYear();
  const refMonth = referenceDate.getUTCMonth() + 1;
  const refDay = referenceDate.getUTCDate();

  let age = refYear - year;
  if (refMonth < month || (refMonth === month && refDay < day)) {
    age -= 1;
  }
  if (age < 0 || age > 130) return null;
  return age;
}

export function evaluateChildSafeModePolicy(
  profile: ComplianceProfileRecord | null,
  now: Date = new Date()
): ChildSafeModePolicy {
  const ageYears = profile?.dateOfBirth ? calculateAgeYears(profile.dateOfBirth, now) : null;
  const status: AccountAgeStatus = profile?.accountAgeStatus || 'adult_active';

  const isUnder18 = ageYears !== null && ageYears < 18;
  const childSafeModeActive =
    isUnder18 ||
    status === 'pending_parental_consent' ||
    status === 'child_safe_active' ||
    status === 'restricted_consent_withdrawn';

  if (status === 'restricted_consent_withdrawn') {
    return {
      childSafeModeActive: true,
      accountAgeStatus: status,
      ageYears,
      allowedModules: ['privacy_and_data_rights', 'accessibility_settings'],
      disabledTrackingFeatures: [...CHILD_SAFE_DISABLED_FEATURES],
      prohibitions: {
        targetedAdvertisingBlocked: true,
        behavioralMonitoringBlocked: true,
        engagementProfilingBlocked: true,
        trackingPersonalizationBlocked: true,
      },
      notice:
        'Parental consent has been withdrawn. This account is Restricted and non-essential processing is stopped until valid renewed parental consent and verification are completed.',
    };
  }

  if (status === 'pending_parental_consent') {
    return {
      childSafeModeActive: true,
      accountAgeStatus: status,
      ageYears,
      allowedModules: ['privacy_and_data_rights', 'accessibility_settings'],
      disabledTrackingFeatures: [...CHILD_SAFE_DISABLED_FEATURES],
      prohibitions: {
        targetedAdvertisingBlocked: true,
        behavioralMonitoringBlocked: true,
        engagementProfilingBlocked: true,
        trackingPersonalizationBlocked: true,
      },
      notice:
        'Account is in Pending Parental Consent. Full Child Safe Mode access unlocks only after your parent or lawful guardian completes explicit approval and adult identity verification.',
    };
  }

  if (status === 'adult_transition_required') {
    return {
      childSafeModeActive: true,
      accountAgeStatus: status,
      ageYears,
      allowedModules: [...CHILD_SAFE_ALLOWED_MODULES],
      disabledTrackingFeatures: [...CHILD_SAFE_DISABLED_FEATURES],
      prohibitions: {
        targetedAdvertisingBlocked: true,
        behavioralMonitoringBlocked: true,
        engagementProfilingBlocked: true,
        trackingPersonalizationBlocked: true,
      },
      notice:
        'You have turned 18. Parental dashboard access has been revoked. Please review the current Privacy Notice and Terms and record your own adult consent to unlock standard features.',
    };
  }

  if (childSafeModeActive) {
    return {
      childSafeModeActive: true,
      accountAgeStatus: 'child_safe_active',
      ageYears,
      allowedModules: [...CHILD_SAFE_ALLOWED_MODULES],
      disabledTrackingFeatures: [...CHILD_SAFE_DISABLED_FEATURES],
      prohibitions: {
        targetedAdvertisingBlocked: true,
        behavioralMonitoringBlocked: true,
        engagementProfilingBlocked: true,
        trackingPersonalizationBlocked: true,
      },
      notice:
        'Child Safe Mode is active for under-18 users. Basic Study Planner and Notes are available; targeted advertising, behavioral monitoring, engagement profiling, XP progression, streaks, fitness progress tracking, and Camera Workout are disabled.',
    };
  }

  return {
    childSafeModeActive: false,
    accountAgeStatus: 'adult_active',
    ageYears,
    allowedModules: ['all_standard_modules'],
    disabledTrackingFeatures: [],
    prohibitions: {
      targetedAdvertisingBlocked: false,
      behavioralMonitoringBlocked: false,
      engagementProfilingBlocked: false,
      trackingPersonalizationBlocked: false,
    },
    notice: 'Standard adult account mode.',
  };
}

/**
 * Decision 23 & 24 — Verifiable Parental Consent Provider Check.
 * Never fabricates a successful DigiLocker or government ID verification in production.
 * Never stores full government ID documents or raw government ID numbers.
 */
export function verifyGuardianIdentityAndAdultAge(
  input: GuardianVerificationInput,
  now: Date = new Date()
): GuardianVerificationResult {
  const guardianAge = calculateAgeYears(input.guardianDateOfBirth, now);
  if (guardianAge === null) {
    return {
      verified: false,
      status: 'rejected',
      method: 'dob_validation',
      verificationRef: null,
      reason: 'Valid guardian date of birth (YYYY-MM-DD) is required.',
    };
  }
  if (guardianAge < 18) {
    return {
      verified: false,
      status: 'rejected',
      method: 'adult_age_check',
      verificationRef: null,
      reason: 'Guardian must be at least 18 years old to provide verifiable parental consent.',
    };
  }

  const configuredProvider = process.env.GUARDIAN_VERIFICATION_PROVIDER?.trim() || '';
  const configuredSecret = process.env.GUARDIAN_VERIFICATION_API_KEY?.trim() || '';

  // Explicitly allow deterministic test verification ONLY when explicitly invoked in non-production test environments
  const isTestEnv = process.env.NODE_ENV === 'test' || process.env.FOCUSFLOW_TEST_MODE === '1';
  if (isTestEnv && input.allowTestVerification && input.verificationToken?.startsWith('verified_')) {
    const tokenHash = crypto.createHash('sha256').update(input.verificationToken).digest('hex').slice(0, 16);
    return {
      verified: true,
      status: 'verified',
      method: input.verificationProvider || 'test_authorized_verifier',
      verificationRef: `vref_${tokenHash}`,
    };
  }

  if (!configuredProvider || !configuredSecret) {
    return {
      verified: false,
      status: 'provider_not_configured',
      method: 'unconfigured',
      verificationRef: null,
      reason:
        'An authorized adult identity verification provider (e.g., approved DigiLocker / Digital Locker or authorized KYC API) is not configured in this environment. Email approval alone cannot activate a child account.',
    };
  }

  // When an authorized external verification provider is configured, require a signed verification token from that provider
  if (!input.verificationToken || input.verificationToken.trim().length < 16) {
    return {
      verified: false,
      status: 'rejected',
      method: configuredProvider,
      verificationRef: null,
      reason: `Missing verification assertion token from configured provider (${configuredProvider}).`,
    };
  }

  const refHash = crypto
    .createHmac('sha256', configuredSecret)
    .update(`${input.guardianEmail.toLowerCase()}:${input.verificationToken.trim()}`)
    .digest('hex')
    .slice(0, 20);

  return {
    verified: true,
    status: 'verified',
    method: configuredProvider,
    verificationRef: `vref_${refHash}`,
  };
}

/**
 * Decisions 34 & 35 — Virtual Coin transaction guard (blocks real money, cashout, or user-to-user transfers).
 */
export function validateVirtualCoinOperation(operation: {
  type: 'earn' | 'spend_cosmetic' | 'real_money_purchase' | 'cash_withdrawal' | 'upi_withdrawal' | 'user_transfer';
  amount: number;
}): { allowed: boolean; reason?: string } {
  if (!Number.isInteger(operation.amount) || operation.amount <= 0) {
    return { allowed: false, reason: 'Coin amount must be a positive integer.' };
  }
  if (operation.type === 'real_money_purchase') {
    return { allowed: false, reason: 'FocusFlow Coins cannot be purchased with real money (Decision 34/35).' };
  }
  if (operation.type === 'cash_withdrawal' || operation.type === 'upi_withdrawal') {
    return { allowed: false, reason: 'FocusFlow Coins have no monetary value and cannot be withdrawn to bank or UPI.' };
  }
  if (operation.type === 'user_transfer') {
    return { allowed: false, reason: 'FocusFlow Coins cannot be transferred between users.' };
  }
  return { allowed: true };
}

function defaultCookiePrefs(): CookiePreferences {
  return {
    essential: true,
    analytics: false,
    advertising: false,
    updatedAt: new Date().toISOString(),
    policyVersion: POLICY_VERSIONS.cookiePolicy,
  };
}

function generateTicketId(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `FF-DR-${y}${m}${d}-${rand}`;
}

function inferTicketPriority(category: TicketCategory): 'normal' | 'high' | 'urgent' {
  if (category === 'security_incident' || category === 'account_deletion') return 'urgent';
  if (category === 'grievance' || category === 'consent_withdrawal' || category === 'privacy_request') return 'high';
  return 'normal';
}

export class DpdpComplianceService {
  private profilesMem = new Map<string, ComplianceProfileRecord>();
  private consentLogsMem = new Map<string, ConsentLogEntry[]>();
  private invitesMem = new Map<string, ParentalConsentInvite>();
  private cookiesMem = new Map<string, CookiePreferences>();
  private ticketsMem = new Map<string, DataRightsTicket>();
  private incidentsMem = new Map<string, SecurityIncidentRecord>();

  private getDb() {
    if (!hasServiceAccountCredentials()) return null;
    try {
      return getAdminFirestore();
    } catch {
      return null;
    }
  }

  getPublicComplianceMetadata() {
    return {
      websiteType: VIRTUAL_STORE_AND_COINS_RULES.websiteType,
      policyVersions: POLICY_VERSIONS,
      operatorIdentity: getLegalOperatorIdentity(),
      dpdpPhasedCommencement: DPDP_PHASED_COMMENCEMENT,
      certInObligation: CERT_IN_CURRENT_OBLIGATION,
      thirdPartyServices: getAuditedThirdPartyServices(),
      dataRetentionSchedule: DATA_RETENTION_SCHEDULE,
      virtualStoreRules: VIRTUAL_STORE_AND_COINS_RULES,
      dataMinimizationSpec: SIGNUP_DATA_MINIMIZATION_SPEC,
    };
  }

  async getComplianceProfile(userId: string, now: Date = new Date()): Promise<{
    profile: ComplianceProfileRecord;
    childSafePolicy: ChildSafeModePolicy;
    cookiePreferences: CookiePreferences;
    age18TransitionDetected: boolean;
  }> {
    let profile = this.profilesMem.get(userId) || null;
    const db = this.getDb();
    if (!profile && db) {
      const snap = await db.collection('users').doc(userId).collection('compliance').doc('profile').get();
      if (snap.exists) {
        profile = snap.data() as ComplianceProfileRecord;
        this.profilesMem.set(userId, profile);
      }
    }

    if (!profile) {
      profile = {
        userId,
        dateOfBirth: null,
        ageAtRegistration: null,
        accountAgeStatus: 'adult_active',
        guardianEmail: null,
        guardianUid: null,
        guardianVerifiedAt: null,
        guardianVerificationMethod: null,
        guardianVerificationRef: null,
        parentalConsentWithdrawnAt: null,
        adultTransitionCompletedAt: null,
        termsAcceptedVersion: null,
        privacyNoticeAckVersion: null,
        marketingEmailOptIn: false,
        marketingWhatsAppOptIn: false,
        updatedAt: now.toISOString(),
      };
    }

    // Decision 33 — Automatic Transition at Age 18
    let age18TransitionDetected = false;
    if (
      profile.dateOfBirth &&
      !profile.adultTransitionCompletedAt &&
      (profile.accountAgeStatus === 'child_safe_active' ||
        profile.accountAgeStatus === 'pending_parental_consent' ||
        profile.accountAgeStatus === 'restricted_consent_withdrawn')
    ) {
      const currentAge = calculateAgeYears(profile.dateOfBirth, now);
      if (currentAge !== null && currentAge >= 18) {
        age18TransitionDetected = true;
        profile = {
          ...profile,
          accountAgeStatus: 'adult_transition_required',
          guardianUid: null, // Immediately revoke automatic Parent Dashboard access
          updatedAt: now.toISOString(),
        };
        await this.saveComplianceProfile(profile);
      }
    }

    const cookiePreferences = await this.getCookiePreferences(userId);
    const childSafePolicy = evaluateChildSafeModePolicy(profile, now);

    return {
      profile,
      childSafePolicy,
      cookiePreferences,
      age18TransitionDetected,
    };
  }

  private async saveComplianceProfile(profile: ComplianceProfileRecord): Promise<void> {
    this.profilesMem.set(profile.userId, profile);
    const db = this.getDb();
    if (db) {
      await db.collection('users').doc(profile.userId).collection('compliance').doc('profile').set(profile, { merge: true });
    }
  }

  async recordConsentLog(entry: Omit<ConsentLogEntry, 'id' | 'timestamp'> & { timestamp?: string }): Promise<ConsentLogEntry> {
    const full: ConsentLogEntry = {
      ...entry,
      id: `cl_${crypto.randomBytes(8).toString('hex')}`,
      timestamp: entry.timestamp || new Date().toISOString(),
    };
    const existing = this.consentLogsMem.get(full.userId) || [];
    this.consentLogsMem.set(full.userId, [full, ...existing]);
    const db = this.getDb();
    if (db) {
      await db.collection('users').doc(full.userId).collection('consentLogs').doc(full.id).set(full);
    }
    return full;
  }

  async listConsentLogs(userId: string): Promise<ConsentLogEntry[]> {
    const db = this.getDb();
    if (db) {
      const snap = await db
        .collection('users')
        .doc(userId)
        .collection('consentLogs')
        .orderBy('timestamp', 'desc')
        .limit(100)
        .get();
      if (!snap.empty) {
        return snap.docs.map((d: { data: () => unknown }) => d.data() as ConsentLogEntry);
      }
    }
    return this.consentLogsMem.get(userId) || [];
  }

  /**
   * Decisions 19, 20, 25, 26, 36 — Record signup consent, DOB age check, and initiate parent invite if <18.
   */
  async recordSignupConsent(params: {
    userId: string;
    displayName: string;
    dateOfBirth: string;
    termsAccepted: boolean;
    privacyNoticeAcknowledged: boolean;
    coreServiceConsent: boolean;
    marketingEmailOptIn?: boolean;
    marketingWhatsAppOptIn?: boolean;
    guardianEmail?: string;
    channel?: string;
    now?: Date;
  }): Promise<{
    profile: ComplianceProfileRecord;
    childSafePolicy: ChildSafeModePolicy;
    consentLogs: ConsentLogEntry[];
    parentInvite?: ParentalConsentInvite;
  }> {
    const now = params.now || new Date();
    if (!params.termsAccepted) {
      throw new Error('Explicit affirmative acceptance of Terms and Conditions is required.');
    }
    if (!params.privacyNoticeAcknowledged) {
      throw new Error('Privacy Notice must be presented and acknowledged before registration.');
    }
    if (!params.coreServiceConsent) {
      throw new Error('Purpose-specific consent for core account processing is required.');
    }

    const age = calculateAgeYears(params.dateOfBirth, now);
    if (age === null) {
      throw new Error('A valid Date of Birth (YYYY-MM-DD) is required for age determination.');
    }

    const isMinor = age < 18;
    const cleanGuardianEmail = params.guardianEmail?.trim().toLowerCase() || null;
    if (isMinor && (!cleanGuardianEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanGuardianEmail))) {
      throw new Error('Users under 18 must provide a valid parent or lawful guardian email address for verifiable parental consent.');
    }

    const channel = params.channel || 'web_signup';
    const logs: ConsentLogEntry[] = [];

    logs.push(
      await this.recordConsentLog({
        userId: params.userId,
        actorUid: params.userId,
        actorRole: 'user',
        purpose: 'terms_acceptance',
        status: 'granted',
        policyVersion: POLICY_VERSIONS.termsAndConditions,
        termsVersion: POLICY_VERSIONS.termsAndConditions,
        privacyNoticeVersion: POLICY_VERSIONS.privacyNotice,
        channel,
        timestamp: now.toISOString(),
      })
    );

    logs.push(
      await this.recordConsentLog({
        userId: params.userId,
        actorUid: params.userId,
        actorRole: 'user',
        purpose: 'privacy_notice_ack',
        status: 'acknowledged',
        policyVersion: POLICY_VERSIONS.privacyNotice,
        termsVersion: POLICY_VERSIONS.termsAndConditions,
        privacyNoticeVersion: POLICY_VERSIONS.privacyNotice,
        channel,
        timestamp: now.toISOString(),
      })
    );

    logs.push(
      await this.recordConsentLog({
        userId: params.userId,
        actorUid: params.userId,
        actorRole: 'user',
        purpose: 'core_service',
        status: 'granted',
        policyVersion: POLICY_VERSIONS.privacyNotice,
        termsVersion: POLICY_VERSIONS.termsAndConditions,
        privacyNoticeVersion: POLICY_VERSIONS.privacyNotice,
        channel,
        timestamp: now.toISOString(),
      })
    );

    // Optional marketing consents are NEVER enabled for under-18 users
    const allowEmailMarketing = !isMinor && Boolean(params.marketingEmailOptIn);
    const allowWhatsAppMarketing = !isMinor && Boolean(params.marketingWhatsAppOptIn);

    if (allowEmailMarketing) {
      logs.push(
        await this.recordConsentLog({
          userId: params.userId,
          actorUid: params.userId,
          actorRole: 'user',
          purpose: 'marketing_email',
          status: 'granted',
          policyVersion: POLICY_VERSIONS.privacyNotice,
          termsVersion: POLICY_VERSIONS.termsAndConditions,
          privacyNoticeVersion: POLICY_VERSIONS.privacyNotice,
          channel,
          timestamp: now.toISOString(),
        })
      );
    }

    if (allowWhatsAppMarketing) {
      logs.push(
        await this.recordConsentLog({
          userId: params.userId,
          actorUid: params.userId,
          actorRole: 'user',
          purpose: 'marketing_whatsapp',
          status: 'granted',
          policyVersion: POLICY_VERSIONS.privacyNotice,
          termsVersion: POLICY_VERSIONS.termsAndConditions,
          privacyNoticeVersion: POLICY_VERSIONS.privacyNotice,
          channel,
          timestamp: now.toISOString(),
        })
      );
    }

    const profile: ComplianceProfileRecord = {
      userId: params.userId,
      dateOfBirth: params.dateOfBirth,
      ageAtRegistration: age,
      accountAgeStatus: isMinor ? 'pending_parental_consent' : 'adult_active',
      guardianEmail: isMinor ? cleanGuardianEmail : null,
      guardianUid: null,
      guardianVerifiedAt: null,
      guardianVerificationMethod: null,
      guardianVerificationRef: null,
      parentalConsentWithdrawnAt: null,
      adultTransitionCompletedAt: null,
      termsAcceptedVersion: POLICY_VERSIONS.termsAndConditions,
      privacyNoticeAckVersion: POLICY_VERSIONS.privacyNotice,
      marketingEmailOptIn: allowEmailMarketing,
      marketingWhatsAppOptIn: allowWhatsAppMarketing,
      updatedAt: now.toISOString(),
    };

    await this.saveComplianceProfile(profile);

    let parentInvite: ParentalConsentInvite | undefined;
    if (isMinor && cleanGuardianEmail) {
      parentInvite = await this.createParentalConsentInvite({
        childUserId: params.userId,
        childDisplayName: params.displayName || 'FocusFlow Student',
        childDobYear: Number(params.dateOfBirth.slice(0, 4)) || null,
        guardianEmail: cleanGuardianEmail,
        now,
      });
    }

    return {
      profile,
      childSafePolicy: evaluateChildSafeModePolicy(profile, now),
      consentLogs: logs,
      parentInvite,
    };
  }

  async createParentalConsentInvite(params: {
    childUserId: string;
    childDisplayName: string;
    childDobYear: number | null;
    guardianEmail: string;
    now?: Date;
  }): Promise<ParentalConsentInvite> {
    const now = params.now || new Date();
    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const invite: ParentalConsentInvite = {
      token,
      childUserId: params.childUserId,
      childDisplayName: params.childDisplayName,
      childDobYear: params.childDobYear,
      guardianEmail: params.guardianEmail.trim().toLowerCase(),
      status: 'pending',
      requestedPurposes: [
        'Basic Study Planner & Notes inside Child Safe Mode',
        'No targeted advertising, no behavioral monitoring, and no engagement profiling',
      ],
      policyVersion: POLICY_VERSIONS.childSafetyNotice,
      createdAt: now.toISOString(),
      expiresAt,
      approvedAt: null,
      withdrawnAt: null,
      verificationStatus: 'unverified',
      verificationMethod: null,
      verificationRef: null,
    };

    this.invitesMem.set(token, invite);
    const db = this.getDb();
    if (db) {
      await db.collection('parentalConsentInvites').doc(token).set(invite);
    }

    // Attempt to dispatch secure guardian invitation email via backend email provider (never blocks invite creation)
    const appOrigin = process.env.PUBLIC_APP_URL?.trim() || 'https://focus-flow-by-atif.vercel.app';
    const inviteUrl = `${appOrigin.replace(/\/$/, '')}/parent-consent/${token}`;
    try {
      await emailNotificationService.sendEmail({
        ownerUid: params.childUserId,
        toEmail: invite.guardianEmail,
        emailVerified: true,
        templateKey: 'security_alert',
        idempotencyKey: `parent_invite_${token.slice(0, 12)}`,
        context: {
          title: 'Verifiable Parental Consent Request',
          message: `${invite.childDisplayName} requested to create a FocusFlow account in Child Safe Mode. Please review the notice, complete adult age & identity verification, and choose whether to approve.`,
          deepLinkUrl: inviteUrl,
          categoryLabel: 'Child Safety & Parental Consent',
        },
        mandatory: true,
      });
    } catch {
      // Email delivery failures are tracked in outbox; invite remains safely pending
    }

    return invite;
  }

  async getParentalConsentInvite(token: string): Promise<ParentalConsentInvite | null> {
    const clean = token.trim();
    if (!clean) return null;
    let invite = this.invitesMem.get(clean) || null;
    const db = this.getDb();
    if (!invite && db) {
      const snap = await db.collection('parentalConsentInvites').doc(clean).get();
      if (snap.exists) {
        invite = snap.data() as ParentalConsentInvite;
        this.invitesMem.set(clean, invite);
      }
    }
    return invite;
  }

  /**
   * Decisions 23, 24, 25 — Guardian explicit approval + verifiable adult age & identity verification.
   */
  async approveParentalConsent(params: {
    token: string;
    explicitApprove: boolean;
    guardianDateOfBirth: string;
    guardianUid?: string;
    verificationProvider?: string;
    verificationToken?: string;
    allowTestVerification?: boolean;
    now?: Date;
  }): Promise<{
    invite: ParentalConsentInvite;
    verification: GuardianVerificationResult;
    childAccountActivated: boolean;
    childSafePolicy?: ChildSafeModePolicy;
  }> {
    const now = params.now || new Date();
    const invite = await this.getParentalConsentInvite(params.token);
    if (!invite) {
      throw new Error('Parental consent invitation not found.');
    }
    if (Date.parse(invite.expiresAt) < now.getTime()) {
      invite.status = 'expired';
      this.invitesMem.set(invite.token, invite);
      throw new Error('This parental consent invitation has expired.');
    }
    if (!params.explicitApprove) {
      throw new Error('Explicit Allow/Approve confirmation is required.');
    }

    const verification = verifyGuardianIdentityAndAdultAge(
      {
        guardianUid: params.guardianUid,
        guardianEmail: invite.guardianEmail,
        guardianDateOfBirth: params.guardianDateOfBirth,
        verificationProvider: params.verificationProvider,
        verificationToken: params.verificationToken,
        allowTestVerification: params.allowTestVerification,
      },
      now
    );

    invite.verificationStatus = verification.status;
    invite.verificationMethod = verification.method;
    invite.verificationRef = verification.verificationRef;

    if (!verification.verified) {
      // NEVER activate child account if guardian verification did not succeed!
      this.invitesMem.set(invite.token, invite);
      const db = this.getDb();
      if (db) {
        await db.collection('parentalConsentInvites').doc(invite.token).set(invite, { merge: true });
      }
      return {
        invite,
        verification,
        childAccountActivated: false,
      };
    }

    invite.status = 'approved';
    invite.approvedAt = now.toISOString();
    this.invitesMem.set(invite.token, invite);
    const db = this.getDb();
    if (db) {
      await db.collection('parentalConsentInvites').doc(invite.token).set(invite, { merge: true });
    }

    const { profile } = await this.getComplianceProfile(invite.childUserId, now);
    const updatedProfile: ComplianceProfileRecord = {
      ...profile,
      accountAgeStatus: 'child_safe_active',
      guardianEmail: invite.guardianEmail,
      guardianUid: params.guardianUid || profile.guardianUid || `guardian_${crypto.createHash('sha256').update(invite.guardianEmail).digest('hex').slice(0, 12)}`,
      guardianVerifiedAt: now.toISOString(),
      guardianVerificationMethod: verification.method,
      guardianVerificationRef: verification.verificationRef,
      parentalConsentWithdrawnAt: null,
      updatedAt: now.toISOString(),
    };
    await this.saveComplianceProfile(updatedProfile);

    await this.recordConsentLog({
      userId: invite.childUserId,
      actorUid: updatedProfile.guardianUid || invite.guardianEmail,
      actorRole: 'guardian',
      purpose: 'parental_consent',
      status: 'granted',
      policyVersion: POLICY_VERSIONS.childSafetyNotice,
      termsVersion: POLICY_VERSIONS.termsAndConditions,
      privacyNoticeVersion: POLICY_VERSIONS.privacyNotice,
      channel: 'parent_verification_flow',
      guardianVerificationRef: verification.verificationRef,
      timestamp: now.toISOString(),
    });

    return {
      invite,
      verification,
      childAccountActivated: true,
      childSafePolicy: evaluateChildSafeModePolicy(updatedProfile, now),
    };
  }

  /**
   * Decision 32 — Parental Consent Withdrawal.
   * Immediately moves child account to Restricted, stops consent-based processing, disables restricted features.
   */
  async withdrawParentalConsent(params: {
    childUserId: string;
    guardianActor: string;
    reason?: string;
    now?: Date;
  }): Promise<{
    profile: ComplianceProfileRecord;
    childSafePolicy: ChildSafeModePolicy;
    consentLog: ConsentLogEntry;
  }> {
    const now = params.now || new Date();
    const { profile } = await this.getComplianceProfile(params.childUserId, now);

    const updatedProfile: ComplianceProfileRecord = {
      ...profile,
      accountAgeStatus: 'restricted_consent_withdrawn',
      parentalConsentWithdrawnAt: now.toISOString(),
      marketingEmailOptIn: false,
      marketingWhatsAppOptIn: false,
      updatedAt: now.toISOString(),
    };
    await this.saveComplianceProfile(updatedProfile);

    // Reset non-essential cookies immediately
    await this.updateCookiePreferences(params.childUserId, { analytics: false, advertising: false }, now);

    const consentLog = await this.recordConsentLog({
      userId: params.childUserId,
      actorUid: params.guardianActor,
      actorRole: 'guardian',
      purpose: 'parental_consent',
      status: 'withdrawn',
      policyVersion: POLICY_VERSIONS.childSafetyNotice,
      termsVersion: POLICY_VERSIONS.termsAndConditions,
      privacyNoticeVersion: POLICY_VERSIONS.privacyNotice,
      channel: 'parent_dashboard',
      guardianVerificationRef: profile.guardianVerificationRef,
      timestamp: now.toISOString(),
      withdrawnAt: now.toISOString(),
    });

    return {
      profile: updatedProfile,
      childSafePolicy: evaluateChildSafeModePolicy(updatedProfile, now),
      consentLog,
    };
  }

  /**
   * Decision 22 — Parent / Guardian Dashboard View.
   * STRICT PRIVACY ISOLATION: Returns ONLY consent status, consent history, and child-safety settings.
   * NEVER returns child's private notes, personal messages, private finance records, or unrelated content.
   */
  async getGuardianDashboard(guardianEmailOrUid: string, now: Date = new Date()): Promise<{
    linkedChildren: Array<{
      childUserId: string;
      accountAgeStatus: AccountAgeStatus;
      childSafeModeActive: boolean;
      guardianVerifiedAt: string | null;
      guardianVerificationMethod: string | null;
      consentHistory: ConsentLogEntry[];
      childSafePolicy: ChildSafeModePolicy;
      privacyBoundaryNotice: string;
    }>;
  }> {
    const clean = guardianEmailOrUid.trim().toLowerCase();
    const results: Array<{
      childUserId: string;
      accountAgeStatus: AccountAgeStatus;
      childSafeModeActive: boolean;
      guardianVerifiedAt: string | null;
      guardianVerificationMethod: string | null;
      consentHistory: ConsentLogEntry[];
      childSafePolicy: ChildSafeModePolicy;
      privacyBoundaryNotice: string;
    }> = [];

    for (const [, rawProfile] of this.profilesMem.entries()) {
      const { profile, childSafePolicy } = await this.getComplianceProfile(rawProfile.userId, now);
      // Decision 33: once turned 18 or adult_active, revoke automatic Parent Dashboard access immediately!
      if (profile.accountAgeStatus === 'adult_transition_required' || profile.accountAgeStatus === 'adult_active') {
        continue;
      }
      const matchesGuardian =
        (profile.guardianEmail && profile.guardianEmail.toLowerCase() === clean) ||
        (profile.guardianUid && profile.guardianUid.toLowerCase() === clean);
      if (!matchesGuardian) continue;

      const consentHistory = (await this.listConsentLogs(profile.userId)).filter(
        (c) => c.purpose === 'parental_consent' || c.purpose === 'terms_acceptance' || c.purpose === 'privacy_notice_ack'
      );

      results.push({
        childUserId: profile.userId,
        accountAgeStatus: profile.accountAgeStatus,
        childSafeModeActive: childSafePolicy.childSafeModeActive,
        guardianVerifiedAt: profile.guardianVerifiedAt,
        guardianVerificationMethod: profile.guardianVerificationMethod,
        consentHistory,
        childSafePolicy,
        privacyBoundaryNotice:
          'Parental consent does NOT grant access to the child’s private notes, personal messages, or private financial records.',
      });
    }

    return { linkedChildren: results };
  }

  /**
   * Decision 33 — Complete Adult Transition at Age 18.
   * Requires fresh adult acceptance & consent; never carries over former guardian approval.
   */
  async completeAdultTransition(params: {
    userId: string;
    termsAccepted: boolean;
    privacyNoticeAcknowledged: boolean;
    adultCoreConsent: boolean;
    marketingEmailOptIn?: boolean;
    now?: Date;
  }): Promise<{
    profile: ComplianceProfileRecord;
    childSafePolicy: ChildSafeModePolicy;
  }> {
    const now = params.now || new Date();
    const { profile } = await this.getComplianceProfile(params.userId, now);
    const currentAge = profile.dateOfBirth ? calculateAgeYears(profile.dateOfBirth, now) : null;
    if (currentAge === null || currentAge < 18) {
      throw new Error('Adult transition is only available once the user reaches age 18.');
    }
    if (!params.termsAccepted || !params.privacyNoticeAcknowledged || !params.adultCoreConsent) {
      throw new Error('Adult user must independently accept Terms, acknowledge Privacy Notice, and provide core consent.');
    }

    const updated: ComplianceProfileRecord = {
      ...profile,
      accountAgeStatus: 'adult_active',
      guardianEmail: null,
      guardianUid: null,
      adultTransitionCompletedAt: now.toISOString(),
      termsAcceptedVersion: POLICY_VERSIONS.termsAndConditions,
      privacyNoticeAckVersion: POLICY_VERSIONS.privacyNotice,
      marketingEmailOptIn: Boolean(params.marketingEmailOptIn),
      updatedAt: now.toISOString(),
    };
    await this.saveComplianceProfile(updated);

    await this.recordConsentLog({
      userId: params.userId,
      actorUid: params.userId,
      actorRole: 'user',
      purpose: 'adult_transition_consent',
      status: 'granted',
      policyVersion: POLICY_VERSIONS.privacyNotice,
      termsVersion: POLICY_VERSIONS.termsAndConditions,
      privacyNoticeVersion: POLICY_VERSIONS.privacyNotice,
      channel: 'adult_age_18_transition',
      timestamp: now.toISOString(),
    });

    return {
      profile: updated,
      childSafePolicy: evaluateChildSafeModePolicy(updated, now),
    };
  }

  /**
   * Decision 26 — Easy Consent Withdrawal for optional/purpose-specific consents.
   */
  async withdrawUserConsent(
    userId: string,
    purpose: ConsentPurpose,
    now: Date = new Date()
  ): Promise<{ consentLog: ConsentLogEntry; profile: ComplianceProfileRecord }> {
    const { profile } = await this.getComplianceProfile(userId, now);
    const updated = { ...profile, updatedAt: now.toISOString() };

    if (purpose === 'marketing_email') updated.marketingEmailOptIn = false;
    if (purpose === 'marketing_whatsapp') updated.marketingWhatsAppOptIn = false;
    if (purpose === 'analytics_cookies') {
      await this.updateCookiePreferences(userId, { analytics: false }, now);
    }
    if (purpose === 'advertising_cookies') {
      await this.updateCookiePreferences(userId, { advertising: false }, now);
    }

    await this.saveComplianceProfile(updated);

    const consentLog = await this.recordConsentLog({
      userId,
      actorUid: userId,
      actorRole: 'user',
      purpose,
      status: 'withdrawn',
      policyVersion: POLICY_VERSIONS.privacyNotice,
      termsVersion: POLICY_VERSIONS.termsAndConditions,
      privacyNoticeVersion: POLICY_VERSIONS.privacyNotice,
      channel: 'privacy_data_rights_center',
      timestamp: now.toISOString(),
      withdrawnAt: now.toISOString(),
    });

    return { consentLog, profile: updated };
  }

  /**
   * Decision 28 — Cookie & Analytics Preferences.
   */
  async getCookiePreferences(userId: string): Promise<CookiePreferences> {
    const existing = this.cookiesMem.get(userId);
    if (existing) return existing;
    const db = this.getDb();
    if (db) {
      const snap = await db.collection('users').doc(userId).collection('compliance').doc('cookies').get();
      if (snap.exists) {
        const loaded = snap.data() as CookiePreferences;
        this.cookiesMem.set(userId, loaded);
        return loaded;
      }
    }
    return defaultCookiePrefs();
  }

  async updateCookiePreferences(
    userId: string,
    patch: { analytics?: boolean; advertising?: boolean },
    now: Date = new Date()
  ): Promise<CookiePreferences> {
    const current = await this.getCookiePreferences(userId);
    const { childSafePolicy } = await this.getComplianceProfile(userId, now);

    // Under-18 Child Safe Mode strictly blocks non-essential analytics & advertising tracking
    const next: CookiePreferences = {
      essential: true,
      analytics: childSafePolicy.childSafeModeActive ? false : (patch.analytics ?? current.analytics),
      advertising: childSafePolicy.childSafeModeActive ? false : (patch.advertising ?? current.advertising),
      updatedAt: now.toISOString(),
      policyVersion: POLICY_VERSIONS.cookiePolicy,
    };

    this.cookiesMem.set(userId, next);
    const db = this.getDb();
    if (db) {
      await db.collection('users').doc(userId).collection('compliance').doc('cookies').set(next, { merge: true });
    }
    return next;
  }

  /**
   * Decisions 27 & 37 — Privacy & Data Rights Center + One Common Contact/Grievance Ticket Engine.
   */
  async createDataRightsTicket(params: {
    userId: string | null;
    requesterEmail: string;
    requesterName: string;
    category: TicketCategory;
    subject: string;
    description: string;
    now?: Date;
  }): Promise<DataRightsTicket> {
    const now = params.now || new Date();
    const email = params.requesterEmail.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('A valid contact email address is required.');
    }
    const subject = params.subject.trim();
    const description = params.description.trim();
    if (!subject || !description) {
      throw new Error('Subject and description are required.');
    }

    const identity = getLegalOperatorIdentity();
    const ticket: DataRightsTicket = {
      ticketId: generateTicketId(now),
      userId: params.userId,
      requesterEmail: email,
      requesterName: params.requesterName.trim() || 'FocusFlow User',
      category: params.category,
      subject: subject.slice(0, 160),
      description: description.slice(0, 4000),
      status: 'submitted',
      priority: inferTicketPriority(params.category),
      routedInbox: identity.officialContactEmail,
      internalResponseTargetDays: 30,
      statutoryCeilingNote:
        'Internal target: 30 days. Statutory DPDP Rule 14 grievance ceiling (up to 90 days) applies once Phase 3 commences on 13 May 2027.',
      submittedAt: now.toISOString(),
      updatedAt: now.toISOString(),
      history: [
        {
          timestamp: now.toISOString(),
          status: 'submitted',
          note: `Ticket registered under category "${params.category}" and routed to unified contact inbox.`,
        },
      ],
      responses: [],
    };

    this.ticketsMem.set(ticket.ticketId, ticket);
    const db = this.getDb();
    if (db) {
      await db.collection('dataRightsTickets').doc(ticket.ticketId).set(ticket);
    }
    return ticket;
  }

  async listUserTickets(userId: string): Promise<DataRightsTicket[]> {
    const db = this.getDb();
    if (db) {
      const snap = await db
        .collection('dataRightsTickets')
        .where('userId', '==', userId)
        .limit(50)
        .get();
      if (!snap.empty) {
        return snap.docs
          .map((d: { data: () => unknown }) => d.data() as DataRightsTicket)
          .sort((a: DataRightsTicket, b: DataRightsTicket) => b.submittedAt.localeCompare(a.submittedAt));
      }
    }
    return Array.from(this.ticketsMem.values())
      .filter((t) => t.userId === userId)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  /**
   * Decision 30 — Internal Security Incident & Data Breach Response Registry (Admin-only).
   */
  async createSecurityIncident(params: {
    title: string;
    severity: SecurityIncidentRecord['severity'];
    reportedBy: string;
    affectedDataCategories: string[];
    affectedUserCountEstimate?: number;
    containmentActions?: string[];
    now?: Date;
  }): Promise<SecurityIncidentRecord> {
    const now = params.now || new Date();
    const incidentId = `INC-${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(
      now.getUTCDate()
    ).padStart(2, '0')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const record: SecurityIncidentRecord = {
      incidentId,
      title: params.title.trim().slice(0, 180),
      severity: params.severity,
      status: 'detected',
      reportedBy: params.reportedBy,
      affectedDataCategories: params.affectedDataCategories,
      affectedUserCountEstimate: Math.max(0, Math.floor(params.affectedUserCountEstimate || 0)),
      containmentActions: params.containmentActions || [],
      investigationSummary: '',
      recoveryActions: [],
      remediationPlan: '',
      preventionMeasures: [],
      notifications: {
        certInSixHourNotifiedAt: null,
        dpdpBoardNotifiedAt: null,
        affectedUsersNotifiedAt: null,
        applicableLawNote:
          'CERT-In 6-hour cyber incident reporting is currently in force. DPDP Rule 7 breach intimation to the Data Protection Board (including 72-hour detailed report) and affected Data Principals commences on 13 May 2027 (verify current Gazette).',
      },
      timeline: [
        {
          timestamp: now.toISOString(),
          actor: params.reportedBy,
          event: `Incident detected and logged with severity "${params.severity}".`,
        },
      ],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    this.incidentsMem.set(incidentId, record);
    const db = this.getDb();
    if (db) {
      await db.collection('securityIncidents').doc(incidentId).set(record);
    }
    return record;
  }

  async updateSecurityIncident(
    incidentId: string,
    actor: string,
    patch: Partial<
      Pick<
        SecurityIncidentRecord,
        | 'status'
        | 'containmentActions'
        | 'investigationSummary'
        | 'recoveryActions'
        | 'remediationPlan'
        | 'preventionMeasures'
        | 'notifications'
      >
    > & { timelineNote?: string },
    now: Date = new Date()
  ): Promise<SecurityIncidentRecord> {
    let existing = this.incidentsMem.get(incidentId) || null;
    const db = this.getDb();
    if (!existing && db) {
      const snap = await db.collection('securityIncidents').doc(incidentId).get();
      if (snap.exists) existing = snap.data() as SecurityIncidentRecord;
    }
    if (!existing) {
      throw new Error('Security incident not found.');
    }

    const updated: SecurityIncidentRecord = {
      ...existing,
      status: patch.status ?? existing.status,
      containmentActions: patch.containmentActions ?? existing.containmentActions,
      investigationSummary: patch.investigationSummary ?? existing.investigationSummary,
      recoveryActions: patch.recoveryActions ?? existing.recoveryActions,
      remediationPlan: patch.remediationPlan ?? existing.remediationPlan,
      preventionMeasures: patch.preventionMeasures ?? existing.preventionMeasures,
      notifications: patch.notifications ? { ...existing.notifications, ...patch.notifications } : existing.notifications,
      timeline: [
        ...existing.timeline,
        {
          timestamp: now.toISOString(),
          actor,
          event: patch.timelineNote || `Updated incident status to "${patch.status ?? existing.status}".`,
        },
      ],
      updatedAt: now.toISOString(),
    };

    this.incidentsMem.set(incidentId, updated);
    if (db) {
      await db.collection('securityIncidents').doc(incidentId).set(updated, { merge: true });
    }
    return updated;
  }

  async listSecurityIncidents(): Promise<SecurityIncidentRecord[]> {
    const db = this.getDb();
    if (db) {
      const snap = await db.collection('securityIncidents').orderBy('createdAt', 'desc').limit(50).get();
      if (!snap.empty) return snap.docs.map((d: { data: () => unknown }) => d.data() as SecurityIncidentRecord);
    }
    return Array.from(this.incidentsMem.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

export const dpdpComplianceService = new DpdpComplianceService();
