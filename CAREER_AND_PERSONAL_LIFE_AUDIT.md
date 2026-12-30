# FocusFlow — Career & Personal Life Requirements Audit

**Audit Scope:** Source-code-only inspection (zero code modifications).

## REQ-08: Career Application Tracker (Career OS + Opportunity OS)
- **Status:** **PARTIALLY IMPLEMENTED** | **Priority:** **P2**
- **Relevant Files & Lines:**
  - `src/components/career/CareerOsView.tsx:40-90` (Job Application Kanban `APPLICATION_STAGES`, `company`, `role`, `stipendOrCtc`, `stage`, `deadline`, DSA tracker, Codeforces/LeetCode sync)
  - `src/components/opportunity/OpportunityOSView.tsx:42-90` (Scholarships/Internships/Hackathons pipeline, `classifyDeadline`, eligibility check, analytics, soft-delete/undo, CSV/JSON export)
- **Missing Functionality:**
  1. Resume version / tailored-CV attachment tracking per application.
  2. Interview round scheduling (date/time/interviewer/round type) integrated with FocusFlow Calendar.
  3. Dedicated Company database (notes, contacts, past rounds) shared between Career OS and Opportunity OS.
- **Database & API Requirements:** Sync `CareerOsStore` and `OpportunityStore` consistently to Firestore (Opportunity OS currently uses `localStorage` via `loadOpportunityStore(uid)`).
- **Recommended Solution:** Add `resumeVersionLabel`, `interviewRounds[]`, and `companyId` to `JobApplication` and bridge `OpportunityOSView` "Apply" actions into `CareerOsView` without creating a third tracker.
- **Acceptance Criteria:** User can track resume version, schedule interview rounds, and manage internships/jobs in one connected pipeline.

## REQ-09: Pet Care Manager
- **Status:** **NOT IMPLEMENTED** | **Priority:** **P3**
- **Relevant Files & Lines:** `src/components/home/MyHomePet.tsx:85-207`, `src/components/home/MyHomeView.tsx:167, 1278, 2137, 3396` (3D virtual streak companion pet only — Mochi/Kibo).
- **Missing Functionality:** Multi-pet real-world profiles (species, breed, DOB), feeding schedule, pet food expense link to Finance OS, cleaning/litter reminders, weight history log, behaviour journal, health observation notes, and vet appointment/vaccination reminders.
- **Database & API Requirements:** New `users/{uid}/pets` and `users/{uid}/petLogs` collections (or UID-scoped store) with optional Finance expense sync for pet food/vet bills.
- **Recommended Solution:** Build a lightweight **Pet Care** module (separate from the 3D virtual streak pet) that reuses FocusFlow Calendar reminders and `api.createExpense` for pet food/vet costs.
- **Acceptance Criteria:** User can manage 1+ real pets, log feeding/weight/vet visits, receive cleaning/vet reminders, and optionally sync pet expenses to Finance OS.
