import crypto from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import {
  deleteFirebaseUserWithServiceAccount,
  getAdminFirestore,
  getFirebaseAdminApp,
  lookupFirebaseUserWithServiceAccount,
  revokeRefreshTokensWithServiceAccount,
} from '../firebaseAdmin.js';
import { dbService } from '../db.js';
import { emailNotificationService } from './emailNotificationService.js';

export const DELETED_USER_LABEL = 'Deleted User';

export interface DeletionStepResult {
  step: string;
  ok: boolean;
  detail?: string;
}

export interface AccountDeletionResult {
  deleted: boolean;
  deletionId: string;
  completedAt: string;
  steps: DeletionStepResult[];
  confirmationEmailStatus: string;
}

export interface AccountDeletionDeps {
  db?: Firestore;
  lookupUser?: typeof lookupFirebaseUserWithServiceAccount;
  deleteAuthUser?: typeof deleteFirebaseUserWithServiceAccount;
  revokeTokens?: typeof revokeRefreshTokensWithServiceAccount;
  sendConfirmationEmail?: typeof emailNotificationService.sendEmail;
  deleteStoragePrefix?: (prefix: string) => Promise<void>;
}

/**
 * Decision 1 — Complete Permanent Account Deletion (NO 30-day recovery / NO grace period).
 *
 * Critical Shared-Data Rule:
 * - NEVER cascade-delete Couple Vaults, shared transactions, Study Squads, group activity,
 *   or other members' records when one participant deletes their account.
 * - Replace the deleted user's identity in shared contexts with "Deleted User" and strip
 *   their original name, email, and avatar while preserving shared records and history.
 */
