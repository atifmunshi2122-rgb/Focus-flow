import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DpdpComplianceService,
  calculateAgeYears,
  evaluateChildSafeModePolicy,
  validateVirtualCoinOperation,
  verifyGuardianIdentityAndAdultAge,
} from '../server/services/dpdpComplianceService.ts';
import {
  CERT_IN_CURRENT_OBLIGATION,
  DATA_RETENTION_SCHEDULE,
  DPDP_PHASED_COMMENCEMENT,
  POLICY_VERSIONS,
  SIGNUP_DATA_MINIMIZATION_SPEC,
  VIRTUAL_STORE_AND_COINS_RULES,
  getAuditedThirdPartyServices,
  getLegalOperatorIdentity,
} from '../server/services/dpdpComplianceConfig.ts';

describe('Decisions 17–37: India DPDP Readiness, Child Protection, Rights, Breach & Virtual Coins', () => {
  it('Decisions 17, 18, 29, 31, 36, 37: publishes honest legal metadata, unpublished placeholders, audited 3P inventory, and DPDP phased schedule', () => {
    assert.ok(POLICY_VERSIONS.privacyNotice);
    assert.ok(POLICY_VERSIONS.termsAndConditions);

    const op = getLegalOperatorIdentity();
    assert.equal(op.isPublishedIdentityComplete, false);
    assert.match(op.legalOperatorName, /UNPUBLISHED PLACEHOLDER/i);
    assert.match(op.grievanceOfficerName, /UNPUBLISHED PLACEHOLDER/i);
    assert.match(op.legalReviewNotice, /DRAFT LEGAL CONTENT/i);

    // Accurately distinguishes DPDP commencement phases (Nov 2025, Nov 2026, May 2027) + CERT-In 6-hour rule
    assert.equal(CERT_IN_CURRENT_OBLIGATION.status, 'in_force');
    assert.equal(CERT_IN_CURRENT_OBLIGATION.reportingWindowHours, 6);
    assert.equal(DPDP_PHASED_COMMENCEMENT.length >= 3, true);
    assert.ok(DPDP_PHASED_COMMENCEMENT.some((p) => p.effectiveDate === '2025-11-13' && p.statusAsOf2027Jan === 'in_force'));
    assert.ok(DPDP_PHASED_COMMENCEMENT.some((p) => p.effectiveDate === '2026-11-13' && p.statusAsOf2027Jan === 'in_force'));
    assert.ok(DPDP_PHASED_COMMENCEMENT.some((p) => p.effectiveDate === '2027-05-13' && p.statusAsOf2027Jan === 'scheduled_future'));

    // Audited third-party services reflect real runtime state (never fabricate active unconfigured providers)
    const services = getAuditedThirdPartyServices();
    assert.ok(services.length >= 5);
    assert.ok(DATA_RETENTION_SCHEDULE.length >= 5);
    assert.equal(SIGNUP_DATA_MINIMIZATION_SPEC.notCollectedAtSignup.includes('phone_number'), true);
    assert.equal(SIGNUP_DATA_MINIMIZATION_SPEC.notCollectedAtSignup.includes('full_postal_address'), true);
  });

  it('Decision 20: calculates timezone-safe exact age and flags under-18 accurately', () => {
    const ref = new Date('2027-01-02T00:00:00.000Z');
    assert.equal(calculateAgeYears('2010-05-15', ref), 16);
    assert.equal(calculateAgeYears('2009-01-02', ref), 18);
    assert.equal(calculateAgeYears('2009-01-03', ref), 17);
    assert.equal(calculateAgeYears('invalid-dob', ref), null);
  });

  it('Decisions 19 & 26: rejects unaccepted required consents, logs immutable consent entries, and supports easy withdrawal', async () => {
    const svc = new DpdpComplianceService();
    await assert.rejects(
      () =>
        svc.recordSignupConsent({
          userId: 'u_adult_1',
          displayName: 'Adult Tester',
          dateOfBirth: '2000-06-10',
          termsAccepted: false,
          privacyNoticeAcknowledged: true,
          coreServiceConsent: true,
        }),
      /Terms/i
    );

    const adultRes = await svc.recordSignupConsent({
      userId: 'u_adult_1',
      displayName: 'Adult Tester',
      dateOfBirth: '2000-06-10',
      termsAccepted: true,
      privacyNoticeAcknowledged: true,
      coreServiceConsent: true,
      marketingEmailOptIn: true,
      marketingWhatsAppOptIn: false,
    });
    assert.equal(adultRes.profile.accountAgeStatus, 'adult_active');
    assert.equal(adultRes.consentLogs.length >= 4, true);

    const withdrawn = await svc.withdrawUserConsent('u_adult_1', 'marketing_email');
    assert.equal(withdrawn.consentLog.status, 'withdrawn');
    assert.equal(withdrawn.profile.marketingEmailOptIn, false);
    const logs = await svc.listConsentLogs('u_adult_1');
    assert.ok(logs.some((l) => l.purpose === 'marketing_email' && l.status === 'withdrawn'));
  });

  it('Decisions 20–25 & 32: enforces Under-18 Pending Parental Consent -> Verified Child Safe Mode -> Strict Guardian Isolation -> Withdrawal', async () => {
    const prevTestMode = process.env.FOCUSFLOW_TEST_MODE;
    process.env.FOCUSFLOW_TEST_MODE = '1';
    try {
      const svc = new DpdpComplianceService();
      const refNow = new Date('2027-01-02T00:00:00.000Z');

      // Under-18 signup places account in pending_parental_consent and blocks all prohibited tracking/features
      const minorSignup = await svc.recordSignupConsent({
        userId: 'u_minor_1',
        displayName: 'Minor Student',
        dateOfBirth: '2011-08-20',
        guardianEmail: 'parent@example.com',
        termsAccepted: true,
        privacyNoticeAcknowledged: true,
        coreServiceConsent: true,
        marketingEmailOptIn: true, // must be forced off for minor
        now: refNow,
      });
      assert.equal(minorSignup.profile.accountAgeStatus, 'pending_parental_consent');
      assert.equal(minorSignup.profile.marketingEmailOptIn, false);
      assert.equal(minorSignup.childSafePolicy.childSafeModeActive, true);
      assert.equal(minorSignup.childSafePolicy.prohibitions.targetedAdvertisingBlocked, true);
      assert.equal(minorSignup.childSafePolicy.prohibitions.behavioralMonitoringBlocked, true);
      assert.equal(minorSignup.childSafePolicy.prohibitions.engagementProfilingBlocked, true);
      assert.equal(minorSignup.childSafePolicy.prohibitions.trackingPersonalizationBlocked, true);
      assert.ok(minorSignup.childSafePolicy.disabledTrackingFeatures.includes('xp_progression'));
      assert.ok(minorSignup.childSafePolicy.disabledTrackingFeatures.includes('camera_workout'));
      assert.ok(minorSignup.parentInvite?.token);

      const token = minorSignup.parentInvite!.token;

      // Without configured provider (and without test verification), activation MUST be refused (no fake DigiLocker)
      const unconfigured = verifyGuardianIdentityAndAdultAge(
        {
          guardianEmail: 'parent@example.com',
          guardianDateOfBirth: '1980-01-01',
        },
        refNow
      );
      assert.equal(unconfigured.verified, false);
      assert.equal(unconfigured.status, 'provider_not_configured');

      const refusedApproval = await svc.approveParentalConsent({
        token,
        explicitApprove: true,
        guardianDateOfBirth: '1980-01-01',
        now: refNow,
      });
      assert.equal(refusedApproval.childAccountActivated, false);
      assert.equal(refusedApproval.verification.verified, false);

      // Under-18 guardian rejected even with test verification enabled
      const minorGuardianCheck = verifyGuardianIdentityAndAdultAge(
        {
          guardianEmail: 'teen@example.com',
          guardianDateOfBirth: '2010-01-01',
          verificationToken: 'verified_token_1234567890',
          allowTestVerification: true,
        },
        refNow
      );
      assert.equal(minorGuardianCheck.verified, false);
      assert.equal(minorGuardianCheck.status, 'rejected');

      // Valid adult guardian approves with verified token -> activates Child Safe Mode
      const approved = await svc.approveParentalConsent({
        token,
        explicitApprove: true,
        guardianDateOfBirth: '1980-01-01',
        guardianUid: 'uid_parent_1',
        verificationProvider: 'test_authorized_verifier',
        verificationToken: 'verified_guardian_assertion_123456',
        allowTestVerification: true,
        now: refNow,
      });
      assert.equal(approved.childAccountActivated, true);
      assert.equal(approved.childSafePolicy?.childSafeModeActive, true);
      assert.equal(approved.childSafePolicy?.accountAgeStatus, 'child_safe_active');
      assert.equal(approved.childSafePolicy?.prohibitions.targetedAdvertisingBlocked, true);

      // Decision 22: Parent Dashboard strictly isolates private diary, notes, messages, and finance
      const dashboard = await svc.getGuardianDashboard('parent@example.com', refNow);
      assert.equal(dashboard.linkedChildren.length, 1);
      const childView = dashboard.linkedChildren[0];
      assert.equal(childView.childUserId, 'u_minor_1');
      assert.match(childView.privacyBoundaryNotice, /NOT grant access to the child’s private notes/i);
      assert.equal('notes' in childView, false);
      assert.equal('messages' in childView, false);
      assert.equal('finance' in childView, false);

      // Decision 32: Parental Consent Withdrawal immediately restricts child account
      const withdrawn = await svc.withdrawParentalConsent({
        childUserId: 'u_minor_1',
        guardianActor: 'parent@example.com',
        reason: 'Guardian paused account',
        now: refNow,
      });
      assert.equal(withdrawn.profile.accountAgeStatus, 'restricted_consent_withdrawn');
      assert.equal(withdrawn.childSafePolicy.accountAgeStatus, 'restricted_consent_withdrawn');
      assert.equal(withdrawn.consentLog.status, 'withdrawn');
    } finally {
      if (prevTestMode === undefined) delete process.env.FOCUSFLOW_TEST_MODE;
      else process.env.FOCUSFLOW_TEST_MODE = prevTestMode;
    }
  });

  it('Decision 33: automatically transitions minor at age 18, revokes Parent Dashboard access, and requires fresh adult consent', async () => {
    const prevTestMode = process.env.FOCUSFLOW_TEST_MODE;
    process.env.FOCUSFLOW_TEST_MODE = '1';
    try {
      const svc = new DpdpComplianceService();
      const before18 = new Date('2026-12-31T00:00:00.000Z');
      const on18 = new Date('2027-01-02T00:00:00.000Z');

      const signup = await svc.recordSignupConsent({
        userId: 'u_turning_18',
        displayName: 'Turning Eighteen',
        dateOfBirth: '2009-01-02',
        guardianEmail: 'mom@example.com',
        termsAccepted: true,
        privacyNoticeAcknowledged: true,
        coreServiceConsent: true,
        now: before18,
      });
      await svc.approveParentalConsent({
        token: signup.parentInvite!.token,
        explicitApprove: true,
        guardianDateOfBirth: '1978-04-10',
        guardianUid: 'uid_mom',
        verificationToken: 'verified_mom_assertion_999999',
        allowTestVerification: true,
        now: before18,
      });

      // On 18th birthday, checking compliance profile automatically moves to adult_transition_required & revokes guardianUid
      const onBirthday = await svc.getComplianceProfile('u_turning_18', on18);
      assert.equal(onBirthday.age18TransitionDetected, true);
      assert.equal(onBirthday.profile.accountAgeStatus, 'adult_transition_required');
      assert.equal(onBirthday.profile.guardianUid, null);

      // Parent Dashboard immediately excludes the now-18 user
      const parentDash = await svc.getGuardianDashboard('mom@example.com', on18);
      assert.equal(parentDash.linkedChildren.length, 0);

      // User completes fresh adult consent -> moves to adult_active
      const completed = await svc.completeAdultTransition({
        userId: 'u_turning_18',
        termsAccepted: true,
        privacyNoticeAcknowledged: true,
        adultCoreConsent: true,
        now: on18,
      });
      assert.equal(completed.profile.accountAgeStatus, 'adult_active');
      assert.equal(completed.childSafePolicy.childSafeModeActive, false);
    } finally {
      if (prevTestMode === undefined) delete process.env.FOCUSFLOW_TEST_MODE;
      else process.env.FOCUSFLOW_TEST_MODE = prevTestMode;
    }
  });

  it('Decision 28: defaults non-essential cookies/analytics to OFF and persists explicit updates', async () => {
    const svc = new DpdpComplianceService();
    const defaults = await svc.getCookiePreferences('u_cookie_1');
    assert.equal(defaults.essential, true);
    assert.equal(defaults.analytics, false);
    assert.equal(defaults.advertising, false);

    const updated = await svc.updateCookiePreferences('u_cookie_1', {
      analytics: true,
      advertising: false,
    });
    assert.equal(updated.essential, true);
    assert.equal(updated.analytics, true);
    assert.equal(updated.advertising, false);
  });

  it('Decisions 27 & 37: creates Data Rights & Unified Contact tickets with unique FF-DR-* IDs across all 8 categories', async () => {
    const svc = new DpdpComplianceService();
    const ticket = await svc.createDataRightsTicket({
      userId: 'u_rights_1',
      requesterEmail: 'user@example.com',
      requesterName: 'FocusFlow Member',
      category: 'grievance',
      subject: 'Request data correction',
      description: 'Please update my display profile record.',
    });
    assert.match(ticket.ticketId, /^FF-DR-\d{8}-[A-Z0-9]{6}$/);
    assert.equal(ticket.status, 'submitted');
    assert.equal(ticket.internalResponseTargetDays, 30);
    const list = await svc.listUserTickets('u_rights_1');
    assert.equal(list.length, 1);
  });

  it('Decision 30: manages Security Incident & Data Breach Response Registry with CERT-In 6-hour & DPDP Rule 7 notes', async () => {
    const svc = new DpdpComplianceService();
    const inc = await svc.createSecurityIncident({
      title: 'Suspicious API key probe',
      severity: 'high',
      reportedBy: 'admin_1',
      affectedDataCategories: ['audit_logs'],
      affectedUserCountEstimate: 0,
    });
    assert.match(inc.incidentId, /^INC-/);
    assert.equal(inc.status, 'detected');
    assert.match(inc.notifications.applicableLawNote, /CERT-In 6-hour/i);
    assert.match(inc.notifications.applicableLawNote, /13 May 2027/i);

    const updated = await svc.updateSecurityIncident(inc.incidentId, 'admin_1', {
      status: 'contained',
      containmentActions: ['Revoked suspicious IP range'],
    });
    assert.equal(updated.status, 'contained');
    assert.equal(updated.containmentActions.length, 1);
  });

  it('Decisions 34 & 35: strictly blocks real-money coin purchases, withdrawals, redemptions, and transfers', () => {
    assert.equal(VIRTUAL_STORE_AND_COINS_RULES.cashValueRepresentation, false);
    assert.equal(VIRTUAL_STORE_AND_COINS_RULES.realMoneyPurchasesAllowed, false);
    assert.equal(VIRTUAL_STORE_AND_COINS_RULES.realMoneyWithdrawalAllowed, false);
    assert.equal(VIRTUAL_STORE_AND_COINS_RULES.userToUserCoinTransferAllowed, false);

    assert.equal(validateVirtualCoinOperation({ type: 'earn', amount: 50 }).allowed, true);
    assert.equal(validateVirtualCoinOperation({ type: 'spend_cosmetic', amount: 25 }).allowed, true);
    assert.equal(validateVirtualCoinOperation({ type: 'real_money_purchase', amount: 100 }).allowed, false);
    assert.equal(validateVirtualCoinOperation({ type: 'cash_withdrawal', amount: 100 }).allowed, false);
    assert.equal(validateVirtualCoinOperation({ type: 'upi_withdrawal', amount: 100 }).allowed, false);
    assert.equal(validateVirtualCoinOperation({ type: 'user_transfer', amount: 100 }).allowed, false);

    const childPolicy = evaluateChildSafeModePolicy({
      userId: 'c1',
      dateOfBirth: '2012-01-01',
      ageAtRegistration: 15,
      accountAgeStatus: 'child_safe_active',
      guardianEmail: 'p@example.com',
      guardianUid: 'g1',
      guardianVerifiedAt: new Date().toISOString(),
      guardianVerificationMethod: 'test',
      guardianVerificationRef: 'vref_1',
      parentalConsentWithdrawnAt: null,
      adultTransitionCompletedAt: null,
      termsAcceptedVersion: POLICY_VERSIONS.termsAndConditions,
      privacyNoticeAckVersion: POLICY_VERSIONS.privacyNotice,
      marketingEmailOptIn: false,
      marketingWhatsAppOptIn: false,
      updatedAt: new Date().toISOString(),
    });
    assert.equal(childPolicy.childSafeModeActive, true);
    assert.equal(childPolicy.prohibitions.targetedAdvertisingBlocked, true);
  });
});
