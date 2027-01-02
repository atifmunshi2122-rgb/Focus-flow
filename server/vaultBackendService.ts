import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { dbService } from './db.ts';
import type {
  JointVault,
  VaultInvitation,
  VaultMember,
  VaultActivity,
  VaultSummary,
  VaultContribution,
  VaultExpense,
  VaultSettlement,
  VaultWithdrawalRequest,
} from '../src/types/index.ts';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';
import { buildVaultSummary, computeVaultSettlement } from '../src/lib/vaultIntelligence.ts';
import { smartNotificationService } from './services/smartNotificationService.js';

export class VaultServiceError extends Error {
  public status: number;
  public code: string;
  constructor(message: string, status = 400, code = 'VAULT_ERROR') {
    super(message);
    this.name = 'VaultServiceError';
    this.status = status;
    this.code = code;
  }
}

export interface ServiceAccountConfig {
  client_email: string;
  private_key: string;
  project_id: string;
}

let cachedServiceAccount: ServiceAccountConfig | null = null;
let cachedAccessToken: { token: string; expiresAt: number } | null = null;
let testingOverrideServiceAccount: ServiceAccountConfig | null | undefined = undefined;

export function __setServiceAccountForTesting(sa: ServiceAccountConfig | null | undefined): void {
  testingOverrideServiceAccount = sa;
  cachedAccessToken = null;
  cachedServiceAccount = null;
}

export function parseServiceAccountString(raw?: string): ServiceAccountConfig | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: any = null;

  // 1. Try parsing directly as raw JSON (handles pretty or minified JSON)
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // 2. If raw JSON parsing fails, attempt Base64 decoding
    try {
      // Strip any whitespace, line breaks, or column wrapping (e.g. from standard base64 CLI output)
      const cleanB64 = trimmed.replace(/\s+/g, '');
      const decoded = Buffer.from(cleanB64, 'base64').toString('utf-8');
      parsed = JSON.parse(decoded);
    } catch {
      // Both raw JSON and Base64 parsing failed
      console.warn('[vaultBackendService] Failed to parse service account JSON from environment');
      return null;
    }
  }

  // 3. Validate parsed structure
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const client_email = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  let private_key = typeof parsed.private_key === 'string' ? parsed.private_key : '';
  const project_id =
    typeof parsed.project_id === 'string' && parsed.project_id.trim()
      ? parsed.project_id.trim()
      : resolveFirebaseProjectIdFallback();

  if (!client_email || !private_key) {
    console.warn('[vaultBackendService] Service account JSON missing required fields (client_email or private_key)');
    return null;
  }

  // 4. Normalize escaped newlines in private key
  if (private_key.includes('\\n')) {
    private_key = private_key.replace(/\\n/g, '\n');
  }

  return {
    client_email,
    private_key,
    project_id,
  };
}

export function resolveServiceAccount(): ServiceAccountConfig | null {
  if (testingOverrideServiceAccount !== undefined) {
    return testingOverrideServiceAccount;
  }
  if (cachedServiceAccount) return cachedServiceAccount;

  // 1. Check supported environment variables (without logging their values)
  const candidates = [
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    process.env.FIREBASE_SERVICE_ACCOUNT,
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY,
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON,
    process.env.FIREBASE_ADMIN_CREDENTIALS,
    process.env.FIREBASE_SERVICE_ACCOUNT_BASE64,
  ];

  for (const envVal of candidates) {
    const parsed = parseServiceAccountString(envVal);
    if (parsed) {
      cachedServiceAccount = parsed;
      return cachedServiceAccount;
    }
  }

  // 2. Check GOOGLE_APPLICATION_CREDENTIALS file path
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credPath && fs.existsSync(credPath)) {
    try {
      const raw = fs.readFileSync(credPath, 'utf-8');
      const parsed = parseServiceAccountString(raw);
      if (parsed) {
        cachedServiceAccount = parsed;
        return cachedServiceAccount;
      }
    } catch {
      console.warn('[vaultBackendService] Failed to read credentials file from GOOGLE_APPLICATION_CREDENTIALS');
    }
  }

  return null;
}

export const PRODUCTION_PROJECT_ID = 'focus-flow-by-atif';
export const PRODUCTION_DATABASE_ID = '(default)';

function resolveFirebaseProjectIdFallback(): string {
  const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
  const vercelEnv = (process.env.VERCEL_ENV || '').trim().toLowerCase();
  const appEnv = (process.env.APP_ENV || process.env.VITE_APP_ENV || '').trim().toLowerCase();
  const nodeEnv = (process.env.NODE_ENV || '').trim().toLowerCase();

  const backendProjId = process.env.FIREBASE_PROJECT_ID;
  const frontendProjId = process.env.VITE_FIREBASE_PROJECT_ID;

  if (backendProjId && frontendProjId && backendProjId !== frontendProjId) {
    throw new Error(
      `[CONFIG_DISAGREEMENT] Backend FIREBASE_PROJECT_ID (${backendProjId}) does not match frontend VITE_FIREBASE_PROJECT_ID (${frontendProjId})`
    );
  }

  const explicitProjId = backendProjId || frontendProjId;

  // Rule 4: Conflicting Configuration Check
  if (vercelEnv && appEnv) {
    if (vercelEnv === 'preview' && appEnv === 'production') {
      throw new Error(
        "[CONFIG_CONFLICT] Vercel environment ('preview') conflicts with APP_ENV ('production'). Preview deployment cannot be overridden to production."
      );
    }
    if (vercelEnv === 'production' && appEnv === 'preview') {
      throw new Error(
        "[CONFIG_CONFLICT] Vercel environment ('production') conflicts with APP_ENV ('preview'). Conflicting environment flags are strictly forbidden."
      );
    }
  }

  // Rule 3: Vercel Authoritative Environment Routing
  if (isVercel) {
    if (
      !vercelEnv ||
      (vercelEnv !== 'production' && vercelEnv !== 'preview' && vercelEnv !== 'development')
    ) {
      throw new Error(
        `[VERCEL_ENVIRONMENT_UNRECOGNIZED] Running on Vercel deployment but VERCEL_ENV is missing or unrecognized ('${vercelEnv}'). Cannot safely determine deployment tier.`
      );
    }

    if (vercelEnv === 'preview') {
      if (!explicitProjId) {
        throw new Error(
          '[PREVIEW_STAGING_CONFIG_MISSING] Vercel Preview requires explicit Staging FIREBASE_PROJECT_ID or VITE_FIREBASE_PROJECT_ID. Automatic fallback to Production Firebase is blocked.'
        );
      }
      if (
        explicitProjId === PRODUCTION_PROJECT_ID ||
        explicitProjId === 'focus-flow-by-atif' ||
        explicitProjId === 'seismic-codex-m01dl' ||
        explicitProjId === 'gen-lang-client-0390447756'
      ) {
        throw new Error(
          `[STAGING_DATA_SAFETY_VIOLATION] Preview deployment cannot use Production Firebase Project (${explicitProjId}). Preview must use a dedicated Staging Firebase Project.`
        );
      }
      return explicitProjId;
    }

    if (vercelEnv === 'production') {
      if (explicitProjId) return explicitProjId;
      return PRODUCTION_PROJECT_ID;
    }

    if (vercelEnv === 'development' && explicitProjId) {
      return explicitProjId;
    }
  }

  if (appEnv === 'preview') {
    if (!explicitProjId) {
      throw new Error(
        '[PREVIEW_STAGING_CONFIG_MISSING] Preview requires explicit Staging FIREBASE_PROJECT_ID or VITE_FIREBASE_PROJECT_ID. Automatic fallback to Production Firebase is blocked.'
      );
    }
    if (
      explicitProjId === PRODUCTION_PROJECT_ID ||
      explicitProjId === 'focus-flow-by-atif' ||
      explicitProjId === 'seismic-codex-m01dl' ||
      explicitProjId === 'gen-lang-client-0390447756'
    ) {
      throw new Error(
        `[STAGING_DATA_SAFETY_VIOLATION] Preview deployment cannot use Production Firebase Project (${explicitProjId}). Preview must use a dedicated Staging Firebase Project.`
      );
    }
    return explicitProjId;
  }

  if (explicitProjId) return explicitProjId;
  if (nodeEnv === 'test') return 'test-rules-project';

  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { projectId?: string };
      if (parsed.projectId) return parsed.projectId;
    }
  } catch {
    // fallback below
  }
  return PRODUCTION_PROJECT_ID;
}