export async function permanentlyDeleteAccount(
  uid: string,
  confirmationPhrase: string,
  deps: AccountDeletionDeps = {}
): Promise<AccountDeletionResult> {
  const cleanUid = uid.trim();
  if (!cleanUid) {
    throw new Error('Authenticated user ID is required.');
  }
  if (confirmationPhrase !== 'DELETE PERMANENTLY') {
    throw new Error('Confirmation phrase must be exactly "DELETE PERMANENTLY".');
  }

  const db = deps.db ?? getAdminFirestore();
  const lookupUser = deps.lookupUser ?? lookupFirebaseUserWithServiceAccount;
  const deleteAuthUser = deps.deleteAuthUser ?? deleteFirebaseUserWithServiceAccount;
  const revokeTokens = deps.revokeTokens ?? revokeRefreshTokensWithServiceAccount;
  const sendEmail = deps.sendConfirmationEmail ?? ((input) => emailNotificationService.sendEmail(input));
  const deleteStoragePrefix =
    deps.deleteStoragePrefix ??
    (async (prefix: string) => {
      const app = getFirebaseAdminApp();
      const bucketName = app.options.storageBucket?.trim();
      if (!bucketName) {
        // Bucket explicitly not configured in this project/environment.
        return;
      }
      const bucket = getStorage(app).bucket(bucketName);
      try {
        await bucket.deleteFiles({ prefix });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        // Only ignore explicit "no such bucket" / "not found" errors; rethrow real deletion failures!
        if (/not found|no such bucket|404/i.test(msg)) {
          return;
        }
        throw err;
      }
    });

  const deletionId = `del_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const uidHash = crypto.createHash('sha256').update(cleanUid).digest('hex').slice(0, 32);
  const tombstoneId = `deleted_${uidHash.slice(0, 16)}`;
  const completedAt = new Date().toISOString();
  const steps: DeletionStepResult[] = [];
  let confirmationEmailStatus = 'skipped_no_email';

  // 1. Read user's email & achievement passport token BEFORE deleting user document
  let userEmail: string | null = null;
  let userEmailVerified = false;
  let focusFlowId: string | null = null;
  let passportTokenHash: string | null = null;

  try {
    const authUser = await lookupUser(cleanUid).catch(() => null);
    if (authUser?.email) {
      userEmail = authUser.email;
      userEmailVerified = Boolean(authUser.emailVerified);
    }
    const [userSnap, passportSnap] = await Promise.all([
      db.collection('users').doc(cleanUid).get(),
      db.collection('users').doc(cleanUid).collection('privateSettings').doc('achievementPassport').get(),
    ]);
    if (userSnap.exists) {
      const uData = userSnap.data() as Record<string, unknown>;
      if (typeof uData.focusFlowId === 'string') focusFlowId = uData.focusFlowId;
      if (!userEmail && typeof uData.email === 'string') userEmail = uData.email;
    }
    if (passportSnap.exists) {
      const pData = passportSnap.data() as Record<string, unknown>;
      if (typeof pData.tokenHash === 'string') passportTokenHash = pData.tokenHash;
    }
    steps.push({ step: 'read_metadata', ok: true });
  } catch (err) {
    steps.push({ step: 'read_metadata', ok: false, detail: err instanceof Error ? err.message : 'failed' });
  }

  // 2. Anonymize & preserve SHARED DATA (Couple Vaults, Study Squads, Study DMs)
  try {
    await anonymizeSharedVaultsForDeletedUser(db, cleanUid, tombstoneId, completedAt);
    steps.push({ step: 'anonymize_shared_vaults', ok: true });
  } catch (err) {
    steps.push({ step: 'anonymize_shared_vaults', ok: false, detail: err instanceof Error ? err.message : 'failed' });
  }

  try {
    await anonymizeStudySquadsForDeletedUser(db, cleanUid, tombstoneId, completedAt);
    steps.push({ step: 'anonymize_study_squads', ok: true });
  } catch (err) {
    steps.push({ step: 'anonymize_study_squads', ok: false, detail: err instanceof Error ? err.message : 'failed' });
  }

  try {
    await anonymizeStudyDmsForDeletedUser(db, cleanUid, tombstoneId);
    steps.push({ step: 'anonymize_study_dms', ok: true });
  } catch (err) {
    steps.push({ step: 'anonymize_study_dms', ok: false, detail: err instanceof Error ? err.message : 'failed' });
  }

  // Anonymize local fallback JSON DB shared records as well (idempotent)
  try {
    anonymizeLocalDbSharedDataForDeletedUser(cleanUid, tombstoneId, completedAt);
    steps.push({ step: 'anonymize_local_db', ok: true });
  } catch (err) {
    steps.push({ step: 'anonymize_local_db', ok: false, detail: err instanceof Error ? err.message : 'failed' });
  }

  // 3. Delete top-level personal lookup / public docs (idempotent)
  try {
    if (passportTokenHash) {
      await db.collection('publicAchievementPassports').doc(passportTokenHash).delete();
    }
    if (focusFlowId) {
      await db.collection('focusFlowIdIndex').doc(focusFlowId).delete();
    }
    // Defensive query in case focusFlowId field wasn't present on user doc
    const ffidMatches = await db.collection('focusFlowIdIndex').where('uid', '==', cleanUid).get();
    for (const d of ffidMatches.docs) await d.ref.delete();

    await db.collection('leaderboard_profiles').doc(cleanUid).delete();

    const [wbCodes, wbTokens, driveOps, oauthStates] = await Promise.all([
      db.collection('wellbeing_connect_codes').where('ownerUid', '==', cleanUid).get(),
      db.collection('wellbeing_device_tokens').where('ownerUid', '==', cleanUid).get(),
      db.collection('driveIdempotency').where('ownerUid', '==', cleanUid).get(),
      db.collection('oauth_states').where('userId', '==', cleanUid).get(),
    ]);
    for (const colSnap of [wbCodes, wbTokens, driveOps, oauthStates]) {
      for (const doc of colSnap.docs) await doc.ref.delete();
    }
    steps.push({ step: 'delete_top_level_personal_docs', ok: true });
  } catch (err) {
    steps.push({
      step: 'delete_top_level_personal_docs',
      ok: false,
      detail: err instanceof Error ? err.message : 'failed',
    });
  }

  // 4. Delete Firebase Storage objects under users/{uid}/
  try {
    await deleteStoragePrefix(`users/${cleanUid}/`);
    steps.push({ step: 'delete_storage_objects', ok: true });
  } catch (err) {
    steps.push({
      step: 'delete_storage_objects',
      ok: false,
      detail: err instanceof Error ? err.message : 'failed',
    });
  }

  // 5. Send mandatory permanent account deletion confirmation email BEFORE purging user doc/auth
  if (userEmail) {
    try {
      const emailRes = await sendEmail({
        ownerUid: cleanUid,
        toEmail: userEmail,
        emailVerified: userEmailVerified,
        templateKey: 'account_deletion_confirmation',
        context: {
          title: 'Your FocusFlow Account Has Been Permanently Deleted',
          message:
            'Your permanent account deletion request has been processed immediately with no recovery period. Your personal profile, private data, tokens, and sessions have been removed. Shared records (such as Couple Vaults and Study Squads) remain preserved for other participants with your identity replaced by "Deleted User".',
          categoryLabel: 'Account Security',
          highlightValue: 'PERMANENTLY DELETED',
          deepLinkUrl: '/',
        },
        idempotencyKey: `account_deleted:${uidHash}:${completedAt.slice(0, 10)}`,
        mandatory: true,
      });
      confirmationEmailStatus = emailRes.status;
      steps.push({ step: 'send_confirmation_email', ok: true, detail: emailRes.status });
    } catch (err) {
      confirmationEmailStatus = 'failed';
      steps.push({
        step: 'send_confirmation_email',
        ok: false,
        detail: err instanceof Error ? err.message : 'failed',
      });
    }
  }

  // 6. Cancel pending/queued email digest jobs, revoke refresh tokens & permanently delete users/{uid}
  try {
    await emailNotificationService.cancelPendingEmailsForUser(cleanUid).catch(() => {});
    await revokeTokens(cleanUid).catch(() => {});
    if (typeof (db as { recursiveDelete?: unknown }).recursiveDelete === 'function') {
      await db.recursiveDelete(db.collection('users').doc(cleanUid));
    } else {
      await db.collection('users').doc(cleanUid).delete();
    }
    steps.push({ step: 'delete_user_firestore_tree', ok: true });
  } catch (err) {
    steps.push({
      step: 'delete_user_firestore_tree',
      ok: false,
      detail: err instanceof Error ? err.message : 'failed',
    });
  }

  // 7. Permanently delete Firebase Auth user account (idempotent)
  try {
    const authDel = await deleteAuthUser(cleanUid);
    steps.push({
      step: 'delete_firebase_auth_account',
      ok: true,
      detail: authDel.alreadyMissing ? 'already_deleted' : 'deleted',
    });
  } catch (err) {
    steps.push({
      step: 'delete_firebase_auth_account',
      ok: false,
      detail: err instanceof Error ? err.message : 'failed',
    });
  }

  // 8. Non-PII deletion audit record (retains NO email, NO name, NO raw UID)
  // Critical C fix: treat EVERY data-removal, storage, and shared-anonymization step as critical.
  const CRITICAL_STEPS = new Set([
    'read_metadata',
    'anonymize_shared_vaults',
    'anonymize_study_squads',
    'anonymize_study_dms',
    'anonymize_local_db',
    'delete_top_level_personal_docs',
    'delete_storage_objects',
    'delete_user_firestore_tree',
    'delete_firebase_auth_account',
  ]);
  const criticalFailed = steps.some((s) => !s.ok && CRITICAL_STEPS.has(s.step));
  try {
    await db.collection('account_deletion_audit').doc(deletionId).set({
      deletionId,
      uidHash,
      completedAt,
      status: criticalFailed ? 'partial_retry_needed' : 'completed',
      steps,
      confirmationEmailStatus,
    });
  } catch {
    // non-fatal
  }

  return {
    deleted: !criticalFailed,
    deletionId,
    completedAt,
    steps,
    confirmationEmailStatus,
  };
}

async function anonymizeSharedVaultsForDeletedUser(
  db: Firestore,
  uid: string,
  tombstoneId: string,
  nowIso: string
): Promise<void> {
  const vaultSnap = await db.collection('sharedVaults').where('memberUids', 'array-contains', uid).get();
  for (const vaultDoc of vaultSnap.docs) {
    const vault = vaultDoc.data() as Record<string, unknown>;
    const memberUids = Array.isArray(vault.memberUids) ? (vault.memberUids as string[]) : [];
    const remaining = memberUids.filter((m) => m !== uid);

    const updates: Record<string, unknown> = {
      memberUids: remaining,
      updatedAt: nowIso,
    };
    if (vault.createdBy === uid) {
      updates.createdBy = remaining.length > 0 ? remaining[0] : tombstoneId;
    }
    if (remaining.length === 1) {
      updates.targetRatio = { [remaining[0]]: 100 };
    } else if (remaining.length === 0) {
      // Preserve vault ledger as archived rather than destroying historical financial records
      updates.status = 'archived';
      updates.archivedAt = nowIso;
    }
    await vaultDoc.ref.set(updates, { merge: true });

    // Anonymize member record (replace raw UID, strip name, email, avatar)
    await vaultDoc.ref.collection('members').doc(uid).set(
      {
        uid: tombstoneId,
        name: DELETED_USER_LABEL,
        email: '',
        avatarUrl: '',
        status: 'left',
        isDeletedUser: true,
        leftAt: nowIso,
      },
      { merge: true }
    );

    // Anonymize contributions (replace raw UID & name with tombstone)
    const contribs = await vaultDoc.ref.collection('contributions').where('contributedByUid', '==', uid).get();
    for (const c of contribs.docs) {
      await c.ref.set({ contributedByUid: tombstoneId, contributorName: DELETED_USER_LABEL }, { merge: true });
    }

    // Anonymize expenses (replace raw UID & name with tombstone)
    const expenses = await vaultDoc.ref.collection('expenses').where('paidByUid', '==', uid).get();
    for (const e of expenses.docs) {
      await e.ref.set({ paidByUid: tombstoneId, payerName: DELETED_USER_LABEL }, { merge: true });
    }

    // Anonymize activity (replace raw UID & name with tombstone)
    const acts = await vaultDoc.ref.collection('activity').where('actorUid', '==', uid).get();
    for (const a of acts.docs) {
      await a.ref.set({ actorUid: tombstoneId, actorName: DELETED_USER_LABEL }, { merge: true });
    }

    // Anonymize withdrawal requests & cancel pending ones created by deleted user
    const reqs = await vaultDoc.ref.collection('withdrawalRequests').get();
    for (const r of reqs.docs) {
      const data = r.data() as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (data.requestedByUid === uid) {
        patch.requestedByUid = tombstoneId;
        patch.requesterName = DELETED_USER_LABEL;
        if (data.status === 'pending') {
          patch.status = 'cancelled';
          patch.cancelledAt = nowIso;
          patch.cancelReason = 'Requester account permanently deleted';
        }
      }
      if (data.approvedByUid === uid) {
        patch.approvedByUid = tombstoneId;
        patch.approverName = DELETED_USER_LABEL;
      }
      if (data.rejectedByUid === uid) {
        patch.rejectedByUid = tombstoneId;
        patch.rejectorName = DELETED_USER_LABEL;
      }
      if (Object.keys(patch).length > 0) await r.ref.set(patch, { merge: true });
    }

    // Revoke pending vault invitations created by deleted user & anonymize historical ones
    const invs = await vaultDoc.ref.collection('invitations').where('invitedByUid', '==', uid).get();
    for (const inv of invs.docs) {
      const d = inv.data() as Record<string, unknown>;
      await inv.ref.set(
        {
          invitedByUid: tombstoneId,
          invitedByName: DELETED_USER_LABEL,
          ...(d.status === 'pending' ? { status: 'revoked', revokedAt: nowIso } : {}),
        },
        { merge: true }
      );
    }
  }

  // Top-level vaultInvitations created by deleted user
  const topInvs = await db.collection('vaultInvitations').where('invitedByUid', '==', uid).get();
  for (const inv of topInvs.docs) {
    const d = inv.data() as Record<string, unknown>;
    await inv.ref.set(
      {
        invitedByUid: tombstoneId,
        invitedByName: DELETED_USER_LABEL,
        ...(d.status === 'pending' ? { status: 'revoked', revokedAt: nowIso } : {}),
      },
      { merge: true }
    );
  }
}

async function anonymizeStudySquadsForDeletedUser(
  db: Firestore,
  uid: string,
  tombstoneId: string,
  nowIso: string
): Promise<void> {
  const squads = await db.collection('study_squads').where('memberUids', 'array-contains', uid).get();
  for (const sqDoc of squads.docs) {
    const sq = sqDoc.data() as Record<string, unknown>;
    const members = Array.isArray(sq.memberUids) ? (sq.memberUids as string[]) : [];
    const remaining = members.filter((m) => m !== uid);

    // Anonymize messages while preserving full shared chat history (replace raw senderId with tombstone)
    const msgs = await sqDoc.ref.collection('messages').where('senderId', '==', uid).get();
    for (const m of msgs.docs) {
      const mData = m.data() as Record<string, unknown>;
      const patch: Record<string, unknown> = {
        senderId: tombstoneId,
        senderName: DELETED_USER_LABEL,
        senderAvatar: '',
      };
      if (mData.reactionUsers && typeof mData.reactionUsers === 'object') {
        const cleanedReactions: Record<string, unknown> = {};
        for (const [emoji, users] of Object.entries(mData.reactionUsers as Record<string, unknown>)) {
          if (Array.isArray(users)) {
            cleanedReactions[emoji] = users.map((u) => (u === uid ? tombstoneId : u));
          } else {
            cleanedReactions[emoji] = users;
          }
        }
        patch.reactionUsers = cleanedReactions;
      }
      await m.ref.set(patch, { merge: true });
    }
    await sqDoc.ref.collection('typing').doc(uid).delete().catch(() => {});

    // Critical B fix: NEVER delete shared Study Squads or invites — archive & anonymize when last member leaves!
    if (remaining.length === 0) {
      const invites = await db.collection('squad_invites').where('squadId', '==', sqDoc.id).get();
      for (const inv of invites.docs) {
        await inv.ref.set(
          { status: 'revoked', revokedAt: nowIso, ownerUid: tombstoneId },
          { merge: true }
        );
      }
      await sqDoc.ref.set(
        {
          memberUids: [],
          ownerUid: tombstoneId,
          status: 'archived',
          archivedAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } else {
      const updates: Record<string, unknown> = {
        memberUids: remaining,
        updatedAt: nowIso,
      };
      if (sq.ownerUid === uid) {
        updates.ownerUid = remaining[0];
        const invites = await db.collection('squad_invites').where('squadId', '==', sqDoc.id).get();
        for (const inv of invites.docs) {
          await inv.ref.set({ ownerUid: remaining[0] }, { merge: true });
        }
      }
      await sqDoc.ref.set(updates, { merge: true });
    }
  }
}

async function anonymizeStudyDmsForDeletedUser(
  db: Firestore,
  uid: string,
  tombstoneId: string
): Promise<void> {
  const dms = await db.collection('study_dms').where('participantUids', 'array-contains', uid).get();
  for (const dmDoc of dms.docs) {
    const dmData = dmDoc.data() as Record<string, unknown>;
    if (Array.isArray(dmData.participantUids)) {
      await dmDoc.ref.set(
        {
          participantUids: (dmData.participantUids as string[]).map((p) => (p === uid ? tombstoneId : p)),
        },
        { merge: true }
      );
    }
    const msgs = await dmDoc.ref.collection('messages').where('senderId', '==', uid).get();
    for (const m of msgs.docs) {
      await m.ref.set(
        { senderId: tombstoneId, senderName: DELETED_USER_LABEL, senderAvatar: '' },
        { merge: true }
      );
    }
    await dmDoc.ref.collection('typing').doc(uid).delete().catch(() => {});
  }
}

function anonymizeLocalDbSharedDataForDeletedUser(
  uid: string,
  tombstoneId: string,
  nowIso: string
): void {
  const raw = dbService.getRaw() as unknown as Record<string, any>;
  if (!raw) return;

  if (Array.isArray(raw.users)) {
    raw.users = raw.users.filter((u: any) => u.id !== uid);
  }
  if (Array.isArray(raw.userSettings)) {
    raw.userSettings = raw.userSettings.filter((s: any) => s.userId !== uid);
  }
  if (Array.isArray(raw.userPrivacySettings)) {
    raw.userPrivacySettings = raw.userPrivacySettings.filter((p: any) => p.userId !== uid);
  }
  if (Array.isArray(raw.studyChatMessages)) {
    raw.studyChatMessages = raw.studyChatMessages.map((m: any) =>
      m.senderId === uid
        ? { ...m, senderId: tombstoneId, senderName: DELETED_USER_LABEL, senderAvatar: '' }
        : m
    );
  }
  if (Array.isArray(raw.socialActivities)) {
    raw.socialActivities = raw.socialActivities.map((a: any) =>
      a.userId === uid
        ? { ...a, userId: tombstoneId, userName: DELETED_USER_LABEL, userAvatar: '' }
        : a
    );
  }
  if (Array.isArray(raw.groupSessions)) {
    raw.groupSessions = raw.groupSessions.map((gs: any) => ({
      ...gs,
      participantIds: Array.isArray(gs.participantIds)
        ? gs.participantIds.filter((pid: string) => pid !== uid)
        : [],
      ...(gs.hostId === uid ? { hostId: tombstoneId, hostName: DELETED_USER_LABEL } : {}),
    }));
  }
  if (Array.isArray(raw.squadMembers)) {
    raw.squadMembers = raw.squadMembers.filter((m: any) => m.userId !== uid);
  }
  if (Array.isArray(raw.vaultWithdrawalRequests)) {
    raw.vaultWithdrawalRequests = raw.vaultWithdrawalRequests.map((r: any) =>
      r.requestedByUid === uid
        ? {
            ...r,
            requestedByUid: tombstoneId,
            requesterName: DELETED_USER_LABEL,
            ...(r.status === 'pending' ? { status: 'cancelled', cancelledAt: nowIso } : {}),
          }
        : r
    );
  }
}
