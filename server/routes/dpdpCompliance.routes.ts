import { Router, type Request, type Response } from 'express';
import { asyncHandler, requireAuthUser } from './shared.js';
import { rateLimiter, requireAdmin } from '../security.js';
import {
  dpdpComplianceService,
  type ConsentPurpose,
  type TicketCategory,
} from '../services/dpdpComplianceService.js';

const VALID_TICKET_CATEGORIES = new Set<TicketCategory>([
  'general_support',
  'privacy_request',
  'data_correction',
  'data_export',
  'consent_withdrawal',
  'account_deletion',
  'security_incident',
  'grievance',
]);

const VALID_CONSENT_PURPOSES = new Set<ConsentPurpose>([
  'terms_acceptance',
  'privacy_notice_ack',
  'core_service',
  'marketing_email',
  'marketing_whatsapp',
  'analytics_cookies',
  'advertising_cookies',
  'parental_consent',
  'adult_transition_consent',
]);

/**
 * Public compliance endpoints (mounted BEFORE requireUserContext):
 * - Legal metadata, DPDP phased timeline, audited third-party processors, retention policy, virtual coin rules
 * - Public Contact & Grievance ticket submission
 * - Guardian parental consent invitation lookup & approval
 */
export const dpdpCompliancePublicRouter = Router();

dpdpCompliancePublicRouter.get(
  '/compliance/public-metadata',
  asyncHandler(async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(dpdpComplianceService.getPublicComplianceMetadata());
  })
);

dpdpCompliancePublicRouter.post(
  '/compliance/contact-grievance',
  rateLimiter({ windowMs: 15 * 60_000, maxRequests: 10, keyPrefix: 'grievance_pub', routeClass: 'sensitive' }),
  asyncHandler(async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const category =
      typeof body.category === 'string' && VALID_TICKET_CATEGORIES.has(body.category as TicketCategory)
        ? (body.category as TicketCategory)
        : 'grievance';
    const requesterEmail = typeof body.email === 'string' ? body.email : '';
    const requesterName = typeof body.name === 'string' ? body.name : 'FocusFlow Visitor';
    const subject = typeof body.subject === 'string' ? body.subject : '';
    const description = typeof body.description === 'string' ? body.description : '';

    try {
      const ticket = await dpdpComplianceService.createDataRightsTicket({
        userId: null,
        requesterEmail,
        requesterName,
        category,
        subject,
        description,
      });
      res.status(201).json({ ticket });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid grievance submission.' });
    }
  })
);

dpdpCompliancePublicRouter.get(
  '/compliance/parent-consent/:token',
  rateLimiter({ windowMs: 15 * 60_000, maxRequests: 30, keyPrefix: 'parent_get', routeClass: 'sensitive' }),
  asyncHandler(async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const invite = await dpdpComplianceService.getParentalConsentInvite(req.params.token);
    if (!invite) {
      res.status(404).json({ error: 'Parental consent invitation not found or expired.' });
      return;
    }
    // Data minimization: expose only what the guardian needs to review and approve
    res.json({
      invite: {
        childDisplayName: invite.childDisplayName,
        guardianEmail: invite.guardianEmail,
        status: invite.status,
        requestedPurposes: invite.requestedPurposes,
        policyVersion: invite.policyVersion,
        createdAt: invite.createdAt,
        expiresAt: invite.expiresAt,
        verificationStatus: invite.verificationStatus,
      },
    });
  })
);

dpdpCompliancePublicRouter.post(
  '/compliance/parent-consent/:token/approve',
  rateLimiter({ windowMs: 15 * 60_000, maxRequests: 10, keyPrefix: 'parent_approve', routeClass: 'sensitive' }),
  asyncHandler(async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    try {
      const result = await dpdpComplianceService.approveParentalConsent({
        token: req.params.token,
        explicitApprove: body.explicitApprove === true,
        guardianDateOfBirth: typeof body.guardianDateOfBirth === 'string' ? body.guardianDateOfBirth : '',
        verificationProvider: typeof body.verificationProvider === 'string' ? body.verificationProvider : undefined,
        verificationToken: typeof body.verificationToken === 'string' ? body.verificationToken : undefined,
      });
      res.status(result.childAccountActivated ? 200 : 422).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to process parental consent.' });
    }
  })
);

/**
 * Authenticated user & admin compliance endpoints (mounted AFTER requireUserContext)
 */
export const dpdpComplianceOwnerRouter = Router();

dpdpComplianceOwnerRouter.get(
  '/compliance/profile-status',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json(await dpdpComplianceService.getComplianceProfile(auth.userId));
  })
);

dpdpComplianceOwnerRouter.post(
  '/compliance/signup-consent',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    try {
      const result = await dpdpComplianceService.recordSignupConsent({
        userId: auth.userId,
        displayName: typeof body.displayName === 'string' ? body.displayName : auth.email || 'FocusFlow User',
        dateOfBirth: typeof body.dateOfBirth === 'string' ? body.dateOfBirth : '',
        termsAccepted: body.termsAccepted === true,
        privacyNoticeAcknowledged: body.privacyNoticeAcknowledged === true,
        coreServiceConsent: body.coreServiceConsent === true,
        marketingEmailOptIn: body.marketingEmailOptIn === true,
        marketingWhatsAppOptIn: body.marketingWhatsAppOptIn === true,
        guardianEmail: typeof body.guardianEmail === 'string' ? body.guardianEmail : undefined,
        channel: typeof body.channel === 'string' ? body.channel : 'web_signup',
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid consent payload.' });
    }
  })
);

