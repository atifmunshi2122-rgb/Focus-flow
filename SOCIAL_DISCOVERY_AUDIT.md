# FocusFlow — Social Discovery Audit

**Audit Scope:** Inspection of `SocialHubView.tsx:360-430`, `server/socialService.ts:149-192`, `leaderboardService.ts`. Zero code modified.

## 1. Discovery & Search Matrix
- **People Search (`GET /social/users/search`):** **Implemented** — `SocialHubView.tsx:360-430` merges API results, public leaderboard profiles (`limit(50)`), and squad member profiles, excluding self and preventing email leakage.
- **Squad Join by Code:** **Implemented in engine (`joinStudySquadByCode`)**, **broken visibility in `#social` empty state** (`SOC-01`).
- **Public Squad Discovery / Recommendations / Interest Matching:** **Not Implemented** — `CreateSquadForm.tsx` supports `privacy: 'public'`, but no `GET /social/squads/discover` endpoint or category/interest filter exists.
- **First-Time Onboarding:** **Missing** — Guest users see no sign-in explanation (`SOC-03`).

## 2. Recommendations
- Add `GET /social/squads/discover` (paginated, `privacy === 'public'` only, zero private member data) and surface `Join by Invite Code` directly in the Squads empty state.
- Postpone ML/interest-based matching and community retention digests until core Squad Discovery and Onboarding are live.
