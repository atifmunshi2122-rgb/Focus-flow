# Personal Diary OS — Initial Audit

**Date:** 2026-12-24  
**Branch:** `main`  

## Separation from Existing Journals
- `DecisionJournal.tsx` — untouched (structured decision reviews).
- `TimeCapsuleView.tsx` — untouched (future-sealed letters).
- `NightShutdownAndJournalCard.tsx` — untouched (daily shutdown checklist).
- **Personal Diary OS** is an independent standalone module with its own `NavTab` (`diary`), types (`src/types/diary.ts`), engine (`src/lib/diary/diaryEngine.ts`), and UID-scoped storage (`ff_personal_diary_v1_<uid>` & `ff_personal_diary_draft_v1_<uid>`).

## Privacy & Safety
- All entries are private and UID-scoped by default.
- Zero AI APIs, zero remote text analysis, zero content in notifications or logs.
- JSON backups strip internal `userId`.
- Restore uses safe non-destructive merge (never silently overwrites).
