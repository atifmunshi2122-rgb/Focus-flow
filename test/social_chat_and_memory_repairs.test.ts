import test from 'node:test';
import assert from 'node:assert/strict';
import * as socialService from '../server/socialService.ts';
import {
  checkAndRecordStudyChatRateLimit,
  mergeAuthoritativeWithUnsyncedLocal,
} from '../src/lib/studyChatService.ts';
import { applyDriveRestoreStrategy } from '../src/features/personal-memory/gatekeeper/driveMemoryBackupService.ts';
import { buildVerifiedBackupEnvelope } from '../src/features/personal-memory/gatekeeper/memoryIntegrity.ts';
import type { DatabaseSchema } from '../server/db.ts';
import type { StudyChatMessage } from '../src/features/social/squad-types.ts';

function makeMinimalDb(): DatabaseSchema {
  return {
    users: [
      { id: 'u_owner', name: 'Owner', email: 'owner@test.com', createdAt: '2027-01-01T00:00:00.000Z', lastActiveAt: new Date().toISOString() } as any,
      { id: 'u_member', name: 'Member', email: 'member@test.com', createdAt: '2027-01-01T00:00:00.000Z', lastActiveAt: new Date(Date.now() - 3600_000).toISOString() } as any,
    ],
    socialSquads: [],
    squadMembers: [],
    squadInvitations: [],
    groupSessions: [],
    studyChatMessages: [],
    socialNotifications: [],
    socialActivities: [],
    socialFriendships: [],
    socialBlocks: [],
    socialPrivacySettings: {},
    gamificationProfiles: [],
  } as unknown as DatabaseSchema;
}

test('P1 Fix 1 & Legacy Room Chat: Squad removal revokes active session access & room auth checks both squad and room', () => {
  const db = makeMinimalDb();
  const squad = socialService.createSocialSquad(db, 'u_owner', {
    name: 'Private Study Squad',
    privacy: 'private',
  });
  db.squadMembers!.push({
    squadId: squad.id,
    userId: 'u_member',
    role: 'member',
    joinedAt: Date.now(),
  });
  squad.memberCount = 2;

  const session = socialService.createGroupStudySession(db, 'u_owner', {
    roomId: 'room_squad_1',
    squadId: squad.id,
    durationSeconds: 1500,
  });
  socialService.transitionGroupStudySession(db, 'u_member', session.id, 'join');
  assert.ok(session.participantIds.includes('u_member'));

  // Member can send chat while in squad
  const msg = socialService.sendChatMessage(db, 'u_member', {
    squadId: squad.id,
    roomId: session.id,
    text: 'Hello squad',
  });

  // Remove member from squad -> removed from active session participantIds & denied room chat/reactions
  socialService.manageSocialSquadMember(db, 'u_owner', squad.id, 'u_member', 'remove');
  assert.equal(session.participantIds.includes('u_member'), false);
  assert.throws(
    () => socialService.sendChatMessage(db, 'u_member', { roomId: session.id, text: 'Sneaky' }),
    /Unauthorized/i
  );
  assert.throws(
    () => socialService.reactToChatMessage(db, 'u_member', msg.id, '👍'),
    /Unauthorized/i
  );
});

test('P3 Fix 6: Social profile isOnline reflects real recent activity, not static privacy toggle', () => {
  const db = makeMinimalDb();
  socialService.updateUserPrivacy(db, 'u_owner', { showOnlineStatus: true });
  socialService.updateUserPrivacy(db, 'u_member', { showOnlineStatus: true });

  const res = socialService.searchSocialUsers(db, 'u_owner', '', 1, 10);
  const staleProfile = res.users.find((u) => u.userId === 'u_member');
  assert.equal(staleProfile?.isOnline, false);
});

test('P1 Fix 3 & P2 Fix 4: Study Chat preserves pending/failed local messages across snapshots and enforces 8/15s rate limit', () => {
  const remote: StudyChatMessage[] = [
    {
      id: 'm1',
      senderId: 'u1',
      senderName: 'A',
      text: 'Remote',
      createdAt: 1000,
      syncStatus: 'synced',
    },
  ];
  const local: StudyChatMessage[] = [
    ...remote,
    {
      id: 'm2_failed',
      senderId: 'u1',
      senderName: 'A',
      text: 'Offline failed msg',
      createdAt: 2000,
      syncStatus: 'failed',
      syncError: 'network',
    },
  ];
  const merged = mergeAuthoritativeWithUnsyncedLocal(remote, local);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].id, 'm2_failed');
  assert.equal(merged[1].syncStatus, 'failed');

  const sender = `rate_test_${Date.now()}`;
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 8; i++) {
    checkAndRecordStudyChatRateLimit(sender, t0 + i * 100);
  }
  assert.throws(
    () => checkAndRecordStudyChatRateLimit(sender, t0 + 1000),
    /Rate limit exceeded/i
  );
  // Allowed again after 15s window passes
  assert.doesNotThrow(() => checkAndRecordStudyChatRateLimit(sender, t0 + 16_000));
});

