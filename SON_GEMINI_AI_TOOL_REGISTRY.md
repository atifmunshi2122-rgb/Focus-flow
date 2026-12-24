# Son Gemini AI — Tool Registry

All tools are defined in `src/features/son-gemini/tools/sonGeminiToolRegistry.ts` and delegate strictly to existing FocusFlow repositories.

| Tool Name | Module | Operation | Confirmation Required | Backing Repository |
| --- | --- | --- | --- | --- |
| `dashboard.getSummary` | `dashboard` | READ | No | `api.getDashboard()` |
| `tasks.list` | `tasks` | READ | No | `api.getTasks()` |
| `tasks.create` | `tasks` | CREATE | No | `api.createTask()` |
| `tasks.update` | `tasks` | UPDATE | No | `api.updateTask()` |
| `tasks.delete` | `tasks` | DELETE | **Yes** | `api.deleteTask()` (soft delete) |
| `habits.list` | `habits` | READ | No | `api.getHabits()` |
| `habits.create` | `habits` | CREATE | No | `api.createHabit()` |
| `habits.delete` | `habits` | DELETE | **Yes** | `api.deleteHabit()` |
| `focus.getStats` | `focus` | READ | No | `api.getFocusStats()` |
| `calendar.listTimeBlocks` | `calendar` | READ | No | `api.getTimeBlocks()` |
| `finance.getSummary` | `finance` | READ | No | `api.getFinanceSummary()` |
| `finance.listExpenses` | `finance` | READ | No | `api.getExpenses()` |
| `finance.listBills` | `finance` | READ | No | `api.getBills()` |
| `finance.deleteExpense` | `finance` | DELETE | **Yes** | `api.deleteExpense()` |
| `study.listSubjects` | `study` | READ | No | `api.getStudySubjects()` |
| `study.listMistakes` | `study` | READ | No | `api.getStudyMistakes()` |
| `study.listRevisions` | `study` | READ | No | `api.getStudyRevisions()` |
| `personalMemory.search` | `personal_memory` | READ | No | `loadPersonalMemoryStore()` |
| `personalMemory.createMemory` | `personal_memory` | CREATE | No | `addPersonalMemory()` + `validateRecordForWrite()` |
| `recovery.listTrash` | `recovery` | READ | No | `api.getTrash()` |
| `recovery.permanentlyDelete` | `recovery` | DELETE | **Yes** | `api.permanentlyDeleteTrashItem()` |

All READ results are wrapped via `wrapUntrustedData()` with `trustLevel: 'UNTRUSTED_USER_DATA'` and `containsInstructionLikeText` prompt-injection flagging.
