# FocusFlow — Social & Squads Page Audit

**Audit Scope:** Source-code + live browser inspection (`http://localhost:3000/#social`, Guest Mode, Desktop `1440x900` & Mobile `375x812`). Zero code modified.

## 1. Inspected Files
- `src/components/social/SocialHubView.tsx` (1,161 lines)
- `src/components/social/FriendList.tsx` (94 lines)
- `src/components/social/CreateSquadForm.tsx` (115 lines)
- `src/components/social/StudyChat.tsx`, `src/components/social/SharedStudyTimer.tsx`, `src/components/social/FloatingMiniChat.tsx`
- `server/routes/social.routes.ts` (405 lines) & `server/socialService.ts`

## 2. Confirmed UI/UX & Functional Findings

### SOC-01 (P1) — Broken Empty-State Copy Referencing Missing "Join Squad by Invite Code" Input
- **File:** `src/components/social/SocialHubView.tsx` (Squad empty state + `joinCodeInput` state at line 106)
- **Problem:** The `No Study Squads Yet` empty state instructs users to *"paste an invite code in 'Join Squad by Invite Code'"*, but in Guest Mode / empty state on `#social` no `Join Squad by Invite Code` input is rendered alongside `No Study Squads Yet`.
- **Evidence:** Confirmed by live browser QA on `http://localhost:3000/#social` (`1440x900` & `375x812`).
- **Recommended Improvement:** Render the invite-code join input directly inside the Squads card / empty state so users can immediately paste an invite code.
- **Acceptance Criteria:** Users on `#social` with 0 squads see and can submit an invite code directly from the Squads section.

### SOC-02 (P2) — Desktop 3-Column Grid Imbalance (~65% Empty Vertical Void in Column 3)
- **File:** `src/components/social/SocialHubView.tsx:464` (`grid grid-cols-1 lg:grid-cols-3 gap-4`)
- **Problem:** Column 1 (`Find Study Friends` + `Social Privacy Controls`) and Column 2 (`Create Study Squad` + `No Study Squads Yet` + `New 25m Session`) stack tall, while Column 3 holds only the short locked `Squad Chat` card, leaving ~65% empty vertical space on `1440x900`.
- **Evidence:** Confirmed in Desktop screenshot (`/Users/munshimdatif/.gemini/antigravity/brain/72310898-0ce1-43cf-a564-4ac185073bf9/.system_generated/steps/18/media_0.png`).
- **Recommended Improvement:** Replace the monolithic 3-column dump with tabbed sub-navigation (`Overview`, `Friends`, `Discover`, `My Squads`, `Activity`) and a balanced 2-column asymmetric split (`7/5` or `8/4`).
- **Acceptance Criteria:** Every desktop tab fills its viewport grid cleanly without awkward empty columns.

### SOC-03 (P2) — Missing Guest Mode Guidance Banner
- **File:** `src/components/social/SocialHubView.tsx:439-462`
- **Problem:** In Guest Mode, users can type in `Find Study Friends`, fill `Create Study Squad`, or click `New 25m Session` without any banner explaining that cloud Social/Squads features require signing in.
- **Recommended Improvement:** Show a concise, non-blocking sign-in banner when `!firebaseUser?.uid` explaining which actions require authentication.
- **Acceptance Criteria:** Guest users immediately understand how to unlock cloud Friends, Squads, and Chat.

### SOC-04 (P2) — Heading Hierarchy & Native Checkbox Inconsistency
- **File:** `src/components/social/CreateSquadForm.tsx:52`, `src/components/social/FriendList.tsx:28`, `src/components/social/SocialHubView.tsx:620-635`
- **Problem:** `Create Study Squad` uses `<h2>` while peer card titles use `<h3>`, and `Social Privacy Controls` uses raw `<input type="checkbox">` instead of accessible toggle switches matching the rest of FocusFlow.
- **Acceptance Criteria:** All peer card headers use `<h3>`, and privacy controls use accessible `role="switch"` toggles.

### SOC-05 (P2) — Missing Error / Retry State When `loadOverview()` Fails
- **File:** `src/components/social/SocialHubView.tsx:139`
- **Problem:** Network/API errors during `loadOverview()` are not surfaced with an inline error card + Retry button.
- **Acceptance Criteria:** Failed overview loads render a clear error banner with a working Retry action.

## 3. Executed Tests
- `node --import tsx --import ./test/test_bootstrap.ts --test test/social_phase6.test.ts test/career_cloud_and_social_sync.test.ts test/bugfixes_5_security_recurrence_notifications_squads.test.ts`: **9 passed, 0 failed**.
