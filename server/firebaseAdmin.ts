import { getApps, initializeApp, cert, applicationDefault, deleteApp, type App, type AppOptions } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import type { Auth } from 'firebase-admin/auth';
import { createRequire } from 'module';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { resolveServerFirebaseProjectId } from './auth.js';

export type CredentialSource =
  | 'env_json'
  | 'env_key'
  | 'file'
  | 'adc'
  | 'project_id_only'
  | 'none';

export interface ServiceAccountMetadata {
  clientEmail: string | null;
  projectId: string | null;
  hasCredential: boolean;
  source: CredentialSource;
}

let initializedApp: App | null = null;
let activeServiceAccountCreds: {
  projectId: string;
  clientEmail: string;
  privateKey: string;
} | null = null;
let activeMetadata: ServiceAccountMetadata = {
  clientEmail: null,
  projectId: null,
  hasCredential: false,
  source: 'none',
};

/**
 * Normalizes PEM private key strings, converting escaped '\\n' to actual newlines.
 * Never logs or prints the key.
 */
function normalizePrivateKey(rawKey: unknown): string | null {
  if (typeof rawKey !== 'string') return null;
  let key = rawKey.trim();
  if (key.includes('\\n')) {
    key = key.replace(/\\n/g, '\n');
  }
  return key;
}

/**
 * Validates and normalizes raw parsed service account object.
 * Returns null if the structure is invalid or insecure.
 */
function parseAndValidateServiceAccount(
  rawObj: unknown,
  expectedProjectId: string
): { credentialObj: Record<string, any>; metadata: ServiceAccountMetadata } | null {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
    console.warn('[FirebaseAdmin] Malformed service account payload: expected a JSON object.');
    return null;
  }

  const obj = rawObj as Record<string, any>;
  const credProjectId = typeof obj.project_id === 'string' ? obj.project_id.trim() : null;
  const clientEmail = typeof obj.client_email === 'string' ? obj.client_email.trim() : null;
  const normalizedKey = normalizePrivateKey(obj.private_key);

  // 1. Project ID Mismatch Guard
  if (credProjectId && expectedProjectId && credProjectId !== expectedProjectId) {
    throw new Error(
      `[FIREBASE_CREDENTIAL_PROJECT_MISMATCH] Service Account credential project_id ('${credProjectId}') does not match expected server project ('${expectedProjectId}'). Cross-project credential usage is strictly forbidden.`
    );
  }

  // 2. Client Email Validation
  if (!clientEmail || !clientEmail.includes('@') || !clientEmail.includes('gserviceaccount.com')) {
    console.warn('[FirebaseAdmin] Service account credential is missing a valid client_email address.');
    return null;
  }

  // 3. Private Key Validation
  if (!normalizedKey || !normalizedKey.includes('BEGIN PRIVATE KEY')) {
    console.warn('[FirebaseAdmin] Service account credential is missing a valid PEM private_key.');
    return null;
  }

  const normalizedObj = {
    ...obj,
    project_id: credProjectId || expectedProjectId,
    client_email: clientEmail,
    private_key: normalizedKey,
  };

  return {
    credentialObj: normalizedObj,
    metadata: {
      clientEmail,
      projectId: credProjectId || expectedProjectId,
      hasCredential: true,
      source: 'none', // Set by caller
    },
  };
}

/**
 * Initializes and returns the singleton Firebase Admin app.
 * Follows strict environment routing, credential validation, and preview staging safety.
 */
