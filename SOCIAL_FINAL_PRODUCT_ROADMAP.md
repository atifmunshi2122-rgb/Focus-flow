# FocusFlow — Social Final Product Roadmap

*(Consolidated product-level sequence across all Social & Squads audits.)*

1. **Now (`P1` Reliability & Safety):**
   - Fix `Join Squad by Invite Code` visibility on `#social` (`SOC-01`).
   - Add Guest Mode sign-in guidance banner (`SOC-03`) and `loadOverview()` Retry card (`SOC-05`).
   - Wire Block/Report UI + `DELETE /social/users/:id/block` unblock (`FGAP-01`, `SPRIV-01`).
   - Wire Squad Members & Roles UI (`promote`, `demote`, `transfer_ownership`, `remove`) (`SQM-01`).
   - Wire Squad Weekly Challenge XP Claim (`SADV-01`).
2. **Next (`P2` Redesign, Theme & Discovery):**
   - Refactor `SocialHubView.tsx` into 5 tabs (`Overview`, `Friends`, `Discover`, `My Squads`, `Activity`) (`SOC-02`, `SMOB-01`).
   - Migrate `StudyChat.css` and `SharedStudyTimer.tsx` to Theme Studio CSS variables (`SCOL-01`).
   - Add `GET /social/squads/discover` (`FGAP-03`), real `isOnline` presence (`SADV-02`), chat cursor pagination (`SADV-03`), notification dedupe/prefs (`SPRIV-02`), and invite TTL (`SQM-02`).
3. **Postpone / Do Not Build:**
   - Do not build duplicate Squad Tasks, Squad XP curves, or Cloud PDF storage.
