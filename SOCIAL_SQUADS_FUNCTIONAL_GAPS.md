# FocusFlow — Social & Squads Functional Gaps

**Audit Scope:** Source-code inspection of `SocialHubView.tsx`, `server/routes/social.routes.ts`, and `server/socialService.ts`. Zero code modified.

## 1. Feature & Backend Gap Matrix

| Feature | UI Status | Backend Status | Gap |
|---|---|---|---|
| Find a Friend (`searchSocialUsers`) | Implemented | Implemented (`GET /social/users/search`) | Merges leaderboard/squad profiles; needs clearer Guest Mode prompt |
| Send / Accept / Reject Friend Request | Implemented | Implemented (`POST /social/friends/request`, `:id/respond`) | Works end-to-end |
| View Friend Profile | Partial (mini inline box) | Implemented | `SocialHubView.tsx:588-602` shows only 1 line; needs full profile drawer |
| Block / Report User | **Missing in UI** | **Implemented** (`POST /social/users/:id/block`, `:id/report` at `social.routes.ts:181, 192`) | Backend exists, but zero Block/Report buttons exist in `FriendList.tsx` or `SocialHubView.tsx` |
| Public Squad Discovery | **Missing** | Partial (`public` privacy enum exists in `CreateSquadForm.tsx`) | No `GET /social/squads/discover` browser for public squads |
| Join Squad by Invite Code | Partial (`joinCodeInput` exists in state) | Implemented (`joinStudySquadByCode`) | Missing from the `No Study Squads Yet` empty state on `#social` |
| Squad Member Management (Roles/Kick) | Partial | Implemented (`POST /social/squads/:id/members`, `DELETE /social/squads/:id`) | Needs dedicated Members & Roles panel in Squad Details |
| Community Activity Privacy & Feed | Partial | Implemented (`activities` in `/social/overview`) | Needs dedicated Activity tab with filtering |
| Accessibility (`role="switch"`, heading levels) | Partial | N/A | `CreateSquadForm` uses `<h2>` instead of `<h3>`; privacy uses raw checkboxes |
| Performance (Large Lists & Listener Cleanup) | Good | Good | `subscribeGlobalLeaderboard` is properly unsubscribed on timeout/settle (`SocialHubView.tsx:380-405`); `SharedStudyTimer` uses 1s interval only when mounted |

## 2. Priority Gaps Summary
- **FGAP-01 (P1):** Wire existing `POST /social/users/:id/block` and `POST /social/users/:id/report` endpoints into the Friend Profile drawer.
- **FGAP-02 (P1):** Expose `Join Squad by Invite Code` directly in the Squads empty state on `#social`.
- **FGAP-03 (P2):** Add `GET /social/squads/discover` endpoint + Discover tab for `privacy: 'public'` squads.
- **FGAP-04 (P2):** Upgrade `selectedProfile` (`SocialHubView.tsx:588-602`) into an accessible modal/drawer with Block/Report/Invite/Remove actions.
