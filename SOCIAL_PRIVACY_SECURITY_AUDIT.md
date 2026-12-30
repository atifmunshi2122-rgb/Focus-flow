# FocusFlow — Social Privacy & Security Audit

**Audit Scope:** `server/socialService.ts`, `server/routes/social.routes.ts`, `firestore.rules`, `src/lib/leaderboardService.ts`. Zero code modified.

- **Verified Safe (`PASS`):**
  - `toSafeSocialProfile` (`server/socialService.ts:100-114`) strips email, finance, academic marks, health, and personal documents; `level`/`totalXP`/`currentStreak` require `privacy.showStudyProgress === true`.
  - `SocialHubView.tsx:115-137` clears all social state (`friends`, `squads`, `chatMessages`, `activities`, `notifications`) immediately on `firebaseUser?.uid` account switch.
  - `sendChatMessage` enforces membership + `8` messages / `15s` rate limit (`socialService.ts:34-35, 822`).
- **Security & Moderation Gaps:** See `SPRIV-01` (no unblock/per-user mute), `SPRIV-02` (no notification dedupe/prefs), `SPRIV-03` (no duplicate-report rate limit or moderation audit log), and `SQM-02` (no TTL on `squadInvitations`).