test('P2 Fix 5: Personal Memory Replace Restore honors deletedIds tombstones and does not resurrect deleted memories', async () => {
  const uid = 'u_mem_tombstone';
  const emptyStore = {
    memories: [],
    lessons: [],
    inbox: [],
    deletedIds: [],
    settings: { retentionDays: 365 },
  } as any;

  const envelope = await buildVerifiedBackupEnvelope({
    ownerUid: uid,
    backupVersion: 1,
    memories: [
      {
        id: 'mem_keep',
        ownerUid: uid,
        title: 'Keep',
        content: 'Keep content',
        type: 'fact',
        tags: [],
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      } as any,
      {
        id: 'mem_deleted',
        ownerUid: uid,
        title: 'Deleted',
        content: 'Should not resurrect',
        type: 'fact',
        tags: [],
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      } as any,
    ],
    lessons: [],
    inbox: [],
    deletedIds: ['mem_deleted'],
  });

  const res = await applyDriveRestoreStrategy({
    authenticatedUid: uid,
    strategy: 'replace_with_remote',
    currentStore: emptyStore,
    remoteEnvelope: envelope,
  });
  assert.equal(res.mergedStore.memories.length, 1);
  assert.equal(res.mergedStore.memories[0].id, 'mem_keep');
});

test('Extra Fix: Study Chat rate limit persists across reloads via localStorage', () => {
  const store = new Map<string, string>();
  const prevStorage = (globalThis as any).localStorage;
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  try {
    const sender = `rate_reload_${Date.now()}`;
    const t0 = 1_700_000_000_000;
    // Simulate 8 messages already persisted before page reload (not in in-memory Map)
    store.set(
      `ff_study_chat_rate_v1:${sender}`,
      JSON.stringify(Array.from({ length: 8 }, (_, i) => t0 + i * 100))
    );
    assert.throws(
      () => checkAndRecordStudyChatRateLimit(sender, t0 + 1000),
      /Rate limit exceeded/i
    );
    // Allowed after 15s window passes
    assert.doesNotThrow(() => checkAndRecordStudyChatRateLimit(sender, t0 + 16_000));
  } finally {
    (globalThis as any).localStorage = prevStorage;
  }
});

test('P2 Fix: Room invitation accept atomically adds participant, enables room chat, and blocks uninvited outsider join', () => {
  const db = makeMinimalDb();
  db.users.push({
    id: 'u_outsider',
    name: 'Outsider',
    email: 'outsider@test.com',
    createdAt: '2027-01-01T00:00:00.000Z',
  } as any);

  // Host creates a non-squad study room session
  const session = socialService.createGroupStudySession(db, 'u_owner', {
    roomId: 'global_lounge',
    durationSeconds: 1500,
  });

  // Outsider without invitation cannot join or chat in the room
  assert.throws(
    () => socialService.transitionGroupStudySession(db, 'u_outsider', session.id, 'join'),
    /accepted room invitation is required/i
  );
  assert.throws(
    () => socialService.sendChatMessage(db, 'u_outsider', { roomId: session.id, text: 'Uninvited' }),
    /Unauthorized/i
  );

  // Host invites u_member -> accept atomically adds u_member to session.participantIds & enables chat
  const inv = socialService.sendRoomInvitation(db, 'u_owner', {
    roomId: session.id,
    roomName: 'Quiet Pomodoro Room',
    recipientId: 'u_member',
  });
  const accepted = socialService.respondRoomInvitation(db, 'u_member', inv.id, 'accept');
  assert.equal(accepted.status, 'accepted');
  assert.equal(session.participantIds.includes('u_member'), true);

  const chatMsg = socialService.sendChatMessage(db, 'u_member', {
    roomId: session.id,
    text: 'Joined via invite!',
  });
  assert.equal(chatMsg.senderId, 'u_member');
  const roomMessages = socialService.getChatMessages(db, 'u_member', { roomId: session.id });
  assert.equal(roomMessages.length, 1);
});
