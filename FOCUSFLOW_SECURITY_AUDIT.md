# FocusFlow — Security & Privacy Audit

**Audit Date:** December 30, 2026  
**Methodology:** Static source inspection of `firestore.rules`, `server/`, `vercel.json`, `.env.example`, `src/`, and `npm audit --omit=dev`. No secrets or `.env` files were read, and no production Firebase data was accessed.

---

## Summary of Findings by Severity

| Severity | Count | Key Areas |
| --- | --- | --- |
| **CRITICAL** | 2 | Production npm dependency advisories (`cross-spawn`, `websocket-driver`) |
| **HIGH** | 5 | Firebase SDK production advisories (`@firebase/firestore`, `firebase`, `@grpc/grpc-js`), per-instance rate-limiter fallback |
| **MEDIUM** | 3 | Permissive CSP directives (`'unsafe-inline'` scripts, `https:`/`wss:` `connect-src`), `.innerHTML = ''` DOM cleanup, client-local Health/Opportunity cloud sync parity |
| **LOW** | 1 | Deprecated CI runner/action versions (`actions/setup-java@v4` Node 20 warnings) |

---

## Detailed Findings

### SEC-01 — Critical & High Production Dependency Vulnerabilities
- **Severity:** **CRITICAL** (`2` packages) / **HIGH** (`4` packages)
- **Evidence:** `npm audit --omit=dev --json` reported `6` production vulnerabilities (`fixAvailable: true` for all):
  - `cross-spawn` (`7.0.0 - 7.1.0`) — **critical**
  - `websocket-driver` (`<=0.8.2`) — **critical**
  - `firebase` (`<=13.4.0`), `@firebase/firestore` (`<=4.20.0`), `@firebase/firestore-compat` (`<=0.4.18`), `@grpc/grpc-js` (`<=1.13.6`) — **high**
- **Impact:** Exposes Node/Express server and bundled dependencies to known upstream CVEs when deployed.
- **Recommendation:** Run `npm audit fix` (and test `firebase` / `@grpc/grpc-js` minor/patch upgrades) followed by full `npm run typecheck`, `npm test`, and emulator rules verification.

### SEC-02 — Serverless In-Memory Rate Limiter Fallback
- **Severity:** **HIGH**
- **Evidence:** `server/security.ts:8, 138-154, 195-210` (`rateLimitMap = new Map<string, RateLimitRecord>()`), `server/version.ts:186-192`
- **Impact:** On Vercel serverless functions, each cold-start instance maintains an isolated in-memory `Map`. Without `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` configured in production, attackers can bypass rate limits across concurrent serverless instances.
- **Recommendation:** Provision Upstash Redis in Vercel Production and enforce fail-closed startup/health alerts when `rateLimitStore === 'unavailable'` or `'memory'` in `NODE_ENV=production`.

### SEC-03 — Permissive Content Security Policy (`vercel.json`)
- **Severity:** **MEDIUM**
- **Evidence:** `vercel.json:57-58`
  - `script-src 'self' 'unsafe-inline' https://apis.google.com ...` (`'unsafe-eval'` was removed locally, `'unsafe-inline'` remains)
  - `connect-src 'self' blob: https: wss:`
- **Impact:** Allowing `'unsafe-inline'` scripts reduces XSS defense-in-depth, and `connect-src https: wss:` permits outbound connections to arbitrary HTTPS/WSS hosts if an injection ever occurred.
- **Recommendation:** Replace `'unsafe-inline'` with hash/nonce-based script execution where Vite allows, and narrow `connect-src` to explicit Firebase, Google APIs, YouTube, and first-party origins.

### SEC-04 — `.innerHTML = ''` Clearing in `YouTubeEmbedPlayer.tsx`
- **Severity:** **MEDIUM**
- **Evidence:** `src/components/study/learningHub/YouTubeEmbedPlayer.tsx:186, 229` (`containerRef.current.innerHTML = '';`)
- **Impact:** Currently only clears an empty string (safe as written), but using `innerHTML` triggers static security scanners and sets a risky pattern.
- **Recommendation:** Replace with `containerRef.current.replaceChildren()` for DOM-safe child clearing.

### SEC-05 — Health & Local-First Module Cloud Sync Parity
- **Severity:** **MEDIUM**
- **Evidence:** `src/lib/fitness/healthSystemEngine.ts`, `src/lib/opportunity/opportunityEngine.ts`, `src/lib/mistakeMemory/mistakeMemoryEngine.ts`
- **Impact:** While `buildPublicHealthRankingPayload` strictly strips `weightKg`, `heightCm`, `age`, `limitations`, and `bioNote`, local-only stores rely on manual JSON backup or browser `localStorage` until full server-backed sync is wired.
- **Recommendation:** Keep `cloudSyncConsent` opt-in strict and route future cloud Health sync exclusively through owner-validated authenticated API endpoints.

---

## Verified Security Controls (Positive Findings)
- **Firestore Rules (`firestore.rules`):** Default-deny policy with `isOwner(userId)` isolation across user subcollections.
- **Secret Scanning CI (`.github/workflows/ci.yml:14-40`):** Automated `git grep` scan for private keys, `GOCSPX-` OAuth secrets, and `fai_` tokens on every push/PR.
- **CSP `'unsafe-eval'` Removed & `SECURITY.md` Added:** Verified zero `eval(` / `new Function` in `src/`, replaced real-looking browser keys in `.env.example` with placeholders, and added `SECURITY.md`.
