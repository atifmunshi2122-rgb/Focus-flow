# FocusFlow Health System — Open Decisions (`DEC-01` .. `DEC-10`)

Tracked from `FocusFlow_Health_System_Full_Implementation_Blueprint.pdf` (Chapter 78).

| ID | Topic | Decision / Resolution | Status |
|---|---|---|---|
| **DEC-01** | Rewards & Canonical XP vs Gaming Tokens | Keep Gaming Tokens (`awardFitnessGamingBonus`) separate from canonical Hunter XP (`emitVerifiedProgressionEvent`). UI must report exact Gaming Tokens / Boss Tickets earned and daily cap status truthfully, never claiming canonical Hunter XP unless a verified server progression event succeeds. | Resolved |
| **DEC-02** | Boss Gate Streak Source | Use `computeHealthConsistencyStreak(fitnessStore, homeWorkoutStore, todayStr)` requiring at least 1 logged workout/home workout, OR meeting the daily hydration target (`waterMl >= waterTargetMl`), OR meeting the daily steps target (`steps >= stepsTarget`). | Resolved |
| **DEC-03** | Compound Lift Strength Score Label | `computeCompoundLiftPercentile` is a bodyweight-ratio heuristic (`ratio / eliteRatio * 80`). Label as `est. ratio` (`${pct}/99 est. ratio`), not clinical or population percentile. | Resolved |
| **DEC-04** | Cloud Sync Status Truthfulness | `cloudSyncConsent` persists locally in `HealthSystemProfile` without a dedicated Health profile cloud upload endpoint. Display `Local Only · Consent Saved (No Cloud Upload)` truthfully. | Resolved |
| **DEC-05** | `Insert Gap` TimeBlock Shifting | Implement 2-step preview & confirm flow via `previewBusyGapShift(blocks, startMinute, durationMinutes)`, showing exact colliding/shifted blocks before calling `api.createTimeBlock` + `api.updateTimeBlock`. | Resolved |
| **DEC-06** | Student Mode `hq_steps` Evidence | In `Student` mode, `hq_steps` (`Study Session 30 min`) evaluates real completed `todayFocusMinutes >= 30` from `api.getFocusSessions()` instead of step count. | Resolved |
| **DEC-07** | Health System Theme Tokens | Default to scoped `System Blue` (`#0B0E15`, `#0F1523`, `#1E293F`, `#6988F2` accent) via CSS variables (`--ff-health-bg`, `--ff-health-card`, `--ff-health-border`, `--ff-health-accent`), with user-customizable HEX picker, live preview, Reset to System Blue, and `Inherit App Theme` option. | Resolved |
| **DEC-08** | Firebase Spark / Client-Authoritative Boundaries | All Health System state remains Spark-compatible and owner-scoped; no synthetic writes to production Firebase; no client-authoritative XP grants. | Resolved |
| **DEC-09** | Legacy Fitness Tab Preservation | Preserve all existing Fitness Hub tabs (`overview`, `home_workouts`, `smart_studio`, `recovery`, `quests`, `system`) and `fitnessEngine.ts` contracts without breaking existing workflows. | Resolved |
| **DEC-10** | Build Verification Artifact Hygiene | Run `git checkout -- api/index.js` after `npm run build` if build mutates the bundled `api/index.js` artifact. | Resolved |
