# FocusFlow — Social Collaboration Audit

**Audit Scope:** Inspection of `SharedStudyTimer.tsx`, `StudyChat.tsx`, `SquadStudyRoom.tsx`, `SquadWebGLRoom.tsx`, `server/socialService.ts`. Zero code modified.

## 1. Collaboration Capabilities Matrix

| Capability | Status | Existing Reusable System | Recommendation |
|---|---|---|---|
| Virtual Focus Rooms / Group Pomodoro | **Implemented** | `SharedStudyTimer.tsx`, `SquadStudyRoom.tsx`, `createGroupStudySession` | Keep & surface from Social Overview |
| Squad Discussions & Live Chat | **Implemented** | `StudyChat.tsx`, `FloatingMiniChat.tsx`, `studyChatService.ts` | Add cursor pagination beyond `limit(60)` |
| Pinned Notes & Formulas | **Partial (Local-Only)** | `StudyChat.tsx:118-155` (`ff_squad_pinned_notes_v1_`) | Optionally sync squad pins to Firestore |
| Collaborative Task Boards / Shared Goals | **Not Implemented** | Weekly Squad Challenges (`Focus Together`, `Task Masters`, `Topic Hunters`) | Do **not** build a second Task Manager; reuse weekly challenge goals |
| Shared Calendar / Squad Events / RSVP | **Not Implemented** | `ProductivityCalendar` | Postpone; only add lightweight "Scheduled Study Session" if needed later |
| Polls & Voting | **Not Implemented** | None | Optional later inside `StudyChat` (low priority) |
| Shared Resource / PDF Library | **Not Implemented** | `OfflineDocVaultCard` (personal) | Postpone to avoid storage/moderation bloat on Spark plan |

## 2. Theme Studio Compatibility Issue
- **SCOL-01 (P2) — Hardcoded Dark Hex Colors in `StudyChat.css` & `SharedStudyTimer.tsx`:**
  - `src/components/social/StudyChat.css:11-159` and `src/components/social/SharedStudyTimer.tsx:108` hardcode `#171d32`, `#292f4c`, `#20243d`, `#ffffff` instead of `--ff-surface-card` / `--ff-text-primary` / `--ff-accent` tokens, breaking Light Theme consistency.
  - **Acceptance Criteria:** `StudyChat` and `SharedStudyTimer` adapt cleanly to both Light and Dark Theme Studio presets.
