# FocusFlow — Social Privacy & Safety Audit

**Audit Scope:** Consolidated security & privacy review (zero code modified).

## 1. Private Data Exposure Check (`PASS`)
- `toSafeSocialProfile` (`server/socialService.ts:100-114`) exposes **only** `userId`, `displayName`, `avatarUrl`, `allowRoomInvites`, conditional `level`/`totalXP`/`currentStreak` (gated by `privacy.showStudyProgress`), and conditional `isOnline` (gated by `privacy.showOnlineStatus`).
- **Zero exposure** of email addresses, Finance OS transactions/wallets, Study OS CT1/CT2 marks, Health System body metrics/limitations, or Personal Diary/Memory records in `socialService.ts`, `social.routes.ts`, or `leaderboardService.ts`.

## 2. Confirmed Privacy & Safety Gaps

### SPRIV-01 (P1) — No Unblock Endpoint & No Per-User Mute Control
- **Files:** `server/socialService.ts:325-346`, `server/routes/social.routes.ts:181-202`
- **Problem:** `blockSocialUser` creates a `blocked` friendship record, and `isBlockedBetween` enforces it on friend requests and squad invites, **but there is no `unblockSocialUser` / `DELETE /social/users/:id/block` endpoint**, and no per-user mute option (only global chat sound mute exists).
- **Recommended Fix:** Add `unblockSocialUser` + `DELETE /social/users/:id/block` and per-user `mutedUserIds` filtering in chat/activity views.
- **Acceptance Criteria:** Users can block, unblock, and mute individual users with immediate effect.

### SPRIV-02 (P2) — Notification Spam / Duplicate Notifications & Missing Per-Category Preferences
- **File:** `server/socialService.ts:118-131`
- **Problem:** `pushNotification` prepends a new notification on every event without checking for recent duplicates (e.g., repeated friend requests or room invites) and without user preferences for which social notification types to receive.
- **Recommended Fix:** Add a `dedupeKey` / short-window deduplication check in `pushNotification` and extend `UserPrivacySettings` (or notification prefs) with category toggles.
- **Acceptance Criteria:** Repeated triggers do not flood `socialNotifications`.

### SPRIV-03 (P2) — No Moderation Audit Log or Duplicate-Report Rate Limit
- **File:** `server/socialService.ts:348-366`
- **Problem:** `reportSocialUser` appends `UserReport` without checking if `reporterId` already reported `targetUserId` recently, and squad moderation actions (`promote`, `demote`, `remove`, `transfer_ownership`) are not recorded in a squad moderation audit trail.
- **Recommended Fix:** Deduplicate open reports per `(reporterId, targetUserId)` within 24h and append squad role/kick events to `socialActivities` / `squadModerationLogs`.
- **Acceptance Criteria:** Spam reporting is blocked, and squad owners can review member promotion/removal history.