export function resolveFirestoreDatabaseId(): string {
  const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
  const vercelEnv = (process.env.VERCEL_ENV || '').trim().toLowerCase();
  const appEnv = (process.env.APP_ENV || process.env.VITE_APP_ENV || '').trim().toLowerCase();
  const explicitDb = process.env.VITE_FIREBASE_DATABASE_ID || process.env.FIREBASE_DATABASE_ID;

  if (isVercel) {
    if (
      !vercelEnv ||
      (vercelEnv !== 'production' && vercelEnv !== 'preview' && vercelEnv !== 'development')
    ) {
      throw new Error(
        `[VERCEL_ENVIRONMENT_UNRECOGNIZED] Running on Vercel deployment but VERCEL_ENV is missing or unrecognized ('${vercelEnv}'). Cannot safely determine deployment tier.`
      );
    }

    if (vercelEnv === 'preview') {
      if (!explicitDb) {
        throw new Error(
          '[PREVIEW_STAGING_CONFIG_MISSING] Vercel Preview requires explicit Staging VITE_FIREBASE_DATABASE_ID. Automatic fallback to Production Firestore Database is blocked.'
        );
      }
      // Validate complete (projectId, databaseId) identity: '(default)' is valid inside a dedicated staging project.
      const resolvedProj = resolveProjectId();
      if (
        explicitDb === PRODUCTION_DATABASE_ID &&
        (resolvedProj === PRODUCTION_PROJECT_ID ||
          resolvedProj === 'focus-flow-by-atif' ||
          resolvedProj === 'seismic-codex-m01dl' ||
          resolvedProj === 'gen-lang-client-0390447756')
      ) {
        throw new Error(
          `[STAGING_DATA_SAFETY_VIOLATION] Preview deployment cannot use Production Firestore Database (${PRODUCTION_DATABASE_ID}) on Production project (${resolvedProj}).`
        );
      }
      return explicitDb;
    }

    if (vercelEnv === 'production') {
      if (explicitDb) return explicitDb;
      return PRODUCTION_DATABASE_ID;
    }

    if (vercelEnv === 'development' && explicitDb) {
      return explicitDb;
    }
  }

  if (appEnv === 'preview') {
    if (!explicitDb) {
      throw new Error(
        '[PREVIEW_STAGING_CONFIG_MISSING] Preview requires explicit Staging VITE_FIREBASE_DATABASE_ID. Automatic fallback to Production Firestore Database is blocked.'
      );
    }
    const resolvedProj = resolveProjectId();
    if (
      explicitDb === PRODUCTION_DATABASE_ID &&
      (resolvedProj === PRODUCTION_PROJECT_ID ||
        resolvedProj === 'focus-flow-by-atif' ||
        resolvedProj === 'seismic-codex-m01dl' ||
        resolvedProj === 'gen-lang-client-0390447756')
    ) {
      throw new Error(
        `[STAGING_DATA_SAFETY_VIOLATION] Preview deployment cannot use Production Firestore Database (${PRODUCTION_DATABASE_ID}) on Production project (${resolvedProj}).`
      );
    }
    return explicitDb;
  }

  if (explicitDb) {
    return explicitDb;
  }

  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { firestoreDatabaseId?: string };
      if (parsed.firestoreDatabaseId) return parsed.firestoreDatabaseId;
    }
  } catch {
    // fallback below
  }
  return PRODUCTION_DATABASE_ID;
}

export function resolveProjectId(serviceAccount?: ServiceAccountConfig | null): string {
  if (serviceAccount?.project_id) return serviceAccount.project_id;
  return resolveFirebaseProjectIdFallback();
}

export async function getGoogleOAuthAccessToken(sa: ServiceAccountConfig): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.expiresAt > now + 300) {
    return cachedAccessToken.token;
  }

  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: sa.client_email,
    sub: sa.client_email,
    aud: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/datastore',
    iat: now,
    exp: now + 3600,
  };

  const headerB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const unsignedToken = `${headerB64}.${payloadB64}`;

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedToken);
  signer.end();
  const signature = signer.sign(sa.private_key, 'base64url');
  const assertion = `${unsignedToken}.${signature}`;

  const params = new URLSearchParams();
  params.append('grant_type', 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  params.append('assertion', assertion);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to exchange service account JWT for access token: ${res.status} ${text}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: now + (data.expires_in || 3600),
  };
  return cachedAccessToken.token;
}

// Convert Firestore REST values to plain JS objects
function fromFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return val;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(fromFirestoreValue);
  }
  if ('mapValue' in val) {
    const res: Record<string, any> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      res[k] = fromFirestoreValue(v);
    }
    return res;
  }
  return val;
}

function fromFirestoreDoc(doc: any): Record<string, any> {
  const fields = doc.fields || {};
  const res: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    res[k] = fromFirestoreValue(v);
  }
  return res;
}

// Convert plain JS objects to Firestore REST values
function toFirestoreValue(val: any): any {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

// Firestore REST ACID Transaction Helpers
async function beginFirestoreTransaction(token: string, baseUrl: string): Promise<string> {
  const res = await fetch(`${baseUrl}:beginTransaction`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ options: { readWrite: {} } }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to begin Firestore transaction (${res.status}): ${text}`);
  }
  const data = (await res.json()) as { transaction: string };
  return data.transaction;
}

async function rollbackFirestoreTransaction(token: string, baseUrl: string, transactionId: string): Promise<void> {
  try {
    await fetch(`${baseUrl}:rollback`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transaction: transactionId }),
    });
  } catch {
    // Non-fatal rollback swallow
  }
}

async function commitFirestoreTransaction(
  token: string,
  baseUrl: string,
  transactionId: string,
  writes: any[]
): Promise<any> {
  const res = await fetch(`${baseUrl}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      transaction: transactionId,
      writes,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    const isAborted = res.status === 409 || text.includes('ABORTED') || text.includes('aborted');
    const err = new VaultServiceError(
      isAborted
        ? 'Transaction was aborted due to concurrent modification. Please retry.'
        : `Firestore transaction commit failed (${res.status}): ${text}`,
      isAborted ? 409 : res.status,
      isAborted ? 'CONCURRENT_MODIFICATION' : 'TRANSACTION_COMMIT_FAILED'
    );
    throw err;
  }
  return await res.json();
}

export class VaultBackendService {
  public isFirestoreConfigured(): boolean {
    return resolveServiceAccount() !== null;
  }

  private ensureConfigured(isGuest?: boolean): ServiceAccountConfig {
    const sa = resolveServiceAccount();
    if (!sa) {
      if (isGuest) {
        throw new Error('Local database mode');
      }
      throw new VaultServiceError(
        'Firebase Admin credentials are not configured on the server. Please configure FIREBASE_SERVICE_ACCOUNT in your environment to enable Joint Vault operations.',
        503,
        'FIREBASE_ADMIN_NOT_CONFIGURED'
      );
    }
    return sa;
  }

