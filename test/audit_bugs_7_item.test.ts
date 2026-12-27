import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, it } from 'node:test';
import express from 'express';
import {
  _resetRateLimitMap,
  _resetRateLimitStoreForTests,
  rateLimiter,
} from '../server/security.ts';
import { intelligenceRouter } from '../server/routes/intelligence.routes.ts';
import { sonGeminiRouter } from '../server/routes/sonGemini.routes.ts';
import { V18StorageService } from '../server/v18StorageService.ts';
import { PersistenceDegradedError, dbService } from '../server/db.ts';
import { evaluateReadiness } from '../server/version.ts';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');

async function startServer(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

describe('7-Item Bug Re-analysis Report Regressions', () => {
  it('Item 1: Backend AI routers return 503 AI_TEMPORARILY_LOCKED without upstream fetch when locked', async () => {
    const prevServerEnabled = process.env.FOCUSFLOW_AI_SERVER_ENABLED;
    delete process.env.FOCUSFLOW_AI_SERVER_ENABLED;

    const origFetch = globalThis.fetch;
    let upstreamCalls = 0;
    const app = express();
    app.use(express.json());
    app.use('/api', intelligenceRouter);
    app.use('/api', sonGeminiRouter);
    const { server, baseUrl } = await startServer(app);

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (!url.startsWith(baseUrl)) {
        upstreamCalls += 1;
        throw new Error(`Unexpected upstream call: ${url}`);
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      const r1 = await origFetch(`${baseUrl}/api/intelligence/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
      });
      assert.equal(r1.status, 503);
      const b1 = (await r1.json()) as { error?: string };
      assert.equal(b1.error, 'AI_TEMPORARILY_LOCKED');

      const r2 = await origFetch(`${baseUrl}/api/intelligence/models`);
      assert.equal(r2.status, 503);

      const r3 = await origFetch(`${baseUrl}/api/son-gemini/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'hi' }),
      });
      assert.equal(r3.status, 503);
      const b3 = (await r3.json()) as { error?: string };
      assert.equal(b3.error, 'AI_TEMPORARILY_LOCKED');

      assert.equal(upstreamCalls, 0);
    } finally {
      globalThis.fetch = origFetch;
      server.close();
      if (prevServerEnabled !== undefined) {
        process.env.FOCUSFLOW_AI_SERVER_ENABLED = prevServerEnabled;
      }
    }
  });

  it('Item 2: Missing Redis honors fail_closed, strict_local_fallback, and local_fallback policies', async () => {
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    _resetRateLimitStoreForTests();
    _resetRateLimitMap();

    const app = express();
    app.get(
      '/fail-closed',
      rateLimiter({
        keyPrefix: 'rl:test:missing:fc',
        windowMs: 60_000,
        maxRequests: 10,
        failurePolicy: 'fail_closed',
      }),
      (_req, res) => res.json({ ok: true })
    );
    app.get(
      '/strict',
      rateLimiter({
        keyPrefix: 'rl:test:missing:strict',
        windowMs: 60_000,
        maxRequests: 4,
        failurePolicy: 'strict_local_fallback',
      }),
      (_req, res) => res.json({ ok: true })
    );
    app.get(
      '/normal',
      rateLimiter({
        keyPrefix: 'rl:test:missing:normal',
        windowMs: 60_000,
        maxRequests: 4,
        failurePolicy: 'local_fallback',
      }),
      (_req, res) => res.json({ ok: true })
    );

    const { server, baseUrl } = await startServer(app);
    try {
      const fc = await fetch(`${baseUrl}/fail-closed`);
      assert.equal(fc.status, 503);
      assert.equal(fc.headers.get('X-RateLimit-Store'), 'unavailable');
      const fcBody = (await fc.json()) as { code?: string };
      assert.equal(fcBody.code, 'RATE_LIMIT_STORE_UNAVAILABLE');

      // strict_local_fallback halves maxRequests (4 -> 2)
      const s1 = await fetch(`${baseUrl}/strict`);
      assert.equal(s1.status, 200);
      assert.equal(s1.headers.get('X-RateLimit-Store'), 'local_fallback_strict');
      assert.equal(s1.headers.get('X-RateLimit-Limit'), '2');
      assert.equal((await fetch(`${baseUrl}/strict`)).status, 200);
      assert.equal((await fetch(`${baseUrl}/strict`)).status, 429);

      // local_fallback preserves full maxRequests (4)
      const n1 = await fetch(`${baseUrl}/normal`);
      assert.equal(n1.status, 200);
      assert.equal(n1.headers.get('X-RateLimit-Store'), 'local_fallback');
      assert.equal(n1.headers.get('X-RateLimit-Limit'), '4');
    } finally {
      server.close();
      if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
      _resetRateLimitStoreForTests();
    }
  });

  it('Item 3: V18StorageService and dbService.save refuse ephemeral /tmp fallback on Vercel production', async () => {
    const prevVercel = process.env.VERCEL;
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevDataDir = process.env.DATA_DIR;
    const prevAllow = process.env.FOCUSFLOW_ALLOW_EPHEMERAL_JSON_FALLBACK;

    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';
    delete process.env.DATA_DIR;
    delete process.env.FOCUSFLOW_ALLOW_EPHEMERAL_JSON_FALLBACK;

    try {
      const storage = new V18StorageService();
      // Force non-authoritative check path for test determinism
      storage.isFirestoreAuthoritative = () => false;

      await assert.rejects(() => storage.getSkillNodes('usr_test'), PersistenceDegradedError);
      await assert.rejects(() => storage.getEmergencyProfile('usr_test'), PersistenceDegradedError);
      await assert.rejects(() => dbService.save(), PersistenceDegradedError);
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevDataDir === undefined) delete process.env.DATA_DIR;
      else process.env.DATA_DIR = prevDataDir;
      if (prevAllow === undefined) delete process.env.FOCUSFLOW_ALLOW_EPHEMERAL_JSON_FALLBACK;
      else process.env.FOCUSFLOW_ALLOW_EPHEMERAL_JSON_FALLBACK = prevAllow;
    }
  });

  it('Item 4: evaluateReadiness returns 503 when required production Firebase dependency fails (secret-safe)', async () => {
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevNodeEnv = process.env.NODE_ENV;
    const prevProj = process.env.FIREBASE_PROJECT_ID;
    const prevViteProj = process.env.VITE_FIREBASE_PROJECT_ID;
    const prevGcloud = process.env.GCLOUD_PROJECT;

    process.env.VERCEL_ENV = 'production';
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.VITE_FIREBASE_PROJECT_ID;
    delete process.env.GCLOUD_PROJECT;

    try {
      const missingRes = await evaluateReadiness({
        platform: 'vercel-serverless',
        timeoutMs: 300,
        probeFirestore: async () => {
          throw new Error('SUPER_SECRET_CREDENTIAL_DETAIL');
        },
      });
      assert.equal(missingRes.httpStatus, 503);
      assert.equal(missingRes.payload.status, 'not_ready');
      assert.equal(
        JSON.stringify(missingRes.payload).includes('SUPER_SECRET_CREDENTIAL_DETAIL'),
        false
      );
      const checks = missingRes.payload.checks as {
        firebaseProjectConfigured: boolean;
        firestoreReachable: boolean;
      };
      assert.equal(checks.firebaseProjectConfigured, false);
      assert.equal(checks.firestoreReachable, false);

      // Non-production with healthy probe returns 200 ready
      delete process.env.VERCEL_ENV;
      process.env.NODE_ENV = 'test';
      const okRes = await evaluateReadiness({
        platform: 'local',
        timeoutMs: 300,
        probeFirestore: async () => {},
      });
      assert.equal(okRes.httpStatus, 200);
      assert.equal(okRes.payload.status, 'ready');
    } finally {
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevProj === undefined) delete process.env.FIREBASE_PROJECT_ID;
      else process.env.FIREBASE_PROJECT_ID = prevProj;
      if (prevViteProj === undefined) delete process.env.VITE_FIREBASE_PROJECT_ID;
      else process.env.VITE_FIREBASE_PROJECT_ID = prevViteProj;
      if (prevGcloud === undefined) delete process.env.GCLOUD_PROJECT;
      else process.env.GCLOUD_PROJECT = prevGcloud;
    }
  });

  it('Items 5, 6, 7: DailyMissionBriefingModal uses independent completion timers, focus trap + inert background, and rAF CSS-var parallax', () => {
    const modalSrc = fs.readFileSync(
      path.join(WORKTREE_ROOT, 'src/features/gamification/systemPopup/DailyMissionBriefingModal.tsx'),
      'utf8'
    );
    const decorSrc = fs.readFileSync(
      path.join(WORKTREE_ROOT, 'src/features/gamification/systemPopup/HunterBriefingHudDecor.tsx'),
      'utf8'
    );

    // Item 5: independent timer Set<number> cleared only on unmount
    assert.ok(modalSrc.includes('const completionTimersRef = useRef<Set<number>>(new Set());'));
    assert.ok(modalSrc.includes('completionTimersRef.current.add(timer);'));
    assert.ok(modalSrc.includes('completionTimersRef.current.delete(timer);'));

    // Item 6: Tab / Shift+Tab focus trap & inert background
    assert.ok(modalSrc.includes("if (e.key !== 'Tab' || !dialogEl) return;"));
    assert.ok(modalSrc.includes('child.inert = true;'));
    assert.ok(modalSrc.includes('el.inert = false;'));

    // Item 7: No setParallaxOffset React state rerenders on pointermove
    assert.equal(modalSrc.includes('setParallaxOffset'), false);
    assert.ok(modalSrc.includes("el.style.setProperty('--ff-px'"));
    assert.ok(modalSrc.includes("el.style.setProperty('--ff-py'"));
    assert.ok(decorSrc.includes('var(--ff-px, 0px)'));
    assert.ok(decorSrc.includes('var(--ff-py, 0px)'));
  });
});
