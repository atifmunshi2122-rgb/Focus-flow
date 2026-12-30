# FocusFlow — Social Infrastructure Audit

**Audit Scope:** Consolidation of backend/infrastructure findings across `server/socialService.ts`, `src/lib/studyChatService.ts`, `src/lib/leaderboardService.ts`, and `src/lib/dateTime.ts`. Zero code modified.

## 1. Infrastructure Area Assessment

| Area | Status | Worth Building Now? | Notes |
|---|---|---|---|
| 1. Squad Lifecycle Automation & Ownership Succession | **Partial** (`transfer_ownership` exists in `socialService.ts:584`; no inactivity detector or waiting list) | **Later / Unnecessary** (waiting lists unnecessary for 25-cap squads) | Auto-ownership fallback if owner leaves is useful; waiting lists are overkill |
| 2. Squad Capacity & Inactive Community Handling | **Implemented** (`MAX_SQUAD_MEMBERS = 25` at `socialService.ts:32`) | **Keep simple** | Add `archivedAt` flag if needed later |
| 3. Content Moderation & Spam Detection | **Partial** (`CHAT_RATE_LIMIT_MAX = 8 / 15s`; `UserReport` exists) | **Yes (P2)** (`CMOD-01`, `CMOD-02`) | Add moderation audit log + duplicate-report guard |
| 4. Community Channels & Topic Organization | **Partial** (1 squad chat + DM rooms via `buildDmRoomId`) | **Postpone** | Multi-channel Discord trees add complexity; keep 1 squad chat + pinned announcement |
| 5. Search Relevance & Squad Discovery | **Partial** (`searchSocialUsers` exists; public squad discovery missing) | **Yes (P2)** (`FGAP-03`) | Simple `GET /social/squads/discover` sorted by member count/activity |
| 6. Real-Time Connection & Offline Message Queue | **Partial** (`onSnapshot` reconnects; no offline chat outbox) | **Optional (P3)** | Add `clientMessageId` dedupe before any offline outbox |
| 7. Duplicate Message & Notification Prevention | **Missing** (`pushNotification` has no `dedupeKey`; chat has no `clientMessageId`) | **Yes (P2)** (`SPRIV-02`) | Prevent notification & retry-message duplicates |
| 8. XP Manipulation Prevention & Leaderboard Fairness | **Implemented** (`getCurrentPeriodKeys`, `getEffectivePeriodMinutes`, `unifiedRpgServerService`) | **Yes (P1)** (`SADV-01`) | Wire Squad Weekly Challenge XP claim to server idempotency |
| 9. Bangla/English Localization & Timezone Support | **Partial** (Timezone via `dateTime.ts`; English-only UI in `src/components/social/`) | **Postpone** | Only localize if app-wide i18n is introduced |
| 10. Community Health Analytics & Engagement | **Missing** | **Not needed now** | Weekly Challenge progress + Sprint Goal already suffice |
