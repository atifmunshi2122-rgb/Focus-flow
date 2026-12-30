# FocusFlow — Testing Coverage & Verification Gaps

**Audit Date:** December 30, 2026

---

## 1. Executed & Observed Baseline

| Check | Command | Outcome | Notes |
| --- | --- | --- | --- |
| TypeScript | `npm run typecheck` | **PASS** (`0` errors) | Executed on current working tree |
| Unit & Integration Suite | `npm test` | **PASS** (`2,087` tests, `290` suites: `2,080` pass, `0` fail, `7` skipped) | Non-emulator suite via Node Test Runner + `tsx` |
| Production Build | `npm run build` | **PASS** (`vite build` + `esbuild` `api/index.js`) | Verified cleanly in `5.03s` prior to final doc/config pass |
| Firestore Emulator Rules | `npm run test:all-rules` | **NOT EXECUTED HERE** | `6` emulator test files exist in `test/`, run in CI |
| Production Dependency Audit | `npm audit --omit=dev` | **6 VULNERABILITIES** | `2` critical, `4` high (`fixAvailable: true`) |
| Browser E2E (Playwright) | `N/A` | **MISSING** | `0` Playwright tests in repository (`NO_PLAYWRIGHT`) |

---

## 2. Existing Emulator & Integration Test Files (`test/`)
- `265` test files total in `test/`, including `6` Firestore Emulator test files:
  - `test/firestore_emulator_rules.test.ts`
  - `test/joint_vault_keyless_emulator.test.ts`
  - `test/sheet_hub_emulator_isolation.test.ts`
  - `test/sheet_hub_rules_emulator.test.ts`
  - `test/source_freeze_rules_emulator.test.ts`
  - `test/wellbeing_rules_emulator.test.ts`

---

## 3. Critical Missing Test Coverage

1. **Automated Browser E2E Tests (Playwright):**
   - **Missing:** Full-stack browser journeys verifying real DOM rendering, authentication state transitions, IndexedDB offline writes -> reconnect sync, and multi-tab `storage` synchronization.
   - **Required Journeys:**
     - Guest -> Google Sign-In -> Logout -> Account Switch (verify zero cross-UID leakage in UI & `localStorage`).
     - Finance transaction creation -> atomic bill payment -> page refresh -> balance parity.
     - Health System (`THE SYSTEM`) onboarding -> workout log -> refresh -> backup export/restore.
     - Achievement Passport publish -> public `/passport/:token` render -> token rotation/revocation.
2. **Mobile Responsive Layout & Touch-Target Regression Tests:**
   - **Missing:** Automated viewport checks at `360px`, `390px`, `430px`, and `768px` verifying `scrollWidth <= innerWidth` (no horizontal overflow), bottom-nav clearance, and modal fit.
3. **Production Serverless Middleware & Redis Rate-Limit Integration Tests:**
   - **Missing:** Live integration test against Upstash Redis REST mock/container verifying cross-instance rate-limit enforcement (`server/security.ts`).
4. **Decouple Brittle Static-Regex Tests:**
   - **Gap:** Tests such as `test/my_home_3d_routine_and_rig.test.ts` and `test/performance_and_ui_fixes.test.ts` assert literal comment/source substrings rather than behavioral outcomes, which should be migrated to behavioral assertions.
