import express from 'express';
import { apiRouter } from './routes.js';
import { securityHeaders, corsHandler, errorHandler, configureTrustProxy, enforceHttps } from './security.js';
import { requestContextMiddleware } from './observability.js';
import { buildHealthPayload, evaluateReadiness } from './version.js';

const app = express();
app.disable('x-powered-by');
// Default strictly to 1 hop on Vercel (single edge proxy), or false elsewhere.
// Never blindly trust all proxies ('true') when TRUST_PROXY is unset.
configureTrustProxy(app, process.env.TRUST_PROXY ?? (process.env.VERCEL === '1' ? '1' : undefined));

app.use(requestContextMiddleware);
app.use(enforceHttps);
app.use(securityHeaders);
app.use(corsHandler);
app.use(express.json({ limit: '5mb' }));

// Health & readiness checks (canonical version, zero DB writes, zero secrets)
const healthCheck = (_req: express.Request, res: express.Response) => {
  res.status(200).json(buildHealthPayload({ platform: 'vercel-serverless' }));
};
const readinessCheck = async (_req: express.Request, res: express.Response) => {
  const { httpStatus, payload } = await evaluateReadiness({ platform: 'vercel-serverless' });
  res.status(httpStatus).json(payload);
};
app.get('/health', healthCheck);
app.get('/api/health', healthCheck);
app.get('/ready', readinessCheck);
app.get('/api/ready', readinessCheck);

// Mount API routes on both /api and / to handle all routing scenarios
app.use('/api', apiRouter);
app.use('/', apiRouter);

// Central error handler
app.use(errorHandler);

// Catch-all: API 404 must strictly return JSON, NEVER the SPA HTML index
app.use((_req, res) => {
  res.status(404).json({
    error: 'API endpoint not found',
    code: 'NOT_FOUND',
  });
});

export default app;