export function getFirebaseAdminApp(): App {
  if (initializedApp) {
    return initializedApp;
  }

  const existingApps = getApps();
  if (existingApps.length > 0 && existingApps[0]) {
    initializedApp = existingApps[0];
    return initializedApp;
  }

  const projectId = resolveServerFirebaseProjectId();

  let credential: any = null;
  let source: CredentialSource = 'none';
  let clientEmail: string | null = null;
  let resolvedCreds: { projectId: string; clientEmail: string; privateKey: string } | null = null;

  // 1. Check for FIREBASE_SERVICE_ACCOUNT_JSON (preferred) or FIREBASE_SERVICE_ACCOUNT_KEY
  const rawEnvJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  const rawEnvKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
  const candidateEnv = rawEnvJson || rawEnvKey;
  const envSource = rawEnvJson ? 'env_json' : 'env_key';

  if (candidateEnv) {
    try {
      if (candidateEnv.startsWith('{')) {
        // Direct JSON string
        const parsed = JSON.parse(candidateEnv);
        const result = parseAndValidateServiceAccount(parsed, projectId);
        if (result) {
          credential = cert(result.credentialObj);
          source = envSource;
          clientEmail = result.metadata.clientEmail;
          resolvedCreds = {
            projectId: result.credentialObj.project_id,
            clientEmail: result.credentialObj.client_email,
            privateKey: result.credentialObj.private_key,
          };
        }
      } else {
        // File path reference
        const resolvedPath = path.resolve(process.cwd(), candidateEnv);
        if (fs.existsSync(resolvedPath)) {
          const fileContent = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
          const result = parseAndValidateServiceAccount(fileContent, projectId);
          if (result) {
            credential = cert(result.credentialObj);
            source = 'file';
            clientEmail = result.metadata.clientEmail;
            resolvedCreds = {
              projectId: result.credentialObj.project_id,
              clientEmail: result.credentialObj.client_email,
              privateKey: result.credentialObj.private_key,
            };
          }
        } else {
          console.warn('[FirebaseAdmin] Service account file path specified in environment does not exist.');
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('[FIREBASE_CREDENTIAL_PROJECT_MISMATCH]')) {
        throw err;
      }
      // Never log raw key or candidate string to prevent credential leakage
      console.warn('[FirebaseAdmin] Failed to parse service account credential from environment. Verify valid JSON.');
    }
  }

  // 2. Fall back to Application Default Credentials (ADC) ONLY where supported (GCP / Cloud Run / App Engine / explicit GOOGLE_APPLICATION_CREDENTIALS)
  const isGcpRuntime = Boolean(
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.K_SERVICE ||
    process.env.GAE_SERVICE ||
    process.env.FUNCTION_NAME
  );

  if (!credential && isGcpRuntime) {
    try {
      credential = applicationDefault();
      source = 'adc';
    } catch {
      // In local dev/emulator or environments without GCP metadata, fall back to project_id_only
      source = 'project_id_only';
    }
  } else if (!credential) {
    source = 'project_id_only';
  }

  activeServiceAccountCreds = resolvedCreds;
  activeMetadata = {
    clientEmail,
    projectId,
    hasCredential: Boolean(credential),
    source,
  };

  const appOptions: AppOptions = {
    projectId,
    ...(credential ? { credential } : {}),
  };

  initializedApp = initializeApp(appOptions);
  return initializedApp;
}

/**
 * Returns Firebase Admin Firestore instance.
 */
export function getAdminFirestore(): Firestore {
  const app = getFirebaseAdminApp();
  const db = getFirestore(app);
  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch {
    // Settings can only be set once per Firestore instance
  }
  return db;
}

/**
 * Returns Firebase Admin Messaging instance for push notifications.
 */
export function getAdminMessaging(): Messaging {
  const app = getFirebaseAdminApp();
  return getMessaging(app);
}

/**
 * Returns Firebase Admin Auth instance (lazy-loaded to avoid pulling jwks-rsa/jose on cold start).
 */
export function getAdminAuth(): Auth {
  const app = getFirebaseAdminApp();
  const req = createRequire(import.meta.url);
  const { getAuth } = req('firebase-admin/auth') as typeof import('firebase-admin/auth');
  return getAuth(app);
}

function signRs256Jwt(
  payload: Record<string, unknown>,
  privateKey: string
): string {
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT' })
  ).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const unsigned = `${headerB64}.${payloadB64}`;
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(unsigned)
    .end()
    .sign(privateKey)
    .toString('base64url');
  return `${unsigned}.${signature}`;
}

function requireActiveServiceAccountCreds() {
  getFirebaseAdminApp();
  if (!activeServiceAccountCreds) {
    throw new Error(
      'Service account credentials are required for Firebase Auth fallback operations.'
    );
  }
  return activeServiceAccountCreds;
}

/**
 * Signs a Firebase Custom Token using the active service account's RSA private key
 * without loading firebase-admin/auth (avoids jwks-rsa -> jose ERR_REQUIRE_ESM).
 */
export async function createCustomTokenWithServiceAccount(
  uid: string
): Promise<string> {
  const creds = requireActiveServiceAccountCreds();
  const nowSec = Math.floor(Date.now() / 1000);
  return signRs256Jwt(
    {
      iss: creds.clientEmail,
      sub: creds.clientEmail,
      aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat: nowSec,
      exp: nowSec + 3600,
      uid,
    },
    creds.privateKey
  );
}

/**
 * Obtains a short-lived OAuth2 access token for the Identity Toolkit scope
 * using the active service account RSA private key (avoids jwks-rsa -> jose ERR_REQUIRE_ESM).
 */
