import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}
if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: { localStorage: Storage } }).window = {
    localStorage: globalThis.localStorage,
  };
}

import { clientDataCache } from '../src/lib/dataCache.ts';
import { loadOpportunityStore, saveOpportunityStore } from '../src/lib/opportunity/opportunityEngine.ts';
import { loadDiaryStore, saveDiaryStore } from '../src/lib/diary/diaryEngine.ts';
import { loadWeeklyReviewNotes, saveWeeklyReviewNotes } from '../src/lib/lifeReviewEngine.ts';
import {
  previewFullWorkspaceRestoreDryRun,
  type FullWorkspaceBackupPayload,
} from '../src/lib/fullWorkspaceBackup.ts';

describe('Security, Privacy & Account Isolation', () => {
  it('flushes ClientDataCache completely on user switch and logout', () => {
    clientDataCache.setActiveUser('user_alpha');
    clientDataCache.setTasks([{ id: 'alpha_task' } as never]);
    assert.equal(clientDataCache.getTasks()?.length, 1);

    // Switch to User B -> User A cache must be cleared
    clientDataCache.setActiveUser('user_beta');
    assert.equal(clientDataCache.getTasks(), null);

    // Logout
    clientDataCache.setTasks([{ id: 'beta_task' } as never]);
    clientDataCache.setActiveUser(null);
    clientDataCache.clear();
    assert.equal(clientDataCache.getTasks(), null);
  });

  it('isolates Opportunity, Diary, and Weekly Review stores strictly by UID', () => {
    const oppA = loadOpportunityStore('uid_a');
    oppA.opportunities.push({ id: 'opp_a', title: 'Secret A' } as never);
    saveOpportunityStore('uid_a', oppA);

    const diaryA = loadDiaryStore('uid_a');
    diaryA.entries.push({ id: 'diary_a', title: 'Private Diary A' } as never);
    saveDiaryStore('uid_a', diaryA);

    saveWeeklyReviewNotes('uid_a', {
      weekKey: '2026-12-28',
      nextWeekPriorities: 'Private Priority A',
      userReflection: 'Private Reflection A',
      updatedAt: '',
    });

    assert.equal(loadOpportunityStore('uid_b').opportunities.length, 0);
    assert.equal(loadDiaryStore('uid_b').entries.length, 0);
    assert.equal(loadWeeklyReviewNotes('uid_b', '2026-12-28').userReflection, '');
  });

  it('blocks restoring a backup owned by another user UID', () => {
    const backupOwnedByA: FullWorkspaceBackupPayload = {
      schema: 'focusflow_full_backup_v2',
      exportedAt: '2026-12-29T00:00:00.000Z',
      manifest: {
        schemaVersion: 2,
        exportedAt: '2026-12-29T00:00:00.000Z',
        ownerUid: 'uid_owner_a',
        categories: [],
        recordCounts: {},
        checksum: 'invalid_for_b',
        completenessStatus: 'complete',
        unavailableCategories: [],
        memoryBackupPolicy: 'excluded_use_encrypted_memory_backup',
      },
      localStorageSnapshot: {},
      workspaceData: {
        tasks: [],
        incomes: [],
        expenses: [],
        bills: [],
        envelopes: [],
        subscriptions: [],
        habits: [],
        timeBlocks: [],
        studySubjects: [],
        studyTopics: [],
        studyExams: [],
      },
    };

    const dryRun = previewFullWorkspaceRestoreDryRun(backupOwnedByA, 'uid_owner_b', {});
    assert.equal(dryRun.ownerMatches, false);
    assert.equal(dryRun.valid, false);
  });

  it('verifies AppContext clearUserScopedState clears notification caches and firestore.rules stays fail-closed', () => {
    const ctxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');
    assert.match(ctxSrc, /localStorage\.removeItem\('focusflow_read_notifications'\)/);
    assert.match(ctxSrc, /localStorage\.removeItem\('focusflow_dismissed_notifications'\)/);
    assert.match(ctxSrc, /localStorage\.removeItem\('focusflow_snoozed_notifications'\)/);

    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    assert.match(rulesSrc, /allow read, write: if false;/);
    assert.match(rulesSrc, /isOwner\(userId\)/);
  });
});
