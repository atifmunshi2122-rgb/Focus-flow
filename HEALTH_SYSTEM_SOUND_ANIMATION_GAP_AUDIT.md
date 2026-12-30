# FocusFlow Health System — Sound & Animation Gap Audit

**Date:** 2026-12-30  
**Reference:** `https://dev4vr4th.github.io/LEVELLING---PRODUCTIVITY-SYSTEM/app.html` (`sfx.js` & Settings)

## Feature Matrix

| Capability | Reference Behavior | FocusFlow Current State | Required Action |
|---|---|---|---|
| Master sound toggle | On/Off | `soundEffects` boolean existed in `HealthSystemProfile` | **Extend** into full `SystemSoundSettings` (`enabled`, sub-toggles, volume) |
| Button click sound | Soft click | Only `playClickSound` in legacy `sound.ts` | **Add** `click` / `toggle-on` / `toggle-off` / `panel-open` / `panel-close` in `systemSoundEngine.ts` |
| Quest completion sound | Distinct sound | Shared `playTaskCompleteSound` | **Add** `quest-accepted` & `quest-completed` procedural chimes |
| Level-up sound | Distinct sound | Not wired in Health System | **Add** `level-up` rising electronic fanfare |
| Rank-up sound | Cinematic sound | Not wired in Health System | **Add** `rank-up` ascending chime |
| Boss sound | Entry and victory | Generic `playTaskCompleteSound` on defeat | **Add** `boss-start` & `boss-defeat` with `cinematic` priority |
| Timer ticking | Independent toggle | `timerTicking` boolean existed in Profile without Web Audio tick | **Add** `timer-tick` (default OFF) wired to Rest Timer |
| Final countdown beeps | Last 5 seconds | Missing | **Add** `countdown-beep` (default ON) for `5..1s` |
| Animation preferences | Full / Reduced / Off | `animationIntensity` existed in Profile | **Extend** with Cinematic Video, Ambient Effects, and Micro-Interactions toggles |
| Cinematic controls | Video playback | 5 MP4s integrated in `CinematicVideoOverlay` | **Connect** to `cinematicVideos` preference toggle |
