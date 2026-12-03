import crypto from 'crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { getAdminStorage, getFirebaseAdminApp, resolveServerFirebaseStorageBucket } from './firebaseAdmin.js';
import {
  createEphemeralTurnCredentials,
  GuardianServiceError,
  hashGuardianToken,
  type ActorIdentity,
  type GuardianAuditEvent,
  type GuardianDevice,
  type GuardianDeviceUsageDaily,
  type GuardianEphemeralScreenshot,
  type GuardianFamily,
  type GuardianIceServer,
  type GuardianInvitation,
  type GuardianLiveSession,
  type GuardianLiveSessionType,
  type GuardianLiveSignalMessage,
  type GuardianMembership,
  type GuardianPairingSession,
  type GuardianPlatform,
  type GuardianRole,
  type GuardianUsageAccessStatus,
  type GuardianUsageCategory,
} from './guardianService.js';

export interface ScreenshotObjectMetadata {
  sessionId: string;
  familyId: string;
  deviceId: string;
  deviceNickname: string;
  objectPath: string;
  mimeType: 'image/png' | 'image/jpeg';
  byteLength: number;
  capturedAt: string;
  expiresAt: string;
}

export interface ScreenshotObjectStore {
  putObject(objectPath: string, buffer: Buffer, contentType: 'image/png' | 'image/jpeg'): Promise<void>;
  getObject(objectPath: string): Promise<{ buffer: Buffer; contentType: string } | null>;
  deleteObject(objectPath: string): Promise<void>;
  getSignedDownloadUrl?(objectPath: string, expiresMs: number): Promise<string | null>;
}

export function createFirebaseStorageObjectStore(bucketName?: string): ScreenshotObjectStore {
  const resolvedBucket = bucketName || resolveServerFirebaseStorageBucket();
  if (!resolvedBucket) {
    throw new GuardianServiceError(
      'Guardian screenshot storage bucket is not configured. Set FIREBASE_STORAGE_BUCKET or GUARDIAN_SCREENSHOT_BUCKET.',
      503,
      'GUARDIAN_STORAGE_NOT_CONFIGURED'
    );
  }
  const getBucket = () => getAdminStorage().bucket(resolvedBucket);

  return {
    async putObject(objectPath, buffer, contentType) {
      try {
        const file = getBucket().file(objectPath);
        await file.save(buffer, {
          contentType,
          resumable: false,
          metadata: {
            cacheControl: 'no-store, private',
          },
        });
      } catch (err) {
        if (err instanceof GuardianServiceError) throw err;
        console.error('[Guardian] Failed to upload ephemeral screenshot object:', err);
        throw new GuardianServiceError(
          'Unable to store ephemeral screenshot in private object storage.',
          503,
          'GUARDIAN_STORAGE_ERROR'
        );
      }
    },

    async getObject(objectPath) {
      try {
        const file = getBucket().file(objectPath);
        const [exists] = await file.exists();
        if (!exists) return null;
        const [buffer] = await file.download();
        const [meta] = await file.getMetadata().catch(() => [{ contentType: 'image/jpeg' }]);
        return {
          buffer,
          contentType: (meta?.contentType as string) || 'image/jpeg',
        };
      } catch (err) {
        if (err instanceof GuardianServiceError) throw err;
        console.error('[Guardian] Failed to download ephemeral screenshot object:', err);
        throw new GuardianServiceError(
          'Unable to retrieve ephemeral screenshot from private object storage.',
          503,
          'GUARDIAN_STORAGE_ERROR'
        );
      }
    },

    async deleteObject(objectPath) {
      try {
        const file = getBucket().file(objectPath);
        await file.delete({ ignoreNotFound: true });
      } catch (err: any) {
        const code = err?.code ?? err?.status;
        const msg = err instanceof Error ? err.message : String(err);
        if (code === 404 || /no such object|not found/i.test(msg)) {
          return;
        }
        console.error('[Guardian] Failed to delete ephemeral screenshot object:', {
          objectPath,
          code: code ?? 'UNKNOWN',
        });
        throw new GuardianServiceError(
          'Failed to delete ephemeral screenshot object from private storage.',
          503,
          'GUARDIAN_STORAGE_DELETE_ERROR'
        );
      }
    },

    async getSignedDownloadUrl(objectPath, expiresMs) {
      if (!Number.isFinite(expiresMs) || expiresMs <= 0) {
        return null;
      }
      try {
        const file = getBucket().file(objectPath);
        const [url] = await file.getSignedUrl({
          action: 'read',
          expires: Date.now() + Math.min(expiresMs, 60_000),
        });
        return url;
      } catch {
        // ADC without signBlob permission falls back to authenticated API response
        return null;
      }
    },
  };
}

export function createMemoryScreenshotObjectStore(): ScreenshotObjectStore {
  const objects = new Map<string, { buffer: Buffer; contentType: string }>();
  return {
    async putObject(objectPath, buffer, contentType) {
      objects.set(objectPath, { buffer: Buffer.from(buffer), contentType });
    },
    async getObject(objectPath) {
      const entry = objects.get(objectPath);
      return entry ? { buffer: Buffer.from(entry.buffer), contentType: entry.contentType } : null;
    },
    async deleteObject(objectPath) {
      objects.delete(objectPath);
    },
  };
}

export interface GuardianRepository {
  getWorkspaceSnapshot(actor: ActorIdentity, now?: Date): Promise<{
    families: Array<{
      family: GuardianFamily;
      myRole: GuardianRole;
      members: GuardianMembership[];
      devices: Array<Omit<GuardianDevice, 'deviceSessionHash'>>;
      pendingInvitations: Array<Omit<GuardianInvitation, 'tokenHash'>>;
      pendingPairings: Array<Omit<GuardianPairingSession, 'tokenHash' | 'manualCodeHash'>>;
      auditEvents: GuardianAuditEvent[];
    }>;
    incomingInvitations: Array<Omit<GuardianInvitation, 'tokenHash'>>;
  }>;
  createFamily(actor: ActorIdentity, input: { name: string; now?: Date }): Promise<{ family: GuardianFamily; membership: GuardianMembership }>;
  createInvitation(actor: ActorIdentity, input: { familyId: string; inviteeEmail: string; targetRole: 'guardian' | 'child'; now?: Date }): Promise<{ invitation: Omit<GuardianInvitation, 'tokenHash'>; inviteToken: string }>;
  respondToInvitation(actor: ActorIdentity, input: { inviteToken: string; action: 'accept' | 'reject'; now?: Date }): Promise<{ status: 'accepted' | 'rejected'; familyId: string; role: GuardianRole }>;
  removeMember(actor: ActorIdentity, input: { familyId: string; targetUid: string; now?: Date }): Promise<{ removedUid: string }>;
  leaveFamily(actor: ActorIdentity, input: { familyId: string; now?: Date }): Promise<{ left: boolean }>;
  transferOwnership(actor: ActorIdentity, input: { familyId: string; newOwnerUid: string; now?: Date }): Promise<{ family: GuardianFamily }>;
  createPairingSession(actor: ActorIdentity, input: { familyId: string; deviceNickname: string; targetPlatform: GuardianPlatform; consentConfirmed: boolean; now?: Date }): Promise<{ session: Omit<GuardianPairingSession, 'tokenHash' | 'manualCodeHash'>; pairingToken: string; manualCode: string }>;
  approvePairing(actor: ActorIdentity, input: { pairingToken?: string; manualCode?: string; devicePublicId: string; deviceNickname?: string; platform: GuardianPlatform; osVersion: string; consentAccepted: boolean; now?: Date }): Promise<{ device: Omit<GuardianDevice, 'deviceSessionHash'>; deviceSessionSecret: string }>;
  cancelPairing(actor: ActorIdentity, sessionId: string, now?: Date): Promise<{ cancelled: boolean }>;
  recordHeartbeat(actor: ActorIdentity, input: { deviceId: string; deviceSessionSecret: string; osVersion?: string; usageAccessStatus?: GuardianUsageAccessStatus; now?: Date }): Promise<{ device: Omit<GuardianDevice, 'deviceSessionHash'> }>;
  registerCapabilities(actor: ActorIdentity, input: { deviceId: string; deviceSessionSecret: string; appVersion?: string; osVersion?: string; sdkInt?: number; usageAccessStatus: GuardianUsageAccessStatus; capabilities: string[]; now?: Date }): Promise<{ device: Omit<GuardianDevice, 'deviceSessionHash'> }>;
  syncUsageSummaries(actor: ActorIdentity, input: { deviceId: string; deviceSessionSecret: string; usageAccessStatus: GuardianUsageAccessStatus; summaries: Array<{ dateStr: string; timezone?: string; totalForegroundMs: number; firstObservedAt?: string | null; lastObservedAt?: string | null; apps?: Array<{ packageName: string; appName?: string; foregroundMs: number; category?: GuardianUsageCategory; lastUsedAt?: string | null }>; idempotencyKey?: string; aggregatedAt?: string }>; now?: Date }): Promise<{ device: Omit<GuardianDevice, 'deviceSessionHash'>; syncedCount: number; deduplicatedCount: number; lastUsageSyncAt: string }>;
  getUsageInsights(actor: ActorIdentity, input: { familyId: string; deviceId?: string; days?: number; now?: Date }): Promise<{ familyId: string; todayDateStr: string; todayTotalMs: number; previousDayTotalMs: number; trendDeltaMs: number; lastSyncAt: string | null; dailySeries: GuardianDeviceUsageDaily[]; topApps: Array<{ packageName: string; appName: string; category: GuardianUsageCategory; foregroundMs: number; sharePercent: number }>; devices: Array<Omit<GuardianDevice, 'deviceSessionHash'>> }>;
  deleteUsageHistory(actor: ActorIdentity, deviceId: string, now?: Date): Promise<{ deletedCount: number }>;
  revokeDevice(actor: ActorIdentity, deviceId: string, now?: Date): Promise<{ revoked: true; deviceId: string }>;
  createLiveSession(actor: ActorIdentity, input: { familyId: string; deviceId: string; sessionType: GuardianLiveSessionType; cameraFacing?: 'front' | 'back'; now?: Date }): Promise<{ session: GuardianLiveSession; iceServers: GuardianIceServer[] }>;
  listLiveSessions(actor: ActorIdentity, input: { familyId?: string; deviceId?: string; includeHistory?: boolean; now?: Date }): Promise<{ sessions: GuardianLiveSession[] }>;
  getLiveSessionDetails(actor: ActorIdentity, input: { sessionId: string; deviceSessionSecret?: string; now?: Date }): Promise<{ session: GuardianLiveSession; iceServers: GuardianIceServer[] }>;
  respondToLiveSession(actor: ActorIdentity, input: { sessionId: string; deviceSessionSecret: string; action: 'accept' | 'reject' | 'permission_required'; cameraFacing?: 'front' | 'back'; now?: Date }): Promise<{ session: GuardianLiveSession; iceServers: GuardianIceServer[] }>;
  postLiveSessionSignal(actor: ActorIdentity, input: { sessionId: string; deviceSessionSecret?: string; kind: 'offer' | 'answer' | 'ice_candidate'; payload: string; now?: Date }): Promise<{ session: GuardianLiveSession }>;
  heartbeatLiveSession(actor: ActorIdentity, input: { sessionId: string; deviceSessionSecret?: string; markLive?: boolean; now?: Date }): Promise<{ session: GuardianLiveSession }>;
  endLiveSession(actor: ActorIdentity, input: { sessionId: string; deviceSessionSecret?: string; reason?: string; failed?: boolean; now?: Date }): Promise<{ session: GuardianLiveSession }>;
  clearLiveSessionHistory(actor: ActorIdentity, familyId: string, now?: Date): Promise<{ deletedCount: number }>;
  submitScreenshot(actor: ActorIdentity, input: { sessionId: string; deviceSessionSecret: string; captureBlocked?: boolean; blockReason?: string; mimeType?: 'image/png' | 'image/jpeg'; imageBase64?: string; now?: Date }): Promise<{ session: GuardianLiveSession; delivered: boolean }>;
  getScreenshot(actor: ActorIdentity, sessionId: string, now?: Date): Promise<{ screenshot: GuardianEphemeralScreenshot; signedUrl?: string | null }>;
  clearScreenshot(actor: ActorIdentity, sessionId: string, now?: Date): Promise<{ cleared: boolean }>;
  cleanupExpiredScreenshots?(options?: { batchSize?: number; maxBatches?: number; sessionId?: string; now?: Date }): Promise<{ scanned: number; deletedObjects: number; deletedMetadata: number; failedCount: number; hasMore: boolean }>;
  processPendingTaskSchedules?(options?: { batchSize?: number; maxBatches?: number; sessionId?: string; now?: Date }): Promise<{ scanned: number; scheduled: number; alreadyExists: number; failed: number; expiredFallback: number }>;
}

