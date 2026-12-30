# FocusFlow — Community Reliability Audit

**Audit Scope:** `src/lib/studyChatService.ts`, `src/lib/leaderboardService.ts`, `src/components/social/SocialHubView.tsx`, `server/socialService.ts`. Zero code modified.

## 1. Reliability & Real-Time Findings
- **Listener Cleanup (`PASS`):** `SocialHubView.tsx:380-405` properly clears timeouts and unsubscribes `subscribeGlobalLeaderboard`; `studyChatService.ts:198, 476` returns `onSnapshot` unsubscribe callbacks.
- **Error Recovery (`SOC-05`, P2):** `loadOverview()` failures lack an inline Retry banner on `#social`.
- **Duplicate Prevention (`SREL-01`, P2):** `sendStudyChatMessage` (`studyChatService.ts:250+`) and `pushNotification` (`server/socialService.ts:118`) do not attach `clientMessageId` / `dedupeKey` for idempotent retry handling.
- **Offline Queue (`SREL-02`, P3):** Offline chat sends fail rather than queueing in an outbox; acceptable for real-time chat unless offline-first messaging is prioritized.
