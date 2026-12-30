# FocusFlow — Student & Document Requirements Audit

**Audit Scope:** Source-code-only inspection (zero code modifications).

## REQ-04: Visa & FRRO Manager
- **Status:** **NOT IMPLEMENTED** | **Priority:** **P0**
- **Relevant Files & Lines:** Reusable offline vault at `src/components/vault/OfflineDocVaultCard.tsx:14-97` and `src/lib/offlineDocVaultIdb.ts` (`rg -n -i "frro|visa"` returned 0 matches).
- **Missing Functionality:** Structured records for Indian Student Visa (visa number, type, issue/expiry dates, entry type), FRRO registration/extension dates & RC/RP number, renewal reminders, and document checklists.
- **Database, API & Security Considerations:** Passport/Visa/FRRO numbers and scans are high-sensitivity PII. Never store unencrypted raw document numbers in public collections or `localStorage`; store encrypted or strictly owner-scoped in `users/{uid}/privateDocuments` (Firestore rules `isOwner(userId)`) + IndexedDB (`OfflineDocVaultCard`) with masked display by default.
- **Recommended Solution:** Add a dedicated **Legal & Travel Documents** tab/drawer reusing `OfflineDocVaultCard` for file storage and adding structured expiry/reminder metadata.
- **Acceptance Criteria:** User can store Visa + FRRO dates, view checklists, receive 90/60/30-day renewal reminders, and keep sensitive numbers masked/owner-only.

## REQ-05: Travel Passport Expiry Reminder
- **Status:** **NOT IMPLEMENTED** | **Priority:** **P0**
- **Relevant Files & Lines:** `AchievementPassportModuleView.tsx` is a gamification profile only; zero travel-passport fields exist in `src/` or `server/`.
- **Missing Functionality:** Passport issue date, expiry date, 6-month validity countdown, renewal reminders, document history, and secure storage.
- **Recommended Solution:** Implement alongside REQ-04 in a unified **Travel & Legal Documents** module reusing FocusFlow's notification/reminder pipeline.
- **Acceptance Criteria:** Displays days remaining until expiry (plus 6-month travel-validity warning) and triggers renewal reminders.

## REQ-06: BTech Timetable & Classroom Manager
- **Status:** **PARTIALLY IMPLEMENTED** | **Priority:** **P1**
- **Relevant Files & Lines:** `src/lib/icsTimetableParser.ts:1-40` (`ParsedTimetableEvent` parses `title`, `startTime`, `endTime`, `weekdays`, `location`), `src/components/study/StudyAttendanceAndGpaTab.tsx:1-90`, `src/components/planner/SmartPlannerHubView.tsx:29-116`
- **Missing Functionality:** Native weekly college timetable grid UI, `teacher` / `classType: 'theory' | 'practical' | 'lab'` fields, classroom conflict detection, and per-date class cancellation/rescheduling linked directly to `StudyAttendanceAndGpaTab`.
- **Recommended Solution:** Extend `ParsedTimetableEvent` / Study subject schedule with `teacher`, `roomNumber`, `classType`, and per-occurrence `cancelled | rescheduled` overrides inside Study OS + Smart Planner.
- **Acceptance Criteria:** Student can view today's classes with room/teacher/lab indicators, detect clashes, and mark a class cancelled or rescheduled.

## REQ-07: CT1 / CT2 Marks Manager
- **Status:** **PARTIALLY IMPLEMENTED** | **Priority:** **P1**
- **Relevant Files & Lines:** `src/components/study/StudyExamsTab.tsx:37-57, 179-226` (`StudyExam.totalMarks`, `obtainedMarks`), `src/components/study/StudyAttendanceAndGpaTab.tsx:176`, `src/types/study.ts:281-282`
- **Missing Functionality:** Subject-wise breakdown for `CT1`, `CT2`, `Assignment`, `Presentation`, `Practical`, and `Internal Assessment` weighted totals, plus target-marks gap calculator per subject.
- **Recommended Solution:** Extend `StudyExam` / `StudyAttendanceAndGpaTab` with an `assessmentComponent: 'ct1' | 'ct2' | 'assignment' | 'presentation' | 'practical' | 'semester'` and `weightPct` so existing exam records remain compatible.
- **Acceptance Criteria:** Student can log CT1, CT2, assignment, presentation, and practical marks per subject and see live internal-assessment totals and target-grade gaps.
