# FocusFlow — Prioritized Improvement Roadmap

**Audit Date:** December 30, 2026

---

## P0 — Critical Production Blockers

### P0-01: Upgrade Vulnerable Production Dependencies
- **Severity:** CRITICAL
- **Affected Files:** `package.json`, `package-lock.json`
- **Problem:** `npm audit --omit=dev` reports `6` production vulnerabilities (`cross-spawn`, `websocket-driver` critical; `firebase`, `@firebase/firestore`, `@firebase/firestore-compat`, `@grpc/grpc-js` high).
- **Why it matters:** Unpatched critical/high CVEs in production runtime dependencies expose the Express API and Firebase client/admin layers.
- **Recommended Solution:** Run `npm audit fix` (and verify `firebase` / `@grpc/grpc-js` compatibility), then re-run `npm run typecheck`, `npm test`, `npm run test:all-rules`, and `npm run build`.
- **Dependencies:** None.
- **Acceptance Criteria:** `npm audit --omit=dev` reports `0` critical and `0` high vulnerabilities, and all 2,080+ unit/emulator tests pass.

### P0-02: Enforce Shared Redis Rate Limiting in Production
- **Severity:** CRITICAL (for multi-instance serverless security)
- **Affected Files:** `server/security.ts:138-154`, `server/version.ts:186-192`, `.env.example:84-87`
- **Problem:** Without `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, rate limiting falls back to a per-instance in-memory `Map`.
- **Why it matters:** Global brute-force and expensive-endpoint throttling cannot be enforced across multiple Vercel serverless instances.
- **Recommended Solution:** Provision Upstash Redis in Vercel Production and verify `/api/health` reports `rateLimitStore: "upstash"`.
- **Dependencies:** Upstash Redis credentials in Vercel Production environment.
- **Acceptance Criteria:** Multiple concurrent requests across serverless invocations share a single rate-limit counter; `/api/health` reports `rateLimitStore: "upstash"`.

---

## P1 — High Priority Reliability & Testing

### P1-01: Add Automated Playwright E2E Suite in CI
- **Severity:** HIGH
- **Affected Files:** `.github/workflows/ci.yml`, `package.json`, new `e2e/` directory
- **Problem:** Zero Playwright/browser E2E tests exist (`265` Node tests only).
- **Why it matters:** Visual layout overflows, OAuth redirects, mobile bottom-nav clipping, and offline-to-online IndexedDB sync regressions are not caught automatically.
- **Recommended Solution:** Add `@playwright/test` covering login/guest isolation, offline workout/task sync, Finance transaction balances, mobile `360px`/`390px` viewports, and Passport QR sharing.
- **Dependencies:** Firebase Emulator + local `npm run dev` test harness.
- **Acceptance Criteria:** CI runs Playwright E2E checks on every PR to `main` and blocks merge on failure.

### P1-02: Tighten `vercel.json` Content Security Policy
- **Severity:** HIGH
- **Affected Files:** `vercel.json:57-58`
- **Problem:** `script-src` still includes `'unsafe-inline'`, and `connect-src` allows `https: wss:` broadly.
- **Why it matters:** Broad `connect-src` and `'unsafe-inline'` weaken XSS containment.
- **Recommended Solution:** Replace `https: wss:` in `connect-src` with explicit Firebase, Google APIs, YouTube, and Upstash domains, and evaluate hash/nonce script policies after verifying Google OAuth/Picker.
- **Dependencies:** Live browser verification of Google OAuth, Sheets Picker, and YouTube embeds.
- **Acceptance Criteria:** Tightened CSP passes all live integrations with zero CSP violation console errors.

---

## P2 — Medium Priority Architecture & Feature Completion

### P2-01: Split Oversized Monolith Modules
- **Severity:** MEDIUM
- **Affected Files:** `src/lib/api.ts` (`5,350` lines), `src/lib/firestoreService.ts` (`5,328` lines), `server/db.ts` (`4,392` lines), `src/context/AppContext.tsx` (`3,997` lines), `src/components/study/StudyView.tsx` (`3,988` lines), `src/components/home/MyHomeView.tsx` (`3,833` lines)
- **Problem:** Domain APIs, state providers, and UI views are concentrated in 3,000–5,300 line files.
- **Why it matters:** Slows code review, increases merge conflicts, and triggers unnecessary context re-renders.
- **Recommended Solution:** Extract domain-specific API clients (`api/finance.ts`, `api/study.ts`, `api/tasks.ts`) and split `AppContext` into focused `TimerContext`, `AuthContext`, and `UiDialogContext` while re-exporting from `AppContext` for backward compatibility.
- **Dependencies:** Existing unit & integration tests.
- **Acceptance Criteria:** No new regressions; `AppContext` consumer re-renders decrease during timer ticks.

### P2-02: Connect Remaining Pending Titles in 10,000-Title Catalog
- **Severity:** MEDIUM
- **Affected Files:** `src/features/gamification/rewardTitlesEngine.ts`, `public/data/reward-titles-10000.json`
- **Problem:** Only `2,625` of `10,000` titles are wired to live event sources; `7,375` remain pending.
- **Why it matters:** Users browsing the catalog see locked/unreachable titles with no active progression path.
- **Recommended Solution:** Either connect remaining title categories to deterministic metrics or clearly badge/filter active vs upcoming titles in the UI.
- **Dependencies:** `progressionDispatcher.ts`.
- **Acceptance Criteria:** 100% of visible unlockable titles map to verifiable progression events.

### P2-03: Replace `.innerHTML = ''` in `YouTubeEmbedPlayer.tsx`
- **Severity:** MEDIUM
- **Affected Files:** `src/components/study/learningHub/YouTubeEmbedPlayer.tsx:186, 229`
- **Problem:** Uses `containerRef.current.innerHTML = ''` for cleanup.
- **Why it matters:** Flags DOM-XSS static analyzers unnecessarily.
- **Recommended Solution:** Use `containerRef.current.replaceChildren()`.
- **Dependencies:** None.
- **Acceptance Criteria:** Zero `innerHTML` occurrences in `src/`.

---

## P3 — Low Priority Polish & CI Maintenance

### P3-01: Upgrade GitHub Actions Node 20 Runner Dependencies & First-Time "Simple Mode"
- **Severity:** LOW
- **Affected Files:** `.github/workflows/ci.yml:49`, `src/lib/workspaceModes.ts`
- **Problem:** CI logs deprecation warnings on older runner actions (`setup-java@v4`), and new users see 25+ modules immediately.
- **Why it matters:** Prevents future CI breakage when GitHub retires Node 20 action runtimes, and reduces cognitive overload for first-time users.
- **Recommended Solution:** Track updated major action releases in `.github/workflows/ci.yml` and offer a first-login Workspace Mode selector (`Simple`, `Exam`, `Finance`, `All`).
- **Dependencies:** None.
- **Acceptance Criteria:** Zero CI deprecation warnings; first-time users can pick a starter workspace mode without hiding any existing routes.
