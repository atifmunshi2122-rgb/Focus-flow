import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { EventEmitter } from 'node:events';
import { Duplex, Readable } from 'node:stream';
import type { AuthContext } from '../server/auth.js';

import {
  FOCUSFLOW_ID_ALPHABET,
  FOCUSFLOW_ID_LENGTH,
  FocusFlowIdServiceError,
  exchangeFocusFlowIdForCustomToken,
  generateFocusFlowIdCandidate,
  getFocusFlowIdForUid,
  hashFocusFlowIdForKey,
  isValidFocusFlowIdFormat,
  isValidGeneratedFocusFlowId,
  normalizeFocusFlowId,
  provisionFocusFlowIdForUid,
  type FocusFlowIdAuthAdapter,
  type FocusFlowIdAuthUserRecord,
  type FocusFlowIdIndexDoc,
  type FocusFlowIdStoreAdapter,
  type FocusFlowIdTransaction,
  type UserFocusFlowDoc,
} from '../server/services/focusFlowIdService.js';
import {
  PUBLIC_INVALID_ID_ERROR,
  PUBLIC_RATE_LIMIT_ERROR,
  PUBLIC_UNAVAILABLE_ERROR,
  createFocusFlowIdRouters,
} from '../server/routes/focusFlowId.routes.js';
import { sanitizeLogData, type RateLimitStore } from '../server/security.js';
import {
  runBackfillFocusFlowIds,
  type BackfillAuthUser,
} from '../scripts/backfillFocusFlowIds.js';

function createInMemoryFocusFlowStore() {
  const users = new Map<string, UserFocusFlowDoc>();
  const index = new Map<string, FocusFlowIdIndexDoc>();

  const store: FocusFlowIdStoreAdapter = {
    async runTransaction<T>(fn: (tx: FocusFlowIdTransaction) => Promise<T>): Promise<T> {
      const pendingIndexCreates = new Map<string, FocusFlowIdIndexDoc>();
      const pendingUserMerges = new Map<string, Partial<UserFocusFlowDoc>>();

      const tx: FocusFlowIdTransaction = {
        async getUserDoc(uid: string) {
          const base = users.get(uid);
          const pending = pendingUserMerges.get(uid);
          if (!base && !pending) return null;
          return { ...(base ?? {}), ...(pending ?? {}) };
        },
        async getIndexDoc(focusFlowId: string) {
          return pendingIndexCreates.get(focusFlowId) ?? index.get(focusFlowId) ?? null;
        },
        createIndexDoc(focusFlowId: string, data: FocusFlowIdIndexDoc) {
          if (index.has(focusFlowId) || pendingIndexCreates.has(focusFlowId)) {
            throw new Error(`ALREADY_EXISTS: ${focusFlowId}`);
          }
          pendingIndexCreates.set(focusFlowId, { ...data });
        },
        mergeUserDoc(uid: string, data: Partial<UserFocusFlowDoc>) {
          const prev = pendingUserMerges.get(uid) ?? {};
          pendingUserMerges.set(uid, { ...prev, ...data });
        },
      };

      const result = await fn(tx);
      for (const [k, v] of pendingIndexCreates.entries()) {
        index.set(k, v);
      }
      for (const [uid, mergeData] of pendingUserMerges.entries()) {
        users.set(uid, { ...(users.get(uid) ?? {}), ...mergeData });
      }
      return result;
    },
    async getUserDoc(uid: string) {
      const doc = users.get(uid);
      return doc ? { ...doc } : null;
    },
    async getIndexDoc(focusFlowId: string) {
      const doc = index.get(focusFlowId);
      return doc ? { ...doc } : null;
    },
  };

  return { store, users, index };
}

function createInMemoryAuthAdapter(
  initialUsers: FocusFlowIdAuthUserRecord[] = []
) {
  const authUsers = new Map<string, FocusFlowIdAuthUserRecord>();
  for (const u of initialUsers) {
    authUsers.set(u.uid, { ...u });
  }
  const issuedTokens: Array<{ uid: string; token: string }> = [];

  const auth: FocusFlowIdAuthAdapter = {
    async getUser(uid: string) {
      const rec = authUsers.get(uid);
      return rec ? { ...rec } : null;
    },
    async createCustomToken(uid: string) {
      const token = `custom_tok_${uid}_${issuedTokens.length + 1}`;
      issuedTokens.push({ uid, token });
      return token;
    },
  };

  return { auth, authUsers, issuedTokens };
}

