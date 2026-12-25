# FocusFlow — Firebase Spark Cost & Quota Impact Report

**Audit Date:** 2026-12-25  
**Target Plan:** Firebase Spark (Free Tier)

## 1. Firestore Read / Write / Listener Impact Summary
| Area Changed | New Collections | New `onSnapshot` Listeners | Background Polling | Net Firestore Read/Write Delta |
|---|---:|---:|---:|---|
| Study RPG + Hunter Event Bridge | 0 | 0 | 0 | **0** (100% local-first engine + existing sync) |
| Achievement Passport Metrics (`passportMetrics.ts`) | 0 | 0 | 0 | **0** (reads existing in-memory `clientDataCache` only) |
| QR Chamber & Public Portal (`PublicAchievementPassportView.tsx`) | 0 | 0 | 0 | **0** (remains strictly 1 single-doc read per public GET; bounded 12s timeout; manual Retry only) |
| FocusFlow AI (`sonGemini.routes.ts`, `geminiProvider.ts`, Control Center & Dashboard) | 0 | 0 | 0 | **0** (provider preference stored in per-UID `localStorage`; `/models` and `/test-connection` are manual-only HTTP calls with zero Firestore access) |

## 2. Spark-Compliance Controls Verified
- **Zero automatic background publication** of Achievement Passports.
- **Zero automatic model-list fetches on app startup** (`GET /api/son-gemini/models` fires only when the user clicks **Refresh Models**).
- **Per-instance AI usage guardrails** (`GEMINI_DAILY_REQUEST_LIMIT`, `GEMINI_DAILY_TOKEN_LIMIT`, `GEMINI_MAX_CONCURRENT_PER_USER`) apply uniformly to both Google Gemini and FreeAI without writing usage counters to Firestore.
- **Zero modifications** to `firestore.rules` or Firebase project configuration.