export interface ScreenshotTaskScheduleResult {
  scheduled: boolean;
  taskName?: string;
  alreadyExists?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface ScreenshotTaskScheduler {
  isConfigured(): boolean;
  scheduleCleanupTask(input: { sessionId: string; expiresAt: string }): Promise<ScreenshotTaskScheduleResult>;
}

const MAX_SCHEDULE_ATTEMPTS = 10;

function computeScheduleBackoffMs(attempts: number): number {
  const exp = Math.min(Math.max(attempts - 1, 0), 6);
  return Math.min(5 * 60_000, 5_000 * Math.pow(2, exp));
}

const PAIRING_TTL_MS = 10 * 60_000;
const INVITATION_TTL_MS = 48 * 60 * 60_000;
const LIVE_REQUEST_TTL_MS = 2 * 60_000;
const LIVE_HEARTBEAT_STALE_MS = 30_000;
const LIVE_MAX_SIGNAL_PAYLOAD_LEN = 32_768;
const MAX_SIGNALS_PER_SESSION = 64;
const SCREENSHOT_TTL_MS = 5 * 60_000;
const MAX_SCREENSHOT_BASE64_LEN = 2_800_000;
const MAX_DAILY_FOREGROUND_MS = 24 * 60 * 60 * 1000;
const DATE_STR_RE = /^\d{4}-\d{2}-\d{2}$/;

export function formatDateInTimezone(date: Date, timeZone?: string): string {
  const tz = (timeZone || '').trim() || 'UTC';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

const VALID_PLATFORMS: ReadonlySet<GuardianPlatform> = new Set(['pwa', 'android', 'ios', 'windows']);
const VALID_USAGE_ACCESS_STATUSES: ReadonlySet<GuardianUsageAccessStatus> = new Set([
  'granted',
  'denied',
  'unknown',
  'unsupported',
]);
const VALID_USAGE_CATEGORIES: ReadonlySet<GuardianUsageCategory> = new Set([
  'productivity',
  'social',
  'video',
  'games',
  'education',
  'communication',
  'other',
  'unknown',
]);
const VALID_CAPABILITIES: ReadonlySet<string> = new Set([
  'usage_stats',
  'workmanager_sync',
  'keystore_storage',
  'live_screen',
  'live_camera',
  'live_microphone',
  'live_screenshot',
]);
const ACTIVE_LIVE_STATUSES = new Set([
  'requested',
  'accepted',
  'permission_required',
  'connecting',
  'live',
  'capture_blocked',
]);
const TERMINAL_LIVE_STATUSES = new Set(['rejected', 'ended', 'expired', 'failed', 'revoked']);

function generateManualPairingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += alphabet[bytes[i] % alphabet.length];
  return `FG-${out.slice(0, 4)}-${out.slice(4, 8)}`;
}

function normalizeManualCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function sanitizeDevice(d: GuardianDevice): Omit<GuardianDevice, 'deviceSessionHash'> {
  const { deviceSessionHash: _secret, ...safe } = d;
  return safe;
}

function sanitizeInvitation(inv: GuardianInvitation): Omit<GuardianInvitation, 'tokenHash'> {
  const { tokenHash: _hash, ...safe } = inv;
  return safe;
}

function sanitizePairing(p: GuardianPairingSession): Omit<GuardianPairingSession, 'tokenHash' | 'manualCodeHash'> {
  const { tokenHash: _th, manualCodeHash: _mh, ...safe } = p;
  return safe;
}

function makeAudit(entry: Omit<GuardianAuditEvent, 'id' | 'createdAt'>, now: Date): GuardianAuditEvent {
  return {
    id: `gaud_${now.getTime()}_${crypto.randomBytes(4).toString('hex')}`,
    ...entry,
    createdAt: now.toISOString(),
  };
}

function mapPersistenceError(err: unknown, context: string): never {
  if (err instanceof GuardianServiceError) throw err;
  console.error(`[Guardian] Firestore persistence error during ${context}:`, err);
  throw new GuardianServiceError(
    `Guardian persistence error during ${context}.`,
    503,
    'GUARDIAN_PERSISTENCE_ERROR'
  );
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

export function createCloudTasksScheduler(): ScreenshotTaskScheduler {
  return {
    isConfigured() {
      return Boolean(
        process.env.CLOUD_TASKS_QUEUE_PATH?.trim() &&
          process.env.GUARDIAN_CLEANUP_TARGET_URL?.trim() &&
          process.env.CRON_SECRET?.trim()
      );
    },

    async scheduleCleanupTask(input) {
      const queuePath = process.env.CLOUD_TASKS_QUEUE_PATH?.trim();
      const targetUrl = process.env.GUARDIAN_CLEANUP_TARGET_URL?.trim();
      const cronSecret = process.env.CRON_SECRET?.trim();
      if (!queuePath || !targetUrl || !cronSecret) {
        return { scheduled: false, errorCode: 'CLOUD_TASKS_NOT_CONFIGURED', errorMessage: 'Cloud Tasks env vars missing' };
      }
      const safeId = input.sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const taskName = `${queuePath}/tasks/gclean_${safeId}`;

      try {
        const app = getFirebaseAdminApp();
        const credential = app.options.credential;
        if (!credential) {
          return { scheduled: false, errorCode: 'FIREBASE_CREDENTIAL_MISSING', errorMessage: 'Admin credential missing' };
        }
        const tokenRes = await credential.getAccessToken();
        const accessToken = tokenRes?.access_token;
        if (!accessToken) {
          return { scheduled: false, errorCode: 'ACCESS_TOKEN_MISSING', errorMessage: 'Failed to acquire access token' };
        }

        const res = await fetch(`https://cloudtasks.googleapis.com/v2/${queuePath}/tasks`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            task: {
              name: taskName,
              scheduleTime: input.expiresAt,
              httpRequest: {
                httpMethod: 'POST',
                url: targetUrl,
                headers: {
                  'Content-Type': 'application/json',
                  'x-cron-secret': cronSecret,
                },
                body: Buffer.from(JSON.stringify({ sessionId: input.sessionId })).toString('base64'),
              },
            },
          }),
        });
        if (res.status === 409) {
          return { scheduled: true, alreadyExists: true, taskName };
        }
        if (!res.ok) {
          return {
            scheduled: false,
            errorCode: `CLOUD_TASKS_HTTP_${res.status}`,
            errorMessage: `Cloud Tasks returned HTTP ${res.status}`,
          };
        }
        return { scheduled: true, taskName };
      } catch (err) {
        return {
          scheduled: false,
          errorCode: 'CLOUD_TASKS_NETWORK_ERROR',
          errorMessage: (err instanceof Error ? err.message : 'Network error').slice(0, 200),
        };
      }
    },
  };
}

