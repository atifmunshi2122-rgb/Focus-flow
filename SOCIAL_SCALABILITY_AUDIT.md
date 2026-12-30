# FocusFlow — Social Scalability Audit

**Audit Scope:** Query bounds, Firestore Spark efficiency, and client rendering in `SocialHubView.tsx`, `leaderboardService.ts`, and `studyChatService.ts`. Zero code modified.

## 1. Current Bounds & Spark Compatibility (`PASS` with Minor Pagination Gap)
- `leaderboardService.ts:946` bounds public profile queries to `limit(50)`.
- `studyChatService.ts:196` bounds live chat listeners to `limit(60)`.
- `server/socialService.ts:32, 129, 143` bounds `MAX_SQUAD_MEMBERS = 25`, `socialNotifications <= 500`, and `socialActivities <= 500`.
- **Gap (`SADV-03`, P2):** `studyChatService.ts:196` has no `startAfter` / `limitToLast` cursor pagination to load messages older than 60 without increasing initial snapshot reads.
- **Spark Note:** Keeping 1 chat room per squad (instead of multi-channel Discord sub-rooms) and reusing `UnifiedRpg` avoids Firestore read/write bloat on the Firebase Spark tier.
