# FocusFlow — Personal Requirements Roadmap

**Audit Scope:** Prioritized implementation plan (zero code changes made during audit).

## Phase 1 — Critical Foundation (`P0`)
1. **REQ-01: INR + BDT Multi-Currency Foundation**
   - Add `BDT` (`৳`) to `src/lib/currency.ts` and `CurrencyCode`, attach explicit `currency` to wallets/transactions/goals, and add exchange-rate history + currency-segregated reporting.
2. **REQ-04 & REQ-05: Legal, Visa, FRRO & Travel Passport Manager**
   - Reuse `OfflineDocVaultCard.tsx` (`offlineDocVaultIdb.ts`) + owner-scoped encrypted/masked Firestore records for Passport, Student Visa, and FRRO issue/expiry dates, checklists, and 90/60/30-day renewal reminders.

## Phase 2 — Daily Student & Living Essentials (`P1`)
3. **REQ-02 & REQ-03: Daily Food, Mess & Kaku Meal Contribution Tracker**
   - Extend `NutritionBudgetTab.tsx` / `MealLogEntry` with `currency` (`INR`/`BDT`), `mealSource` (`self` / `provided_by_other` / `free`), `providerName` ("Kaku"), `quantity`, bidirectional `syncedExpenseId` cleanup, and monthly provider reports.
4. **REQ-10: Hostel Expense & Shared Bill Enhancements**
   - Add Hostel presets (Rent, Electricity, Water, Wi-Fi, Household) on top of existing Bills/Monthly Allowance and move shared/IOU splitting to Firestore.
5. **REQ-06: BTech Timetable & Classroom Manager**
   - Build weekly timetable UI on top of `src/lib/icsTimetableParser.ts` with `teacher`, `roomNumber`, `classType` (`theory`/`practical`), clash detection, and cancellation/reschedule overrides.
6. **REQ-07: CT1 / CT2 & Internal Marks Manager**
   - Extend `StudyExamsTab.tsx` & `StudyAttendanceAndGpaTab.tsx` with `CT1`, `CT2`, `Assignment`, `Presentation`, and `Practical` components + target-grade gap calculator.

## Phase 3 — Career & Personal Life (`P2` / `P3`)
7. **REQ-08: Career OS + Opportunity OS Enhancements (`P2`)**
   - Add resume version tracking, interview round scheduling (Calendar-linked), and company notes to `CareerOsView.tsx`, plus Opportunity-to-Career handoff.
8. **REQ-09: Pet Care Manager (`P3`)**
   - Add real-world multi-pet profiles, feeding/cleaning/vet reminders, weight & health logs, and optional Finance OS expense sync.
