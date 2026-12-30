# FocusFlow — Social & Squads Redesign Roadmap

**Audit Scope:** Phased implementation plan (zero code modified during audit).

## Phase 1 — Quick Wins & Broken UX Fixes (`P1`)
1. **Fix `Join Squad by Invite Code` Visibility (`SOC-01` / `FGAP-02`):** Add the invite-code input directly inside the `No Study Squads Yet` card and Squads header on `#social`.
2. **Add Guest Mode Sign-In Banner (`SOC-03`):** Display a concise prompt when `!firebaseUser?.uid` clarifying which Social actions require Sign-In.
3. **Wire Existing Block & Report Safety Controls (`FGAP-01`):** Connect `api.blockUser` / `api.reportUser` (already implemented in `server/routes/social.routes.ts:181, 192`) into `FriendList` / `FriendProfileDrawer`.
4. **Error & Retry Banner (`SOC-05`):** Surface `loadOverview()` failures with a visible Retry card.

## Phase 2 — Tabbed Architecture & Desktop/Mobile Layout Redesign (`P2`)
5. **Split `SocialHubView.tsx` Into Tabbed Sub-Views (`SOC-02` / `SMOB-01`):**
   - `Overview` (7/5 desktop split — eliminates Column 3 empty void)
   - `Friends` (Search, Pending Requests, Friends Grid, Profile Drawer)
   - `Discover` (Join by Code + Public Squads list)
   - `My Squads` (Master-detail Squad Cards, Sprint Goal, Challenges, Shared Timer, Live Chat)
   - `Activity` (Community Feed, Notifications, Privacy `role="switch"` controls)
6. **Polish Typography & Touch Targets (`SOC-04` / `SMOB-02`):** Standardize `<h3>` card headings, replace raw privacy checkboxes with accessible switches, and enlarge mobile button hit areas.

## Phase 3 — Backend Discovery & E2E Coverage (`P2` / `P3`)
7. **Public Squad Discovery Endpoint (`FGAP-03`):** Add `GET /social/squads/discover` returning only `privacy === 'public'` squads with member counts and descriptions (zero private user data).
8. **Playwright E2E Suite for Social & Squads:** Cover `#social` tab switching, invite-code join, friend request accept/reject, privacy switch persistence, and mobile `375px` overflow checks.