dpdpComplianceOwnerRouter.post(
  '/compliance/adult-transition/complete',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    try {
      const result = await dpdpComplianceService.completeAdultTransition({
        userId: auth.userId,
        termsAccepted: body.termsAccepted === true,
        privacyNoticeAcknowledged: body.privacyNoticeAcknowledged === true,
        adultCoreConsent: body.adultCoreConsent === true,
        marketingEmailOptIn: body.marketingEmailOptIn === true,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Adult transition failed.' });
    }
  })
);

dpdpComplianceOwnerRouter.get(
  '/compliance/consents',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.json({ consents: await dpdpComplianceService.listConsentLogs(auth.userId) });
  })
);

dpdpComplianceOwnerRouter.post(
  '/compliance/consents/:purpose/withdraw',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const purpose = req.params.purpose as ConsentPurpose;
    if (!VALID_CONSENT_PURPOSES.has(purpose)) {
      res.status(400).json({ error: 'Invalid consent purpose.' });
      return;
    }
    res.json(await dpdpComplianceService.withdrawUserConsent(auth.userId, purpose));
  })
);

dpdpComplianceOwnerRouter.get(
  '/compliance/cookies',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.json(await dpdpComplianceService.getCookiePreferences(auth.userId));
  })
);

dpdpComplianceOwnerRouter.put(
  '/compliance/cookies',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const updated = await dpdpComplianceService.updateCookiePreferences(auth.userId, {
      analytics: typeof body.analytics === 'boolean' ? body.analytics : undefined,
      advertising: typeof body.advertising === 'boolean' ? body.advertising : undefined,
    });
    res.json(updated);
  })
);

dpdpComplianceOwnerRouter.get(
  '/compliance/data-rights/tickets',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.json({ tickets: await dpdpComplianceService.listUserTickets(auth.userId) });
  })
);

dpdpComplianceOwnerRouter.post(
  '/compliance/data-rights/tickets',
  rateLimiter({ windowMs: 15 * 60_000, maxRequests: 15, keyPrefix: 'dr_ticket', routeClass: 'sensitive' }),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const category =
      typeof body.category === 'string' && VALID_TICKET_CATEGORIES.has(body.category as TicketCategory)
        ? (body.category as TicketCategory)
        : 'privacy_request';
    try {
      const ticket = await dpdpComplianceService.createDataRightsTicket({
        userId: auth.userId,
        requesterEmail: typeof body.email === 'string' && body.email.trim() ? body.email : auth.email || 'user@focusflow.local',
        requesterName: typeof body.name === 'string' && body.name.trim() ? body.name : auth.email || 'FocusFlow User',
        category,
        subject: typeof body.subject === 'string' ? body.subject : '',
        description: typeof body.description === 'string' ? body.description : '',
      });
      res.status(201).json({ ticket });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create ticket.' });
    }
  })
);

dpdpComplianceOwnerRouter.get(
  '/compliance/guardian/dashboard',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.setHeader('Cache-Control', 'no-store');
    const lookupKey = auth.email || auth.userId;
    res.json(await dpdpComplianceService.getGuardianDashboard(lookupKey));
  })
);

dpdpComplianceOwnerRouter.post(
  '/compliance/guardian/withdraw',
  rateLimiter({ windowMs: 15 * 60_000, maxRequests: 10, keyPrefix: 'guard_withdraw', routeClass: 'sensitive' }),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const childUserId = typeof body.childUserId === 'string' ? body.childUserId.trim() : '';
    if (!childUserId) {
      res.status(400).json({ error: 'childUserId is required.' });
      return;
    }
    // Verify the caller is actually the linked guardian before withdrawing
    const dashboard = await dpdpComplianceService.getGuardianDashboard(auth.email || auth.userId);
    const isLinked = dashboard.linkedChildren.some((c) => c.childUserId === childUserId);
    if (!isLinked) {
      res.status(403).json({ error: 'Not authorized as active guardian for this child account.' });
      return;
    }
    res.json(
      await dpdpComplianceService.withdrawParentalConsent({
        childUserId,
        guardianActor: auth.email || auth.userId,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      })
    );
  })
);

/**
 * Decision 30 — Admin-only Security Incident & Data Breach Response endpoints.
 */
dpdpComplianceOwnerRouter.get(
  '/compliance/admin/incidents',
  requireAdmin,
  asyncHandler(async (_req: Request, res: Response) => {
    res.json({ incidents: await dpdpComplianceService.listSecurityIncidents() });
  })
);

dpdpComplianceOwnerRouter.post(
  '/compliance/admin/incidents',
  requireAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title : '';
    if (!title.trim()) {
      res.status(400).json({ error: 'Incident title is required.' });
      return;
    }
    const severity =
      body.severity === 'low' || body.severity === 'medium' || body.severity === 'high' || body.severity === 'critical'
        ? body.severity
        : 'medium';
    const affectedDataCategories = Array.isArray(body.affectedDataCategories)
      ? body.affectedDataCategories.filter((x): x is string => typeof x === 'string')
      : [];
    const incident = await dpdpComplianceService.createSecurityIncident({
      title,
      severity,
      reportedBy: auth.userId,
      affectedDataCategories,
      affectedUserCountEstimate: typeof body.affectedUserCountEstimate === 'number' ? body.affectedUserCountEstimate : 0,
      containmentActions: Array.isArray(body.containmentActions)
        ? body.containmentActions.filter((x): x is string => typeof x === 'string')
        : [],
    });
    res.status(201).json({ incident });
  })
);

dpdpComplianceOwnerRouter.patch(
  '/compliance/admin/incidents/:incidentId',
  requireAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    try {
      const incident = await dpdpComplianceService.updateSecurityIncident(
        req.params.incidentId,
        auth.userId,
        body as Parameters<typeof dpdpComplianceService.updateSecurityIncident>[2]
      );
      res.json({ incident });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Incident not found.' });
    }
  })
);