interface TestHttpResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  json: Record<string, unknown>;
}

async function startTestServer(app: express.Express) {
  function request(
    method: 'GET' | 'POST',
    path: string,
    options: { headers?: Record<string, string>; body?: Record<string, unknown> } = {}
  ): Promise<TestHttpResponse> {
    return new Promise((resolve, reject) => {
      const payload = options.body ? Buffer.from(JSON.stringify(options.body), 'utf8') : null;
      const rawHeaders: Record<string, string> = {};
      if (payload) {
        rawHeaders['content-type'] = 'application/json';
        rawHeaders['content-length'] = String(payload.length);
      }
      for (const [k, v] of Object.entries(options.headers ?? {})) {
        rawHeaders[k.toLowerCase()] = v;
      }

      const reqStream = new Readable({
        read() {
          if (payload) this.push(payload);
          this.push(null);
        },
      }) as Readable & Record<string, unknown>;
      reqStream.method = method;
      reqStream.url = path;
      reqStream.originalUrl = path;
      reqStream.headers = rawHeaders;
      const mockSocket = Object.assign(
        new Duplex({
          read() {},
          write(_chunk, _enc, cb) {
            cb();
          },
        }),
        { remoteAddress: '127.0.0.1' }
      );
      reqStream.socket = mockSocket;
      reqStream.connection = mockSocket;
      reqStream.httpVersion = '1.1';
      reqStream.httpVersionMajor = 1;
      reqStream.httpVersionMinor = 1;

      const resHeaders: Record<string, string | string[]> = {};
      const chunks: Buffer[] = [];
      const resEmitter = new EventEmitter() as EventEmitter & Record<string, unknown>;
      resEmitter.statusCode = 200;
      resEmitter.headersSent = false;
      resEmitter.setHeader = (name: string, value: string | number | string[]) => {
        resHeaders[name.toLowerCase()] = Array.isArray(value) ? value.map(String) : String(value);
      };
      resEmitter.getHeader = (name: string) => resHeaders[name.toLowerCase()];
      resEmitter.getHeaders = () => ({ ...resHeaders });
      resEmitter.hasHeader = (name: string) => name.toLowerCase() in resHeaders;
      resEmitter.removeHeader = (name: string) => {
        delete resHeaders[name.toLowerCase()];
      };
      resEmitter.writeHead = (code: number, hdrs?: Record<string, string | string[]>) => {
        resEmitter.statusCode = code;
        if (hdrs) {
          for (const [k, v] of Object.entries(hdrs)) {
            resHeaders[k.toLowerCase()] = v;
          }
        }
        return resEmitter;
      };
      resEmitter.write = (chunk: string | Buffer) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return true;
      };
      resEmitter.end = (chunk?: string | Buffer) => {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        resEmitter.headersSent = true;
        resEmitter.emit('finish');
        const raw = Buffer.concat(chunks).toString('utf8');
        let parsed: Record<string, unknown> = {};
        try {
          parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        } catch {
          parsed = {};
        }
        resolve({
          status: Number(resEmitter.statusCode) || 200,
          headers: resHeaders,
          json: parsed,
        });
        return resEmitter;
      };

      try {
        (app as unknown as (req: unknown, res: unknown, next: (err?: unknown) => void) => void)(
          reqStream,
          resEmitter,
          (err?: unknown) => {
            if (err) reject(err);
          }
        );
      } catch (err) {
        reject(err);
      }
    });
  }

  return {
    request,
    close: async () => {},
  };
}

// ---------------------------------------------------------------------------
// 1. Format & Generation Tests
// ---------------------------------------------------------------------------
test('FocusFlow ID format & cryptographically generated candidates exclude ambiguous chars', () => {
  assert.equal(FOCUSFLOW_ID_ALPHABET.length, 32);
  assert.equal(FOCUSFLOW_ID_LENGTH, 6);
  for (const forbidden of ['0', 'O', '1', 'I']) {
    assert.equal(
      FOCUSFLOW_ID_ALPHABET.includes(forbidden),
      false,
      `Alphabet must exclude ${forbidden}`
    );
  }

  for (let i = 0; i < 200; i++) {
    const candidate = generateFocusFlowIdCandidate();
    assert.equal(candidate.length, 6);
    assert.equal(isValidGeneratedFocusFlowId(candidate), true);
    assert.equal(isValidFocusFlowIdFormat(candidate), true);
  }

  assert.equal(normalizeFocusFlowId('  k8m2p7  '), 'K8M2P7');
  assert.equal(isValidFocusFlowIdFormat('k8m2p7'), true);
  assert.equal(isValidFocusFlowIdFormat('K8M2P'), false);
  assert.equal(isValidFocusFlowIdFormat('K8M2P79'), false);
  assert.equal(isValidFocusFlowIdFormat('K8M-P7'), false);
  assert.equal(isValidFocusFlowIdFormat(''), false);
});

