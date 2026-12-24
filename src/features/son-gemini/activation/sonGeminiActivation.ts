/**
 * Son Gemini AI — Firebase Activation Code Manager
 *
 * CRITICAL SECURITY RULES:
 * 1. Default status is ALWAYS DEACTIVATED.
 * 2. Missing, malformed, or mismatched UID state ALWAYS resolves to DEACTIVATED.
 * 3. NO activation code is hardcoded anywhere in this codebase.
 * 4. The activation code is NEVER stored in client state, localStorage, or user config.
 * 5. Activation submits a transient challenge proof to Firestore validated by
 *    the proposed Firestore Security Rules (firestore.rules.son-gemini-proposed).
 */

import {
  DEFAULT_ACTIVATION_STATE,
  type SonGeminiActivationState,
} from '../types/sonGemini.ts';

const ACTIVATION_CACHE_PREFIX = 'ff_son_gemini_activation_v1_';

function getCacheKey(uid: string): string {
  return `${ACTIVATION_CACHE_PREFIX}${uid}`;
}

export function isValidActivationCodeFormat(code: string): boolean {
  return /^[0-9]{6}$/.test(code.trim());
}

export function createDeactivatedState(
  uid: string | null = null,
  overrides: Partial<SonGeminiActivationState> = {}
): SonGeminiActivationState {
  return {
    ...DEFAULT_ACTIVATION_STATE,
    uid,
    status: 'DEACTIVATED',
    activated: false,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

/**
 * Loads the cached activation status for a specific authenticated UID.
 * Never returns activated=true if UID is missing, mismatched, or record is invalid.
 */
export function loadActivationState(uid: string | null | undefined): SonGeminiActivationState {
  if (!uid || !uid.trim()) {
    return createDeactivatedState(null);
  }
  try {
    const raw = localStorage.getItem(getCacheKey(uid));
    if (!raw) return createDeactivatedState(uid);
    const parsed = JSON.parse(raw) as Partial<SonGeminiActivationState>;
    if (!parsed || typeof parsed !== 'object') {
      return createDeactivatedState(uid);
    }
    // Strict UID ownership check
    if (parsed.uid !== uid) {
      return createDeactivatedState(uid);
    }
    // Only explicit boolean true with valid timestamp counts as activated
    const isActivated =
      parsed.activated === true &&
      parsed.status === 'ACTIVATED' &&
      typeof parsed.activatedAt === 'string' &&
      parsed.activatedAt.length > 0;
    if (!isActivated) {
      return createDeactivatedState(uid, {
        deactivatedAt: typeof parsed.deactivatedAt === 'string' ? parsed.deactivatedAt : null,
        lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
      });
    }
    return {
      status: 'ACTIVATED',
      activated: true,
      uid,
      activatedAt: parsed.activatedAt!,
      deactivatedAt: typeof parsed.deactivatedAt === 'string' ? parsed.deactivatedAt : null,
      activationVersion:
        typeof parsed.activationVersion === 'number' ? parsed.activationVersion : 1,
      lastError: null,
      syncError: typeof parsed.syncError === 'string' ? parsed.syncError : null,
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : parsed.activatedAt!,
    };
  } catch {
    return createDeactivatedState(uid);
  }
}

export function saveActivationState(
  uid: string,
  state: SonGeminiActivationState
): void {
  if (!uid || !uid.trim() || state.uid !== uid) return;
  try {
    // Defense-in-depth: never persist any secret/code property
    const safeState: SonGeminiActivationState = {
      status: state.activated ? 'ACTIVATED' : state.status === 'ERROR' ? 'ERROR' : 'DEACTIVATED',
      activated: Boolean(state.activated),
      uid,
      activatedAt: state.activatedAt,
      deactivatedAt: state.deactivatedAt,
      activationVersion: state.activationVersion,
      lastError: state.lastError,
      syncError: state.syncError,
      updatedAt: state.updatedAt || new Date().toISOString(),
    };
    localStorage.setItem(getCacheKey(uid), JSON.stringify(safeState));
  } catch {
    // Ignore storage quota issues; default remains safe
  }
}

export interface ActivationVerificationAdapter {
  submitChallenge: (params: {
    uid: string;
    submittedCode: string;
    proofId: string;
  }) => Promise<{ verified: boolean; version?: number; error?: string }>;
  writeDeactivated?: (params: { uid: string; deactivatedAt: string }) => Promise<void>;
}

/**
 * Generates a random proof identifier using Web Crypto (never embeds the code).
 */
export function generateProofId(): string {
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `pf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Default Firebase Firestore adapter that follows firestore.rules.son-gemini-proposed.
 * Dynamically imports firebase/firestore only when the user clicks Activate so
 * deactivated users perform zero Firestore requests and zero module overhead.
 */
export function createFirestoreActivationAdapter(): ActivationVerificationAdapter {
  return {
    async submitChallenge({ uid, submittedCode, proofId }) {
      try {
        const [{ doc, setDoc, deleteDoc }, { db, auth }] = await Promise.all([
          import('firebase/firestore'),
          import('../../../lib/firebase.ts'),
        ]);
        if (!db || !auth?.currentUser || auth.currentUser.uid !== uid) {
          return {
            verified: false,
            error: 'Authentication required. Please sign in with Firebase before activating.',
          };
        }
        const now = new Date().toISOString();
        const proofRef = doc(db, 'users', uid, 'sonGeminiActivationProofs', proofId);
        // Step 1: Write transient proof (Firestore Rules validate submittedCode against private systemConfig doc)
        await setDoc(proofRef, {
          submittedCode,
          uid,
          createdAt: now,
          schemaVersion: 1,
        });
        // Step 2: Persist verified activation state (NEVER stores the code)
        const stateRef = doc(db, 'users', uid, 'sonGeminiConfig', 'state');
        await setDoc(stateRef, {
          activated: true,
          activatedAt: now,
          deactivatedAt: null,
          activationVersion: 1,
          uid,
          updatedAt: now,
          proofId,
        });
        // Step 3: Clean up transient proof
        await deleteDoc(proofRef).catch(() => {});
        return { verified: true, version: 1 };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Firebase verification failed.';
        const isPermissionDenied = /permission|insufficient|denied/i.test(message);
        return {
          verified: false,
          error: isPermissionDenied
            ? 'Activation denied by Firebase Security Rules. Verify the code and ensure the owner has approved firestore.rules.son-gemini-proposed and configured systemConfig/sonGeminiActivation.'
            : message,
        };
      }
    },
    async writeDeactivated({ uid, deactivatedAt }) {
      const [{ doc, setDoc }, { db, auth }] = await Promise.all([
        import('firebase/firestore'),
        import('../../../lib/firebase.ts'),
      ]);
      if (!db || !auth?.currentUser || auth.currentUser.uid !== uid) {
        throw new Error('Authentication required to sync deactivation.');
      }
      const stateRef = doc(db, 'users', uid, 'sonGeminiConfig', 'state');
      await setDoc(
        stateRef,
        {
          activated: false,
          deactivatedAt,
          uid,
          updatedAt: deactivatedAt,
          proofId: null,
        },
        { merge: true }
      );
    },
  };
}

/**
 * Verifies an activation code through the Firebase adapter.
 * Discards the submitted code immediately after the call completes.
 */
export async function attemptActivation(params: {
  uid: string | null | undefined;
  code: string;
  adapter?: ActivationVerificationAdapter;
}): Promise<SonGeminiActivationState> {
  if (!params.uid || !params.uid.trim()) {
    return createDeactivatedState(null, {
      status: 'ERROR',
      lastError: 'You must be signed in to activate Son Gemini AI.',
    });
  }
  const cleanCode = params.code.trim();
  if (!isValidActivationCodeFormat(cleanCode)) {
    return createDeactivatedState(params.uid, {
      status: 'ERROR',
      lastError: 'Activation code must be exactly 6 numeric digits.',
    });
  }

  const adapter = params.adapter ?? createFirestoreActivationAdapter();
  const proofId = generateProofId();
  const result = await adapter.submitChallenge({
    uid: params.uid,
    submittedCode: cleanCode,
    proofId,
  });

  if (!result.verified) {
    const failedState = createDeactivatedState(params.uid, {
      status: 'ERROR',
      lastError: result.error || 'Activation code was rejected by Firebase.',
    });
    saveActivationState(params.uid, failedState);
    return failedState;
  }

  const now = new Date().toISOString();
  const activeState: SonGeminiActivationState = {
    status: 'ACTIVATED',
    activated: true,
    uid: params.uid,
    activatedAt: now,
    deactivatedAt: null,
    activationVersion: result.version ?? 1,
    lastError: null,
    syncError: null,
    updatedAt: now,
  };
  saveActivationState(params.uid, activeState);
  return activeState;
}

/**
 * Immediately deactivates locally. If Firebase sync fails, keeps local state OFF
 * and surfaces syncError honestly.
 */
export async function deactivateSonGemini(params: {
  uid: string | null | undefined;
  adapter?: ActivationVerificationAdapter;
}): Promise<SonGeminiActivationState> {
  const now = new Date().toISOString();
  const localOff = createDeactivatedState(params.uid ?? null, {
    deactivatedAt: now,
    updatedAt: now,
  });

  if (params.uid && params.uid.trim()) {
    saveActivationState(params.uid, localOff);
    const adapter = params.adapter ?? createFirestoreActivationAdapter();
    if (adapter.writeDeactivated) {
      try {
        await adapter.writeDeactivated({ uid: params.uid, deactivatedAt: now });
      } catch (err) {
        const syncedOff: SonGeminiActivationState = {
          ...localOff,
          syncError:
            err instanceof Error
              ? `Deactivated locally, but Firebase sync failed: ${err.message}`
              : 'Deactivated locally, but Firebase sync failed.',
        };
        saveActivationState(params.uid, syncedOff);
        return syncedOff;
      }
    }
  }
  return localOff;
}

/**
 * Runtime guard: returns true ONLY when UID is present and state explicitly confirms activation.
 */
export function isAgentActivatedForUid(
  state: SonGeminiActivationState | null | undefined,
  uid: string | null | undefined
): boolean {
  if (!state || !uid || !uid.trim()) return false;
  return state.activated === true && state.status === 'ACTIVATED' && state.uid === uid;
}