  /**
   * Accepts a vault invitation transactionally.
   * Guarantees strict single-use, idempotency, email validation, and capacity enforcement.
   */
  public async acceptVaultInvitation(
    inviteCode: string,
    user: { id: string; email?: string; name?: string; isGuest?: boolean }
  ): Promise<{ vault: JointVault; invitation: VaultInvitation }> {
    const code = (inviteCode || '').trim().toUpperCase();
    if (!code) {
      throw new VaultServiceError('Invite code is required', 400, 'INVALID_CODE');
    }

    if (user.isGuest) {
      return dbService.acceptVaultInvitation(code, user);
    }

    const sa = this.ensureConfigured(user.isGuest);
    const token = await getGoogleOAuthAccessToken(sa);
    const projectId = resolveProjectId(sa);
    const databaseId = resolveFirestoreDatabaseId();
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;

    let attempts = 0;
    while (attempts < 2) {
      attempts++;
      let txId = '';
      try {
        txId = await beginFirestoreTransaction(token, baseUrl);

        // 1. Check canonical top-level /vaultInvitations/{code} first, then fall back to legacy collectionGroup 'invitations'
        let inviteDoc: any = null;
        const canonicalInviteRes = await fetch(
          `${baseUrl}/vaultInvitations/${encodeURIComponent(code)}?transaction=${encodeURIComponent(txId)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (canonicalInviteRes.ok) {
          inviteDoc = await canonicalInviteRes.json();
        } else {
          const queryUrl = `${baseUrl}:runQuery`;
          const queryBody = {
            transaction: txId,
            structuredQuery: {
              from: [{ collectionId: 'invitations', allDescendants: true }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'inviteCode' },
                  op: 'EQUAL',
                  value: { stringValue: code },
                },
              },
              limit: 1,
            },
          };

          const queryRes = await fetch(queryUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(queryBody),
          });

          if (!queryRes.ok) {
            const errText = await queryRes.text();
            throw new VaultServiceError(`Firestore query failed (${queryRes.status}): ${errText}`, 500);
          }

          const queryResults = (await queryRes.json()) as any[];
          const firstResult = queryResults.find((r) => r.document);
          inviteDoc = firstResult?.document || null;
        }

        if (!inviteDoc) {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('Invalid invitation code. Please verify the code and retry.', 400, 'INVALID_CODE');
        }

        const inviteData = fromFirestoreDoc(inviteDoc) as VaultInvitation;
        const invitePath: string = inviteDoc.name;

        const pathMatch = invitePath.match(/documents\/sharedVaults\/([^/]+)\/invitations\/([^/]+)$/);
        const vaultId = inviteData.vaultId || pathMatch?.[1] || '';
        if (!vaultId) {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('Malformed invitation document path', 500);
        }

        // 2. Fetch target vault document within transaction
        const vaultRes = await fetch(`${baseUrl}/sharedVaults/${vaultId}?transaction=${encodeURIComponent(txId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!vaultRes.ok) {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('Target vault not found or inaccessible', 404, 'VAULT_NOT_FOUND');
        }
        const vaultDoc = await vaultRes.json();
        const vaultData = fromFirestoreDoc(vaultDoc) as JointVault;

        // Idempotency check: If already accepted by the exact same account
        if (inviteData.status === 'accepted') {
          const currentMembers = Array.isArray(vaultData.memberUids) ? vaultData.memberUids : [];
          if (currentMembers.includes(user.id) && inviteData.acceptedByUid === user.id) {
            await rollbackFirestoreTransaction(token, baseUrl, txId);
            return { vault: vaultData, invitation: inviteData };
          }
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('This invitation code has already been used and is no longer valid.', 400, 'INVITATION_ALREADY_USED');
        }

        if (inviteData.status === 'revoked') {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('This invitation code has been revoked. Please ask your partner to generate a new code.', 400, 'INVITATION_REVOKED');
        }

        if (inviteData.status !== 'pending') {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('This invitation code is no longer valid.', 400, 'INVITATION_INVALID');
        }

        const now = new Date();
        if (inviteData.expiresAt && new Date(inviteData.expiresAt) <= now) {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('This invitation code has expired. Please ask your partner to generate a new one.', 400, 'INVITATION_EXPIRED');
        }

        // Enforce intended recipient email match if specified
        if (inviteData.invitedEmail) {
          const normalizedInvited = inviteData.invitedEmail.trim().toLowerCase();
          const normalizedUser = (user.email || '').trim().toLowerCase();
          if (!normalizedUser || normalizedInvited !== normalizedUser) {
            await rollbackFirestoreTransaction(token, baseUrl, txId);
            throw new VaultServiceError('This invitation was sent to a different email address.', 400, 'EMAIL_MISMATCH');
          }
        }

        if (vaultData.status !== 'active') {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('Target vault not found or archived', 400, 'VAULT_INACTIVE');
        }

        const currentMembers = Array.isArray(vaultData.memberUids) ? vaultData.memberUids : [];
        if (currentMembers.includes(user.id)) {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('You are already an active member of this vault.', 400, 'ALREADY_MEMBER');
        }
        if (currentMembers.length >= 2) {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError('This vault already has the maximum of 2 active partners.', 400, 'VAULT_FULL');
        }

        const nowIso = now.toISOString();
        const updatedMembers = [...currentMembers, user.id];
        const evenShare = Math.floor(100 / updatedMembers.length);
        const remainder = 100 - evenShare * updatedMembers.length;
        const updatedRatio: Record<string, number> = {};
        updatedMembers.forEach((uid, idx) => {
          updatedRatio[uid] = evenShare + (idx === 0 ? remainder : 0);
        });

        const newMember: VaultMember = {
          uid: user.id,
          email: user.email || `${user.id}@focusflow.app`,
          name: user.name || 'Partner',
          role: 'partner',
          status: 'active',
          joinedAt: nowIso,
        };

        const activityId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const activity: VaultActivity = {
          id: activityId,
          vaultId,
          actorUid: user.id,
          actorName: newMember.name,
          type: 'member_joined',
          title: 'Partner Joined Vault',
          description: `${newMember.name} joined "${vaultData.name}"`,
          timestamp: nowIso,
        };

        const writes = [
          // 1. Update Vault root document
          {
            update: {
              name: vaultDoc.name,
              fields: {
                ...vaultDoc.fields,
                memberUids: toFirestoreValue(updatedMembers),
                targetRatio: toFirestoreValue(updatedRatio),
                updatedAt: { stringValue: nowIso },
              },
            },
            updateMask: { fieldPaths: ['memberUids', 'targetRatio', 'updatedAt'] },
          },
          // 2. Update Invitation status
          {
            update: {
              name: invitePath,
              fields: {
                ...inviteDoc.fields,
                status: { stringValue: 'accepted' },
                acceptedByUid: { stringValue: user.id },
                acceptedAt: { stringValue: nowIso },
                updatedAt: { stringValue: nowIso },
              },
            },
            updateMask: { fieldPaths: ['status', 'acceptedByUid', 'acceptedAt', 'updatedAt'] },
          },
          // 3. Create Member subcollection doc
          {
            update: {
              name: `${baseUrl}/sharedVaults/${vaultId}/members/${user.id}`,
              fields: {
                uid: { stringValue: newMember.uid },
                email: { stringValue: newMember.email },
                name: { stringValue: newMember.name },
                role: { stringValue: newMember.role },
                status: { stringValue: newMember.status },
                joinedAt: { stringValue: newMember.joinedAt },
              },
            },
          },
          // 4. Create Activity subcollection doc
          {
            update: {
              name: `${baseUrl}/sharedVaults/${vaultId}/activity/${activityId}`,
              fields: {
                id: { stringValue: activity.id },
                vaultId: { stringValue: activity.vaultId },
                actorUid: { stringValue: activity.actorUid },
                actorName: { stringValue: activity.actorName },
                type: { stringValue: activity.type },
                title: { stringValue: activity.title },
                description: { stringValue: activity.description },
                timestamp: { stringValue: activity.timestamp },
              },
            },
          },
        ];

        await commitFirestoreTransaction(token, baseUrl, txId, writes);

        const updatedVault: JointVault = {
          ...vaultData,
          memberUids: updatedMembers,
          targetRatio: updatedRatio,
          updatedAt: nowIso,
        };

        const updatedInvite: VaultInvitation = {
          ...inviteData,
          status: 'accepted',
          acceptedByUid: user.id,
          acceptedAt: nowIso,
        };

        return { vault: updatedVault, invitation: updatedInvite };
      } catch (err: any) {
        if (err?.code === 'CONCURRENT_MODIFICATION' && attempts < 2) {
          // Jittered short backoff and retry
          await new Promise((r) => setTimeout(r, 50 + Math.random() * 50));
          continue;
        }
        if (txId) {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
        }
        throw err;
      }
    }

    throw new VaultServiceError('Concurrent modification detected. Please retry.', 409, 'CONCURRENT_MODIFICATION');
  }

  /**
   * Leaves a vault transactionally.
   * If user is the only member, returns HTTP 409 LAST_MEMBER_MUST_ARCHIVE.
   * When >1 members exist, marks member as 'left', updates memberUids, preserves all historical financial data.
   */
  public async leaveVault(
    vaultId: string,
    user: { id: string; email?: string; name?: string; isGuest?: boolean }
  ): Promise<{ success: boolean; vaultId: string; remainingMembers: string[] }> {
    if (user.isGuest) {
      try {
        const success = dbService.leaveVault(vaultId, user.id);
        const vault = dbService.getVaultSummary(vaultId, user.id)?.vault;
        return { success, vaultId, remainingMembers: vault?.memberUids || [] };
      } catch (err: any) {
        if (String(err?.message || '').toLowerCase().includes('archive')) {
          throw new VaultServiceError(
            err.message || 'Single remaining member cannot leave vault. Please archive the vault instead.',
            409,
            'LAST_MEMBER_MUST_ARCHIVE'
          );
        }
        throw err;
      }
    }

    const sa = this.ensureConfigured(user.isGuest);
    const token = await getGoogleOAuthAccessToken(sa);
    const projectId = resolveProjectId(sa);
    const databaseId = resolveFirestoreDatabaseId();
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;

    let txId = '';
    try {
      txId = await beginFirestoreTransaction(token, baseUrl);

      const vaultRes = await fetch(`${baseUrl}/sharedVaults/${vaultId}?transaction=${encodeURIComponent(txId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!vaultRes.ok) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('Vault not found or access denied', 404, 'VAULT_NOT_FOUND');
      }

      const vaultDoc = await vaultRes.json();
      const vaultData = fromFirestoreDoc(vaultDoc) as JointVault;
      const currentMembers = Array.isArray(vaultData.memberUids) ? vaultData.memberUids : [];

      if (!currentMembers.includes(user.id)) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('User is not an active member of this vault', 403, 'NOT_A_MEMBER');
      }

      if (currentMembers.length <= 1) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError(
          'Single remaining member cannot leave vault. Please archive the vault instead.',
          409,
          'LAST_MEMBER_MUST_ARCHIVE'
        );
      }

      const remainingMembers = currentMembers.filter((uid) => uid !== user.id);
      const nowIso = new Date().toISOString();
      const updatedRatio: Record<string, number> = { [remainingMembers[0]]: 100 };

      const activityId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const activity: VaultActivity = {
        id: activityId,
        vaultId,
        actorUid: user.id,
        actorName: user.name || 'Member',
        type: 'member_left',
        title: 'Member Left Vault',
        description: `${user.name || 'Member'} left the vault`,
        timestamp: nowIso,
      };

      const writes = [
        // 1. Update Vault root document
        {
          update: {
            name: vaultDoc.name,
            fields: {
              ...vaultDoc.fields,
              memberUids: toFirestoreValue(remainingMembers),
              targetRatio: toFirestoreValue(updatedRatio),
              updatedAt: { stringValue: nowIso },
            },
          },
          updateMask: { fieldPaths: ['memberUids', 'targetRatio', 'updatedAt'] },
        },
        // 2. Update Member subcollection document to status 'left'
        {
          update: {
            name: `${baseUrl}/sharedVaults/${vaultId}/members/${user.id}`,
            fields: {
              status: { stringValue: 'left' },
              leftAt: { stringValue: nowIso },
              updatedAt: { stringValue: nowIso },
            },
          },
          updateMask: { fieldPaths: ['status', 'leftAt', 'updatedAt'] },
        },
        // 3. Log activity
        {
          update: {
            name: `${baseUrl}/sharedVaults/${vaultId}/activity/${activityId}`,
            fields: {
              id: { stringValue: activity.id },
              vaultId: { stringValue: activity.vaultId },
              actorUid: { stringValue: activity.actorUid },
              actorName: { stringValue: activity.actorName },
              type: { stringValue: activity.type },
              title: { stringValue: activity.title },
              description: { stringValue: activity.description },
              timestamp: { stringValue: activity.timestamp },
            },
          },
        },
      ];

      await commitFirestoreTransaction(token, baseUrl, txId, writes);
      return { success: true, vaultId, remainingMembers };
    } catch (err) {
      if (txId) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
      }
      throw err;
    }
  }

  /**
   * Archives a vault in Firestore or local database.
   */
  public async archiveVault(
    vaultId: string,
    user: { id: string; email?: string; name?: string; isGuest?: boolean }
  ): Promise<JointVault> {
    if (user.isGuest) {
      return dbService.archiveVault(vaultId, user.id);
    }

    const sa = this.ensureConfigured(user.isGuest);
    const token = await getGoogleOAuthAccessToken(sa);
    const projectId = resolveProjectId(sa);
    const databaseId = resolveFirestoreDatabaseId();
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;

    let txId = '';
    try {
      txId = await beginFirestoreTransaction(token, baseUrl);

      const vaultRes = await fetch(`${baseUrl}/sharedVaults/${vaultId}?transaction=${encodeURIComponent(txId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!vaultRes.ok) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('Vault not found or access denied', 404, 'VAULT_NOT_FOUND');
      }

      const vaultDoc = await vaultRes.json();
      const vaultData = fromFirestoreDoc(vaultDoc) as JointVault;
      const currentMembers = Array.isArray(vaultData.memberUids) ? vaultData.memberUids : [];

      if (!currentMembers.includes(user.id)) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('User is not an active member of this vault', 403, 'NOT_A_MEMBER');
      }

      if (vaultData.createdBy !== user.id && currentMembers.length > 1) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError(
          'Only the vault creator can archive a shared vault with multiple active partners.',
          403,
          'ONLY_CREATOR_CAN_ARCHIVE'
        );
      }

      const wdrRes = await fetch(
        `${baseUrl}/sharedVaults/${vaultId}/withdrawalRequests?transaction=${encodeURIComponent(txId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (wdrRes.ok) {
        const wdrJson = await wdrRes.json();
        const docs = Array.isArray(wdrJson.documents) ? wdrJson.documents : [];
        const hasPending = docs.some((d: any) => (fromFirestoreDoc(d) as VaultWithdrawalRequest)?.status === 'pending');
        if (hasPending) {
          await rollbackFirestoreTransaction(token, baseUrl, txId);
          throw new VaultServiceError(
            'Cannot archive vault while pending withdrawal requests exist. Please resolve or cancel them first.',
            409,
            'PENDING_WITHDRAWALS_EXIST'
          );
        }
      }

      const nowIso = new Date().toISOString();
      const activityId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const activity: VaultActivity = {
        id: activityId,
        vaultId,
        actorUid: user.id,
        actorName: user.name || 'Member',
        type: 'vault_archived',
        title: 'Joint Vault Archived',
        description: `${user.name || 'Member'} archived the vault`,
        timestamp: nowIso,
      };

      const writes = [
        {
          update: {
            name: vaultDoc.name,
            fields: {
              ...vaultDoc.fields,
              status: { stringValue: 'archived' },
              archivedAt: { stringValue: nowIso },
              archivedByUid: { stringValue: user.id },
              updatedAt: { stringValue: nowIso },
            },
          },
          updateMask: { fieldPaths: ['status', 'archivedAt', 'archivedByUid', 'updatedAt'] },
        },
        {
          update: {
            name: `${baseUrl}/sharedVaults/${vaultId}/activity/${activityId}`,
            fields: {
              id: { stringValue: activity.id },
              vaultId: { stringValue: activity.vaultId },
              actorUid: { stringValue: activity.actorUid },
              actorName: { stringValue: activity.actorName },
              type: { stringValue: activity.type },
              title: { stringValue: activity.title },
              description: { stringValue: activity.description },
              timestamp: { stringValue: activity.timestamp },
            },
          },
        },
      ];

      await commitFirestoreTransaction(token, baseUrl, txId, writes);
      return {
        ...vaultData,
        status: 'archived',
        updatedAt: nowIso,
      };
    } catch (err) {
      if (txId) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
      }
      throw err;
    }
  }

  /**
   * Rejects an invitation.
   */
  public async rejectVaultInvitation(
    inviteCode: string,
    user: { id: string; email?: string; isGuest?: boolean }
  ): Promise<VaultInvitation> {
    const code = (inviteCode || '').trim().toUpperCase();
    if (!code) throw new VaultServiceError('Invite code is required', 400, 'INVALID_CODE');

    if (user.isGuest) {
      return dbService.rejectVaultInvitation(code, user);
    }

    const sa = this.ensureConfigured(user.isGuest);
    const token = await getGoogleOAuthAccessToken(sa);
    const projectId = resolveProjectId(sa);
    const databaseId = resolveFirestoreDatabaseId();
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;

    const queryUrl = `${baseUrl}:runQuery`;
    const queryBody = {
      structuredQuery: {
        from: [{ collectionId: 'invitations', allDescendants: true }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'inviteCode' },
            op: 'EQUAL',
            value: { stringValue: code },
          },
        },
        limit: 1,
      },
    };

    const queryRes = await fetch(queryUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(queryBody),
    });

    if (!queryRes.ok) {
      const errText = await queryRes.text();
      throw new VaultServiceError(`Firestore query failed (${queryRes.status}): ${errText}`, 500);
    }

    const queryResults = (await queryRes.json()) as any[];
    const firstResult = Array.isArray(queryResults) ? queryResults.find((r) => r.document) : undefined;
    if (!firstResult || !firstResult.document) {
      throw new VaultServiceError('Invalid invitation code', 400, 'INVALID_CODE');
    }

    const inviteDoc = firstResult.document;
    const inviteData = fromFirestoreDoc(inviteDoc) as VaultInvitation;

    if (inviteData.status !== 'pending') {
      throw new VaultServiceError(
        `Invitation cannot be rejected because it is already ${inviteData.status}`,
        400,
        'INVITATION_INVALID'
      );
    }

    if (inviteData.invitedEmail) {
      const normalizedInvited = inviteData.invitedEmail.trim().toLowerCase();
      const normalizedUser = (user.email || '').trim().toLowerCase();
      if (!normalizedUser || normalizedInvited !== normalizedUser) {
        throw new VaultServiceError('This invitation was sent to a different email address', 403, 'EMAIL_MISMATCH');
      }
    }

    const nowIso = new Date().toISOString();

    const writes = [
      {
        update: {
          name: inviteDoc.name,
          fields: {
            ...inviteDoc.fields,
            status: { stringValue: 'rejected' },
            rejectedByUid: { stringValue: user.id },
            rejectedAt: { stringValue: nowIso },
            updatedAt: { stringValue: nowIso },
          },
        },
        updateMask: { fieldPaths: ['status', 'rejectedByUid', 'rejectedAt', 'updatedAt'] },
      },
    ];

    const commitRes = await fetch(`${baseUrl}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    });

    if (!commitRes.ok) {
      const errText = await commitRes.text();
      throw new VaultServiceError(`Failed to reject vault invitation: ${errText}`, 500, 'FIRESTORE_COMMIT_FAILED');
    }

    return {
      ...inviteData,
      status: 'rejected',
      updatedAt: nowIso,
    };
  }

  /**
   * Revokes an invitation from a vault.
   */
  public async revokeVaultInvitation(
    vaultId: string,
    inviteId: string,
    user: { id: string; isGuest?: boolean }
  ): Promise<{ success: boolean }> {
    if (user.isGuest) {
      const success = dbService.revokeVaultInvitation(vaultId, inviteId, user.id);
      return { success };
    }

    const sa = this.ensureConfigured(user.isGuest);
    const token = await getGoogleOAuthAccessToken(sa);
    const projectId = resolveProjectId(sa);
    const databaseId = resolveFirestoreDatabaseId();
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;

    // 1. Verify user is vault member
    const vaultRes = await fetch(`${baseUrl}/sharedVaults/${vaultId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!vaultRes.ok) throw new VaultServiceError('Vault not found', 404, 'VAULT_NOT_FOUND');
    const vaultDoc = await vaultRes.json();
    const vaultData = fromFirestoreDoc(vaultDoc) as JointVault;
    if (!vaultData.memberUids.includes(user.id)) {
      throw new VaultServiceError('Unauthorized to revoke invitations for this vault', 403, 'UNAUTHORIZED');
    }

    // 2. Verify invitation exists and is still pending before revoking
    const inviteDocPath = `${baseUrl}/sharedVaults/${encodeURIComponent(vaultId)}/invitations/${encodeURIComponent(inviteId)}`;
    const inviteRes = await fetch(inviteDocPath, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (inviteRes.status === 404) {
      throw new VaultServiceError('Invitation not found', 404, 'INVITATION_NOT_FOUND');
    }
    if (!inviteRes.ok) {
      const errText = await inviteRes.text();
      throw new VaultServiceError(
        `Failed to fetch vault invitation (${inviteRes.status}): ${errText}`,
        500,
        'FIRESTORE_READ_FAILED'
      );
    }

    const inviteDoc = await inviteRes.json();
    const inviteData = fromFirestoreDoc(inviteDoc) as VaultInvitation;
    if (inviteData.status !== 'pending') {
      throw new VaultServiceError(
        `Invitation cannot be revoked because it is already ${inviteData.status}`,
        400,
        'INVITATION_NOT_PENDING'
      );
    }

    const nowIso = new Date().toISOString();
    const writes = [
      {
        update: {
          name: inviteDoc.name || `${baseUrl}/sharedVaults/${vaultId}/invitations/${inviteId}`,
          fields: {
            status: { stringValue: 'revoked' },
            revokedAt: { stringValue: nowIso },
            updatedAt: { stringValue: nowIso },
          },
        },
        updateMask: { fieldPaths: ['status', 'revokedAt', 'updatedAt'] },
        currentDocument: inviteDoc.updateTime ? { updateTime: inviteDoc.updateTime } : { exists: true },
      },
    ];

    const commitRes = await fetch(`${baseUrl}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    });

    if (!commitRes.ok) {
      const errText = await commitRes.text();
      if (commitRes.status === 409 || commitRes.status === 412 || errText.includes('FAILED_PRECONDITION')) {
        throw new VaultServiceError(
          'Invitation state changed before revoke could commit. Please retry.',
          409,
          'CONCURRENT_MODIFICATION'
        );
      }
      return { success: false };
    }

    return { success: true };
  }

