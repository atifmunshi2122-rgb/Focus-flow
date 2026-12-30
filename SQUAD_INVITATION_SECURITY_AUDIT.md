# FocusFlow — Squad Invitation Security Audit

**Audit Scope:** `src/lib/leaderboardService.ts:600-622`, `server/socialService.ts:443-530`. Zero code modified.

## 1. Current Implementation
- **Firestore Code Join (`leaderboardService.ts:600-622`):** Uses a 6-character uppercase alphanumeric `inviteCode` (`SQUAD_INVITES_COL`). No expiration (`expiresAt`), no `maxUses`, no `revoked` flag, and no owner approval step.
- **API Squad Invitations (`socialService.ts:443-530`):** Checks `isBlockedBetween` and `MAX_SQUAD_MEMBERS = 25`, but `squadInvitations` have no `expiresAt` TTL (unlike `roomInvitations` which enforce `ROOM_INVITE_TTL_MS = 15m`).

## 2. Security Findings & Acceptance Criteria
- **SINV-01 (P1) — Static 6-Char Invite Codes Never Expire & Cannot Be Revoked/Rotated:**
  - **Risk:** A leaked 6-char code grants permanent join access until the squad hits 25 members.
  - **Recommended Fix:** Add `expiresAt`, `maxUses` / `useCount`, `revokedAt`, and an owner **Rotate Invite Code** action in Squad Details.
  - **Acceptance Criteria:** Rotated or expired codes fail with a clear error and never add members.
- **SINV-02 (P2) — Optional Approval-Based Joining for Public Squads:**
  - **Recommended Fix:** Support `joinPolicy: 'open' | 'code_only' | 'approval'` on `SocialStudySquad` so owners can review join requests before granting `member` access.
