import {
  getAdminFirestore,
  hasServiceAccountCredentials,
  resolveServerFirebaseStorageBucket,
} from './firebaseAdmin.js';
import {
  createFirebaseStorageObjectStore,
  createFirestoreGuardianRepository,
  type GuardianRepository,
  type ScreenshotObjectStore,
} from './guardianFirestoreRepo.js';
import {
  approveDevicePairing,
  cancelPairingSession,
  clearFamilyLiveSessionHistory,
  clearLiveScreenshot,
  createDevicePairingSession,
  createFamilyInvitation,
  createGuardianFamily,
  createLiveSession,
  defaultGuardianStore,
  deleteDeviceUsageHistory,
  endLiveSession,
  getFamilyUsageInsights,
  getGuardianWorkspaceSnapshot,
  getLiveScreenshot,
  getLiveSessionDetails,
  GuardianServiceError,
  heartbeatLiveSession,
  leaveGuardianFamily,
  listLiveSessions,
  postLiveSessionSignal,
  recordDeviceHeartbeat,
  registerDeviceCapabilities,
  removeFamilyMember,
  respondToFamilyInvitation,
  respondToLiveSession,
  revokeGuardianDevice,
  submitLiveScreenshot,
  syncDeviceUsageSummaries,
  transferFamilyOwnership,
  type GuardianMemoryStore,
} from './guardianService.js';

export function isGuardianProductionMode(): boolean {
  if (process.env.FIRESTORE_EMULATOR_HOST) return false;
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.VERCEL_ENV === 'preview'
  );
}

export function assertGuardianDurableBackendReady(): void {
  if (!isGuardianProductionMode()) return;
  if (!hasServiceAccountCredentials()) {
    throw new GuardianServiceError(
      'Guardian requires valid Firebase Admin service account credentials in production.',
      503,
      'GUARDIAN_FIREBASE_NOT_CONFIGURED'
    );
  }
}

export function createMemoryGuardianRepository(store: GuardianMemoryStore = defaultGuardianStore): GuardianRepository {
  return {
    getWorkspaceSnapshot: async (actor, now) => getGuardianWorkspaceSnapshot(store, actor, now),
    createFamily: async (actor, input) => createGuardianFamily(store, actor, input),
    createInvitation: async (actor, input) => createFamilyInvitation(store, actor, input),
    respondToInvitation: async (actor, input) => respondToFamilyInvitation(store, actor, input),
    removeMember: async (actor, input) => removeFamilyMember(store, actor, input),
    leaveFamily: async (actor, input) => leaveGuardianFamily(store, actor, input.familyId, input.now),
    transferOwnership: async (actor, input) => transferFamilyOwnership(store, actor, input),
    createPairingSession: async (actor, input) => createDevicePairingSession(store, actor, input),
    approvePairing: async (actor, input) => approveDevicePairing(store, actor, input),
    cancelPairing: async (actor, sessionId, now) => cancelPairingSession(store, actor, sessionId, now),
    recordHeartbeat: async (actor, input) => recordDeviceHeartbeat(store, actor, input),
    registerCapabilities: async (actor, input) => registerDeviceCapabilities(store, actor, input),
    syncUsageSummaries: async (actor, input) => syncDeviceUsageSummaries(store, actor, input),
    getUsageInsights: async (actor, input) => getFamilyUsageInsights(store, actor, input),
    deleteUsageHistory: async (actor, deviceId, now) => deleteDeviceUsageHistory(store, actor, deviceId, now),
    revokeDevice: async (actor, deviceId, now) => revokeGuardianDevice(store, actor, deviceId, now),
    createLiveSession: async (actor, input) => createLiveSession(store, actor, input),
    listLiveSessions: async (actor, input) => listLiveSessions(store, actor, input),
    getLiveSessionDetails: async (actor, input) => getLiveSessionDetails(store, actor, input),
    respondToLiveSession: async (actor, input) => respondToLiveSession(store, actor, input),
    postLiveSessionSignal: async (actor, input) => postLiveSessionSignal(store, actor, input),
    heartbeatLiveSession: async (actor, input) => heartbeatLiveSession(store, actor, input),
    endLiveSession: async (actor, input) => endLiveSession(store, actor, input),
    clearLiveSessionHistory: async (actor, familyId, now) => clearFamilyLiveSessionHistory(store, actor, familyId, now),
    submitScreenshot: async (actor, input) => submitLiveScreenshot(store, actor, input),
    getScreenshot: async (actor, sessionId, now) => ({ screenshot: getLiveScreenshot(store, actor, sessionId, now).screenshot }),
    clearScreenshot: async (actor, sessionId, now) => clearLiveScreenshot(store, actor, sessionId, now),
  };
}

function createUnconfiguredStorageObjectStore(): ScreenshotObjectStore {
  const err = () =>
    new GuardianServiceError(
      'Guardian screenshot storage bucket is not configured. Set FIREBASE_STORAGE_BUCKET or GUARDIAN_SCREENSHOT_BUCKET.',
      503,
      'GUARDIAN_STORAGE_NOT_CONFIGURED'
    );
  return {
    putObject: async () => { throw err(); },
    getObject: async () => { throw err(); },
    deleteObject: async () => {},
  };
}

export function resolveGuardianRepository(): GuardianRepository {
  assertGuardianDurableBackendReady();

  const useFirestore =
    isGuardianProductionMode() ||
    Boolean(process.env.FIRESTORE_EMULATOR_HOST) ||
    hasServiceAccountCredentials();

  if (useFirestore) {
    const db = getAdminFirestore();
    const bucket = resolveServerFirebaseStorageBucket();
    const objectStore = bucket ? createFirebaseStorageObjectStore(bucket) : createUnconfiguredStorageObjectStore();
    return createFirestoreGuardianRepository(db, objectStore);
  }

  if (process.env.GUARDIAN_ALLOW_MEMORY_STORE === 'false') {
    throw new GuardianServiceError(
      'Guardian memory fallback is disabled and Firebase credentials are not configured.',
      503,
      'GUARDIAN_FIREBASE_NOT_CONFIGURED'
    );
  }

  return createMemoryGuardianRepository(defaultGuardianStore);
}