  /**
   * Reverses a vault expense.
   */
  public async reverseVaultExpense(
    vaultId: string,
    expenseId: string,
    user: { id: string; isGuest?: boolean },
    reason?: string
  ): Promise<any> {
    if (user.isGuest) {
      return dbService.reverseVaultExpense(vaultId, expenseId, user.id);
    }

    if (process.env.FIRESTORE_EMULATOR_HOST) {
      const adminDb = getAdminFirestore();
      const vRef = adminDb.collection('sharedVaults').doc(vaultId);
      const eRef = vRef.collection('expenses').doc(expenseId);
      return adminDb.runTransaction(async (tx) => {
        const vSnap = await tx.get(vRef);
        if (!vSnap.exists) throw new VaultServiceError('Vault not found', 404, 'VAULT_NOT_FOUND');
        const vData = (vSnap.data() || {}) as any;
        const members: string[] = Array.isArray(vData.memberUids) ? vData.memberUids : [];
        if (!members.includes(user.id)) {
          throw new VaultServiceError('User is not an active member of this vault', 403, 'NOT_A_MEMBER');
        }
        if (vData.status !== 'active') {
          throw new VaultServiceError('Cannot reverse expenses in an archived or inactive vault', 400, 'VAULT_NOT_ACTIVE');
        }
        const eSnap = await tx.get(eRef);
        if (!eSnap.exists) throw new VaultServiceError('Expense not found', 404, 'EXPENSE_NOT_FOUND');
        const eData = (eSnap.data() || {}) as any;
        if (eData.paidByUid !== user.id) {
          throw new VaultServiceError('Only the member who paid this expense can reverse it', 403, 'FORBIDDEN');
        }
        if (eData.status === 'reversed') {
          throw new VaultServiceError('Expense has already been reversed', 400, 'ALREADY_REVERSED');
        }
        const nowIso = new Date().toISOString();
        const activityId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const actRef = vRef.collection('activity').doc(activityId);
        tx.update(eRef, {
          status: 'reversed',
          reversedAt: nowIso,
          reversedByUid: user.id,
          reversalReason: reason || 'Reversed by member',
          updatedAt: nowIso,
        });
        tx.set(actRef, {
          id: activityId,
          vaultId,
          actorUid: user.id,
          actorName: 'Member',
          type: 'expense_reversed',
          title: 'Joint Expense Reversed',
          description: reason || 'Expense was reversed',
          timestamp: nowIso,
          metadata: { expenseId },
        });
        return { ...eData, status: 'reversed', reversedAt: nowIso, reversedByUid: user.id };
      });
    }

    const sa = this.ensureConfigured(user.isGuest);
    const token = await getGoogleOAuthAccessToken(sa);
    const projectId = resolveProjectId(sa);
    const databaseId = resolveFirestoreDatabaseId();
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;

    let txId = '';
    try {
      txId = await beginFirestoreTransaction(token, baseUrl);

      // 1. Verify vault exists and user is an active member within transaction
      const vaultRes = await fetch(
        `${baseUrl}/sharedVaults/${vaultId}?transaction=${encodeURIComponent(txId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!vaultRes.ok) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('Vault not found', 404, 'VAULT_NOT_FOUND');
      }
      const vaultDoc = await vaultRes.json();
      const vaultData = fromFirestoreDoc(vaultDoc) as any;
      const memberUids: string[] = Array.isArray(vaultData.memberUids) ? vaultData.memberUids : [];
      if (!memberUids.includes(user.id)) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('User is not an active member of this vault', 403, 'NOT_A_MEMBER');
      }
      if (vaultData.status !== 'active') {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('Cannot reverse expenses in an archived or inactive vault', 400, 'VAULT_NOT_ACTIVE');
      }

      // 2. Verify expense exists, belongs to payer, and is not already reversed within transaction
      const expenseRes = await fetch(
        `${baseUrl}/sharedVaults/${vaultId}/expenses/${expenseId}?transaction=${encodeURIComponent(txId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!expenseRes.ok) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('Expense not found', 404, 'EXPENSE_NOT_FOUND');
      }
      const expenseDoc = await expenseRes.json();
      const expenseData = fromFirestoreDoc(expenseDoc) as any;
      if (expenseData.paidByUid !== user.id) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('Only the member who paid this expense can reverse it', 403, 'FORBIDDEN');
      }
      if (expenseData.status === 'reversed') {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
        throw new VaultServiceError('Expense has already been reversed', 400, 'ALREADY_REVERSED');
      }

      const nowIso = new Date().toISOString();
      const activityId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const writes = [
        {
          update: {
            name: `${baseUrl}/sharedVaults/${vaultId}/expenses/${expenseId}`,
            fields: {
              status: { stringValue: 'reversed' },
              reversedAt: { stringValue: nowIso },
              reversedByUid: { stringValue: user.id },
              reversalReason: { stringValue: reason || 'Reversed by member' },
              updatedAt: { stringValue: nowIso },
            },
          },
          updateMask: { fieldPaths: ['status', 'reversedAt', 'reversedByUid', 'reversalReason', 'updatedAt'] },
        },
        {
          update: {
            name: `${baseUrl}/sharedVaults/${vaultId}/activity/${activityId}`,
            fields: {
              id: { stringValue: activityId },
              vaultId: { stringValue: vaultId },
              actorUid: { stringValue: user.id },
              actorName: { stringValue: 'Member' },
              type: { stringValue: 'expense_reversed' },
              title: { stringValue: 'Joint Expense Reversed' },
              description: { stringValue: reason || 'Expense was reversed' },
              timestamp: { stringValue: nowIso },
              metadata: { mapValue: { fields: { expenseId: { stringValue: expenseId } } } },
            },
          },
        },
      ];

      await commitFirestoreTransaction(token, baseUrl, txId, writes);
      return { success: true };
    } catch (err) {
      if (txId) {
        await rollbackFirestoreTransaction(token, baseUrl, txId);
      }
      if (err instanceof VaultServiceError) throw err;
      throw new VaultServiceError(
        err instanceof Error ? err.message : 'Failed to reverse vault expense',
        500,
        'FIRESTORE_COMMIT_FAILED'
      );
    }
  }