// ---------------------------------------------------------------------------
// 2. Transactional Provisioning, Collisions, Idempotency & UID Preservation
// ---------------------------------------------------------------------------
test('provisionFocusFlowIdForUid is transactional, retries collisions, preserves UID, and is idempotent', async () => {
  const { store, users, index } = createInMemoryFocusFlowStore();

  index.set('K8M2P7', {
    uid: 'uid_existing_owner',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
  });

  users.set('uid_alice', {
    id: 'uid_alice',
    email: 'alice@example.com',
    name: 'Alice Original',
    createdAt: '2026-01-02T00:00:00.000Z',
  });

  const sequence = ['K8M2P7', 'X4Q9B6'];
  let idx = 0;
  const first = await provisionFocusFlowIdForUid(
    'uid_alice',
    { email: 'new@example.com', name: 'Alice New' },
    {
      store,
      generateCandidate: () => sequence[idx++] ?? 'R7A3N8',
    }
  );

  assert.equal(first.created, true);
  assert.equal(first.focusFlowId, 'X4Q9B6');
  assert.equal(first.status, 'active');

  const aliceDoc = users.get('uid_alice');
  assert.equal(aliceDoc?.id, 'uid_alice');
  assert.equal(aliceDoc?.name, 'Alice Original');
  assert.equal(aliceDoc?.email, 'alice@example.com');
  assert.equal(aliceDoc?.focusFlowId, 'X4Q9B6');
  assert.equal(index.get('X4Q9B6')?.uid, 'uid_alice');

  // Second call must be idempotent and NEVER regenerate the ID
  const second = await provisionFocusFlowIdForUid(
    'uid_alice',
    {},
    {
      store,
      generateCandidate: () => 'ZZZZZZ',
    }
  );
  assert.equal(second.created, false);
  assert.equal(second.focusFlowId, 'X4Q9B6');
  assert.equal(users.get('uid_alice')?.focusFlowId, 'X4Q9B6');

  // Missing index doc gets healed without changing the existing FocusFlow ID
  index.delete('X4Q9B6');
  const healed = await provisionFocusFlowIdForUid('uid_alice', {}, { store });
  assert.equal(healed.created, false);
  assert.equal(healed.focusFlowId, 'X4Q9B6');
  assert.equal(index.get('X4Q9B6')?.uid, 'uid_alice');

  // Index ownership conflict is rejected
  index.set('X4Q9B6', {
    uid: 'uid_someone_else',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  await assert.rejects(
    () => provisionFocusFlowIdForUid('uid_alice', {}, { store }),
    (err: unknown) => err instanceof FocusFlowIdServiceError && err.code === 'INDEX_CONFLICT'
  );
});

test('provisionFocusFlowIdForUid rejects synthetic/guest UIDs and fails cleanly when retries exhausted', async () => {
  const { store, index } = createInMemoryFocusFlowStore();

  for (const badUid of ['', 'guest_123', 'demo_user', 'anon_abc', 'guest']) {
    await assert.rejects(
      () => provisionFocusFlowIdForUid(badUid, {}, { store }),
      (err: unknown) => err instanceof FocusFlowIdServiceError && err.code === 'INVALID_UID'
    );
  }

  index.set('K8M2P7', {
    uid: 'uid_taken',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
  });

  await assert.rejects(
    () =>
      provisionFocusFlowIdForUid(
        'uid_bob',
        {},
        {
          store,
          maxAttempts: 3,
          generateCandidate: () => 'K8M2P7',
        }
      ),
    (err: unknown) => err instanceof FocusFlowIdServiceError && err.code === 'GENERATION_EXHAUSTED'
  );
});

// ---------------------------------------------------------------------------
// 3. Exchange for Custom Token (Canonical UID Identity)
// ---------------------------------------------------------------------------
test('exchangeFocusFlowIdForCustomToken returns token for exact canonical UID and uniform errors on failure', async () => {
  const { store, index } = createInMemoryFocusFlowStore();
  const { auth, authUsers } = createInMemoryAuthAdapter([
    { uid: 'uid_canonical_1', email: 'user1@gmail.com', disabled: false },
    { uid: 'uid_disabled_2', email: 'disabled@gmail.com', disabled: true },
  ]);

  index.set('K8M2P7', { uid: 'uid_canonical_1', status: 'active', createdAt: '2026-01-01T00:00:00Z' });
  index.set('R7A3N8', { uid: 'uid_canonical_1', status: 'revoked', createdAt: '2026-01-01T00:00:00Z' });
  index.set('X4Q9B6', { uid: 'uid_disabled_2', status: 'active', createdAt: '2026-01-01T00:00:00Z' });
  index.set('M2N3P4', { uid: 'uid_deleted_3', status: 'active', createdAt: '2026-01-01T00:00:00Z' });

  const ok = await exchangeFocusFlowIdForCustomToken(' k8m2p7 ', { store, auth });
  assert.equal(ok.uid, 'uid_canonical_1');
  assert.match(ok.customToken, /^custom_tok_uid_canonical_1_/);

  for (const invalid of ['SHORT', 'NOPE99', 'R7A3N8', 'X4Q9B6', 'M2N3P4']) {
    await assert.rejects(
      () => exchangeFocusFlowIdForCustomToken(invalid, { store, auth }),
      (err: unknown) =>
        err instanceof FocusFlowIdServiceError &&
        err.code === 'INVALID_ID' &&
        err.httpStatus === 401 &&
        err.message === PUBLIC_INVALID_ID_ERROR
    );
  }

  assert.equal(authUsers.get('uid_canonical_1')?.uid, 'uid_canonical_1');
});

// ---------------------------------------------------------------------------
// 4. HTTP Routes: Public Login, Rate Limiting, Cooldown, Log Sanitization & Owner Routes
// ---------------------------------------------------------------------------
test('FocusFlow ID HTTP routes enforce rate limits, cooldowns, generic errors, log redaction, and auth UID binding', async () => {
  const { store, index } = createInMemoryFocusFlowStore();
  const { auth } = createInMemoryAuthAdapter([
    { uid: 'uid_live_1', email: 'live@gmail.com', disabled: false },
  ]);
  index.set('K8M2P7', { uid: 'uid_live_1', status: 'active', createdAt: '2026-01-01T00:00:00Z' });

  let currentNow = 1_700_000_000_000;
  const capturedLogs: string[] = [];

  const sharedCounts = new Map<string, { count: number; resetAt: number }>();
  const mockSharedStore: RateLimitStore = {
    async increment(key: string, windowMs: number) {
      const existing = sharedCounts.get(key);
      if (!existing || currentNow >= existing.resetAt) {
        const rec = { count: 1, resetAt: currentNow + windowMs };
        sharedCounts.set(key, rec);
        return rec;
      }
      existing.count += 1;
      return existing;
    },
  };

  const routers = createFocusFlowIdRouters({
    serviceDeps: { store, auth },
    rateLimitStore: mockSharedStore,
    rateLimitConfig: {
      ipWindowMs: 60_000,
      ipMaxRequests: 10,
      idHashWindowMs: 60_000,
      idHashMaxRequests: 5,
      cooldownDurationsMs: [0, 0, 10_000, 30_000],
      cooldownResetWindowMs: 60_000,
    },
    now: () => currentNow,
    logger: (msg, payload) => capturedLogs.push(`${msg} ${payload ?? ''}`),
  });

  const app = express();
  app.use(express.json());
  app.use('/api', routers.publicRouter);

  app.use('/api', (req, _res, next) => {
    const authedReq = req as express.Request & { auth?: AuthContext };
    const mockUid = req.header('x-test-uid');
    if (mockUid) {
      authedReq.auth = {
        userId: mockUid,
        email: `${mockUid}@example.com`,
        name: 'Test User',
        isGuest: false,
      };
    } else {
      authedReq.auth = {
        userId: 'guest_local',
        isGuest: true,
      };
    }
    next();
  });
  app.use('/api', routers.ownerRouter);

  const srv = await startTestServer(app);
  try {
    // A. Valid public login succeeds with Cache-Control: no-store
    const okRes = await srv.request('POST', '/api/auth/focusflow-id/login', {
      body: { focusFlowId: 'k8m2p7' },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers['cache-control'], 'no-store');
    assert.equal(okRes.headers['x-ratelimit-store'], 'shared');
    assert.match(String(okRes.json.customToken), /^custom_tok_uid_live_1_/);

    // B. Repeated failures trigger progressive cooldown on 3rd failure (429 on 4th attempt)
    for (let i = 0; i < 3; i++) {
      const failRes = await srv.request('POST', '/api/auth/focusflow-id/login', {
        body: { focusFlowId: 'BAD999' },
      });
      assert.equal(failRes.status, 401);
      assert.equal(failRes.json.error, PUBLIC_INVALID_ID_ERROR);
    }

    const blockedRes = await srv.request('POST', '/api/auth/focusflow-id/login', {
      body: { focusFlowId: 'K8M2P7' },
    });
    assert.equal(blockedRes.status, 429);
    assert.equal(blockedRes.json.error, PUBLIC_RATE_LIMIT_ERROR);

    // Advance clock past 10s cooldown -> valid login succeeds and clears cooldown
    currentNow += 11_000;
    const recoveredRes = await srv.request('POST', '/api/auth/focusflow-id/login', {
      body: { focusFlowId: 'K8M2P7' },
    });
    assert.equal(recoveredRes.status, 200);

    // Verify abuse logs NEVER contain raw FocusFlow IDs or custom tokens
    const allLogs = capturedLogs.join('\n');
    assert.equal(allLogs.includes('BAD999'), false, 'Logs must never contain raw invalid FocusFlow ID');
    assert.equal(allLogs.includes('K8M2P7'), false, 'Logs must never contain raw valid FocusFlow ID');
    assert.equal(allLogs.includes('custom_tok_'), false, 'Logs must never contain custom tokens');
    assert.equal(
      allLogs.includes(hashFocusFlowIdForKey('BAD999')),
      true,
      'Logs should include non-reversible idHash'
    );

    // C. Authenticated owner endpoints: reject unauthenticated/guest callers
    const unauthProvision = await srv.request('POST', '/api/auth/focusflow-id/provision', {
      body: { uid: 'uid_spoofed' },
    });
    assert.equal(unauthProvision.status, 401);

    const unauthMe = await srv.request('GET', '/api/auth/focusflow-id/me');
    assert.equal(unauthMe.status, 401);

    // D. Authenticated provision derives UID strictly from req.auth.userId (ignores spoofed body uid)
    const authProvision = await srv.request('POST', '/api/auth/focusflow-id/provision', {
      headers: { 'x-test-uid': 'uid_real_caller' },
      body: { uid: 'uid_spoofed_target' },
    });
    assert.equal(authProvision.status, 200);
    assert.equal(authProvision.json.created, true);
    assert.equal(isValidGeneratedFocusFlowId(authProvision.json.focusFlowId), true);
    assert.equal(await getFocusFlowIdForUid('uid_spoofed_target', { store }), null);

    const authMe = await srv.request('GET', '/api/auth/focusflow-id/me', {
      headers: { 'x-test-uid': 'uid_real_caller' },
    });
    assert.equal(authMe.status, 200);
    assert.equal(authMe.json.focusFlowId, authProvision.json.focusFlowId);
    assert.equal(authMe.json.status, 'active');
  } finally {
    await srv.close();
  }
});

test('Public login returns 503 generic error on backend failure & sanitizeLogData redacts FocusFlow secrets', async () => {
  const failingStore: FocusFlowIdStoreAdapter = {
    async runTransaction() {
      throw new Error('Firestore down');
    },
    async getUserDoc() {
      throw new Error('Firestore down');
    },
    async getIndexDoc() {
      throw new Error('Firestore down');
    },
  };
  const { auth } = createInMemoryAuthAdapter();
  const routers = createFocusFlowIdRouters({
    serviceDeps: { store: failingStore, auth },
    rateLimitStore: null,
    logger: () => {},
  });

  const app = express();
  app.use(express.json());
  app.use('/api', routers.publicRouter);

  const srv = await startTestServer(app);
  try {
    const res = await srv.request('POST', '/api/auth/focusflow-id/login', {
      body: { focusFlowId: 'K8M2P7' },
    });
    assert.equal(res.status, 503);
    assert.equal(res.json.error, PUBLIC_UNAVAILABLE_ERROR);
  } finally {
    await srv.close();
  }

  const sanitized = sanitizeLogData({
    focusFlowId: 'K8M2P7',
    focus_flow_id: 'X4Q9B6',
    customToken: 'eyJhbGciOi...',
    custom_token: 'eyJhbGciOi...',
    safeField: 'ok',
  }) as Record<string, unknown>;

  assert.equal(sanitized.focusFlowId, '[REDACTED_SECRET]');
  assert.equal(sanitized.focus_flow_id, '[REDACTED_SECRET]');
  assert.equal(sanitized.customToken, '[REDACTED_SECRET]');
  assert.equal(sanitized.custom_token, '[REDACTED_SECRET]');
  assert.equal(sanitized.safeField, 'ok');
});

// ---------------------------------------------------------------------------
// 5. Backfill Script Safety & Idempotency Tests
// ---------------------------------------------------------------------------
test('Backfill script defaults to dry-run, blocks unconfirmed production apply, and is idempotent', async () => {
  const { store, users, index } = createInMemoryFocusFlowStore();

  users.set('uid_already', {
    id: 'uid_already',
    email: 'already@gmail.com',
    focusFlowId: 'A2B3C4',
    focusFlowIdStatus: 'active',
  });
  index.set('A2B3C4', {
    uid: 'uid_already',
    status: 'active',
    createdAt: '2026-01-01T00:00:00Z',
  });

  const allUsers: BackfillAuthUser[] = [
    { uid: 'uid_already', email: 'already@gmail.com', providerData: [{ providerId: 'google.com' }] },
    { uid: 'uid_needs_id', email: 'needs@gmail.com', displayName: 'Needs ID', providerData: [{ providerId: 'google.com' }] },
    { uid: 'uid_disabled', email: 'disabled@gmail.com', disabled: true, providerData: [{ providerId: 'google.com' }] },
    { uid: 'uid_anon', providerData: [] },
    { uid: 'guest_demo_1', email: 'guest@local', providerData: [{ providerId: 'password' }] },
  ];

  const authLister = {
    async listUsers() {
      return { users: allUsers };
    },
  };

  // 1. Dry-run performs zero writes
  const drySummary = await runBackfillFocusFlowIds(
    {
      apply: false,
      confirmProduction: false,
      projectId: 'focus-flow-by-atif',
      logger: () => {},
    },
    { authLister, store }
  );
  assert.equal(drySummary.mode, 'dry_run');
  assert.equal(drySummary.scanned, 5);
  assert.equal(drySummary.eligible, 2);
  assert.equal(drySummary.alreadyProvisioned, 1);
  assert.equal(drySummary.wouldProvision, 1);
  assert.equal(drySummary.provisioned, 0);
  assert.equal(drySummary.skippedDisabled, 1);
  assert.equal(drySummary.skippedAnonymous, 1);
  assert.equal(drySummary.skippedSynthetic, 1);
  assert.equal(users.has('uid_needs_id'), false, 'Dry-run must not write to Firestore');

  // 2. --apply against production project without --confirm-production throws
  await assert.rejects(
    () =>
      runBackfillFocusFlowIds(
        {
          apply: true,
          confirmProduction: false,
          projectId: 'focus-flow-by-atif',
          logger: () => {},
        },
        { authLister, store }
      ),
    /without --confirm-production/
  );

  // 3. --apply against non-prod project provisions only eligible unprovisioned user
  const applySummary = await runBackfillFocusFlowIds(
    {
      apply: true,
      confirmProduction: false,
      projectId: 'focus-flow-staging',
      logger: () => {},
    },
    { authLister, store }
  );
  assert.equal(applySummary.provisioned, 1);
  assert.equal(applySummary.alreadyProvisioned, 1);
  assert.equal(applySummary.errors, 0);
  const assignedId = users.get('uid_needs_id')?.focusFlowId;
  assert.equal(isValidGeneratedFocusFlowId(assignedId), true);
  assert.equal(index.get(assignedId!)?.uid, 'uid_needs_id');

  // 4. Re-running --apply is strictly idempotent
  const rerunSummary = await runBackfillFocusFlowIds(
    {
      apply: true,
      confirmProduction: false,
      projectId: 'focus-flow-staging',
      logger: () => {},
    },
    { authLister, store }
  );
  assert.equal(rerunSummary.provisioned, 0);
  assert.equal(rerunSummary.alreadyProvisioned, 2);
  assert.equal(users.get('uid_needs_id')?.focusFlowId, assignedId);
});
