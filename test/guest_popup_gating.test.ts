import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateSystemPopupEligibility,
  isGuestOrEmptyUid,
  isPublicPassportRoute,
} from '../src/features/gamification/systemPopup/popupEligibility.ts';
import {
  resetLaunchBriefingCoordinatorForTests,
  tryAcquireLaunchBriefingSlot,
} from '../src/features/gamification/systemPopup/dailyMissionBriefing.ts';
import {
  enqueueSystemNotification,
  loadSystemPopupState,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';

function ensureMockLocalStorage(): void {
  if (typeof (globalThis as any).localStorage === 'undefined') {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    };
  }
}

test('1. Initial guest load, reload, and public passport route navigation never allow system popups', () => {
  assert.deepEqual(
    evaluateSystemPopupEligibility({ authStatus: 'guest', firebaseUid: null, pathname: '/' }),
    { eligible: false, reason: 'guest_visitor' }
  );
  assert.deepEqual(
    evaluateSystemPopupEligibility({ authStatus: 'guest', firebaseUid: 'usr_guest', pathname: '/#study' }),
    { eligible: false, reason: 'guest_visitor' }
  );
  assert.deepEqual(
    evaluateSystemPopupEligibility({ authStatus: 'authenticated', firebaseUid: 'uid_real', pathname: '/passport/abc123' }),
    { eligible: false, reason: 'public_route' }
  );
  assert.equal(isPublicPassportRoute('/passport/token_xyz'), true);
  assert.equal(isPublicPassportRoute('/'), false);
  assert.equal(isGuestOrEmptyUid(null), true);
  assert.equal(isGuestOrEmptyUid('usr_guest'), true);
  assert.equal(isGuestOrEmptyUid('gst_session_1'), true);
  assert.equal(isGuestOrEmptyUid('uid_real_user'), false);
});

test('2. Auth loading state blocks popups until auth resolves', () => {
  assert.deepEqual(
    evaluateSystemPopupEligibility({ authStatus: 'loading', firebaseUid: null, pathname: '/' }),
    { eligible: false, reason: 'auth_loading' }
  );
  assert.deepEqual(
    evaluateSystemPopupEligibility({ authStatus: 'loading', firebaseUid: 'uid_real', pathname: '/' }),
    { eligible: false, reason: 'auth_loading' }
  );
  assert.deepEqual(
    evaluateSystemPopupEligibility({ authStatus: 'authenticated', firebaseUid: 'uid_real', pathname: '/' }),
    { eligible: true, reason: 'eligible' }
  );
});

test('3. Launch briefing slot blocks guest/empty UIDs and triggers once per authenticated UID on login & reload', () => {
  resetLaunchBriefingCoordinatorForTests();

  // Guest browsing & reloads never acquire a launch briefing slot
  assert.equal(tryAcquireLaunchBriefingSlot(null), false);
  assert.equal(tryAcquireLaunchBriefingSlot('usr_guest'), false);
  assert.equal(tryAcquireLaunchBriefingSlot('gst_abc'), false);

  // Login after guest browsing acquires slot exactly once; repeated renders do not duplicate
  assert.equal(tryAcquireLaunchBriefingSlot('uid_alice'), true);
  assert.equal(tryAcquireLaunchBriefingSlot('uid_alice'), false);

  // Account switching gives uid_bob its own isolated launch slot
  assert.equal(tryAcquireLaunchBriefingSlot('uid_bob'), true);
  assert.equal(tryAcquireLaunchBriefingSlot('uid_bob'), false);

  // Page reload resets module coordinator
  resetLaunchBriefingCoordinatorForTests();
  assert.equal(tryAcquireLaunchBriefingSlot('uid_alice'), true);
});

test('4. Guest cannot enqueue XP/Quest popups, while authenticated users retain queued popups & logout gates them', () => {
  ensureMockLocalStorage();
  (globalThis as any).localStorage.clear();

  // Guest attempt to trigger XP reward popup is ignored
  const guestRes = enqueueSystemNotification('usr_guest', {
    kind: 'REWARD_UNLOCKED',
    title: 'Guest XP Attempt',
    description: 'Should never enqueue',
    dedupeKey: 'xp_guest_attempt_1',
    earnedXP: 50,
  });
  assert.equal(guestRes.enqueued, false);
  assert.equal(loadSystemPopupState('usr_guest').queue.length, 0);

  // Authenticated user retains full notification queue functionality
  const authRes = enqueueSystemNotification('uid_alice', {
    kind: 'QUEST_COMPLETED',
    title: 'Quest Completed',
    description: 'Verified quest finished',
    dedupeKey: 'quest_done_alice_1',
    earnedXP: 40,
  });
  assert.equal(authRes.enqueued, true);
  assert.equal(loadSystemPopupState('uid_alice').queue.length, 1);

  // Duplicate event is deduped
  const dupRes = enqueueSystemNotification('uid_alice', {
    kind: 'QUEST_COMPLETED',
    title: 'Quest Completed',
    description: 'Verified quest finished',
    dedupeKey: 'quest_done_alice_1',
    earnedXP: 40,
  });
  assert.equal(dupRes.enqueued, false);

  // Account B does not see Account A's queue
  assert.equal(loadSystemPopupState('uid_bob').queue.length, 0);

  // Logout immediately makes popup eligibility false even if queued items exist
  assert.equal(
    evaluateSystemPopupEligibility({ authStatus: 'guest', firebaseUid: null, pathname: '/' }).eligible,
    false
  );
  // Pending legitimate notifications for uid_alice are preserved (not deleted) for next login
  assert.equal(loadSystemPopupState('uid_alice').queue.length, 1);
});

test('5. SystemQuestPopup & AppContext wiring: authStatus, logout cleanup, and gating checks', () => {
  const popupSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/features/gamification/systemPopup/SystemQuestPopup.tsx'),
    'utf8'
  );
  const ctxSrc = fs.readFileSync(path.join(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');

  assert.match(ctxSrc, /authStatus:\s*'loading'\s*\|\s*'guest'\s*\|\s*'authenticated'/);
  assert.match(ctxSrc, /setAuthStatus\('authenticated'\)/);
  assert.match(ctxSrc, /setAuthStatus\('guest'\)/);

  assert.match(popupSrc, /evaluateSystemPopupEligibility/);
  assert.match(popupSrc, /if \(!isPopupEligible\) return;/);
  assert.match(popupSrc, /const isActuallyVisible = Boolean\(\s*isPopupEligible/);
  assert.match(popupSrc, /const showBriefing = Boolean\(isPopupEligible/);
});
