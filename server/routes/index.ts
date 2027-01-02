import {
  Router,
  requireUserContext,
  rateLimiter,
  googleCalendarOAuthCallbackRouter,
  googleCalendarRouter,
  pushRouter,
  cronNotificationRouter,
  wellbeingConnectOwnerRouter,
  wellbeingConnectPublicRouter,
} from './shared.js';
import type { Request, Response } from './shared.js';
import { authRouter } from './auth.routes.js';
import { focusRouter } from './focus.routes.js';
import { financeRouter } from './finance.routes.js';
import { gamificationRouter } from './gamification.routes.js';
import { studyRouter } from './study.routes.js';
import { socialRouter } from './social.routes.js';
import { sheetsRouter } from './sheets.routes.js';
import { vaultRouter } from './vault.routes.js';
import { sonGeminiRouter } from './sonGemini.routes.js';
import { intelligenceRouter } from './intelligence.routes.js';
import { dailyMissionRotationRouter } from './dailyMissionRotation.routes.js';
import { lifeOsSyncRouter } from './lifeOsSync.routes.js';
import { learningHubRouter } from './learningHub.routes.js';
import {
  achievementPassportPublicRouter,
  achievementPassportOwnerRouter,
} from './achievementPassport.routes.js';
import {
  focusFlowIdPublicRouter,
  focusFlowIdOwnerRouter,
} from './focusFlowId.routes.js';
import { accountPrivacyRouter } from './accountPrivacy.routes.js';
import {
  dpdpCompliancePublicRouter,
  dpdpComplianceOwnerRouter,
} from './dpdpCompliance.routes.js';

export const apiRouter = Router();

// Specialized system / callback routes mounted before requireUserContext
apiRouter.use(googleCalendarOAuthCallbackRouter);
apiRouter.use(cronNotificationRouter);
apiRouter.use(wellbeingConnectPublicRouter);
apiRouter.use(achievementPassportPublicRouter);
apiRouter.use(focusFlowIdPublicRouter);
apiRouter.use(dpdpCompliancePublicRouter);

// Enforce authenticated token verification (or isolated guest session in non-strict dev/demo mode)
apiRouter.use(requireUserContext);
apiRouter.use(rateLimiter({ maxRequests: 300, windowMs: 60_000 }));

// Authenticated integration routes
apiRouter.use(googleCalendarRouter);
apiRouter.use(pushRouter);
apiRouter.use(wellbeingConnectOwnerRouter);
apiRouter.use(achievementPassportOwnerRouter);

// Modular domain feature routers
apiRouter.use(authRouter);
apiRouter.use(accountPrivacyRouter);
apiRouter.use(dpdpComplianceOwnerRouter);
apiRouter.use(focusFlowIdOwnerRouter);
apiRouter.use(focusRouter);
apiRouter.use(financeRouter);
apiRouter.use(gamificationRouter);
apiRouter.use(studyRouter);
apiRouter.use(socialRouter);
apiRouter.use(sheetsRouter);
apiRouter.use(vaultRouter);
apiRouter.use(sonGeminiRouter);
apiRouter.use(intelligenceRouter);
apiRouter.use(dailyMissionRotationRouter);
apiRouter.use(lifeOsSyncRouter);
apiRouter.use(learningHubRouter);

// Final 404 handler for unmatched /api routes
apiRouter.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found' });
});
