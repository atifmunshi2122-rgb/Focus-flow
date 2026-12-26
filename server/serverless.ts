import express from 'express';
import { apiRouter } from './routes.js';
import { securityHeaders, corsHandler, errorHandler, configureTrustProxy } from './security.js';

const app = express();
// Default strictly to 1 hop on Vercel (single edge proxy), or false elsewhere.
// Never blindly trust all proxies ('true') when TRUST_PROXY is unset.
configureTrustProxy(app, process.env.TRUST_PROXY ?? (process.env.VERCEL === '1' ? '1' : undefined));

app.use(securityHeaders);
app.use(corsHandler);
app.use(express.json({ limit: '5mb' }));

// Health checks
const healthCheck = (_req: express.Request, res: express.Response) => {
  res.status(200).json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    version: '2.1.0',
    platform: 'vercel-serverless',
  });
};
app.get('/health', healthCheck);
app.get('/api/health', healthCheck);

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

