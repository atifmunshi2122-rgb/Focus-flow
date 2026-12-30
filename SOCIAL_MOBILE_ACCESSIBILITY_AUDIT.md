# FocusFlow — Social Mobile & Accessibility Audit

**Audit Scope:** Live browser QA (`1440x900` & `375x812`) + `SocialHubView.tsx`, `FriendList.tsx`, `CreateSquadForm.tsx`, `FloatingMiniChat.tsx`, `StudyChat.tsx`. Zero code modified.

- **Passes:**
  - Zero horizontal overflow on `375x812` mobile viewport.
  - `FloatingMiniChat.tsx:335-341` handles `env(safe-area-inset-top/bottom)` cleanly.
  - `StudyChat.tsx` and `FloatingMiniChat.tsx` include `aria-label`, `aria-expanded`, and `aria-live="polite"`.
- **Gaps:**
  - `SMOB-01` (`P2`): Missing sticky sub-tab bar on mobile causes long vertical scrolling across all social sections.
  - `SMOB-02` (`P2`): Inline `Accept`/`Reject` (`SocialHubView.tsx:540-560`) and `-5h`/`+5h` (`lines 822-835`) buttons are below `36px` touch-target height.
  - `SOC-04` (`P2`): `CreateSquadForm.tsx:52` uses `<h2>` instead of `<h3>`, and `SocialHubView.tsx:620-635` uses raw checkboxes without `role="switch"`.
  - `SCOL-01` (`P2`): `StudyChat.css` & `SharedStudyTimer.tsx:108` hardcode dark hex colors instead of Theme Studio `--ff-*` variables.
