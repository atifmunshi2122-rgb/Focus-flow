# FocusFlow — Social Data Ownership Audit

**Audit Scope:** `src/components/export/ExportCenterView.tsx`, `server/routes/auth.routes.ts`, `server/socialService.ts`. Zero code modified.

## 1. Current Data Ownership & Retention Gaps
- **Social Data Export (`Missing`):** `ExportCenterView.tsx` has zero references to `socialSquads`, `friendships`, `studyChatMessages`, `socialNotifications`, or `socialActivities`. Users cannot export their social profile, friends list, squad memberships, or chat history.
- **Delete Activity / Leave All Squads (`Missing`):** No bulk "Leave all squads" or "Clear my social activity feed" control exists on `#social` or in Settings.
- **Account Deletion Cleanup (`Partial`):** `auth.routes.ts` does not explicitly cascade-purge `db.friendships`, `db.squadMembers`, `db.socialNotifications`, `db.socialActivities`, or `db.userPrivacySettings` when an account is deleted.
- **Retention Policies:** `socialNotifications` and `socialActivities` cap at 500 items globally (`socialService.ts:129, 143`), rather than per-user TTL retention.

## 2. Recommendations
- **SDAT-01 (P1) — Cascade Social Cleanup on Account Deletion:** Ensure account deletion removes the user's friendships, squad memberships (transferring/archiving owned squads), privacy settings, and notifications.
- **SDAT-02 (P2) — Export Social Data & "Leave All Squads" Control:** Add a lightweight JSON export of the user's own social profile/squads/friends in `ExportCenterView.tsx` and a confirmed "Leave All Squads" action in Social Privacy Controls.
