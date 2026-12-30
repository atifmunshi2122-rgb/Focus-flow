# FocusFlow — Social Friends System Audit

**Audit Scope:** `FriendList.tsx`, `SocialHubView.tsx:360-605`, `server/socialService.ts:149-366`. Zero code modified.

- **Working:** User search (`GET /social/users/search` without email leakage), send/accept/reject friend requests (`socialService.ts:224-320`), block enforcement on requests/invites (`isBlockedBetween` at `line 90`), privacy toggles (`allowFriendRequests`, `showOnlineStatus`, `showStudyProgress`, `allowRoomInvites`).
- **Gaps:**
  - `FRIEND-01` (`P1` / `SPRIV-01`): No `unblock` endpoint (`DELETE /social/users/:id/block`), no unfriend/remove-friend action, and no Block/Report UI in `FriendList.tsx` or `selectedProfile`.
  - `FRIEND-02` (`P2` / `SADV-02`): `isOnline` is hardcoded `true` when `showOnlineStatus: true` (`socialService.ts:111`).
  - `FRIEND-03` (`P2`): `selectedProfile` (`SocialHubView.tsx:588-602`) is a 2-line inline card rather than a full profile drawer.