  /**
   * Fetches full vault summary including subcollections.
   */
  public async getVaultSummary(vaultId: string, userId: string): Promise<VaultSummary | null> {
    const sa = resolveServiceAccount();
    if (!sa) {
      if (process.env.FIRESTORE_EMULATOR_HOST) {
        const adminDb = getAdminFirestore();
        const vaultRef = adminDb.collection('sharedVaults').doc(vaultId);
        const vaultSnap = await vaultRef.get();
        if (!vaultSnap.exists) return null;
        const vault = vaultSnap.data() as JointVault;
        if (!vault.memberUids || !vault.memberUids.includes(userId)) return null;

        const [membersSnap, contribSnap, expSnap, settleSnap, actSnap, withdrawalSnap] = await Promise.all([
          vaultRef.collection('members').get(),
          vaultRef.collection('contributions').get(),
          vaultRef.collection('expenses').get(),
          vaultRef.collection('settlements').get(),
          vaultRef.collection('activity').orderBy('timestamp', 'desc').limit(30).get(),
          vaultRef.collection('withdrawalRequests').get(),
        ]);

        const activeMembers = membersSnap.docs
          .map((d) => d.data() as VaultMember)
          .filter((m) => m.status === 'active');

        return buildVaultSummary(
          vault,
          activeMembers,
          contribSnap.docs.map((d) => d.data() as VaultContribution),
          expSnap.docs.map((d) => d.data() as VaultExpense),
          settleSnap.docs.map((d) => d.data() as VaultSettlement),
          actSnap.docs.map((d) => d.data() as VaultActivity),
          withdrawalSnap.docs.map((d) => d.data() as VaultWithdrawalRequest)
        );
      }
      return dbService.getVaultSummary(vaultId, userId);
    }

    const token = await getGoogleOAuthAccessToken(sa);
    const projectId = resolveProjectId(sa);
    const databaseId = resolveFirestoreDatabaseId();
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;

    try {
      const vRes = await fetch(`${baseUrl}/sharedVaults/${vaultId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!vRes.ok) return null;
      const vDoc = await vRes.json();
      const vault = fromFirestoreDoc(vDoc) as JointVault;
      if (!vault.memberUids || !vault.memberUids.includes(userId)) return null;

      // Fetch subcollections in parallel, following nextPageToken until complete (never silently truncate)
      const fetchList = async (col: string): Promise<any[]> => {
        const allDocs: any[] = [];
        let pageToken = '';
        let pages = 0;
        const maxPages = 1000;
        do {
          const qs = pageToken
            ? `?pageSize=100&pageToken=${encodeURIComponent(pageToken)}`
            : '?pageSize=100';
          const res = await fetch(`${baseUrl}/sharedVaults/${vaultId}/${col}${qs}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) {
            if (res.status === 404 && pages === 0) break;
            throw new Error(`Failed to fetch ${col} (HTTP ${res.status})`);
          }
          const data = await res.json();
          if (Array.isArray(data.documents)) {
            for (const doc of data.documents) {
              allDocs.push(fromFirestoreDoc(doc));
            }
          }
          pageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : '';
          pages++;
        } while (pageToken && pages < maxPages);
        if (pageToken) {
          throw new VaultServiceError(
            `Vault ${col} exceeded ${maxPages * 100} documents; refusing to return truncated summary.`,
            500,
            'PAGINATION_TRUNCATED'
          );
        }
        return allDocs;
      };

