# FocusFlow — Social Final Development Roadmap

*(Technical execution sequence with dependencies & verification gates — zero code modified during audit.)*

| Step | Scope | Key Files | Acceptance Gate |
|---|---|---|---|
| 1 | `SOC-01`, `SOC-03`, `SOC-05` (Empty-state Join by Code, Guest banner, Error Retry) | `src/components/social/SocialHubView.tsx` | Guest & empty states pass Playwright desktop + mobile checks |
| 2 | `SPRIV-01`, `SQM-01`, `SADV-01` (Unblock API, Block/Report UI, Squad Roles UI, Challenge Claim API) | `server/socialService.ts`, `server/routes/social.routes.ts`, `SocialHubView.tsx` | Unit tests for unblock, role auth, and 1x/week challenge XP claim |
| 3 | `SOC-02`, `SMOB-01`, `SMOB-02`, `SOC-04`, `SCOL-01` (5-tab UI, mobile touch targets, `<h3>`/switches, Theme Studio tokens) | `SocialHubView.tsx`, `CreateSquadForm.tsx`, `StudyChat.css`, `SharedStudyTimer.tsx` | Light/Dark theme visual check + `375px` mobile E2E |
| 4 | `FGAP-03`, `SADV-02`, `SADV-03`, `SPRIV-02`, `SPRIV-03`, `SQM-02` (Public discovery, presence, pagination, dedupe, TTL, audit logs) | `server/socialService.ts`, `src/lib/studyChatService.ts` | Integration + pagination + rate-limit tests pass |