export function createFirestoreGuardianRepository(
  db: Firestore,
  objectStore: ScreenshotObjectStore,
  taskScheduler: ScreenshotTaskScheduler = createCloudTasksScheduler()
): GuardianRepository {
  const col = {
    families: () => db.collection('guardianFamilies'),
    memberships: () => db.collection('guardianMemberships'),
    invitations: () => db.collection('guardianInvitations'),
    pairings: () => db.collection('guardianPairingSessions'),
    devices: () => db.collection('guardianDevices'),
    usage: () => db.collection('guardianDeviceUsageDaily'),
    liveSessions: () => db.collection('guardianLiveSessions'),
    screenshots: () => db.collection('guardianLiveScreenshots'),
    cleanupIntents: () => db.collection('guardianScreenshotCleanupIntents'),
    taskSchedules: () => db.collection('guardianScreenshotTaskSchedules'),
    audits: () => db.collection('guardianAuditEvents'),
  };

  async function processPendingTaskSchedulesImpl(
    options: { batchSize?: number; maxBatches?: number; sessionId?: string; now?: Date } = {}
  ): Promise<{ scanned: number; scheduled: number; alreadyExists: number; failed: number; expiredFallback: number }> {
    if (!taskScheduler.isConfigured()) {
      return { scanned: 0, scheduled: 0, alreadyExists: 0, failed: 0, expiredFallback: 0 };
    }
    const batchSize = Math.max(1, Math.min(100, options.batchSize ?? 25));
    const maxBatches = Math.max(1, Math.min(10, options.maxBatches ?? 5));
    const now = options.now ?? new Date();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();

    let scanned = 0;
    let scheduled = 0;
    let alreadyExists = 0;
    let failed = 0;
    let expiredFallback = 0;

    async function dispatchDoc(docSnap: FirebaseFirestore.DocumentSnapshot): Promise<void> {
      const data = docSnap.data() as {
        sessionId: string;
        expiresAt: string;
        status: string;
        attempts?: number;
        nextRetryAt?: string;
      } | undefined;
      if (!data || data.status !== 'pending') return;
      if (data.nextRetryAt && Date.parse(data.nextRetryAt) > nowMs) return;

      scanned++;
      if (Date.parse(data.expiresAt) <= nowMs) {
        await docSnap.ref.set({ status: 'expired_fallback', updatedAt: nowIso }, { merge: true });
        expiredFallback++;
        return;
      }

      const prevAttempts = typeof data.attempts === 'number' ? data.attempts : 0;
      const nextAttempts = prevAttempts + 1;
      const res = await taskScheduler.scheduleCleanupTask({
        sessionId: data.sessionId,
        expiresAt: data.expiresAt,
      });

      if (res.scheduled) {
        await docSnap.ref.set(
          {
            status: 'scheduled',
            attempts: nextAttempts,
            scheduledAt: nowIso,
            updatedAt: nowIso,
            taskName: res.taskName || null,
            lastErrorCode: null,
            lastErrorMessage: null,
          },
          { merge: true }
        );
        scheduled++;
        if (res.alreadyExists) alreadyExists++;
        return;
      }

      failed++;
      if (nextAttempts >= MAX_SCHEDULE_ATTEMPTS) {
        await docSnap.ref.set(
          {
            status: 'expired_fallback',
            attempts: nextAttempts,
            lastAttemptAt: nowIso,
            updatedAt: nowIso,
            lastErrorCode: res.errorCode || 'CLOUD_TASKS_ENQUEUE_FAILED',
            lastErrorMessage: (res.errorMessage || 'Max retries reached').slice(0, 200),
          },
          { merge: true }
        );
        expiredFallback++;
        return;
      }

      const backoffMs = computeScheduleBackoffMs(nextAttempts);
      await docSnap.ref.set(
        {
          status: 'pending',
          attempts: nextAttempts,
          nextRetryAt: new Date(nowMs + backoffMs).toISOString(),
          lastAttemptAt: nowIso,
          updatedAt: nowIso,
          lastErrorCode: res.errorCode || 'CLOUD_TASKS_ENQUEUE_FAILED',
          lastErrorMessage: (res.errorMessage || 'Enqueue failed').slice(0, 200),
        },
        { merge: true }
      );
    }

    if (options.sessionId) {
      const singleSnap = await col.taskSchedules().doc(options.sessionId).get();
      if (singleSnap.exists) {
        await dispatchDoc(singleSnap);
      }
      return { scanned, scheduled, alreadyExists, failed, expiredFallback };
    }

    let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    for (let b = 0; b < maxBatches; b++) {
      let query = col
        .taskSchedules()
        .where('status', '==', 'pending')
        .where('nextRetryAt', '<=', nowIso)
        .orderBy('nextRetryAt', 'asc')
        .limit(batchSize);
      if (lastDoc) query = query.startAfter(lastDoc);
      const snap = await query.get();
      if (snap.empty) break;
      lastDoc = snap.docs[snap.docs.length - 1];
      for (const d of snap.docs) {
        await dispatchDoc(d);
      }
      if (snap.docs.length < batchSize) break;
    }

    return { scanned, scheduled, alreadyExists, failed, expiredFallback };
  }

  async function requireMembershipTx(
    tx: Transaction,
    familyId: string,
    uid: string
  ): Promise<{ family: GuardianFamily; membership: GuardianMembership }> {
    const famSnap = await tx.get(col.families().doc(familyId));
    if (!famSnap.exists) {
      throw new GuardianServiceError('Family Circle not found.', 404, 'FAMILY_NOT_FOUND');
    }
    const family = famSnap.data() as GuardianFamily;
    const memSnap = await tx.get(col.memberships().doc(`${familyId}_${uid}`));
    const membership = memSnap.exists ? (memSnap.data() as GuardianMembership) : undefined;
    if (!membership || membership.status !== 'active') {
      throw new GuardianServiceError('You are not an active member of this Family Circle.', 403, 'FORBIDDEN');
    }
    return { family, membership };
  }

  async function requireGuardianOrOwnerTx(
    tx: Transaction,
    familyId: string,
    uid: string
  ): Promise<{ family: GuardianFamily; membership: GuardianMembership }> {
    const res = await requireMembershipTx(tx, familyId, uid);
    if (res.membership.role !== 'owner' && res.membership.role !== 'guardian') {
      throw new GuardianServiceError('Only an Owner or Guardian can perform this action.', 403, 'FORBIDDEN_ROLE');
    }
    return res;
  }

  async function requireMembershipDirect(
    familyId: string,
    uid: string
  ): Promise<{ family: GuardianFamily; membership: GuardianMembership }> {
    const [famSnap, memSnap] = await Promise.all([
      col.families().doc(familyId).get(),
      col.memberships().doc(`${familyId}_${uid}`).get(),
    ]);
    if (!famSnap.exists) {
      throw new GuardianServiceError('Family Circle not found.', 404, 'FAMILY_NOT_FOUND');
    }
    const family = famSnap.data() as GuardianFamily;
    const membership = memSnap.exists ? (memSnap.data() as GuardianMembership) : undefined;
    if (!membership || membership.status !== 'active') {
      throw new GuardianServiceError('You are not an active member of this Family Circle.', 403, 'FORBIDDEN');
    }
    return { family, membership };
  }

  async function loadSessionSignals(sessionId: string): Promise<GuardianLiveSignalMessage[]> {
    const snap = await col
      .liveSessions()
      .doc(sessionId)
      .collection('signals')
      .orderBy('createdAt', 'asc')
      .get();
    return snap.docs.map((d) => d.data() as GuardianLiveSignalMessage);
  }

  function applyLiveSessionExpiry(session: GuardianLiveSession, now: Date): boolean {
    const nowMs = now.getTime();
    if (session.status === 'requested' && Date.parse(session.expiresAt) <= nowMs) {
      session.status = 'expired';
      session.endedAt = now.toISOString();
      session.terminationReason = 'request_timeout';
      return true;
    }
    if (
      (session.status === 'accepted' ||
        session.status === 'permission_required' ||
        session.status === 'connecting' ||
        session.status === 'live' ||
        session.status === 'capture_blocked') &&
      session.lastHeartbeatAt &&
      nowMs - Date.parse(session.lastHeartbeatAt) > LIVE_HEARTBEAT_STALE_MS
    ) {
      session.status = 'ended';
      session.endedAt = now.toISOString();
      session.terminationReason = 'heartbeat_timeout';
      return true;
    }
    return false;
  }

  function validateDeviceAuth(
    device: GuardianDevice | undefined,
    actorUid: string,
    secret: string
  ): GuardianDevice {
    if (!device) {
      throw new GuardianServiceError('Device not found.', 404, 'DEVICE_NOT_FOUND');
    }
    if (device.status === 'revoked') {
      throw new GuardianServiceError('Device access has been revoked.', 403, 'DEVICE_REVOKED');
    }
    if (device.ownerUid !== actorUid) {
      throw new GuardianServiceError('Authenticated account does not own this device.', 403, 'DEVICE_OWNER_MISMATCH');
    }
    if (!secret || hashGuardianToken(secret) !== device.deviceSessionHash) {
      throw new GuardianServiceError('Invalid device session credential.', 401, 'INVALID_DEVICE_SECRET');
    }
    return device;
  }

  return {
    async getWorkspaceSnapshot(actor, now = new Date()) {
      try {
        const nowMs = now.getTime();
        const actorEmail = (actor.email || '').trim().toLowerCase();

        const [familiesSnap, incomingInvSnap] = await Promise.all([
          col.families().where('memberUids', 'array-contains', actor.uid).get(),
          actorEmail
            ? col.invitations().where('inviteeEmail', '==', actorEmail).where('status', '==', 'pending').get()
            : Promise.resolve({ docs: [] }),
        ]);

        const families = familiesSnap.docs.map((d) => d.data() as GuardianFamily);
        const familyIds = families.map((f) => f.id);

        const membershipsByFam = new Map<string, GuardianMembership[]>();
        const devicesByFam = new Map<string, GuardianDevice[]>();
        const pairingsByFam = new Map<string, GuardianPairingSession[]>();
        const invitesByFam = new Map<string, GuardianInvitation[]>();
        const auditsByFam = new Map<string, GuardianAuditEvent[]>();

        for (const chunk of chunkArray(familyIds, 10)) {
          const [memSnap, devSnap, pairSnap, invSnap, audSnap] = await Promise.all([
            col.memberships().where('familyId', 'in', chunk).where('status', '==', 'active').get(),
            col.devices().where('familyId', 'in', chunk).get(),
            col.pairings().where('familyId', 'in', chunk).where('status', '==', 'pending').get(),
            col.invitations().where('familyId', 'in', chunk).where('status', '==', 'pending').get(),
            col.audits().where('familyId', 'in', chunk).get(),
          ]);
          for (const d of memSnap.docs) {
            const m = d.data() as GuardianMembership;
            membershipsByFam.set(m.familyId, [...(membershipsByFam.get(m.familyId) || []), m]);
          }
          for (const d of devSnap.docs) {
            const dev = d.data() as GuardianDevice;
            devicesByFam.set(dev.familyId, [...(devicesByFam.get(dev.familyId) || []), dev]);
          }
          for (const d of pairSnap.docs) {
            const p = d.data() as GuardianPairingSession;
            if (Date.parse(p.expiresAt) > nowMs) {
              pairingsByFam.set(p.familyId, [...(pairingsByFam.get(p.familyId) || []), p]);
            }
          }
          for (const d of invSnap.docs) {
            const inv = d.data() as GuardianInvitation;
            if (Date.parse(inv.expiresAt) > nowMs) {
              invitesByFam.set(inv.familyId, [...(invitesByFam.get(inv.familyId) || []), inv]);
            }
          }
          for (const d of audSnap.docs) {
            const a = d.data() as GuardianAuditEvent;
            auditsByFam.set(a.familyId, [...(auditsByFam.get(a.familyId) || []), a]);
          }
        }

        const resultFamilies = [];
        for (const family of families) {
          const members = membershipsByFam.get(family.id) || [];
          const myMem = members.find((m) => m.userId === actor.uid);
          if (!myMem) continue;
          const isGuardian = myMem.role === 'owner' || myMem.role === 'guardian';
          const devices = (devicesByFam.get(family.id) || [])
            .filter((d) => isGuardian || d.ownerUid === actor.uid)
            .map(sanitizeDevice);
          const pendingInvitations = isGuardian ? (invitesByFam.get(family.id) || []).map(sanitizeInvitation) : [];
          const pendingPairings = isGuardian ? (pairingsByFam.get(family.id) || []).map(sanitizePairing) : [];
          const auditEvents = (auditsByFam.get(family.id) || [])
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
            .slice(0, 40);

          resultFamilies.push({
            family,
            myRole: myMem.role,
            members,
            devices,
            pendingInvitations,
            pendingPairings,
            auditEvents,
          });
        }

        const incomingInvitations = incomingInvSnap.docs
          .map((d) => d.data() as GuardianInvitation)
          .filter((inv) => inv.status === 'pending' && Date.parse(inv.expiresAt) > nowMs)
          .map(sanitizeInvitation);

        return { families: resultFamilies, incomingInvitations };
      } catch (err) {
        mapPersistenceError(err, 'getWorkspaceSnapshot');
      }
    },

    async createFamily(actor, input) {
      const name = (input.name || '').trim().slice(0, 64);
      if (name.length < 2) {
        throw new GuardianServiceError('Family name must be between 2 and 64 characters.', 400, 'INVALID_FAMILY_NAME');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const familyId = `gfam_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
        const family: GuardianFamily = {
          id: familyId,
          name,
          ownerUid: actor.uid,
          memberUids: [actor.uid],
          guardianUids: [actor.uid],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const membership: GuardianMembership = {
          id: `${familyId}_${actor.uid}`,
          familyId,
          userId: actor.uid,
          displayName: (actor.name || actor.email || 'Owner').slice(0, 80),
          email: (actor.email || '').toLowerCase(),
          role: 'owner',
          status: 'active',
          joinedAt: nowIso,
          updatedAt: nowIso,
        };
        const audit = makeAudit(
          { familyId, actorUid: actor.uid, action: 'family_created', targetId: familyId, summary: `Created Family Circle "${name}"` },
          now
        );

        const batch = db.batch();
        batch.set(col.families().doc(familyId), family);
        batch.set(col.memberships().doc(membership.id), membership);
        batch.set(col.audits().doc(audit.id), audit);
        await batch.commit();
        return { family, membership };
      } catch (err) {
        mapPersistenceError(err, 'createFamily');
      }
    },

    async createInvitation(actor, input) {
      const inviteeEmail = (input.inviteeEmail || '').trim().toLowerCase();
      if (!inviteeEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteeEmail)) {
        throw new GuardianServiceError('Please enter a valid email address.', 400, 'INVALID_EMAIL');
      }
      if (input.targetRole !== 'guardian' && input.targetRole !== 'child') {
        throw new GuardianServiceError('Invitations can only assign the "guardian" or "child" role.', 400, 'INVALID_ROLE');
      }
      if (actor.email && inviteeEmail === actor.email.toLowerCase()) {
        throw new GuardianServiceError('You cannot invite your own account.', 400, 'SELF_INVITE_NOT_ALLOWED');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const rawToken = crypto.randomBytes(24).toString('base64url');
        const invId = `ginv_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

        const invitation = await db.runTransaction(async (tx) => {
          const { family } = await requireGuardianOrOwnerTx(tx, input.familyId, actor.uid);
          const existingSnap = await tx.get(
            col.invitations().where('familyId', '==', input.familyId).where('inviteeEmail', '==', inviteeEmail).where('status', '==', 'pending')
          );
          for (const d of existingSnap.docs) {
            const existing = d.data() as GuardianInvitation;
            if (Date.parse(existing.expiresAt) > now.getTime()) {
              throw new GuardianServiceError(`A pending invitation already exists for ${inviteeEmail}.`, 409, 'INVITATION_ALREADY_PENDING');
            }
          }
          const inv: GuardianInvitation = {
            id: invId,
            familyId: input.familyId,
            familyName: family.name,
            inviterUid: actor.uid,
            inviterName: (actor.name || actor.email || 'Guardian').slice(0, 80),
            inviteeEmail,
            targetRole: input.targetRole,
            tokenHash: hashGuardianToken(rawToken),
            status: 'pending',
            expiresAt: new Date(now.getTime() + INVITATION_TTL_MS).toISOString(),
            createdAt: nowIso,
          };
          const audit = makeAudit(
            {
              familyId: input.familyId,
              actorUid: actor.uid,
              action: 'invitation_created',
              targetId: invId,
              summary: `Invited ${inviteeEmail} as ${input.targetRole}`,
            },
            now
          );
          tx.set(col.invitations().doc(invId), inv);
          tx.set(col.audits().doc(audit.id), audit);
          return inv;
        });

        return { invitation: sanitizeInvitation(invitation), inviteToken: rawToken };
      } catch (err) {
        mapPersistenceError(err, 'createInvitation');
      }
    },

    async respondToInvitation(actor, input) {
      const token = (input.inviteToken || '').trim();
      if (!token) {
        throw new GuardianServiceError('Invitation token is required.', 400, 'MISSING_INVITE_TOKEN');
      }
      const actorEmail = (actor.email || '').trim().toLowerCase();
      if (!actorEmail) {
        throw new GuardianServiceError('Signed-in account email is required to respond to invitations.', 400, 'EMAIL_REQUIRED');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const tokenHash = hashGuardianToken(token);

        const matchSnap = await col.invitations().where('tokenHash', '==', tokenHash).limit(1).get();
        if (matchSnap.empty) {
          throw new GuardianServiceError('Invitation not found or invalid token.', 404, 'INVITATION_NOT_FOUND');
        }
        const invDocRef = matchSnap.docs[0].ref;

        const txResult = await db.runTransaction(async (tx) => {
          const invSnap = await tx.get(invDocRef);
          if (!invSnap.exists) {
            throw new GuardianServiceError('Invitation not found or invalid token.', 404, 'INVITATION_NOT_FOUND');
          }
          const inv = invSnap.data() as GuardianInvitation;
          if (inv.inviteeEmail !== actorEmail) {
            throw new GuardianServiceError('This invitation was issued to a different email address.', 403, 'INVITATION_EMAIL_MISMATCH');
          }
          if (inv.status !== 'pending') {
            throw new GuardianServiceError(`Invitation has already been ${inv.status}.`, 409, 'INVITATION_NOT_PENDING');
          }
          if (Date.parse(inv.expiresAt) <= now.getTime()) {
            tx.update(invDocRef, { status: 'expired' });
            return { expired: true as const };
          }
          if (input.action === 'reject') {
            const updatedInv: GuardianInvitation = { ...inv, status: 'rejected', respondedAt: nowIso };
            const audit = makeAudit(
              { familyId: inv.familyId, actorUid: actor.uid, action: 'invitation_rejected', targetId: inv.id, summary: `${actorEmail} declined the family invitation` },
              now
            );
            tx.set(invDocRef, updatedInv);
            tx.set(col.audits().doc(audit.id), audit);
            return { expired: false as const, result: { status: 'rejected' as const, familyId: inv.familyId, role: inv.targetRole } };
          }

          const famSnap = await tx.get(col.families().doc(inv.familyId));
          if (!famSnap.exists) {
            throw new GuardianServiceError('Target Family Circle no longer exists.', 404, 'FAMILY_NOT_FOUND');
          }
          const family = famSnap.data() as GuardianFamily;
          const memRef = col.memberships().doc(`${family.id}_${actor.uid}`);
          const existingMemSnap = await tx.get(memRef);
          const existingMem = existingMemSnap.exists ? (existingMemSnap.data() as GuardianMembership) : undefined;
          if (existingMem && existingMem.status === 'active') {
            throw new GuardianServiceError('You are already an active member of this Family Circle.', 409, 'ALREADY_MEMBER');
          }

          const updatedInv: GuardianInvitation = { ...inv, status: 'accepted', respondedAt: nowIso, acceptedByUid: actor.uid };
          const membership: GuardianMembership = {
            id: `${family.id}_${actor.uid}`,
            familyId: family.id,
            userId: actor.uid,
            displayName: (actor.name || actorEmail.split('@')[0] || 'Member').slice(0, 80),
            email: actorEmail,
            role: inv.targetRole,
            status: 'active',
            joinedAt: nowIso,
            updatedAt: nowIso,
          };
          const memberUids = family.memberUids.includes(actor.uid) ? family.memberUids : [...family.memberUids, actor.uid];
          const guardianUids =
            inv.targetRole === 'guardian' && !family.guardianUids.includes(actor.uid)
              ? [...family.guardianUids, actor.uid]
              : family.guardianUids;
          const updatedFamily: GuardianFamily = { ...family, memberUids, guardianUids, updatedAt: nowIso };
          const audit = makeAudit(
            { familyId: family.id, actorUid: actor.uid, action: 'invitation_accepted', targetId: inv.id, summary: `${actorEmail} joined as ${inv.targetRole}` },
            now
          );

          tx.set(col.families().doc(family.id), updatedFamily);
          tx.set(memRef, membership);
          tx.set(invDocRef, updatedInv);
          tx.set(col.audits().doc(audit.id), audit);
          return { expired: false as const, result: { status: 'accepted' as const, familyId: family.id, role: inv.targetRole } };
        });

        if (txResult.expired) {
          throw new GuardianServiceError('This invitation has expired.', 410, 'INVITATION_EXPIRED');
        }
        return txResult.result;
      } catch (err) {
        mapPersistenceError(err, 'respondToInvitation');
      }
    },

    async removeMember(actor, input) {
      if (input.targetUid === actor.uid) {
        throw new GuardianServiceError('Use leaveFamily to leave a Family Circle.', 400, 'USE_LEAVE_FAMILY');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        await db.runTransaction(async (tx) => {
          const { family, membership: actorMem } = await requireGuardianOrOwnerTx(tx, input.familyId, actor.uid);
          const targetMemRef = col.memberships().doc(`${input.familyId}_${input.targetUid}`);
          const targetMemSnap = await tx.get(targetMemRef);
          const targetMem = targetMemSnap.exists ? (targetMemSnap.data() as GuardianMembership) : undefined;
          if (!targetMem || targetMem.status !== 'active') {
            throw new GuardianServiceError('Member not found in this Family Circle.', 404, 'MEMBER_NOT_FOUND');
          }
          if (targetMem.role === 'owner') {
            throw new GuardianServiceError('Cannot remove the Family Circle owner. Transfer ownership first.', 403, 'CANNOT_REMOVE_OWNER');
          }
          if (targetMem.role === 'guardian' && actorMem.role !== 'owner') {
            throw new GuardianServiceError('Only the Family Circle owner can remove another guardian.', 403, 'ONLY_OWNER_CAN_REMOVE_GUARDIAN');
          }
          const devSnap = await tx.get(col.devices().where('familyId', '==', input.familyId).where('ownerUid', '==', input.targetUid));
          for (const d of devSnap.docs) {
            const dev = d.data() as GuardianDevice;
            if (dev.status !== 'revoked') {
              tx.update(d.ref, { status: 'revoked', revokedAt: nowIso, revokedByUid: actor.uid });
            }
          }
          tx.update(targetMemRef, { status: 'removed', updatedAt: nowIso });
          tx.update(col.families().doc(family.id), {
            memberUids: family.memberUids.filter((u) => u !== input.targetUid),
            guardianUids: family.guardianUids.filter((u) => u !== input.targetUid),
            updatedAt: nowIso,
          });
          const audit = makeAudit(
            { familyId: family.id, actorUid: actor.uid, action: 'member_removed', targetId: input.targetUid, summary: `Removed ${targetMem.displayName} (${targetMem.role}) from Family Circle` },
            now
          );
          tx.set(col.audits().doc(audit.id), audit);
        });
        return { removedUid: input.targetUid };
      } catch (err) {
        mapPersistenceError(err, 'removeMember');
      }
    },

    async leaveFamily(actor, input) {
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        await db.runTransaction(async (tx) => {
          const { family, membership } = await requireMembershipTx(tx, input.familyId, actor.uid);
          if (membership.role === 'owner' && family.memberUids.length > 1) {
            throw new GuardianServiceError('Owner must transfer ownership before leaving a Family Circle with other members.', 409, 'OWNER_TRANSFER_REQUIRED');
          }
          const devSnap = await tx.get(col.devices().where('familyId', '==', input.familyId).where('ownerUid', '==', actor.uid));
          for (const d of devSnap.docs) {
            const dev = d.data() as GuardianDevice;
            if (dev.status !== 'revoked') {
              tx.update(d.ref, { status: 'revoked', revokedAt: nowIso, revokedByUid: actor.uid });
            }
          }
          tx.update(col.memberships().doc(membership.id), { status: 'left', updatedAt: nowIso });
          tx.update(col.families().doc(family.id), {
            memberUids: family.memberUids.filter((u) => u !== actor.uid),
            guardianUids: family.guardianUids.filter((u) => u !== actor.uid),
            updatedAt: nowIso,
          });
          const audit = makeAudit(
            { familyId: family.id, actorUid: actor.uid, action: 'member_left', targetId: actor.uid, summary: `${membership.displayName} left the Family Circle` },
            now
          );
          tx.set(col.audits().doc(audit.id), audit);
        });
        return { left: true };
      } catch (err) {
        mapPersistenceError(err, 'leaveFamily');
      }
    },

    async transferOwnership(actor, input) {
      if (input.newOwnerUid === actor.uid) {
        throw new GuardianServiceError('You are already the Family Circle owner.', 400, 'ALREADY_OWNER');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const updatedFamily = await db.runTransaction(async (tx) => {
          const { family, membership: actorMem } = await requireMembershipTx(tx, input.familyId, actor.uid);
          if (actorMem.role !== 'owner' || family.ownerUid !== actor.uid) {
            throw new GuardianServiceError('Only the current Family Circle owner can transfer ownership.', 403, 'FORBIDDEN_OWNER_ONLY');
          }
          const targetRef = col.memberships().doc(`${input.familyId}_${input.newOwnerUid}`);
          const targetSnap = await tx.get(targetRef);
          const targetMem = targetSnap.exists ? (targetSnap.data() as GuardianMembership) : undefined;
          if (!targetMem || targetMem.status !== 'active') {
            throw new GuardianServiceError('Target member is not an active member of this Family Circle.', 404, 'MEMBER_NOT_FOUND');
          }
          if (targetMem.role === 'child') {
            throw new GuardianServiceError('Cannot transfer ownership to a child account. Invite or promote an adult guardian.', 400, 'INVALID_OWNER_TARGET');
          }
          const guardianUids = family.guardianUids.includes(input.newOwnerUid) ? family.guardianUids : [...family.guardianUids, input.newOwnerUid];
          const nextFam: GuardianFamily = { ...family, ownerUid: input.newOwnerUid, guardianUids, updatedAt: nowIso };
          tx.set(col.families().doc(family.id), nextFam);
          tx.update(col.memberships().doc(actorMem.id), { role: 'guardian', updatedAt: nowIso });
          tx.update(targetRef, { role: 'owner', updatedAt: nowIso });
          const audit = makeAudit(
            { familyId: family.id, actorUid: actor.uid, action: 'ownership_transferred', targetId: input.newOwnerUid, summary: `Transferred Family Circle ownership to ${targetMem.displayName}` },
            now
          );
          tx.set(col.audits().doc(audit.id), audit);
          return nextFam;
        });
        return { family: updatedFamily };
      } catch (err) {
        mapPersistenceError(err, 'transferOwnership');
      }
    },

    async createPairingSession(actor, input) {
      if (!input.consentConfirmed) {
        throw new GuardianServiceError('Guardian consent confirmation is required to create a pairing session.', 400, 'CONSENT_REQUIRED');
      }
      const nickname = (input.deviceNickname || '').trim().slice(0, 64);
      if (nickname.length < 2) {
        throw new GuardianServiceError('Device nickname must be between 2 and 64 characters.', 400, 'INVALID_DEVICE_NICKNAME');
      }
      if (!VALID_PLATFORMS.has(input.targetPlatform)) {
        throw new GuardianServiceError('Invalid target device platform.', 400, 'INVALID_PLATFORM');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const rawPairingToken = crypto.randomBytes(24).toString('base64url');
        const manualCode = generateManualPairingCode();
        const sessionId = `gpair_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

        const session = await db.runTransaction(async (tx) => {
          await requireGuardianOrOwnerTx(tx, input.familyId, actor.uid);
          const s: GuardianPairingSession = {
            id: sessionId,
            familyId: input.familyId,
            createdByUid: actor.uid,
            deviceNickname: nickname,
            targetPlatform: input.targetPlatform,
            tokenHash: hashGuardianToken(rawPairingToken),
            manualCodeHash: hashGuardianToken(normalizeManualCode(manualCode)),
            consentConfirmedByGuardian: true,
            status: 'pending',
            expiresAt: new Date(now.getTime() + PAIRING_TTL_MS).toISOString(),
            createdAt: nowIso,
          };
          const audit = makeAudit(
            { familyId: input.familyId, actorUid: actor.uid, action: 'pairing_session_created', targetId: sessionId, summary: `Created short-lived pairing session for "${nickname}" (${input.targetPlatform})` },
            now
          );
          tx.set(col.pairings().doc(sessionId), s);
          tx.set(col.audits().doc(audit.id), audit);
          return s;
        });

        return { session: sanitizePairing(session), pairingToken: rawPairingToken, manualCode };
      } catch (err) {
        mapPersistenceError(err, 'createPairingSession');
      }
    },

    async approvePairing(actor, input) {
      if (!input.consentAccepted) {
        throw new GuardianServiceError('Explicit consent on the device is required before pairing.', 400, 'DEVICE_CONSENT_REQUIRED');
      }
      const devicePublicId = (input.devicePublicId || '').trim().slice(0, 128);
      if (devicePublicId.length < 8) {
        throw new GuardianServiceError('A valid device installation ID is required.', 400, 'INVALID_DEVICE_PUBLIC_ID');
      }
      if (!VALID_PLATFORMS.has(input.platform)) {
        throw new GuardianServiceError('Invalid device platform.', 400, 'INVALID_PLATFORM');
      }
      const rawToken = input.pairingToken?.trim();
      const rawManual = input.manualCode ? normalizeManualCode(input.manualCode) : '';
      if (!rawToken && !rawManual) {
        throw new GuardianServiceError('A pairing token or manual pairing code is required.', 400, 'MISSING_PAIRING_SECRET');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const matchSnap = rawToken
          ? await col.pairings().where('tokenHash', '==', hashGuardianToken(rawToken)).limit(1).get()
          : await col.pairings().where('manualCodeHash', '==', hashGuardianToken(rawManual)).limit(1).get();
        if (matchSnap.empty) {
          throw new GuardianServiceError('Invalid pairing token or manual pairing code.', 404, 'PAIRING_NOT_FOUND');
        }
        const pairDocRef = matchSnap.docs[0].ref;
        const deviceSessionSecret = crypto.randomBytes(32).toString('base64url');
        const deviceId = `gdev_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

        const txResult = await db.runTransaction(async (tx) => {
          const pairSnap = await tx.get(pairDocRef);
          if (!pairSnap.exists) {
            throw new GuardianServiceError('Invalid pairing token or manual pairing code.', 404, 'PAIRING_NOT_FOUND');
          }
          const session = pairSnap.data() as GuardianPairingSession;
          if (session.status !== 'pending') {
            throw new GuardianServiceError(`Pairing session has already been ${session.status}.`, 409, 'PAIRING_ALREADY_CONSUMED');
          }
          if (Date.parse(session.expiresAt) <= now.getTime()) {
            tx.update(pairDocRef, { status: 'expired' });
            return { expired: true as const };
          }
          if (session.targetPlatform !== input.platform) {
            throw new GuardianServiceError(`Pairing session expects "${session.targetPlatform}" but device reported "${input.platform}".`, 400, 'PLATFORM_MISMATCH');
          }
          const { family } = await requireMembershipTx(tx, session.familyId, actor.uid);

          const existingDevSnap = await tx.get(
            col.devices().where('familyId', '==', family.id).where('devicePublicId', '==', devicePublicId)
          );
          for (const d of existingDevSnap.docs) {
            const dev = d.data() as GuardianDevice;
            if (dev.ownerUid === actor.uid && dev.status !== 'revoked') {
              tx.update(d.ref, { status: 'revoked', revokedAt: nowIso, revokedByUid: actor.uid });
            }
          }

          const device: GuardianDevice = {
            id: deviceId,
            familyId: family.id,
            ownerUid: actor.uid,
            devicePublicId,
            nickname: (input.deviceNickname || session.deviceNickname).trim().slice(0, 64),
            platform: input.platform,
            osVersion: (input.osVersion || 'Unknown OS').trim().slice(0, 64),
            status: 'paired',
            consentAccepted: true,
            consentAcceptedAt: nowIso,
            pairedAt: nowIso,
            lastSeenAt: null,
            deviceSessionHash: hashGuardianToken(deviceSessionSecret),
          };
          const audit = makeAudit(
            { familyId: family.id, actorUid: actor.uid, action: 'device_paired', targetId: deviceId, summary: `Paired device "${device.nickname}" (${device.platform}) with explicit consent` },
            now
          );

          tx.update(pairDocRef, { status: 'approved', approvedAt: nowIso, approvedByUid: actor.uid, deviceId });
          tx.set(col.devices().doc(deviceId), device);
          tx.set(col.audits().doc(audit.id), audit);
          return { expired: false as const, result: { device: sanitizeDevice(device), deviceSessionSecret } };
        });

        if (txResult.expired) {
          throw new GuardianServiceError('Pairing session has expired. Ask the guardian to generate a new code.', 410, 'PAIRING_EXPIRED');
        }
        return txResult.result;
      } catch (err) {
        mapPersistenceError(err, 'approvePairing');
      }
    },

    async cancelPairing(actor, sessionId, now = new Date()) {
      try {
        await db.runTransaction(async (tx) => {
          const pairRef = col.pairings().doc(sessionId);
          const pairSnap = await tx.get(pairRef);
          if (!pairSnap.exists) {
            throw new GuardianServiceError('Pairing session not found.', 404, 'PAIRING_NOT_FOUND');
          }
          const session = pairSnap.data() as GuardianPairingSession;
          await requireGuardianOrOwnerTx(tx, session.familyId, actor.uid);
          if (session.status !== 'pending') {
            throw new GuardianServiceError(`Cannot cancel a pairing session that is already ${session.status}.`, 409, 'PAIRING_NOT_PENDING');
          }
          tx.update(pairRef, { status: 'cancelled' });
          const audit = makeAudit(
            { familyId: session.familyId, actorUid: actor.uid, action: 'pairing_cancelled', targetId: session.id, summary: `Cancelled pairing session for "${session.deviceNickname}"` },
            now
          );
          tx.set(col.audits().doc(audit.id), audit);
        });
        return { cancelled: true };
      } catch (err) {
        mapPersistenceError(err, 'cancelPairing');
      }
    },

    async recordHeartbeat(actor, input) {
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const updated = await db.runTransaction(async (tx) => {
          const devRef = col.devices().doc(input.deviceId);
          const devSnap = await tx.get(devRef);
          const dev = validateDeviceAuth(devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret);
          const next: GuardianDevice = {
            ...dev,
            status: 'connected',
            lastSeenAt: nowIso,
            ...(input.osVersion ? { osVersion: input.osVersion.trim().slice(0, 64) } : {}),
            ...(input.usageAccessStatus && VALID_USAGE_ACCESS_STATUSES.has(input.usageAccessStatus)
              ? { usageAccessStatus: input.usageAccessStatus, usageAccessCheckedAt: nowIso }
              : {}),
          };
          tx.set(devRef, next);
          return next;
        });
        return { device: sanitizeDevice(updated) };
      } catch (err) {
        mapPersistenceError(err, 'recordHeartbeat');
      }
    },

    async registerCapabilities(actor, input) {
      if (!VALID_USAGE_ACCESS_STATUSES.has(input.usageAccessStatus)) {
        throw new GuardianServiceError('Invalid usageAccessStatus value.', 400, 'INVALID_USAGE_ACCESS_STATUS');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const cleanCapabilities = Array.from(
          new Set((input.capabilities || []).filter((c) => typeof c === 'string' && VALID_CAPABILITIES.has(c)))
        );
        const updated = await db.runTransaction(async (tx) => {
          const devRef = col.devices().doc(input.deviceId);
          const devSnap = await tx.get(devRef);
          const dev = validateDeviceAuth(devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret);
          const prevStatus = dev.usageAccessStatus;
          const next: GuardianDevice = {
            ...dev,
            status: 'connected',
            lastSeenAt: nowIso,
            usageAccessStatus: input.usageAccessStatus,
            usageAccessCheckedAt: nowIso,
            capabilities: cleanCapabilities,
            ...(input.appVersion ? { appVersion: input.appVersion.trim().slice(0, 32) } : {}),
            ...(input.osVersion ? { osVersion: input.osVersion.trim().slice(0, 64) } : {}),
            ...(typeof input.sdkInt === 'number' && Number.isFinite(input.sdkInt) ? { sdkInt: Math.floor(input.sdkInt) } : {}),
          };
          tx.set(devRef, next);
          if (prevStatus !== input.usageAccessStatus) {
            const audit = makeAudit(
              { familyId: dev.familyId, actorUid: actor.uid, action: 'usage_access_status_changed', targetId: dev.id, summary: `Device "${dev.nickname}" Usage Access status: ${input.usageAccessStatus}` },
              now
            );
            tx.set(col.audits().doc(audit.id), audit);
          }
          return next;
        });
        return { device: sanitizeDevice(updated) };
      } catch (err) {
        mapPersistenceError(err, 'registerCapabilities');
      }
    },

    async syncUsageSummaries(actor, input) {
      if (!VALID_USAGE_ACCESS_STATUSES.has(input.usageAccessStatus)) {
        throw new GuardianServiceError('Invalid usageAccessStatus value.', 400, 'INVALID_USAGE_ACCESS_STATUS');
      }
      if (!Array.isArray(input.summaries) || input.summaries.length === 0 || input.summaries.length > 31) {
        throw new GuardianServiceError('summaries must contain between 1 and 31 daily records.', 400, 'INVALID_USAGE_BATCH');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        return await db.runTransaction(async (tx) => {
          const devRef = col.devices().doc(input.deviceId);
          const devSnap = await tx.get(devRef);
          const dev = validateDeviceAuth(devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret);

          const syncedDates: string[] = [];
          const skippedDuplicates: string[] = [];
          const summaryDocsToWrite: Array<{ docId: string; record: GuardianDeviceUsageDaily }> = [];

          // Read existing usage docs in transaction BEFORE any writes
          const existingSnaps = await Promise.all(
            input.summaries.map(async (raw) => {
              if (!DATE_STR_RE.test(raw.dateStr || '')) {
                throw new GuardianServiceError(`Invalid dateStr "${raw.dateStr}". Expected YYYY-MM-DD.`, 400, 'INVALID_DATE_STR');
              }
              const docId = `${dev.id}_${raw.dateStr}`;
              const snap = await tx.get(col.usage().doc(docId));
              return { raw, docId, snap };
            })
          );

          for (const { raw, docId, snap } of existingSnaps) {
            const totalForegroundMs = Math.max(0, Math.min(MAX_DAILY_FOREGROUND_MS, Math.floor(Number(raw.totalForegroundMs) || 0)));
            const idempotencyKey = (raw.idempotencyKey || `${dev.id}:${raw.dateStr}:${totalForegroundMs}`).slice(0, 128);
            if (snap.exists && (snap.data() as GuardianDeviceUsageDaily).idempotencyKey === idempotencyKey) {
              skippedDuplicates.push(raw.dateStr);
              continue;
            }
            const apps = Array.isArray(raw.apps)
              ? raw.apps
                  .filter((a) => a && typeof a.packageName === 'string' && a.packageName.trim().length > 0)
                  .slice(0, 60)
                  .map((a) => ({
                    packageName: a.packageName.trim().slice(0, 160),
                    appName: (a.appName || a.packageName).trim().slice(0, 80),
                    foregroundMs: Math.max(0, Math.min(MAX_DAILY_FOREGROUND_MS, Math.floor(Number(a.foregroundMs) || 0))),
                    category: VALID_USAGE_CATEGORIES.has(a.category || 'unknown') ? (a.category as GuardianUsageCategory) : 'unknown',
                    lastUsedAt: typeof a.lastUsedAt === 'string' ? a.lastUsedAt : null,
                  }))
              : [];
            const record: GuardianDeviceUsageDaily = {
              id: docId,
              familyId: dev.familyId,
              deviceId: dev.id,
              ownerUid: dev.ownerUid,
              dateStr: raw.dateStr,
              timezone: (raw.timezone || 'UTC').slice(0, 64),
              totalForegroundMs,
              firstObservedAt: raw.firstObservedAt || null,
              lastObservedAt: raw.lastObservedAt || null,
              apps,
              idempotencyKey,
              aggregatedAt: raw.aggregatedAt || nowIso,
              syncedAt: nowIso,
            };
            summaryDocsToWrite.push({ docId, record });
            syncedDates.push(raw.dateStr);
          }

          for (const item of summaryDocsToWrite) {
            tx.set(col.usage().doc(item.docId), item.record);
          }
          const nextDev: GuardianDevice = {
            ...dev,
            status: 'connected',
            lastSeenAt: nowIso,
            usageAccessStatus: input.usageAccessStatus,
            usageAccessCheckedAt: nowIso,
            lastUsageSyncAt: nowIso,
          };
          tx.set(devRef, nextDev);
          return {
            device: sanitizeDevice(nextDev),
            syncedCount: syncedDates.length,
            deduplicatedCount: skippedDuplicates.length,
            lastUsageSyncAt: nowIso,
          };
        });
      } catch (err) {
        mapPersistenceError(err, 'syncUsageSummaries');
      }
    },

    async getUsageInsights(actor, input) {
      try {
        const now = input.now || new Date();
        const days = Math.max(1, Math.min(30, input.days || 7));
        const { membership } = await requireMembershipDirect(input.familyId, actor.uid);
        const isGuardian = membership.role === 'owner' || membership.role === 'guardian';

        const [devSnap, usageSnap] = await Promise.all([
          col.devices().where('familyId', '==', input.familyId).get(),
          col.usage().where('familyId', '==', input.familyId).get(),
        ]);

        const allDevices = devSnap.docs
          .map((d) => d.data() as GuardianDevice)
          .filter((d) => (isGuardian || d.ownerUid === actor.uid));
        const visibleIds = new Set(
          input.deviceId ? allDevices.filter((d) => d.id === input.deviceId).map((d) => d.id) : allDevices.map((d) => d.id)
        );

        const allUsageRecords = usageSnap.docs
          .map((d) => d.data() as GuardianDeviceUsageDaily)
          .filter((u) => visibleIds.has(u.deviceId));

        // Determine each device's local timezone from its latest synced record (safe fallback to UTC)
        const deviceTzMap = new Map<string, string>();
        const latestSyncPerDevice = new Map<string, string>();
        for (const rec of allUsageRecords) {
          const prevSync = latestSyncPerDevice.get(rec.deviceId) || '';
          if (rec.timezone && rec.syncedAt >= prevSync) {
            latestSyncPerDevice.set(rec.deviceId, rec.syncedAt);
            deviceTzMap.set(rec.deviceId, rec.timezone);
          }
        }

        const yesterdayInstant = new Date(now.getTime() - 86_400_000);
        const minInstant = new Date(now.getTime() - (days - 1) * 86_400_000);
        const deviceWindow = new Map<string, { today: string; yesterday: string; minDate: string }>();
        for (const devId of visibleIds) {
          const tz = deviceTzMap.get(devId) || 'UTC';
          deviceWindow.set(devId, {
            today: formatDateInTimezone(now, tz),
            yesterday: formatDateInTimezone(yesterdayInstant, tz),
            minDate: formatDateInTimezone(minInstant, tz),
          });
        }

        const primaryDeviceId = input.deviceId || allDevices[0]?.id;
        const primaryTz = (primaryDeviceId && deviceTzMap.get(primaryDeviceId)) || 'UTC';
        const todayDateStr = formatDateInTimezone(now, primaryTz);

        const dailySeries = allUsageRecords
          .filter((u) => {
            const win = deviceWindow.get(u.deviceId);
            return win ? u.dateStr >= win.minDate : u.dateStr >= formatDateInTimezone(minInstant, 'UTC');
          })
          .sort((a, b) => a.dateStr.localeCompare(b.dateStr));

        let todayTotalMs = 0;
        let previousDayTotalMs = 0;
        let lastSyncAt: string | null = null;
        const appMap = new Map<string, { packageName: string; appName: string; category: GuardianUsageCategory; foregroundMs: number }>();

        for (const rec of dailySeries) {
          const win = deviceWindow.get(rec.deviceId) || {
            today: todayDateStr,
            yesterday: formatDateInTimezone(yesterdayInstant, primaryTz),
            minDate: formatDateInTimezone(minInstant, primaryTz),
          };
          if (rec.dateStr === win.today) todayTotalMs += rec.totalForegroundMs;
          if (rec.dateStr === win.yesterday) previousDayTotalMs += rec.totalForegroundMs;
          if (!lastSyncAt || rec.syncedAt > lastSyncAt) lastSyncAt = rec.syncedAt;
          for (const app of rec.apps) {
            const existing = appMap.get(app.packageName);
            if (existing) {
              existing.foregroundMs += app.foregroundMs;
            } else {
              appMap.set(app.packageName, { ...app });
            }
          }
        }
        const totalWindowMs = Array.from(appMap.values()).reduce((sum, a) => sum + a.foregroundMs, 0);
        const topApps = Array.from(appMap.values())
          .sort((a, b) => b.foregroundMs - a.foregroundMs)
          .slice(0, 15)
          .map((a) => ({
            ...a,
            sharePercent: totalWindowMs > 0 ? Math.round((a.foregroundMs / totalWindowMs) * 100) : 0,
          }));

        return {
          familyId: input.familyId,
          todayDateStr,
          todayTotalMs,
          previousDayTotalMs,
          trendDeltaMs: todayTotalMs - previousDayTotalMs,
          lastSyncAt,
          dailySeries,
          topApps,
          devices: allDevices.map(sanitizeDevice),
        };
      } catch (err) {
        mapPersistenceError(err, 'getUsageInsights');
      }
    },

    async deleteUsageHistory(actor, deviceId, now = new Date()) {
      try {
        const devSnap = await col.devices().doc(deviceId).get();
        if (!devSnap.exists) {
          throw new GuardianServiceError('Device not found.', 404, 'DEVICE_NOT_FOUND');
        }
        const dev = devSnap.data() as GuardianDevice;
        const { membership } = await requireMembershipDirect(dev.familyId, actor.uid);
        const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
        if (!isGuardian && dev.ownerUid !== actor.uid) {
          throw new GuardianServiceError('You do not have permission to delete usage history for this device.', 403, 'FORBIDDEN');
        }
        const snap = await col.usage().where('deviceId', '==', deviceId).get();

        let deletedCount = 0;
        for (const chunk of chunkArray(snap.docs, 400)) {
          const batch = db.batch();
          for (const d of chunk) {
            batch.delete(d.ref);
            deletedCount++;
          }
          await batch.commit();
        }
        const audit = makeAudit(
          {
            familyId: dev.familyId,
            actorUid: actor.uid,
            action: 'usage_history_deleted',
            targetId: deviceId,
            summary: `Deleted ${deletedCount} usage record(s) for device "${dev.nickname}"`,
          },
          now
        );
        await col.audits().doc(audit.id).set(audit);
        return { deletedCount };
      } catch (err) {
        mapPersistenceError(err, 'deleteUsageHistory');
      }
    },

    async revokeDevice(actor, deviceId, now = new Date()) {
      try {
        const nowIso = now.toISOString();
        const { updatedDev, screenshotPaths } = await db.runTransaction(async (tx) => {
          const devRef = col.devices().doc(deviceId);
          const devSnap = await tx.get(devRef);
          if (!devSnap.exists) {
            throw new GuardianServiceError('Device not found.', 404, 'DEVICE_NOT_FOUND');
          }
          const dev = devSnap.data() as GuardianDevice;
          const { membership } = await requireMembershipTx(tx, dev.familyId, actor.uid);
          const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
          if (!isGuardian && dev.ownerUid !== actor.uid) {
            throw new GuardianServiceError('You do not have permission to revoke this device.', 403, 'FORBIDDEN');
          }
          if (dev.status === 'revoked') {
            throw new GuardianServiceError('Device is already revoked.', 409, 'DEVICE_ALREADY_REVOKED');
          }
          const liveSnap = await tx.get(col.liveSessions().where('deviceId', '==', dev.id));
          const shotSnap = await tx.get(col.screenshots().where('deviceId', '==', dev.id));
          const paths: Array<{ sessionId: string; objectPath: string }> = [];

          for (const d of liveSnap.docs) {
            const live = d.data() as GuardianLiveSession;
            if (ACTIVE_LIVE_STATUSES.has(live.status)) {
              tx.update(d.ref, { status: 'revoked', endedAt: nowIso, terminationReason: 'device_revoked' });
            }
          }
          for (const d of shotSnap.docs) {
            const meta = d.data() as ScreenshotObjectMetadata;
            paths.push({ sessionId: meta.sessionId, objectPath: meta.objectPath });
          }
          const next: GuardianDevice = { ...dev, status: 'revoked', revokedAt: nowIso, revokedByUid: actor.uid };
          tx.set(devRef, next);
          const audit = makeAudit(
            { familyId: dev.familyId, actorUid: actor.uid, action: 'device_revoked', targetId: dev.id, summary: `Revoked device "${dev.nickname}" (${dev.platform})` },
            now
          );
          tx.set(col.audits().doc(audit.id), audit);
          return { updatedDev: next, screenshotPaths: paths };
        });

        // Delete screenshot object FIRST, then metadata only for confirmed deletions (leaves failed ones for retry cleanup)
        await Promise.all(
          screenshotPaths.map(async (p) => {
            try {
              await objectStore.deleteObject(p.objectPath);
              await col.screenshots().doc(p.sessionId).delete();
            } catch (delErr) {
              console.error('[Guardian] Deferred screenshot cleanup after device revocation:', {
                sessionId: p.sessionId,
                code: delErr instanceof GuardianServiceError ? delErr.code : 'UNKNOWN',
              });
            }
          })
        );
        return { revoked: true as const, deviceId: updatedDev.id };
      } catch (err) {
        mapPersistenceError(err, 'revokeDevice');
      }
    },

    async createLiveSession(actor, input) {
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const sessionId = `gliv_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
        const session = await db.runTransaction(async (tx) => {
          await requireGuardianOrOwnerTx(tx, input.familyId, actor.uid);
          const devSnap = await tx.get(col.devices().doc(input.deviceId));
          const dev = devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined;
          if (!dev || dev.familyId !== input.familyId) {
            throw new GuardianServiceError('Device not found in this family.', 404, 'DEVICE_NOT_FOUND');
          }
          if (dev.status === 'revoked') {
            throw new GuardianServiceError('Revoked devices cannot host live sessions.', 403, 'DEVICE_REVOKED');
          }
          if (dev.platform !== 'android') {
            throw new GuardianServiceError(
              `Live View (${input.sessionType}) requires a paired Android companion, not "${dev.platform}".`,
              400,
              'UNSUPPORTED_PLATFORM_FOR_LIVE_VIEW'
            );
          }
          if (dev.status !== 'connected' || !dev.lastSeenAt || now.getTime() - Date.parse(dev.lastSeenAt) > 5 * 60_000) {
            throw new GuardianServiceError('Android companion is offline. Open FocusFlow Guardian on the device first.', 409, 'DEVICE_OFFLINE');
          }
          if (input.sessionType !== 'screenshot') {
            const existingSnap = await tx.get(col.liveSessions().where('deviceId', '==', dev.id));
            const isMic = input.sessionType === 'microphone_audio';
            for (const d of existingSnap.docs) {
              const existing = d.data() as GuardianLiveSession;
              if (!ACTIVE_LIVE_STATUSES.has(existing.status)) continue;
              if (applyLiveSessionExpiry(existing, now)) {
                tx.set(d.ref, existing);
                continue;
              }
              if (existing.sessionType === 'screenshot') continue;
              const existingIsMic = existing.sessionType === 'microphone_audio';
              if (isMic === existingIsMic) {
                throw new GuardianServiceError(
                  `A ${isMic ? 'live microphone' : 'live video'} session is already active for "${dev.nickname}".`,
                  409,
                  'LIVE_SESSION_ALREADY_ACTIVE'
                );
              }
            }
          }
          const created: GuardianLiveSession = {
            sessionId,
            familyId: input.familyId,
            deviceId: dev.id,
            requesterUid: actor.uid,
            requesterName: (actor.name || actor.email || 'Guardian').slice(0, 80),
            deviceOwnerUid: dev.ownerUid,
            deviceNickname: dev.nickname,
            sessionType: input.sessionType,
            ...(input.sessionType === 'camera_view' ? { cameraFacing: input.cameraFacing || 'back' } : {}),
            status: 'requested',
            requestedAt: nowIso,
            expiresAt: new Date(now.getTime() + LIVE_REQUEST_TTL_MS).toISOString(),
            consentVersion: 'stage3_3_v1',
            signals: [],
          };
          const audit = makeAudit(
            { familyId: input.familyId, actorUid: actor.uid, action: 'live_session_requested', targetId: sessionId, summary: `Requested ${input.sessionType} on "${dev.nickname}"` },
            now
          );
          tx.set(col.liveSessions().doc(sessionId), created);
          tx.set(col.audits().doc(audit.id), audit);
          return created;
        });
        return { session, iceServers: createEphemeralTurnCredentials(actor.uid, now) };
      } catch (err) {
        mapPersistenceError(err, 'createLiveSession');
      }
    },

    async listLiveSessions(actor, input) {
      try {
        const now = input.now || new Date();
        const sessions: GuardianLiveSession[] = [];

        if (input.familyId) {
          const { membership } = await requireMembershipDirect(input.familyId, actor.uid);
          const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
          const snap = await col.liveSessions().where('familyId', '==', input.familyId).get();
          for (const d of snap.docs) {
            const s = d.data() as GuardianLiveSession;
            if (!isGuardian && s.deviceOwnerUid !== actor.uid) continue;
            if (input.deviceId && s.deviceId !== input.deviceId) continue;
            if (applyLiveSessionExpiry(s, now)) await d.ref.set(s);
            if (!input.includeHistory && !ACTIVE_LIVE_STATUSES.has(s.status)) continue;
            s.signals = await loadSessionSignals(s.sessionId);
            sessions.push(s);
          }
        } else {
          const famsSnap = await col.families().where('memberUids', 'array-contains', actor.uid).get();
          for (const famDoc of famsSnap.docs) {
            const famId = famDoc.id;
            const memSnap = await col.memberships().doc(`${famId}_${actor.uid}`).get();
            const mem = memSnap.exists ? (memSnap.data() as GuardianMembership) : undefined;
            if (!mem || mem.status !== 'active') continue;
            const isGuardian = mem.role === 'owner' || mem.role === 'guardian';
            const snap = await col.liveSessions().where('familyId', '==', famId).get();
            for (const d of snap.docs) {
              const s = d.data() as GuardianLiveSession;
              if (!isGuardian && s.deviceOwnerUid !== actor.uid) continue;
              if (input.deviceId && s.deviceId !== input.deviceId) continue;
              if (applyLiveSessionExpiry(s, now)) await d.ref.set(s);
              if (!input.includeHistory && !ACTIVE_LIVE_STATUSES.has(s.status)) continue;
              s.signals = await loadSessionSignals(s.sessionId);
              sessions.push(s);
            }
          }
        }

        sessions.sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));
        return { sessions };
      } catch (err) {
        mapPersistenceError(err, 'listLiveSessions');
      }
    },

    async getLiveSessionDetails(actor, input) {
      try {
        const now = input.now || new Date();
        const sessionRef = col.liveSessions().doc(input.sessionId);
        const snap = await sessionRef.get();
        if (!snap.exists) {
          throw new GuardianServiceError('Live View session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
        }
        const session = snap.data() as GuardianLiveSession;
        const { membership } = await requireMembershipDirect(session.familyId, actor.uid);
        const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
        if (!isGuardian) {
          const devSnap = await col.devices().doc(session.deviceId).get();
          validateDeviceAuth(devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret || '');
        }
        if (applyLiveSessionExpiry(session, now)) {
          await sessionRef.set(session);
        }
        session.signals = await loadSessionSignals(session.sessionId);
        return { session, iceServers: createEphemeralTurnCredentials(actor.uid, now) };
      } catch (err) {
        mapPersistenceError(err, 'getLiveSessionDetails');
      }
    },

    async respondToLiveSession(actor, input) {
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const txResult = await db.runTransaction(async (tx) => {
          const sessionRef = col.liveSessions().doc(input.sessionId);
          const snap = await tx.get(sessionRef);
          if (!snap.exists) {
            throw new GuardianServiceError('Live View session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
          }
          const s = snap.data() as GuardianLiveSession;
          const devSnap = await tx.get(col.devices().doc(s.deviceId));
          const dev = validateDeviceAuth(devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret);
          if (applyLiveSessionExpiry(s, now)) {
            tx.set(sessionRef, s);
            return { expired: true as const, session: s };
          }
          if (s.status !== 'requested' && s.status !== 'permission_required') {
            throw new GuardianServiceError(`Cannot respond while session is "${s.status}".`, 409, 'INVALID_SESSION_STATE');
          }
          if (input.action === 'reject') {
            s.status = 'rejected';
            s.endedAt = nowIso;
            s.terminationReason = 'device_rejected';
          } else if (input.action === 'permission_required') {
            s.status = 'permission_required';
            s.lastHeartbeatAt = nowIso;
          } else {
            s.status = 'accepted';
            s.acceptedAt = nowIso;
            s.lastHeartbeatAt = nowIso;
            if (s.sessionType === 'camera_view' && input.cameraFacing) s.cameraFacing = input.cameraFacing;
          }
          tx.set(sessionRef, s);
          tx.update(col.devices().doc(dev.id), { lastSeenAt: nowIso, status: 'connected' });
          const audit = makeAudit(
            { familyId: s.familyId, actorUid: actor.uid, action: `live_session_${input.action}`, targetId: s.sessionId, summary: `Device "${s.deviceNickname}" ${input.action}ed ${s.sessionType}` },
            now
          );
          tx.set(col.audits().doc(audit.id), audit);
          return { expired: false as const, session: s };
        });

        if (txResult.expired) {
          throw new GuardianServiceError('Live View request has already expired.', 410, 'LIVE_SESSION_EXPIRED');
        }
        const session = txResult.session;
        if (session.status === 'rejected') {
          const sigSnap = await col.liveSessions().doc(session.sessionId).collection('signals').get();
          if (!sigSnap.empty) {
            const batch = db.batch();
            for (const d of sigSnap.docs) batch.delete(d.ref);
            await batch.commit();
          }
        }
        session.signals = await loadSessionSignals(session.sessionId);
        return { session, iceServers: createEphemeralTurnCredentials(actor.uid, now) };
      } catch (err) {
        mapPersistenceError(err, 'respondToLiveSession');
      }
    },

    async postLiveSessionSignal(actor, input) {
      if (!input.payload || input.payload.length > LIVE_MAX_SIGNAL_PAYLOAD_LEN) {
        throw new GuardianServiceError('Invalid or oversized signaling payload.', 400, 'INVALID_SIGNAL_PAYLOAD');
      }
      if (input.kind !== 'offer' && input.kind !== 'answer' && input.kind !== 'ice_candidate') {
        throw new GuardianServiceError('Invalid signaling message kind.', 400, 'INVALID_SIGNAL_KIND');
      }
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const msgId = `gsig_${now.getTime()}_${crypto.randomBytes(4).toString('hex')}`;

        const txResult = await db.runTransaction(async (tx) => {
          const sessionRef = col.liveSessions().doc(input.sessionId);
          const snap = await tx.get(sessionRef);
          if (!snap.exists) {
            throw new GuardianServiceError('Live View session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
          }
          const s = snap.data() as GuardianLiveSession & { signalCount?: number };
          if (TERMINAL_LIVE_STATUSES.has(s.status)) {
            return { ended: true as const, session: s };
          }
          if (applyLiveSessionExpiry(s, now)) {
            tx.set(sessionRef, s);
            return { ended: true as const, session: s };
          }
          const { membership } = await requireMembershipTx(tx, s.familyId, actor.uid);
          const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
          let senderRole: 'requester' | 'device' = 'requester';
          if (input.deviceSessionSecret) {
            const devSnap = await tx.get(col.devices().doc(s.deviceId));
            validateDeviceAuth(devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret);
            senderRole = 'device';
          } else if (!isGuardian) {
            throw new GuardianServiceError('Only an authorized guardian or paired device can exchange signaling.', 403, 'FORBIDDEN');
          }
          const currentCount = typeof s.signalCount === 'number' ? s.signalCount : 0;
          if (currentCount >= MAX_SIGNALS_PER_SESSION) {
            throw new GuardianServiceError(
              `Maximum signaling messages (${MAX_SIGNALS_PER_SESSION}) reached for this session.`,
              429,
              'SIGNAL_LIMIT_EXCEEDED'
            );
          }
          const sessionUpdates: Record<string, unknown> = { signalCount: currentCount + 1 };
          if (s.status === 'accepted' && (input.kind === 'offer' || input.kind === 'answer')) {
            s.status = 'connecting';
            s.lastHeartbeatAt = nowIso;
            sessionUpdates.status = 'connecting';
            sessionUpdates.lastHeartbeatAt = nowIso;
          }
          tx.update(sessionRef, sessionUpdates);
          const msg: GuardianLiveSignalMessage = {
            id: msgId,
            senderRole,
            kind: input.kind,
            payload: input.payload,
            createdAt: nowIso,
          };
          // Store each signaling message independently so concurrent offer/answer/ICE writes NEVER overwrite each other
          tx.set(sessionRef.collection('signals').doc(msgId), msg);
          return { ended: false as const, session: s, message: msg };
        });

        if (txResult.ended) {
          throw new GuardianServiceError('Cannot signal on an ended or expired Live View session.', 409, 'LIVE_SESSION_ENDED');
        }
        const session = txResult.session;
        if (TERMINAL_LIVE_STATUSES.has(session.status)) {
          const sigSnap = await col.liveSessions().doc(session.sessionId).collection('signals').get();
          for (const chunk of chunkArray(sigSnap.docs, 400)) {
            const batch = db.batch();
            for (const d of chunk) batch.delete(d.ref);
            await batch.commit();
          }
        }
        session.signals = await loadSessionSignals(session.sessionId);
        return { session };
      } catch (err) {
        mapPersistenceError(err, 'postLiveSessionSignal');
      }
    },

    async heartbeatLiveSession(actor, input) {
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const session = await db.runTransaction(async (tx) => {
          const sessionRef = col.liveSessions().doc(input.sessionId);
          const snap = await tx.get(sessionRef);
          if (!snap.exists) {
            throw new GuardianServiceError('Live View session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
          }
          const s = snap.data() as GuardianLiveSession;
          const { membership } = await requireMembershipTx(tx, s.familyId, actor.uid);
          const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
          if (input.deviceSessionSecret) {
            const devSnap = await tx.get(col.devices().doc(s.deviceId));
            const dev = validateDeviceAuth(devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret);
            tx.update(col.devices().doc(dev.id), { lastSeenAt: nowIso, status: 'connected' });
          } else if (!isGuardian) {
            throw new GuardianServiceError('Unauthorized to heartbeat this Live View session.', 403, 'FORBIDDEN');
          }
          if (TERMINAL_LIVE_STATUSES.has(s.status)) {
            throw new GuardianServiceError('Live View session has already ended.', 409, 'LIVE_SESSION_ENDED');
          }
          s.lastHeartbeatAt = nowIso;
          if (input.markLive) {
            s.status = 'live';
            if (!s.connectedAt) s.connectedAt = nowIso;
          } else if (s.status === 'accepted') {
            s.status = 'connecting';
          }
          tx.set(sessionRef, s);
          return s;
        });
        if (TERMINAL_LIVE_STATUSES.has(session.status)) {
          const sigSnap = await col.liveSessions().doc(session.sessionId).collection('signals').get();
          for (const chunk of chunkArray(sigSnap.docs, 400)) {
            const batch = db.batch();
            for (const d of chunk) batch.delete(d.ref);
            await batch.commit();
          }
        }
        session.signals = await loadSessionSignals(session.sessionId);
        return { session };
      } catch (err) {
        mapPersistenceError(err, 'heartbeatLiveSession');
      }
    },

    async endLiveSession(actor, input) {
      try {
        const now = input.now || new Date();
        const nowIso = now.toISOString();
        const session = await db.runTransaction(async (tx) => {
          const sessionRef = col.liveSessions().doc(input.sessionId);
          const snap = await tx.get(sessionRef);
          if (!snap.exists) {
            throw new GuardianServiceError('Live View session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
          }
          const s = snap.data() as GuardianLiveSession;
          const { membership } = await requireMembershipTx(tx, s.familyId, actor.uid);
          const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
          if (input.deviceSessionSecret) {
            const devSnap = await tx.get(col.devices().doc(s.deviceId));
            validateDeviceAuth(devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret);
          } else if (!isGuardian) {
            throw new GuardianServiceError('Unauthorized to end this Live View session.', 403, 'FORBIDDEN');
          }
          if (!TERMINAL_LIVE_STATUSES.has(s.status)) {
            s.status = input.failed ? 'failed' : 'ended';
            s.endedAt = nowIso;
            s.terminationReason = (input.reason || (input.deviceSessionSecret ? 'device_stopped' : 'guardian_ended')).slice(0, 120);
            tx.set(sessionRef, s);
            const audit = makeAudit(
              { familyId: s.familyId, actorUid: actor.uid, action: 'live_session_ended', targetId: s.sessionId, summary: `Ended ${s.sessionType} on "${s.deviceNickname}" (${s.terminationReason})` },
              now
            );
            tx.set(col.audits().doc(audit.id), audit);
          }
          return s;
        });
        if (TERMINAL_LIVE_STATUSES.has(session.status)) {
          const sigSnap = await col.liveSessions().doc(session.sessionId).collection('signals').get();
          for (const chunk of chunkArray(sigSnap.docs, 400)) {
            const batch = db.batch();
            for (const d of chunk) batch.delete(d.ref);
            await batch.commit();
          }
        }
        session.signals = await loadSessionSignals(session.sessionId);
        return { session };
      } catch (err) {
        mapPersistenceError(err, 'endLiveSession');
      }
    },

    async clearLiveSessionHistory(actor, familyId, now = new Date()) {
      try {
        const { membership } = await requireMembershipDirect(familyId, actor.uid);
        if (membership.role !== 'owner' && membership.role !== 'guardian') {
          throw new GuardianServiceError('Only an Owner or Guardian can clear Live View history.', 403, 'FORBIDDEN_ROLE');
        }
        const snap = await col.liveSessions().where('familyId', '==', familyId).get();
        const toDelete = snap.docs.filter((d) => !ACTIVE_LIVE_STATUSES.has((d.data() as GuardianLiveSession).status));

        let deletedCount = 0;
        for (const chunk of chunkArray(toDelete, 200)) {
          const batch = db.batch();
          for (const d of chunk) {
            const s = d.data() as GuardianLiveSession;
            const sigSnap = await d.ref.collection('signals').get();
            for (const sig of sigSnap.docs) batch.delete(sig.ref);
            const shotSnap = await col.screenshots().doc(s.sessionId).get();
            if (shotSnap.exists) {
              const meta = shotSnap.data() as ScreenshotObjectMetadata;
              await objectStore.deleteObject(meta.objectPath);
              batch.delete(shotSnap.ref);
            }
            batch.delete(d.ref);
            deletedCount++;
          }
          await batch.commit();
        }
        const audit = makeAudit(
          { familyId, actorUid: actor.uid, action: 'live_session_history_cleared', summary: `Cleared ${deletedCount} historical Live View session metadata record(s)` },
          now
        );
        await col.audits().doc(audit.id).set(audit);
        return { deletedCount };
      } catch (err) {
        mapPersistenceError(err, 'clearLiveSessionHistory');
      }
    },

    async submitScreenshot(actor, input) {
      const now = input.now || new Date();
      const nowIso = now.toISOString();

      // Pre-validate session and device auth before touching object storage
      const preSessionSnap = await col.liveSessions().doc(input.sessionId).get();
      if (!preSessionSnap.exists) {
        throw new GuardianServiceError('Screenshot session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
      }
      const preSession = preSessionSnap.data() as GuardianLiveSession;
      if (preSession.sessionType !== 'screenshot') {
        throw new GuardianServiceError('Session is not a one-shot screenshot request.', 400, 'INVALID_SESSION_TYPE');
      }
      const preDevSnap = await col.devices().doc(preSession.deviceId).get();
      validateDeviceAuth(preDevSnap.exists ? (preDevSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret);
      if (preSession.status !== 'accepted') {
        throw new GuardianServiceError(`Screenshot upload rejected while session is "${preSession.status}".`, 409, 'SCREENSHOT_ALREADY_CONSUMED_OR_INVALID');
      }

      if (input.captureBlocked) {
        const session = await db.runTransaction(async (tx) => {
          const ref = col.liveSessions().doc(input.sessionId);
          const snap = await tx.get(ref);
          const s = snap.data() as GuardianLiveSession;
          if (s.status !== 'accepted') {
            throw new GuardianServiceError(`Screenshot upload rejected while session is "${s.status}".`, 409, 'SCREENSHOT_ALREADY_CONSUMED_OR_INVALID');
          }
          s.status = 'capture_blocked';
          s.endedAt = nowIso;
          s.terminationReason = (input.blockReason || 'flag_secure_protected').slice(0, 120);
          tx.set(ref, s);
          const audit = makeAudit(
            { familyId: s.familyId, actorUid: actor.uid, action: 'screenshot_blocked', targetId: s.sessionId, summary: `Screenshot blocked on "${s.deviceNickname}" (${s.terminationReason})` },
            now
          );
          tx.set(col.audits().doc(audit.id), audit);
          return s;
        });
        return { session, delivered: false };
      }

      const mimeType = input.mimeType === 'image/png' ? 'image/png' : input.mimeType === 'image/jpeg' ? 'image/jpeg' : null;
      if (!mimeType) {
        throw new GuardianServiceError('Screenshot mimeType must be image/png or image/jpeg.', 400, 'INVALID_SCREENSHOT_MIME');
      }
      const rawB64 = (input.imageBase64 || '').trim();
      const cleanB64 = rawB64.replace(/^data:image\/(png|jpeg);base64,/i, '');
      if (!cleanB64 || cleanB64.length > MAX_SCREENSHOT_BASE64_LEN || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
        throw new GuardianServiceError('Invalid or oversized screenshot payload.', 400, 'INVALID_SCREENSHOT_PAYLOAD');
      }
      const buffer = Buffer.from(cleanB64, 'base64');
      const ext = mimeType === 'image/png' ? 'png' : 'jpg';
      const attemptId = crypto.randomBytes(8).toString('hex');
      const objectPath = `guardian-ephemeral-screenshots/${preSession.familyId}/${preSession.deviceId}/${preSession.sessionId}_${attemptId}.${ext}`;
      const intentId = `gsci_${preSession.sessionId}_${attemptId}`;
      const intentRef = col.cleanupIntents().doc(intentId);

      // 1. Register durable cleanup intent BEFORE uploading object (abort upload if intent cannot be persisted)
      try {
        await intentRef.set({
          id: intentId,
          sessionId: preSession.sessionId,
          familyId: preSession.familyId,
          deviceId: preSession.deviceId,
          objectPath,
          status: 'pending_upload',
          createdAt: nowIso,
          retryAfter: new Date(now.getTime() + 60_000).toISOString(),
          attempts: 0,
        });
      } catch (intentErr) {
        mapPersistenceError(intentErr, 'submitScreenshot.registerCleanupIntent');
      }

      // 2. Upload binary to unique per-attempt private object path; failed upload marks intent for cleanup and never marks session delivered
      try {
        await objectStore.putObject(objectPath, buffer, mimeType);
      } catch (uploadErr) {
        await intentRef
          .set({ status: 'cleanup_pending', retryAfter: nowIso, lastErrorCode: 'UPLOAD_FAILED' }, { merge: true })
          .catch(() => {});
        throw uploadErr;
      }

      // 3. Commit metadata-only document and remove cleanup intent atomically in Firestore transaction
      const expiresAtIso = new Date(now.getTime() + SCREENSHOT_TTL_MS).toISOString();
      try {
        const session = await db.runTransaction(async (tx) => {
          const ref = col.liveSessions().doc(input.sessionId);
          const shotRef = col.screenshots().doc(input.sessionId);
          const [snap, shotSnap] = await Promise.all([tx.get(ref), tx.get(shotRef)]);
          if (!snap.exists) {
            throw new GuardianServiceError('Screenshot session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
          }
          const s = snap.data() as GuardianLiveSession;
          const devSnap = await tx.get(col.devices().doc(s.deviceId));
          validateDeviceAuth(devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined, actor.uid, input.deviceSessionSecret);
          if (s.status !== 'accepted' || shotSnap.exists) {
            throw new GuardianServiceError(`Screenshot upload rejected while session is "${s.status}".`, 409, 'SCREENSHOT_ALREADY_CONSUMED_OR_INVALID');
          }
          const metadata: ScreenshotObjectMetadata = {
            sessionId: s.sessionId,
            familyId: s.familyId,
            deviceId: s.deviceId,
            deviceNickname: s.deviceNickname,
            objectPath,
            mimeType,
            byteLength: buffer.byteLength,
            capturedAt: nowIso,
            expiresAt: expiresAtIso,
          };
          s.status = 'ended';
          s.connectedAt = nowIso;
          s.endedAt = nowIso;
          s.terminationReason = 'screenshot_delivered';
          tx.set(shotRef, metadata);
          tx.set(ref, s);
          tx.delete(intentRef);
          if (taskScheduler.isConfigured()) {
            tx.set(col.taskSchedules().doc(s.sessionId), {
              sessionId: s.sessionId,
              familyId: s.familyId,
              expiresAt: expiresAtIso,
              status: 'pending',
              attempts: 0,
              nextRetryAt: nowIso,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }
          const audit = makeAudit(
            { familyId: s.familyId, actorUid: actor.uid, action: 'screenshot_delivered', targetId: s.sessionId, summary: `One-shot screenshot delivered from "${s.deviceNickname}" (ephemeral, private object storage)` },
            now
          );
          tx.set(col.audits().doc(audit.id), audit);
          return s;
        });

        // Attempt immediate scheduling from the durable outbox; failures stay in the outbox for bounded exponential backoff retry
        if (taskScheduler.isConfigured()) {
          await processPendingTaskSchedulesImpl({ sessionId: session.sessionId, now }).catch((schedErr) => {
            console.warn('[GuardianCleanup] Immediate task outbox dispatch deferred:', {
              sessionId: session.sessionId,
              message: schedErr instanceof Error ? schedErr.message : 'UNKNOWN',
            });
          });
        }
        return { session, delivered: true };
      } catch (err) {
        // Attempt immediate deletion of THIS attempt's unique object; if deletion fails, retain cleanup intent for retry
        try {
          await objectStore.deleteObject(objectPath);
          await intentRef.delete().catch(() => {});
        } catch (delErr) {
          const errCode = delErr instanceof GuardianServiceError ? delErr.code : 'GUARDIAN_STORAGE_DELETE_ERROR';
          console.error('[GuardianCleanup] Failed immediate orphan deletion; retaining cleanup intent for retry:', {
            intentId,
            sessionId: input.sessionId,
            code: errCode,
          });
          await intentRef
            .set(
              {
                status: 'cleanup_pending',
                retryAfter: nowIso,
                attempts: 1,
                lastErrorCode: errCode,
                lastAttemptAt: nowIso,
              },
              { merge: true }
            )
            .catch(() => {});
        }
        mapPersistenceError(err, 'submitScreenshot');
      }
    },

    async getScreenshot(actor, sessionId, now = new Date()) {
      try {
        const shotRef = col.screenshots().doc(sessionId);
        const [sessionSnap, shotSnap] = await Promise.all([
          col.liveSessions().doc(sessionId).get(),
          shotRef.get(),
        ]);
        if (!sessionSnap.exists) {
          throw new GuardianServiceError('Screenshot session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
        }
        const session = sessionSnap.data() as GuardianLiveSession;
        const { membership } = await requireMembershipDirect(session.familyId, actor.uid);
        if (membership.role !== 'owner' && membership.role !== 'guardian') {
          throw new GuardianServiceError('Only an Owner or Guardian can view screenshots.', 403, 'FORBIDDEN_ROLE');
        }
        if (!shotSnap.exists) {
          throw new GuardianServiceError('Screenshot has expired, been cleared, or not yet delivered.', 404, 'SCREENSHOT_NOT_AVAILABLE');
        }
        const meta = shotSnap.data() as ScreenshotObjectMetadata;
        const devSnap = await col.devices().doc(meta.deviceId).get();
        const dev = devSnap.exists ? (devSnap.data() as GuardianDevice) : undefined;
        if (!dev || dev.status === 'revoked' || Date.parse(meta.expiresAt) <= now.getTime()) {
          // Delete object FIRST; keep metadata for cron retry if object deletion fails, while still denying access
          try {
            await objectStore.deleteObject(meta.objectPath);
            await shotRef.delete();
          } catch (delErr) {
            console.error('[Guardian] Deferred expired screenshot metadata removal after storage delete error:', {
              sessionId,
              code: delErr instanceof GuardianServiceError ? delErr.code : 'UNKNOWN',
            });
          }
          throw new GuardianServiceError('Screenshot has expired, been cleared, or device was revoked.', 404, 'SCREENSHOT_NOT_AVAILABLE');
        }

        const obj = await objectStore.getObject(meta.objectPath);
        if (!obj) {
          await shotRef.delete();
          throw new GuardianServiceError('Screenshot binary is no longer available.', 404, 'SCREENSHOT_NOT_AVAILABLE');
        }
        const remainingMs = Date.parse(meta.expiresAt) - now.getTime();
        const signedUrl =
          remainingMs > 0 && objectStore.getSignedDownloadUrl
            ? await objectStore.getSignedDownloadUrl(meta.objectPath, Math.min(remainingMs, 60_000))
            : null;

        return {
          screenshot: {
            sessionId: meta.sessionId,
            familyId: meta.familyId,
            deviceId: meta.deviceId,
            deviceNickname: meta.deviceNickname,
            mimeType: meta.mimeType,
            imageBase64: obj.buffer.toString('base64'),
            capturedAt: meta.capturedAt,
            expiresAt: meta.expiresAt,
          },
          signedUrl,
        };
      } catch (err) {
        mapPersistenceError(err, 'getScreenshot');
      }
    },

    async clearScreenshot(actor, sessionId, now = new Date()) {
      try {
        const shotRef = col.screenshots().doc(sessionId);
        const [sessionSnap, shotSnap] = await Promise.all([
          col.liveSessions().doc(sessionId).get(),
          shotRef.get(),
        ]);
        if (!sessionSnap.exists) {
          throw new GuardianServiceError('Screenshot session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
        }
        const session = sessionSnap.data() as GuardianLiveSession;
        const { membership } = await requireMembershipDirect(session.familyId, actor.uid);
        const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
        if (!isGuardian && session.deviceOwnerUid !== actor.uid) {
          throw new GuardianServiceError('Unauthorized to clear this screenshot.', 403, 'FORBIDDEN');
        }
        if (!shotSnap.exists) {
          return { cleared: false };
        }
        const meta = shotSnap.data() as ScreenshotObjectMetadata;
        // Propagate real deletion errors; never delete metadata if object remains in bucket
        await objectStore.deleteObject(meta.objectPath);
        await shotRef.delete();
        const audit = makeAudit(
          { familyId: session.familyId, actorUid: actor.uid, action: 'screenshot_cleared', targetId: sessionId, summary: `Cleared ephemeral screenshot for "${session.deviceNickname}"` },
          now
        );
        await col.audits().doc(audit.id).set(audit);
        return { cleared: true };
      } catch (err) {
        mapPersistenceError(err, 'clearScreenshot');
      }
    },

    async cleanupExpiredScreenshots(options = {}) {
      const batchSize = Math.max(1, Math.min(200, options.batchSize ?? 50));
      const maxBatches = Math.max(1, Math.min(20, options.maxBatches ?? 10));
      const now = options.now ?? new Date();
      const nowIso = now.toISOString();

      let scanned = 0;
      let deletedObjects = 0;
      let deletedMetadata = 0;
      let failedCount = 0;
      let hasMore = false;

      try {
        // 0. Targeted single-session cleanup (e.g., invoked by Google Cloud Tasks at expiresAt)
        if (options.sessionId) {
          const docSnap = await col.screenshots().doc(options.sessionId).get();
          if (docSnap.exists) {
            const meta = docSnap.data() as ScreenshotObjectMetadata & { cleanupAttempts?: number };
            if (Date.parse(meta.expiresAt) <= now.getTime()) {
              scanned++;
              try {
                await objectStore.deleteObject(meta.objectPath);
                deletedObjects++;
                await docSnap.ref.delete();
                deletedMetadata++;
              } catch (err) {
                failedCount++;
                const nextAttempts = (typeof meta.cleanupAttempts === 'number' ? meta.cleanupAttempts : 0) + 1;
                const errCode = err instanceof GuardianServiceError ? err.code : 'GUARDIAN_STORAGE_DELETE_ERROR';
                await docSnap.ref
                  .set({ cleanupAttempts: nextAttempts, lastCleanupAttemptAt: nowIso, lastCleanupErrorCode: errCode }, { merge: true })
                  .catch(() => {});
              }
            }
          }
          console.info('[GuardianCleanup] Completed targeted screenshot cleanup', {
            sessionId: options.sessionId,
            scanned,
            deletedObjects,
            deletedMetadata,
            failedCount,
          });
          return { scanned, deletedObjects, deletedMetadata, failedCount, hasMore: false };
        }

        // 1. Sweep expired screenshot metadata records in bounded paginated batches
        let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
        for (let b = 0; b < maxBatches; b++) {
          let query = col
            .screenshots()
            .where('expiresAt', '<=', nowIso)
            .orderBy('expiresAt', 'asc')
            .limit(batchSize);
          if (lastDoc) {
            query = query.startAfter(lastDoc);
          }
          const snap = await query.get();
          if (snap.empty) {
            hasMore = false;
            break;
          }
          scanned += snap.docs.length;
          lastDoc = snap.docs[snap.docs.length - 1];
          hasMore = snap.docs.length === batchSize;

          for (const docSnap of snap.docs) {
            const meta = docSnap.data() as ScreenshotObjectMetadata & { cleanupAttempts?: number };
            try {
              await objectStore.deleteObject(meta.objectPath);
              deletedObjects++;
              await docSnap.ref.delete();
              await col.taskSchedules().doc(meta.sessionId).delete().catch(() => {});
              deletedMetadata++;
            } catch (err) {
              failedCount++;
              const nextAttempts = (typeof meta.cleanupAttempts === 'number' ? meta.cleanupAttempts : 0) + 1;
              const errCode = err instanceof GuardianServiceError ? err.code : 'GUARDIAN_STORAGE_DELETE_ERROR';
              await docSnap.ref
                .set(
                  {
                    cleanupAttempts: nextAttempts,
                    lastCleanupAttemptAt: nowIso,
                    lastCleanupErrorCode: errCode,
                  },
                  { merge: true }
                )
                .catch(() => {});
            }
          }
          if (!hasMore) break;
        }

        // 2. Sweep orphaned cleanup intents (from failed transactions or previous storage delete failures)
        let lastIntentDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
        for (let b = 0; b < maxBatches; b++) {
          let intentQuery = col
            .cleanupIntents()
            .where('retryAfter', '<=', nowIso)
            .orderBy('retryAfter', 'asc')
            .limit(batchSize);
          if (lastIntentDoc) {
            intentQuery = intentQuery.startAfter(lastIntentDoc);
          }
          const intentSnap = await intentQuery.get();
          if (intentSnap.empty) break;
          scanned += intentSnap.docs.length;
          lastIntentDoc = intentSnap.docs[intentSnap.docs.length - 1];
          if (intentSnap.docs.length === batchSize) hasMore = true;

          for (const intentDoc of intentSnap.docs) {
            const intent = intentDoc.data() as {
              sessionId: string;
              objectPath: string;
              attempts?: number;
            };
            try {
              // Safety check: if this exact objectPath is actively referenced by an unexpired screenshot doc, just remove the stale intent
              const activeShotSnap = await col.screenshots().doc(intent.sessionId).get();
              if (activeShotSnap.exists) {
                const activeMeta = activeShotSnap.data() as ScreenshotObjectMetadata;
                if (activeMeta.objectPath === intent.objectPath && Date.parse(activeMeta.expiresAt) > now.getTime()) {
                  await intentDoc.ref.delete();
                  continue;
                }
              }
              await objectStore.deleteObject(intent.objectPath);
              deletedObjects++;
              await intentDoc.ref.delete();
              deletedMetadata++;
            } catch (err) {
              failedCount++;
              const nextAttempts = (typeof intent.attempts === 'number' ? intent.attempts : 0) + 1;
              const errCode = err instanceof GuardianServiceError ? err.code : 'GUARDIAN_STORAGE_DELETE_ERROR';
              await intentDoc.ref
                .set(
                  {
                    status: 'cleanup_pending',
                    attempts: nextAttempts,
                    lastAttemptAt: nowIso,
                    lastErrorCode: errCode,
                  },
                  { merge: true }
                )
                .catch(() => {});
            }
          }
          if (intentSnap.docs.length < batchSize) break;
        }

        console.info('[GuardianCleanup] Completed expired screenshot sweep', {
          scanned,
          deletedObjects,
          deletedMetadata,
          failedCount,
          hasMore,
        });
        return { scanned, deletedObjects, deletedMetadata, failedCount, hasMore };
      } catch (err) {
        mapPersistenceError(err, 'cleanupExpiredScreenshots');
      }
    },

    processPendingTaskSchedules: processPendingTaskSchedulesImpl,
  };
}
