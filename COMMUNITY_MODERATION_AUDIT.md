# FocusFlow — Community Moderation Audit

**Audit Scope:** `server/socialService.ts:325-366, 532-594`, `server/routes/social.routes.ts:181-202`. Zero code modified.

## 1. Current Moderation State
- **User Reporting (`socialService.ts:348-366`):** `reportSocialUser` appends `UserReport` to `db.userReports`, **with no resolution workflow, status transitions (`open` -> `reviewed` -> `resolved`), appeal tracking, or duplicate-report rate limit**.
- **Moderation Audit Log:** **Missing** — `manageSocialSquadMember` (`promote`, `demote`, `remove`, `transfer_ownership`) and `deleteStudyChatMessage` do not write immutable audit entries (`actorId`, `action`, `targetId`, `reason`, `createdAt`).
- **Automated Toxicity/Spam:** `sendChatMessage` enforces `8` messages / `15s` (`CHAT_RATE_LIMIT_MAX = 8`).

## 2. Recommendations
- **CMOD-01 (P2) — Squad Moderation Audit Log:** Record `promote`, `demote`, `remove`, `transfer_ownership`, and message-delete actions in `squadModerationLogs` visible to the squad owner/moderators.
- **CMOD-02 (P2) — Report Status & Duplicate-Report Guard:** Add `status: 'open' | 'reviewed' | 'dismissed'` on `UserReport` and block duplicate reports for the same `(reporterId, targetUserId)` within 24h.
- **Unnecessary Now:** Full multi-tier Reddit-style community appeal tribunals are unnecessary until FocusFlow has public multi-hundred-member communities.
