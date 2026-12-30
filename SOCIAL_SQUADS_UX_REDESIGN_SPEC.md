# FocusFlow — Social & Squads UX Redesign Specification

**Audit Scope:** Design blueprint only (zero code modified). Preserves all existing APIs, Theme Studio tokens, and `NavTab` IDs.

## 1. Proposed Navigation & Component Hierarchy
- **Top Header Bar (Preserved + Refined):**
  - Title: `Social Study & Squads` + live pill counters (`Friends`, `Online`, `Squads`, `Pending Requests`, `Unread`) + `Enter 3D Study Room` CTA.
  - Sub-tab bar (`ThemeSegmentedControl`):
    1. `Overview` (default)
    2. `Friends` (`Friends Hub` + requests + search + profile drawer)
    3. `Discover` (`Squad Discovery` + invite code join)
    4. `My Squads` (`Squad Cards` + `Create Squad` modal/drawer + `Squad Details`)
    5. `Activity` (`Community Activity` + Notifications + Privacy Controls)

## 2. Desktop (`1440x900`) & Tablet (`768px`) Layout Spec
- **Overview Tab (Balanced 12-col Grid: `lg:col-span-7` + `lg:col-span-5`):**
  - Left (7 cols): Quick Action Strip (`Find Friend`, `Join by Code`, `Create Squad`), `Pending Requests` (if > 0), `My Active Squads` preview cards, and `Shared Focus Timer` card.
  - Right (5 cols): `Friends Online` compact list + `Recent Community Activity` feed + `Privacy Quick Status`.
- **My Squads / Squad Details Tab:**
  - Master-detail layout (`lg:col-span-4` squad list, `lg:col-span-8` selected Squad Detail with tabs: `Overview & Sprint`, `Members & Roles`, `Challenges`, `Live Chat & Room`).
- **Friends Tab:**
  - Search bar + `Pending Requests` + `Friends Grid` (`sm:grid-cols-2 xl:grid-cols-3`) + slide-over `FriendProfileDrawer` (Level, Streak, Study Progress if `showStudyProgress`, Invite, Block, Report).

## 3. Visual Design Direction
- Uses FocusFlow CSS variables (`--ff-surface-card`, `--ff-surface-muted`, `--ff-border-color`, `--ff-accent`, `--ff-text-primary`), `rounded-2xl` cards, subtle `1px` borders, `12px–16px` padding rhythm, `role="switch"` privacy toggles, and `prefers-reduced-motion` compliance.
- **Preserved:** `FriendList.tsx`, `CreateSquadForm.tsx`, `SharedStudyTimer.tsx`, `StudyChat.tsx`, `SquadWebGLRoom.tsx`, and all `api.*` social endpoints.
