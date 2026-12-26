import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { sanitizeLogData } from './security.js';

export interface RequestContext {
  requestId: string;
  startHrTimeNs: bigint;
}

export interface RequestCompletionLogEvent {
  event: 'http.server.request.completed';
  requestId: string;
  method: string;
  route: string;
  status: number;
  durationMs: number;
  environment: string;
  outcome: 'success' | 'client_error' | 'server_error' | 'aborted';
}

export type RequestLogSink = (entry: RequestCompletionLogEvent) => void;

const VALID_REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{8,128}$/;

const REQUEST_CONTEXT_KEY = Symbol.for('focusflow.requestContext');

export function getRequestContext(req: Request): RequestContext | undefined {
  return (req as unknown as Record<symbol, RequestContext | undefined>)[REQUEST_CONTEXT_KEY];
}

export function getRequestId(req: Request): string | undefined {
  return getRequestContext(req)?.requestId;
}

/**
 * Accepts a syntactically valid bounded incoming x-request-id or generates a cryptographically random UUID.
 */
export function resolveOrGenerateRequestId(incomingHeader: unknown): string {
  if (typeof incomingHeader === 'string') {
    const trimmed = incomingHeader.trim();
    if (VALID_REQUEST_ID_REGEX.test(trimmed)) {
      return trimmed;
    }
  } else if (Array.isArray(incomingHeader) && typeof incomingHeader[0] === 'string') {
    const trimmed = incomingHeader[0].trim();
    if (VALID_REQUEST_ID_REGEX.test(trimmed)) {
      return trimmed;
    }
  }
  return crypto.randomUUID();
}

/**
 * Produces a bounded-cardinality route label with zero query strings and zero user/resource IDs.
 */
export function normalizeRouteLabel(req: Request): string {
  const expressRoute = (req as unknown as { route?: { path?: unknown } }).route;
  if (expressRoute && typeof expressRoute.path === 'string') {
    const base = typeof req.baseUrl === 'string' ? req.baseUrl : '';
    const joined = `${base}${expressRoute.path}`.replace(/\/+/g, '/');
    return joined || '/';
  }

  const rawPath = (typeof req.originalUrl === 'string' ? req.originalUrl : req.url || req.path || '/')
    .split('?')[0]
    .split('#')[0];

  const segments = rawPath.split('/').map((segment) => {
    if (!segment) return segment;
    // Replace UUIDs
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) {
      return ':id';
    }
    // Replace purely numeric IDs
    if (/^\d+$/.test(segment)) {
      return ':id';
    }
    // Replace prefixed entity IDs (e.g. usr_..., tsk_..., foc_..., exp_..., inc_..., bill_...)
    if (/^[a-z]{2,12}_[A-Za-z0-9_-]{4,}$/.test(segment)) {
      return ':id';
    }
    // Replace long opaque tokens / Firebase UIDs / spreadsheet IDs
    if (segment.length >= 20 && /[0-9_-]/.test(segment)) {
      return ':id';
    }
    return segment;
  });

  const normalized = segments.join('/').replace(/\/+/g, '/');
  return normalized.slice(0, 120) || '/';
}

function defaultLogSink(entry: RequestCompletionLogEvent): void {
  if (process.env.SUPPRESS_REQUEST_LOGS === '1') return;
  const safe = sanitizeLogData(entry);
  console.info(JSON.stringify(safe));
}

export interface RequestObservabilityOptions {
  sink?: RequestLogSink;
  environment?: string;
}

/**
 * Shared request correlation and structured completion timing middleware.
 * Safe to mount in both server.ts and server/serverless.ts (guards against duplicate attachment).
 * Emits allowlisted fields only; never logs query strings, UIDs, emails, IPs, headers, cookies, tokens, or bodies.
 */
export function createRequestContextMiddleware(options: RequestObservabilityOptions = {}) {
  const sink = options.sink ?? defaultLogSink;

  return (req: Request, res: Response, next: NextFunction): void => {
    const existing = getRequestContext(req);
    if (existing) {
      next();
      return;
    }

    const requestId = resolveOrGenerateRequestId(req.headers['x-request-id']);
    const startHrTimeNs = process.hrtime.bigint();
    const ctx: RequestContext = { requestId, startHrTimeNs };
    (req as unknown as Record<symbol, RequestContext>)[REQUEST_CONTEXT_KEY] = ctx;

    res.setHeader('x-request-id', requestId);

    let logged = false;
    const emit = (aborted: boolean) => {
      if (logged) return;
      logged = true;

      const elapsedNs = process.hrtime.bigint() - startHrTimeNs;
      const durationMs = Math.round((Number(elapsedNs) / 1_000_000) * 10) / 10;
      const status = aborted ? 499 : res.statusCode || 200;
      const outcome: RequestCompletionLogEvent['outcome'] = aborted
        ? 'aborted'
        : status >= 500
          ? 'server_error'
          : status >= 400
            ? 'client_error'
            : 'success';

      const event: RequestCompletionLogEvent = {
        event: 'http.server.request.completed',
        requestId,
        method: String(req.method || 'GET').toUpperCase(),
        route: normalizeRouteLabel(req),
        status,
        durationMs,
        environment:
          options.environment ||
          process.env.VERCEL_ENV ||
          process.env.NODE_ENV ||
          'development',
        outcome,
      };

      sink(event);
    };

    res.on('finish', () => emit(false));
    res.on('close', () => {
      if (!res.writableEnded) {
        emit(true);
      }
    });

    next();
  };
}

export const requestContextMiddleware = createRequestContextMiddleware();
