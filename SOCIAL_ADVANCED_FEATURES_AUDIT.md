# FocusFlow — Social Advanced Features Audit

**Audit Scope:** Consolidated extension of `SOCIAL_SQUADS_PAGE_AUDIT.md` & `SOCIAL_SQUADS_FUNCTIONAL_GAPS.md` (zero code modified).

## 1. 12-Area Verification Matrix

| Area | Backend Status | Frontend Status | Key Finding |
|---|---|---|---|
| 1. Blocking, Muting, Reporting & Privacy | Partial (`block` & `report` exist; no `unblock` or per-user mute) | Partial (Privacy toggles work; Block/Report UI missing) | `server/socialService.ts:325-365`, `studyChatService.ts:539` |
| 2. Squad Roles, Permissions & Ownership Transfer | Implemented (`owner`, `moderator`, `member`, `promote`, `demote`, `transfer_ownership`, `remove`) | **Missing UI** for `promote`/`demote`/`transfer_ownership` | `server/socialService.ts:532-594`, `server/routes/social.routes.ts:260` |
| 3. Squad Invitations & Lifecycle | Implemented (`MAX_SQUAD_MEMBERS = 25`, `ROOM_INVITE_TTL_MS = 15m`) | Partial (`Join by Code` hidden in empty state) | No TTL on `squadInvitations`, no join-request approval flow |
| 4. Activity Feed, Comments & Reactions | Implemented (`pushActivity`, emoji reactions `ALLOWED_CHAT_EMOJIS`) | Implemented in `StudyChat` + Overview | No comments/reactions on `SocialActivityEvent` feed items |
| 5. Notification Preferences & Deduplication | Partial (`pushNotification` caps at 500; no dedupe) | Partial (chat sound mute only) | `server/socialService.ts:118-131` lacks per-type prefs & dedupe |
| 6. Squad Competitions, Team Goals & Fair XP | Partial (`getSquadWeeklyChallenges` computes verified metrics) | Read-only progress bars | `rewardXP` (`150/200/250`) has no claim/award endpoint |
| 7. Direct Messaging & Squad Discussions | Implemented (`StudyChat.tsx`, `buildDmRoomId`, `8 msg / 15s` rate limit) | Implemented | `studyChatService.ts:196` |
| 8. Social Profile & Privacy-Controlled Stats | Implemented (`toSafeSocialProfile`) | Minimal (`selectedProfile` inline box) | `isOnline` hardcoded `true` when `showOnlineStatus: true` (`socialService.ts:111`) |
| 9. Community Analytics & Participation | Partial (Squad sprint goal + weekly challenges) | Minimal | No member contribution breakdown chart |
| 10. Spam Prevention, Abuse & Audit Logs | Partial (`CHAT_RATE_LIMIT_MAX = 8`, `UserReport`) | Missing UI | No duplicate-report guard or moderation audit log |
| 11. Real-Time Sync, Pagination & Cleanup | Implemented (`onSnapshot` unsubscribes cleanly) | Implemented | Chat capped at `limit(60)` without `startAfter` older-page loader |
| 12. Accessibility & Mobile Quality | N/A | Good overflow; minor a11y gaps | Covered in `SOCIAL_SQUADS_MOBILE_AUDIT.md` |

## 2. New Confirmed Findings (Non-Duplicate)

### SADV-01 (P1) — Squad Challenge `rewardXP` Has No Claim / Award Endpoint
- **File:** `server/socialService.ts` (lines 909–978)
- **Problem:** `getSquadWeeklyChallenges` computes verified `focus_hours`, `tasks`, and `topics` progress and returns `rewardXP` (`150`, `200`, `250`) + `completed: boolean`, **but there is no endpoint or idempotency ledger to claim/grant that XP**.
- **Recommended Fix:** Add `POST /social/squads/:id/challenges/:challengeId/claim` wired to `unifiedRpgServerService` with weekly per-UID+squad+challenge idempotency keys.
- **Acceptance Criteria:** Completing a weekly squad challenge lets members claim `rewardXP` strictly once per week.

### SADV-02 (P2) — `toSafeSocialProfile` Hardcodes `isOnline: true`
- **File:** `server/socialService.ts` (line 111)
- **Problem:** `isOnline: privacy.showOnlineStatus ? true : undefined` marks every user with `showOnlineStatus: true` as online regardless of actual presence.
- **Recommended Fix:** Derive `isOnline` from recent `lastSeenAt` / active study-room presence (`<= 5 min`).
- **Acceptance Criteria:** Offline friends display `false` (gray indicator) instead of always showing online.

### SADV-03 (P2) — Chat History Capped at 60 Messages Without Cursor Pagination
- **File:** `src/lib/studyChatService.ts` (line 196)
- **Problem:** `limit(60)` fetches only the latest 60 messages; older messages cannot be paginated via `startAfter`.
- **Recommended Fix:** Add a "Load older messages" button using Firestore `endBefore`/`limitToLast` or `startAfter`.
- **Acceptance Criteria:** Users can scroll/load older squad or DM messages beyond 60 entries without extra initial read cost.
