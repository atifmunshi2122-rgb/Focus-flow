# Son Gemini AI — Phase 0 Repository Audit

**Date:** 2026-12-24  
**Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow.git`  
**Firebase Plan:** Spark (Free Plan)  
**Default Status:** `DEACTIVATED`

---

## 1. Existing Modules Discovered

From `src/context/AppContext.tsx`, `src/components/layout/Sidebar.tsx`, and `src/App.tsx`:

| Section | Tab ID | Module / Component | Backing Storage / Repo |
| --- | --- | --- | --- |
| Overview | `dashboard` | `DashboardView` | `api.getDashboard()` |
| Overview | `calendar` | `ProductivityCalendar` | Tasks, Time Blocks, Exams, Habits |
| Focus & Productivity | `focus` | `PomodoroTimer` | `api.getFocusSessions`, `createFocusSession`, `savePomodoroPreset`, `savePomodoroGoal` |
| Focus & Productivity | `clock` | `RealClock` | Local clock / timezone |
| Focus & Productivity | `wellbeing` | `DigitalWellbeingModuleView` | `wellbeingCloudSync.ts`, `digitalWellbeingEngine.ts` |
| Focus & Productivity | `timeblocks` | `DailyTimeBlockPlanner` | `api.getTimeBlocks`, `createTimeBlock`, `updateTimeBlock`, `deleteTimeBlock` |
| Focus & Productivity | `tasks` | `TaskManager` | `api.getTasks`, `createTask`, `updateTask`, `deleteTask` |
| Focus & Productivity | `habits` | `HabitTrackerView` | `api.getHabits`, `createHabit`, `updateHabit`, `toggleHabit`, `deleteHabit` |
| Focus & Productivity | `fitness` | `FitnessHubView` | `src/lib/fitness/*`, `homeWorkoutEngine.ts`, `fitnessPassportEngine.ts` (UID-scoped local) |
| Focus & Productivity | `diary` | `PersonalDiaryView` | `src/lib/diary/diaryEngine.ts` (UID-scoped local) |
| Focus & Productivity | `device_center` | `DeviceCommandCenter` | `src/lib/deviceCenter/deviceCenterEngine.ts` (UID-scoped local) |
| Focus & Productivity | `environment_studio` | `PersonalEnvironmentStudio` | `src/lib/environmentStudio/environmentStudioEngine.ts` (UID-scoped local) |
| Focus & Productivity | `opportunity_os` | `OpportunityOSView` | `src/lib/opportunity/opportunityEngine.ts` (UID-scoped local) |
| Focus & Productivity | `mistake_memory` | `MistakeMemoryView` | `src/lib/mistakeMemory/mistakeMemoryEngine.ts` (UID-scoped local) |
| Focus & Productivity | `personal_memory` | `PersonalMemoryOSView` | `src/features/personal-memory/` (Gatekeeper + IndexedDB/local + Drive backup) |
| Focus & Productivity | `study` | `StudyView` | `api.getStudy*`, `saveStudy*`, `deleteStudy*` (12+ entity types) |
| Focus & Productivity | `career` | `CareerOsView` | `src/lib/careerOsEngine.ts` |
| Focus & Productivity | `planner` | `SmartPlannerHubView` | `src/features/planner/` |
| Gamification & Worlds | `leaderboard`, `gamification` | `StudyLeaderboardView`, `GamificationHubView` | `src/lib/gamificationEngine.ts`, `leaderboardService.ts` |
| Gamification & Worlds | `social` | `SocialHubView` | `src/features/social/` |
| Gamification & Worlds | `my_home`, `avatar_studio` | `MyHomeView`, `AvatarStudioView` | `src/features/home/`, `src/features/avatar/` |
| Wealth & Finance | `finance`, `allowance`, `transactions`, `bills`, `envelopes`, `subscriptions`, `vaults` | Finance & Joint Vaults | `api.getExpenses`, `getIncomes`, `getBills`, `getEnvelopes`, `getSubscriptions`, `getSavingsGoals`, `getJointVaults`, etc. |
| System & Intelligence | `analytics`, `exports`, `recovery`, `settings` | Analytics, Export, Recovery, Settings | `api.getTrash`, `restoreTrashItem`, `permanentlyDeleteTrashItem`, `exportBackup`, `updateSettings`, `getAuditLogs` |
| Data & Integrations | `sheet_hub` | `SheetHubView` | `api.sheetHubInspect`, `sheetHubPull`, `sheetHubPushCells`, `googleSheetsService.ts` |

## 2. Existing Repositories & Gatekeepers

- **Primary API Facade:** `src/lib/api.ts` — routes transparently between Cloud Firestore (`withPrimaryRead`/`withPrimaryWrite`) for authenticated users and `guestLocalStore.ts` for guests, with offline outbox queuing (`offlineOutbox.ts`).
- **Personal Memory Gatekeeper:** `src/features/personal-memory/gatekeeper/memoryGatekeeper.ts` — validates authenticated UID, schemaVersion, required fields, payload size (128 KB cap), and records audit entries.
- **Storage Engines:** Active data in Firestore, archives/backups in Google Drive (`driveMemoryBackupService.ts`, `drive.file` scope), working drafts/cache in IndexedDB/localStorage.
- **UI Primitives:** `src/components/ui/ThemePrimitives.tsx` (`ThemeCard`, `ThemeButton`, `ThemeBadge`, `ThemeInput`, `ThemeSelect`, `ThemeSegmentedControl`).

## 3. Authentication & UID Isolation

- Firebase Authentication provides `firebaseUser.uid` via `useApp()`.
- All `api.ts` cloud operations require the active `userId` from auth context.
- Client-side UID-scoped modules use `useUidScopedState.ts` and `ownerUid` checks.
- **Never trust a UID supplied by an AI model or tool argument.**

## 4. Existing Firestore Security Rules

- `firestore.rules` starts with default-deny (`allow read, write: if false`).
- Contains helper functions (`isNonNegativePaise`, `isBoundedInt`, `isSoftDelete`, `wellbeingNoForbiddenFields`).
- **Constraint:** `firestore.rules` MUST NOT be overwritten. Proposed Son Gemini AI activation rules are written separately to `firestore.rules.son-gemini-proposed`.

## 5. Potential Destructive Operations

Operations requiring explicit user preview/confirmation before execution:
- Permanent deletion (`permanentlyDeleteTrashItem`, deleting records without soft-delete recovery)
- Bulk deletion / bulk modification
- Financial history modifications (`deleteExpense`, `deleteIncome`, `deleteBill`, `deleteSubscription`, `deleteEnvelope`, `reverseVaultExpense`, `reverseVaultContribution`)
- Workspace clear / study clear / backup restore (`clearWorkspace`, `clearStudyData`, `restoreBackup`)
- Privacy/security/account setting mutations

## 6. Gemini Integration Requirements

- No API key in React components, Vite `VITE_*` env vars, or Git.
- No fake Gemini responses or invented endpoints.
- Provider starts in `NOT_CONFIGURED` state until owner configures a supported integration (e.g., Firebase AI Logic or approved backend proxy).

## 7. Implementation Plan

1. **Types & Defaults** (`src/features/son-gemini/types/sonGemini.ts`)
2. **Firebase Activation Service + Proposed Rules** (`activation/`, `firestore.rules.son-gemini-proposed`)
3. **Gemini Provider Abstraction** (`providers/`)
4. **Permissions, Security Guards & Activity Log** (`permissions/`, `history/`)
5. **Typed Full-App CRUD Tool Registry** (`tools/`) mapped to real `api.ts` & Personal Memory OS repositories
6. **Deterministic Agent Engine** (`agent/`, `execution/`)
7. **UI Components & Settings Control Center** (`components/`)
8. **Navigation Wiring** (`AppContext.tsx`, `Sidebar.tsx`, `App.tsx`, `SettingsView.tsx`)
9. **Tests & Documentation** (`tests/`, 9 markdown reports)
