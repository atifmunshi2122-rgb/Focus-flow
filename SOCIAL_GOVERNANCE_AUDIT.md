# FocusFlow — Social Governance Audit

**Audit Scope:** Extension of `SOCIAL_SQUADS_MASTER_AUDIT.md` (zero code modified).

## 1. Governance & Operations Classification

| Capability | Status | Classification | Reusable System | Notes |
|---|---|---|---|---|
| 1. Squad Announcement Board | **Missing** | **Upgrade (Lightweight)** | `SocialStudySquad` + Squad Details | Add optional `pinnedAnnouncement` field rather than a full forum |
| 2. Squad Rules & Guidelines | **Missing** | **Upgrade / Unnecessary (Full)** | `CreateSquadForm.tsx` | Optional `rulesSummary` is useful; full violation-history engine is unnecessary for <=25-member squads |
| 3. Member Trust & Reputation | **Partial** | **Upgrade** | `getSquadWeeklyChallenges` | Show verified weekly squad contributions; avoid a second reputation XP system |
| 4. Squad Pins & Collections | **Partial** | **Existing (Local-Only)** | `StudyChat.tsx:118-155` (`Pinned Notes & Formulas`) | Sync pinned notes per squad; full multi-folder link collections unnecessary now |
| 5. Moderator Accountability & Boundaries | **Existing (Backend)** | **Upgrade (UI)** | `manageSocialSquadMember` (`socialService.ts:532-594`) | Backend enforces `owner` vs `moderator` rules; needs UI (`SQM-01`) + action log |

## 2. Governance Findings
- **SGOV-01 (P2):** Add an optional `pinnedAnnouncement` + `rulesSummary` field on `SocialStudySquad` (owner/moderator editable) with read/dismiss state, reusing Squad Details without introducing a separate forum engine.
- **SGOV-02 (P3):** Sync `StudyChat.tsx:118` `pinnedNotes` (`ff_squad_pinned_notes_v1_`) to squad storage so all squad members see pinned formulas/resources.
