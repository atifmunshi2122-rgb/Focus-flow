# FocusFlow — Social UI/UX Redesign Blueprint

*(Extends `SOCIAL_SQUADS_UX_REDESIGN_SPEC.md` with clear A–E feature classification.)*

## A. Existing Functionality to Preserve
- `FriendList.tsx`, `CreateSquadForm.tsx`, `SharedStudyTimer.tsx`, `StudyChat.tsx`, `FloatingMiniChat.tsx`, `SquadWebGLRoom.tsx`, `server/socialService.ts`, and `server/routes/social.routes.ts`.

## B. Existing Functionality Requiring Improvement
- Replace 3-column dump in `SocialHubView.tsx` with 5 sub-tabs (`Overview`, `Friends`, `Discover`, `My Squads`, `Activity`) using `ThemeSegmentedControl`.
- Fix `No Study Squads Yet` missing `Join Squad by Invite Code` input (`SOC-01`).
- Replace hardcoded dark hex values in `StudyChat.css` & `SharedStudyTimer.tsx:108` with `--ff-*` Theme Studio variables (`SCOL-01`).
- Upgrade `selectedProfile` (`SocialHubView.tsx:588-602`) to a full `FriendProfileDrawer` with Block/Report/Invite/Remove actions.

## C. Missing Functionality Worth Implementing
- `Members & Roles` panel wiring existing `promote`/`demote`/`transfer_ownership`/`remove` (`SQM-01`).
- `GET /social/squads/discover` for public squads (`FGAP-03`).
- `POST /social/squads/:id/challenges/:challengeId/claim` (`SADV-01`).
- `DELETE /social/users/:id/block` unblock endpoint (`SPRIV-01`).

## D. Optional Features to Postpone
- Chat polls/voting, scheduled squad study events (reusing `ProductivityCalendar`), and cursor pagination beyond 60 messages (`SADV-03`).

## E. Features NOT to Build (Duplicate / Unnecessary Complexity)
- Separate Squad Task Manager (use existing Tasks + Weekly Challenges).
- Separate Squad XP/Level curve (use `unifiedRpgServerService`).
- Separate Cloud PDF/Resource Storage (avoids Spark storage/moderation overhead).