      const [members, contributions, expenses, settlements, activities, withdrawalRequests] = await Promise.all([
        fetchList('members'),
        fetchList('contributions'),
        fetchList('expenses'),
        fetchList('settlements'),
        fetchList('activity'),
        fetchList('withdrawalRequests'),
      ]);

      const activeMembers = (members as VaultMember[]).filter((m) => m.status === 'active');

      return buildVaultSummary(
        vault,
        activeMembers,
        contributions as VaultContribution[],
        expenses as VaultExpense[],
        settlements as VaultSettlement[],
        activities as VaultActivity[],
        withdrawalRequests as VaultWithdrawalRequest[]
      );
    } catch (err) {
      console.warn('[vaultBackendService] getVaultSummary error:', err);
      if (err instanceof VaultServiceError) throw err;
      throw new VaultServiceError(
        'Unable to load vault summary from Firestore. Please retry.',
        503,
        'FIRESTORE_UNAVAILABLE'
      );
    }
  }

  /**
   * Authoritative, atomic settlement recording (Admin Firestore transaction for cloud users,
   * dbService for guest/local users). Enforces debtor/creditor direction, outstanding balance cap,
   * active 2-member invariant, and requestId idempotency.
   */
  public async recordVaultSettlement(
    vaultId: string,
    fromUser: { id: string; name?: string; isGuest?: boolean },
    data: { toUid: string; toName?: string; amountPaise: number; date?: string; notes?: string; requestId?: string }
  ): Promise<{ settlement: VaultSettlement; idempotent: boolean }> {
    if (fromUser.isGuest) {
      const settlement = dbService.recordVaultSettlement(vaultId, fromUser, data);
      return { settlement, idempotent: false };
    }

    const toUid = typeof data.toUid === 'string' ? data.toUid.trim() : '';
    const amountPaise = data.amountPaise;
    if (!toUid || toUid === fromUser.id) {
      throw new VaultServiceError('Invalid settlement recipient.', 400, 'INVALID_RECIPIENT');
    }
    if (
      typeof amountPaise !== 'number' ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise <= 0 ||
      amountPaise > 1_000_000_000_00
    ) {
      throw new VaultServiceError(
        'Settlement amount must be a positive safe integer in paise.',
        400,
        'INVALID_AMOUNT'
      );
    }

    if (!process.env.FIRESTORE_EMULATOR_HOST && !hasServiceAccountCredentials()) {
      throw new VaultServiceError(
        'Firebase Admin credentials unavailable; cannot authorize settlement.',
        503,
        'FIRESTORE_UNAVAILABLE'
      );
    }

    const reqId = typeof data.requestId === 'string' && data.requestId.trim() ? data.requestId.trim().slice(0, 128) : undefined;
    const settlementId = reqId
      ? `vstl_${crypto.createHash('sha256').update(`${vaultId}:${fromUser.id}:${reqId}`).digest('hex').slice(0, 24)}`
      : `vstl_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const adminDb = getAdminFirestore();
    const vaultRef = adminDb.collection('sharedVaults').doc(vaultId);
    const settleRef = vaultRef.collection('settlements').doc(settlementId);

    return adminDb.runTransaction(async (tx) => {
      const vaultSnap = await tx.get(vaultRef);
      if (!vaultSnap.exists) {
        throw new VaultServiceError('Vault not found', 404, 'VAULT_NOT_FOUND');
      }
      const vault = vaultSnap.data() as JointVault;
      if (vault.status !== 'active') {
        throw new VaultServiceError('Cannot record settlement on an archived vault', 400, 'VAULT_ARCHIVED');
      }

      if (reqId) {
        const existingSnap = await tx.get(settleRef);
        if (existingSnap.exists) {
          return { settlement: existingSnap.data() as VaultSettlement, idempotent: true };
        }
      }

      const [membersSnap, expensesSnap, settlementsSnap] = await Promise.all([
        tx.get(vaultRef.collection('members')),
        tx.get(vaultRef.collection('expenses')),
        tx.get(vaultRef.collection('settlements')),
      ]);

      const allMembers = membersSnap.docs.map((d) => d.data() as VaultMember);
      const activeMembers = allMembers.filter((m) => m.status === 'active');
      const uniqueActiveUids = Array.from(new Set(activeMembers.map((m) => m.uid)));
      if (uniqueActiveUids.length !== 2) {
        throw new VaultServiceError('Settlements require exactly 2 distinct active members', 400, 'INVALID_MEMBERSHIP');
      }
      if (!uniqueActiveUids.includes(fromUser.id)) {
        throw new VaultServiceError('User is not an active member of this vault', 403, 'NOT_A_MEMBER');
      }
      if (!uniqueActiveUids.includes(toUid)) {
        throw new VaultServiceError('Recipient is not an active member of this vault', 400, 'INVALID_RECIPIENT');
      }

      const expenses = expensesSnap.docs.map((d) => d.data() as VaultExpense);
      const settlements = settlementsSnap.docs.map((d) => d.data() as VaultSettlement);
      const calc = computeVaultSettlement(activeMembers, expenses, settlements);

      if (calc && (calc.unresolvedExpenseCount || 0) > 0) {
        throw new VaultServiceError(
          'Cannot record settlement while legacy expenses require share review (needs_review).',
          409,
          'NEEDS_REVIEW_EXPENSES'
        );
      }
      if (!calc || calc.settled || calc.netBalancePaise === 0) {
        throw new VaultServiceError('No outstanding debt remains to settle', 409, 'ALREADY_SETTLED');
      }
      if (calc.debtorUid !== fromUser.id) {
        throw new VaultServiceError('Only the current debtor can record a settlement payment', 403, 'NOT_DEBTOR');
      }
      if (calc.creditorUid !== toUid) {
        throw new VaultServiceError('Settlement recipient does not match the current creditor', 400, 'RECIPIENT_MISMATCH');
      }

      const outstandingPaise = Math.abs(calc.netBalancePaise);
      if (amountPaise > outstandingPaise) {
        throw new VaultServiceError(
          `Settlement amount (${amountPaise}) exceeds outstanding debt (${outstandingPaise})`,
          409,
          'EXCEEDS_OUTSTANDING_DEBT'
        );
      }

      const nowIso = new Date().toISOString();
      const dateStr =
        typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
          ? data.date
          : nowIso.slice(0, 10);
      const notes =
        typeof data.notes === 'string' && data.notes.trim()
          ? data.notes.trim().slice(0, 512)
          : 'Settlement payment';

      const settlement: VaultSettlement = {
        id: settlementId,
        vaultId,
        fromUid: fromUser.id,
        fromName: fromUser.name || calc.debtorName || 'Member',
        toUid,
        toName: data.toName || calc.creditorName || 'Partner',
        amountPaise,
        date: dateStr,
        notes,
        createdAt: nowIso,
      };

      const actId = `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const activity: VaultActivity = {
        id: actId,
        vaultId,
        actorUid: fromUser.id,
        actorName: settlement.fromName,
        type: 'settlement_recorded',
        title: 'Settlement Payment Recorded',
        description: `${settlement.fromName} paid reimbursement to ${settlement.toName}`,
        amountPaise: settlement.amountPaise,
        timestamp: nowIso,
      };

      tx.set(settleRef, settlement, { merge: false });
      tx.set(vaultRef.collection('activity').doc(actId), activity, { merge: false });
      tx.update(vaultRef, { updatedAt: nowIso });

      return { settlement, idempotent: false };
    });
  }

  public async createWithdrawalRequest(
    vaultId: string,
    user: { id: string; name?: string; isGuest?: boolean },
    data: { amountPaise: number; reason?: string; requestId?: string }
  ): Promise<{ request: VaultWithdrawalRequest; idempotent: boolean }> {
    if (user.isGuest) {
      return dbService.createVaultWithdrawalRequest(vaultId, user, data);
    }

    const amountPaise = data.amountPaise;
    if (
      typeof amountPaise !== 'number' ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise <= 0 ||
      amountPaise > 1_000_000_000_00
    ) {
      throw new VaultServiceError(
        'Withdrawal amount must be a positive safe integer in paise.',
        400,
        'INVALID_AMOUNT'
      );
    }

    if (!process.env.FIRESTORE_EMULATOR_HOST && !hasServiceAccountCredentials()) {
      throw new VaultServiceError(
        'Firebase Admin credentials unavailable; cannot authorize withdrawal request.',
        503,
        'FIRESTORE_UNAVAILABLE'
      );
    }

    const reqId = typeof data.requestId === 'string' && data.requestId.trim() ? data.requestId.trim().slice(0, 128) : undefined;
    const withdrawalId = reqId
      ? `vwdr_${crypto.createHash('sha256').update(`${vaultId}:${user.id}:${reqId}`).digest('hex').slice(0, 24)}`
      : `vwdr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const adminDb = getAdminFirestore();
    const vaultRef = adminDb.collection('sharedVaults').doc(vaultId);
    const reqRef = vaultRef.collection('withdrawalRequests').doc(withdrawalId);

    return adminDb.runTransaction(async (tx) => {
      const vaultSnap = await tx.get(vaultRef);
      if (!vaultSnap.exists) {
        throw new VaultServiceError('Vault not found', 404, 'VAULT_NOT_FOUND');
      }
      const vault = vaultSnap.data() as JointVault;
      if (vault.status !== 'active') {
        throw new VaultServiceError('Cannot request withdrawal from an archived vault', 400, 'VAULT_ARCHIVED');
      }

      if (reqId) {
        const existingSnap = await tx.get(reqRef);
        if (existingSnap.exists) {
          return { request: existingSnap.data() as VaultWithdrawalRequest, idempotent: true };
        }
      }

      const [membersSnap, contribSnap, reqsSnap] = await Promise.all([
        tx.get(vaultRef.collection('members')),
        tx.get(vaultRef.collection('contributions')),
        tx.get(vaultRef.collection('withdrawalRequests')),
      ]);

      const activeMembers = membersSnap.docs
        .map((d) => d.data() as VaultMember)
        .filter((m) => m.status === 'active');
      const activeUids = new Set(activeMembers.map((m) => m.uid));
      if (!activeUids.has(user.id) || !(vault.memberUids || []).includes(user.id)) {
        throw new VaultServiceError('User is not an active member of this vault', 403, 'NOT_A_MEMBER');
      }

      const totalContributedPaise = contribSnap.docs
        .map((d) => d.data() as VaultContribution)
        .filter((c) => c.status === 'active')
        .reduce((acc, c) => acc + c.amountPaise, 0);

      const allReqs = reqsSnap.docs.map((d) => d.data() as VaultWithdrawalRequest);
      const totalWithdrawnPaise = allReqs
        .filter((w) => w.status === 'approved')
        .reduce((acc, w) => acc + w.amountPaise, 0);
      const pendingWithdrawalPaise = allReqs
        .filter((w) => w.status === 'pending')
        .reduce((acc, w) => acc + w.amountPaise, 0);
      const availablePaise = Math.max(0, totalContributedPaise - totalWithdrawnPaise - pendingWithdrawalPaise);

      if (amountPaise > availablePaise) {
        throw new VaultServiceError(
          `Insufficient available vault balance (${availablePaise} paise available after pending requests)`,
          409,
          'INSUFFICIENT_BALANCE'
        );
      }

      const nowIso = new Date().toISOString();
      const reason = typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim().slice(0, 512) : undefined;
      const memberInfo = activeMembers.find((m) => m.uid === user.id);
      const requestedByName = user.name || memberInfo?.name || 'Member';

      const withdrawalRequest: VaultWithdrawalRequest = {
        id: withdrawalId,
        vaultId,
        amountPaise,
        currency: vault.currency,
        ...(reason ? { reason } : {}),
        requestedByUid: user.id,
        requestedByName,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
        ...(reqId ? { requestId: reqId } : {}),
      };

      const actId = `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const activity: VaultActivity = {
        id: actId,
        vaultId,
        actorUid: user.id,
        actorName: requestedByName,
        type: 'withdrawal_requested',
        title: 'Withdrawal Requested',
        description: `${requestedByName} requested a withdrawal${reason ? `: ${reason}` : ''}`,
        amountPaise,
        timestamp: nowIso,
        metadata: {
          withdrawalRequestId: withdrawalId,
          requestedByUid: user.id,
          status: 'pending',
        },
      };

      tx.set(reqRef, withdrawalRequest, { merge: false });
      tx.set(vaultRef.collection('activity').doc(actId), activity, { merge: false });
      tx.update(vaultRef, { updatedAt: nowIso });

      return { request: withdrawalRequest, idempotent: false, notifyUids: (vault.memberUids || []).filter((uid) => uid !== user.id), vaultName: vault.name };
    }).then((res: any) => {
      if (!res.idempotent && Array.isArray(res.notifyUids)) {
        for (const partnerUid of res.notifyUids) {
          void smartNotificationService
            .dispatchNotification({
              ownerUid: partnerUid,
              actorUid: user.id,
              category: 'finance',
              eventType: 'couple_vault_withdrawal_requested',
              title: 'Couple Vault Withdrawal Request',
              body: `${res.request.requestedByName} requested a withdrawal in ${res.vaultName || 'your Couple Vault'}. Review to approve or reject.`,
              severity: 'warning',
              targetTab: 'vaults',
              targetSubId: vaultId,
              idempotencyKey: `vault_wdr_req:${res.request.id}:${partnerUid}`,
            })
            .catch(() => {});
        }
      }
      return { request: res.request, idempotent: res.idempotent };
    });
  }

  public async approveWithdrawalRequest(
    vaultId: string,
    withdrawalRequestId: string,
    approverUser: { id: string; name?: string; isGuest?: boolean },
    data?: { requestId?: string }
  ): Promise<{ request: VaultWithdrawalRequest; idempotent: boolean }> {
    if (approverUser.isGuest) {
      return dbService.approveVaultWithdrawalRequest(vaultId, withdrawalRequestId, approverUser, data);
    }

    if (!process.env.FIRESTORE_EMULATOR_HOST && !hasServiceAccountCredentials()) {
      throw new VaultServiceError(
        'Firebase Admin credentials unavailable; cannot authorize withdrawal approval.',
        503,
        'FIRESTORE_UNAVAILABLE'
      );
    }

    const actionReqId = typeof data?.requestId === 'string' && data.requestId.trim() ? data.requestId.trim().slice(0, 128) : undefined;
    const adminDb = getAdminFirestore();
    const vaultRef = adminDb.collection('sharedVaults').doc(vaultId);
    const reqRef = vaultRef.collection('withdrawalRequests').doc(withdrawalRequestId);

    return adminDb.runTransaction(async (tx) => {
      const vaultSnap = await tx.get(vaultRef);
      if (!vaultSnap.exists) {
        throw new VaultServiceError('Vault not found', 404, 'VAULT_NOT_FOUND');
      }
      const vault = vaultSnap.data() as JointVault;
      if (vault.status !== 'active') {
        throw new VaultServiceError('Cannot approve withdrawal on an archived vault', 400, 'VAULT_ARCHIVED');
      }

      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists) {
        throw new VaultServiceError('Withdrawal request not found', 404, 'WITHDRAWAL_NOT_FOUND');
      }
      const existing = reqSnap.data() as VaultWithdrawalRequest & { approvalRequestId?: string };

      if (existing.requestedByUid === approverUser.id) {
        throw new VaultServiceError(
          'Dual-partner approval required: you cannot approve your own withdrawal request.',
          403,
          'SELF_APPROVAL_FORBIDDEN'
        );
      }

      if (existing.status === 'approved' && actionReqId && existing.approvalRequestId === actionReqId) {
        return { request: existing, idempotent: true };
      }
      if (existing.status !== 'pending') {
        throw new VaultServiceError(
          `Withdrawal request is already ${existing.status}.`,
          409,
          'INVALID_STATUS_TRANSITION'
        );
      }

      const [membersSnap, contribSnap, reqsSnap] = await Promise.all([
        tx.get(vaultRef.collection('members')),
        tx.get(vaultRef.collection('contributions')),
        tx.get(vaultRef.collection('withdrawalRequests')),
      ]);

      const activeMembers = membersSnap.docs
        .map((d) => d.data() as VaultMember)
        .filter((m) => m.status === 'active');
      const activeUids = new Set(activeMembers.map((m) => m.uid));
      if (!activeUids.has(approverUser.id) || !(vault.memberUids || []).includes(approverUser.id)) {
        throw new VaultServiceError('Approver is not an active member of this vault', 403, 'NOT_A_MEMBER');
      }
      if (!activeUids.has(existing.requestedByUid) || !(vault.memberUids || []).includes(existing.requestedByUid)) {
        throw new VaultServiceError('Requester is no longer an active member of this vault', 409, 'REQUESTER_NOT_ACTIVE');
      }

      const totalContributedPaise = contribSnap.docs
        .map((d) => d.data() as VaultContribution)
        .filter((c) => c.status === 'active')
        .reduce((acc, c) => acc + c.amountPaise, 0);

      const totalWithdrawnPaise = reqsSnap.docs
        .map((d) => d.data() as VaultWithdrawalRequest)
        .filter((w) => w.status === 'approved')
        .reduce((acc, w) => acc + w.amountPaise, 0);

      const currentBalancePaise = Math.max(0, totalContributedPaise - totalWithdrawnPaise);
      if (existing.amountPaise > currentBalancePaise) {
        throw new VaultServiceError(
          `Insufficient vault balance (${currentBalancePaise} paise available)`,
          409,
          'INSUFFICIENT_BALANCE'
        );
      }

      const nowIso = new Date().toISOString();
      const memberInfo = activeMembers.find((m) => m.uid === approverUser.id);
      const approvedByName = approverUser.name || memberInfo?.name || 'Partner';

      const updated: VaultWithdrawalRequest & { approvalRequestId?: string } = {
        ...existing,
        status: 'approved',
        approvedByUid: approverUser.id,
        approvedByName,
        approvedAt: nowIso,
        updatedAt: nowIso,
        ...(actionReqId ? { approvalRequestId: actionReqId } : {}),
      };

      const actId = `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const activity: VaultActivity = {
        id: actId,
        vaultId,
        actorUid: approverUser.id,
        actorName: approvedByName,
        type: 'withdrawal_approved',
        title: 'Withdrawal Approved & Completed',
        description: `${approvedByName} approved ${existing.requestedByName}'s withdrawal`,
        amountPaise: existing.amountPaise,
        timestamp: nowIso,
        metadata: {
          withdrawalRequestId,
          requestedByUid: existing.requestedByUid,
          approvedByUid: approverUser.id,
        },
      };

      tx.set(reqRef, updated, { merge: false });
      tx.set(vaultRef.collection('activity').doc(actId), activity, { merge: false });
      tx.update(vaultRef, { updatedAt: nowIso });

      return { request: updated, idempotent: false };
    }).then((res) => {
      if (!res.idempotent && res.request.requestedByUid !== approverUser.id) {
        void smartNotificationService
          .dispatchNotification({
            ownerUid: res.request.requestedByUid,
            actorUid: approverUser.id,
            category: 'finance',
            eventType: 'couple_vault_withdrawal_approved',
            title: 'Vault Withdrawal Approved',
            body: `${res.request.approvedByName || 'Your partner'} approved your Couple Vault withdrawal request.`,
            severity: 'success',
            targetTab: 'vaults',
            targetSubId: vaultId,
            idempotencyKey: `vault_wdr_app:${res.request.id}`,
          })
          .catch(() => {});
      }
      return res;
    });
  }

  public async rejectWithdrawalRequest(
    vaultId: string,
    withdrawalRequestId: string,
    rejecterUser: { id: string; name?: string; isGuest?: boolean },
    data?: { reason?: string }
  ): Promise<VaultWithdrawalRequest> {
    if (rejecterUser.isGuest) {
      return dbService.rejectVaultWithdrawalRequest(vaultId, withdrawalRequestId, rejecterUser, data);
    }

    if (!process.env.FIRESTORE_EMULATOR_HOST && !hasServiceAccountCredentials()) {
      throw new VaultServiceError(
        'Firebase Admin credentials unavailable; cannot reject withdrawal.',
        503,
        'FIRESTORE_UNAVAILABLE'
      );
    }

    const adminDb = getAdminFirestore();
    const vaultRef = adminDb.collection('sharedVaults').doc(vaultId);
    const reqRef = vaultRef.collection('withdrawalRequests').doc(withdrawalRequestId);

    return adminDb.runTransaction(async (tx) => {
      const vaultSnap = await tx.get(vaultRef);
      if (!vaultSnap.exists) {
        throw new VaultServiceError('Vault not found', 404, 'VAULT_NOT_FOUND');
      }
      const vault = vaultSnap.data() as JointVault;
      if (vault.status !== 'active') {
        throw new VaultServiceError('Cannot reject withdrawal on an archived vault', 400, 'VAULT_ARCHIVED');
      }

      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists) {
        throw new VaultServiceError('Withdrawal request not found', 404, 'WITHDRAWAL_NOT_FOUND');
      }
      const existing = reqSnap.data() as VaultWithdrawalRequest;

      if (existing.requestedByUid === rejecterUser.id) {
        throw new VaultServiceError(
          'Use cancel to withdraw your own pending request.',
          403,
          'SELF_REJECTION_FORBIDDEN'
        );
      }
      if (existing.status !== 'pending') {
        throw new VaultServiceError(
          `Withdrawal request is already ${existing.status}.`,
          409,
          'INVALID_STATUS_TRANSITION'
        );
      }

      const membersSnap = await tx.get(vaultRef.collection('members'));
      const activeMembers = membersSnap.docs
        .map((d) => d.data() as VaultMember)
        .filter((m) => m.status === 'active');
      const activeUids = new Set(activeMembers.map((m) => m.uid));
      if (!activeUids.has(rejecterUser.id) || !(vault.memberUids || []).includes(rejecterUser.id)) {
        throw new VaultServiceError('User is not an active member of this vault', 403, 'NOT_A_MEMBER');
      }

      const nowIso = new Date().toISOString();
      const memberInfo = activeMembers.find((m) => m.uid === rejecterUser.id);
      const rejectedByName = rejecterUser.name || memberInfo?.name || 'Partner';
      const rejectionReason = typeof data?.reason === 'string' && data.reason.trim() ? data.reason.trim().slice(0, 512) : undefined;

      const updated: VaultWithdrawalRequest = {
        ...existing,
        status: 'rejected',
        rejectedByUid: rejecterUser.id,
        rejectedByName,
        rejectedAt: nowIso,
        ...(rejectionReason ? { rejectionReason } : {}),
        updatedAt: nowIso,
      };

      const actId = `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const activity: VaultActivity = {
        id: actId,
        vaultId,
        actorUid: rejecterUser.id,
        actorName: rejectedByName,
        type: 'withdrawal_rejected',
        title: 'Withdrawal Rejected',
        description: `${rejectedByName} rejected ${existing.requestedByName}'s withdrawal${rejectionReason ? `: ${rejectionReason}` : ''}`,
        amountPaise: existing.amountPaise,
        timestamp: nowIso,
        metadata: {
          withdrawalRequestId,
          requestedByUid: existing.requestedByUid,
          rejectedByUid: rejecterUser.id,
        },
      };

      tx.set(reqRef, updated, { merge: false });
      tx.set(vaultRef.collection('activity').doc(actId), activity, { merge: false });
      tx.update(vaultRef, { updatedAt: nowIso });

      return updated;
    }).then((updated) => {
      if (updated.rejectedByUid && updated.requestedByUid !== updated.rejectedByUid) {
        void smartNotificationService
          .dispatchNotification({
            ownerUid: updated.requestedByUid,
            actorUid: updated.rejectedByUid,
            actorName: updated.rejectedByName || 'Your partner',
            category: 'finance',
            eventType: 'couple_vault_withdrawal_rejected',
            title: 'Vault Withdrawal Rejected',
            body: `${updated.rejectedByName || 'Your partner'} declined your Couple Vault withdrawal request.`,
            severity: 'danger',
            targetTab: 'vaults',
            targetSubId: vaultId,
            idempotencyKey: `vault_wdr_rej:${updated.id}`,
          })
          .catch(() => {});
      }
      return updated;
    });
  }

  public async cancelWithdrawalRequest(
    vaultId: string,
    withdrawalRequestId: string,
    actorUser: { id: string; name?: string; isGuest?: boolean }
  ): Promise<VaultWithdrawalRequest> {
    if (actorUser.isGuest) {
      return dbService.cancelVaultWithdrawalRequest(vaultId, withdrawalRequestId, actorUser);
    }

    if (!process.env.FIRESTORE_EMULATOR_HOST && !hasServiceAccountCredentials()) {
      throw new VaultServiceError(
        'Firebase Admin credentials unavailable; cannot cancel withdrawal.',
        503,
        'FIRESTORE_UNAVAILABLE'
      );
    }

    const adminDb = getAdminFirestore();
    const vaultRef = adminDb.collection('sharedVaults').doc(vaultId);
    const reqRef = vaultRef.collection('withdrawalRequests').doc(withdrawalRequestId);

    return adminDb.runTransaction(async (tx) => {
      const vaultSnap = await tx.get(vaultRef);
      if (!vaultSnap.exists) {
        throw new VaultServiceError('Vault not found', 404, 'VAULT_NOT_FOUND');
      }
      const vault = vaultSnap.data() as JointVault;
      if (vault.status !== 'active') {
        throw new VaultServiceError('Cannot cancel withdrawal on an archived vault', 400, 'VAULT_ARCHIVED');
      }

      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists) {
        throw new VaultServiceError('Withdrawal request not found', 404, 'WITHDRAWAL_NOT_FOUND');
      }
      const existing = reqSnap.data() as VaultWithdrawalRequest;

      if (existing.requestedByUid !== actorUser.id) {
        throw new VaultServiceError(
          'Only the requesting partner can cancel this withdrawal request.',
          403,
          'FORBIDDEN'
        );
      }
      if (existing.status !== 'pending') {
        throw new VaultServiceError(
          `Withdrawal request is already ${existing.status}.`,
          409,
          'INVALID_STATUS_TRANSITION'
        );
      }

      const membersSnap = await tx.get(vaultRef.collection('members'));
      const activeMembers = membersSnap.docs
        .map((d) => d.data() as VaultMember)
        .filter((m) => m.status === 'active');
      const activeUids = new Set(activeMembers.map((m) => m.uid));
      if (!activeUids.has(actorUser.id) || !(vault.memberUids || []).includes(actorUser.id)) {
        throw new VaultServiceError('User is not an active member of this vault', 403, 'NOT_A_MEMBER');
      }

      const nowIso = new Date().toISOString();
      const updated: VaultWithdrawalRequest = {
        ...existing,
        status: 'cancelled',
        cancelledByUid: actorUser.id,
        cancelledAt: nowIso,
        updatedAt: nowIso,
      };

      const actId = `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const activity: VaultActivity = {
        id: actId,
        vaultId,
        actorUid: actorUser.id,
        actorName: actorUser.name || existing.requestedByName,
        type: 'withdrawal_cancelled',
        title: 'Withdrawal Cancelled',
        description: `${existing.requestedByName} cancelled their withdrawal request`,
        amountPaise: existing.amountPaise,
        timestamp: nowIso,
        metadata: {
          withdrawalRequestId,
          requestedByUid: existing.requestedByUid,
        },
      };

      tx.set(reqRef, updated, { merge: false });
      tx.set(vaultRef.collection('activity').doc(actId), activity, { merge: false });
      tx.update(vaultRef, { updatedAt: nowIso });

      return { updated, memberUids: vault.memberUids };
    }).then(({ updated, memberUids }) => {
      const recipients = (memberUids || []).filter((uid: string) => uid && uid !== updated.cancelledByUid);
      for (const recipientUid of recipients) {
        void smartNotificationService
          .dispatchNotification({
            ownerUid: recipientUid,
            actorUid: updated.cancelledByUid,
            actorName: updated.requestedByName || 'Your partner',
            category: 'finance',
            eventType: 'couple_vault_withdrawal_cancelled',
            title: 'Vault Withdrawal Cancelled',
            body: `${updated.requestedByName || 'Your partner'} cancelled their Couple Vault withdrawal request.`,
            severity: 'info',
            targetTab: 'vaults',
            targetSubId: vaultId,
            idempotencyKey: `vault_wdr_cancel:${updated.id}:${recipientUid}`,
          })
          .catch(() => {});
      }
      return updated;
    });
  }
}

export const vaultBackendService = new VaultBackendService();
