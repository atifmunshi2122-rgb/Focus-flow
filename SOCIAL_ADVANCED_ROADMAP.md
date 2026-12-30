# FocusFlow — Social & Squads Advanced Roadmap

*(Consolidates `SOCIAL_SQUADS_REDESIGN_ROADMAP.md` with Phase 12 Advanced Social findings — zero duplicate items.)*

## Phase 1 — Safety, Unblock & Squad Role UI (`P1`)
1. **`SPRIV-01` — Unblock Endpoint & Per-User Mute:** Add `DELETE /social/users/:id/block` + `unblockSocialUser` and per-user `mutedUserIds` filtering, paired with the Block/Report UI in `FriendProfileDrawer` (`FGAP-01`).
2. **`SQM-01` — Squad Members & Roles Panel:** Wire existing `POST /social/squads/:id/members` (`promote`, `demote`, `transfer_ownership`, `remove`) into Squad Details with `confirmAction` on ownership transfer/removal.
3. **`SADV-01` — Squad Weekly Challenge Claim Endpoint:** Add `POST /social/squads/:id/challenges/:challengeId/claim` backed by `unifiedRpgServerService` weekly idempotency keys.

## Phase 2 — Presence, Notifications, Moderation & Pagination (`P2`)
4. **`SADV-02` — Real Presence for `isOnline`:** Replace hardcoded `true` in `toSafeSocialProfile` (`server/socialService.ts:111`) with recent `lastSeenAt` / active session check.
5. **`SPRIV-02` / `SPRIV-03` — Notification Deduplication, Preferences & Moderation Audit Log:** Deduplicate repeated notifications, add per-category notification toggles, rate-limit duplicate user reports, and log squad moderation actions.
6. **`SQM-02` — Squad Invitation TTL & Join-Request Approval:** Add 7-day `expiresAt` to `squadInvitations` and optional join-request approval for public squads.
7. **`SADV-03` — Cursor Pagination for `StudyChat`:** Add "Load older messages" beyond the initial `limit(60)` in `studyChatService.ts`.