async function getIdentityToolkitAccessToken(): Promise<{
  accessToken: string;
  projectId: string;
}> {
  const creds = requireActiveServiceAccountCreds();
  const nowSec = Math.floor(Date.now() / 1000);
  const assertion = signRs256Jwt(
    {
      iss: creds.clientEmail,
      scope: 'https://www.googleapis.com/auth/identitytoolkit',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    },
    creds.privateKey
  );

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`OAuth token exchange failed (${tokenRes.status})`);
  }
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error('OAuth token response missing access_token');
  }
  return { accessToken: tokenData.access_token, projectId: creds.projectId };
}

/**
 * Permanently deletes a Firebase Auth user via Identity Toolkit REST API
 * (avoids jwks-rsa -> jose ERR_REQUIRE_ESM). Idempotent if user is already deleted.
 */
export async function deleteFirebaseUserWithServiceAccount(
  uid: string
): Promise<{ deleted: boolean; alreadyMissing: boolean }> {
  const { accessToken, projectId } = await getIdentityToolkitAccessToken();
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/accounts:delete`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ localId: uid }),
    }
  );
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    if (bodyText.includes('USER_NOT_FOUND')) {
      return { deleted: true, alreadyMissing: true };
    }
    throw new Error(`Identity Toolkit delete failed (${res.status})`);
  }
  return { deleted: true, alreadyMissing: false };
}

/**
 * Revokes all Firebase refresh tokens for a user by advancing validSince to now
 * via Identity Toolkit REST API (avoids jwks-rsa -> jose ERR_REQUIRE_ESM).
 */
export async function revokeRefreshTokensWithServiceAccount(
  uid: string
): Promise<{ revokedAtSec: number }> {
  const { accessToken, projectId } = await getIdentityToolkitAccessToken();
  const revokedAtSec = Math.floor(Date.now() / 1000);
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/accounts:update`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        localId: uid,
        validSince: String(revokedAtSec),
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`Identity Toolkit token revocation failed (${res.status})`);
  }
  return { revokedAtSec };
}

/**
 * Looks up a Firebase Auth user via Identity Toolkit REST API using an OAuth2
 * service-account access token (avoids jwks-rsa -> jose ERR_REQUIRE_ESM).
 */
export async function lookupFirebaseUserWithServiceAccount(uid: string): Promise<{
  uid: string;
  disabled: boolean;
  email?: string;
  emailVerified?: boolean;
  displayName?: string;
  photoURL?: string;
  providerData?: Array<{ providerId: string }>;
} | null> {
  const { accessToken, projectId } = await getIdentityToolkitAccessToken();

  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/accounts:lookup`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ localId: [uid] }),
    }
  );
  if (!lookupRes.ok) {
    throw new Error(`Identity Toolkit lookup failed (${lookupRes.status})`);
  }

  const lookupData = (await lookupRes.json()) as {
    users?: Array<{
      localId?: string;
      disabled?: boolean;
      email?: string;
      emailVerified?: boolean;
      displayName?: string;
      photoUrl?: string;
      providerUserInfo?: Array<{ providerId?: string }>;
    }>;
  };
  const user = lookupData.users?.[0];
  if (!user) return null;

  return {
    uid: user.localId || uid,
    disabled: Boolean(user.disabled),
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    displayName: user.displayName,
    photoURL: user.photoUrl,
    providerData: Array.isArray(user.providerUserInfo)
      ? user.providerUserInfo.map((p) => ({ providerId: String(p.providerId || '') }))
      : [],
  };
}

/**
 * Returns safe metadata regarding current Firebase Admin credentials without exposing private keys.
 */
export function getServiceAccountInfo(): ServiceAccountMetadata {
  getFirebaseAdminApp();
  return { ...activeMetadata };
}

/**
 * Returns whether valid service account credentials (env, file, or ADC) are loaded.
 */
export function hasServiceAccountCredentials(): boolean {
  getFirebaseAdminApp();
  return activeMetadata.hasCredential && activeMetadata.source !== 'project_id_only';
}

/**
 * Resets Firebase Admin singleton and deletes app instances for clean testing.
 */
export function resetFirebaseAdminForTests(): void {
  if (initializedApp) {
    try {
      deleteApp(initializedApp);
    } catch {
      // Ignore
    }
    initializedApp = null;
  }
  const apps = getApps();
  for (const app of apps) {
    try {
      deleteApp(app);
    } catch {
      // Ignore
    }
  }
  activeServiceAccountCreds = null;
  activeMetadata = {
    clientEmail: null,
    projectId: null,
    hasCredential: false,
    source: 'none',
  };
}
