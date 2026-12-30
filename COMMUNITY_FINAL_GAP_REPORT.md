# FocusFlow — Community Final Gap Report & Consolidated Action Plan

**Audit Scope:** Final synthesis across all Social & Squads audits (zero code modified).

## 1. Master Priority Summary (What to Build vs Skip)

### Must Fix Before / During Redesign (`P1`)
1. **`SOC-01` / `FGAP-02`:** Expose `Join Squad by Invite Code` directly in the `#social` Squads empty state.
2. **`SPRIV-01` / `FGAP-01`:** Add `DELETE /social/users/:id/block` unblock endpoint + Block/Report UI in `FriendProfileDrawer`.
3. **`SQM-01`:** Wire existing `promote`, `demote`, `transfer_ownership`, and `remove` APIs into Squad Details.
4. **`SADV-01`:** Add `POST /social/squads/:id/challenges/:challengeId/claim` wired to `unifiedRpgServerService`.
5. **`SINV-01` & `SDAT-01`:** Add expiration/rotation to 6-char squad invite codes and cascade social cleanup on account deletion.

### Redesign & Polish (`P2`)
6. **`SOC-02` / `SMOB-01` / `SMOB-02`:** Refactor `SocialHubView.tsx` into 5 clean tabs (`Overview`, `Friends`, `Discover`, `My Squads`, `Activity`) eliminating the desktop Column 3 void and improving mobile touch targets.
7. **`SOC-03` / `SOC-05`:** Add Guest Mode sign-in banner and `loadOverview()` Retry error state.
8. **`SCOL-01` / `SOC-04`:** Migrate `StudyChat.css` and `SharedStudyTimer.tsx` to Theme Studio `--ff-*` tokens and standardize `<h3>` + `role="switch"` accessibility.
9. **`FGAP-03`, `SADV-02`, `SADV-03`, `SPRIV-02`, `CMOD-01`:** Add `GET /social/squads/discover`, real `isOnline` presence, chat cursor pagination, notification dedupe, and squad moderation log.

### Explicitly Do NOT Build (Avoid Bloat)
- Separate Squad Task Manager, separate Squad XP curve, multi-channel Discord room trees, waiting lists, or cloud PDF storage.
