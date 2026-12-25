<div align="center">

# ⚡ FocusFlow & Finance

**All-in-One Executive Productivity, Study OS, Paise-Exact Personal Finance, Fitness 2.0, Personal Memory OS & Opt-In Solo Leveling Game Mode**

[![Live Demo](https://img.shields.io/badge/Live%20App-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://focus-flow-by-atif.vercel.app)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Firebase Spark](https://img.shields.io/badge/Firebase-Spark%20Ready-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)](https://firebase.google.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge)](#license--support)

[🚀 Open Live App](https://focus-flow-by-atif.vercel.app) · [🧠 Architecture](./SYSTEM_ARCHITECTURE.md) · [🤖 Son Gemini AI Report](./SON_GEMINI_AI_FINAL_REPORT.md) · [📋 Changelog](./CHANGELOG.md)

</div>

---

## ✨ What Makes FocusFlow Different

- **100% Deterministic Core (Zero-AI Required):** Every focus timer, financial ledger, spaced-repetition curve, and gamification loop runs deterministically with zero external AI dependency.
- **Zero-Drift Integer Paise Accounting:** All budgets, bills, envelopes, SIP calculators, and split ledgers use integer paise arithmetic ($1.00 = 100\text{ paise}$).
- **Opt-In by Design:** Both **Game Mode** and **Son Gemini AI** start **OFF by default**, adding zero clutter or network overhead until explicitly enabled.
- **Firebase Spark Compatible:** Built for the free Spark plan with UID-scoped Firestore rules, IndexedDB local-first caching, and Google Drive (`drive.file`) encrypted/versioned backups.

---

## 🧩 Core Modules

### ⚡ Focus, Productivity & Deep Work
- **Drift-Free Pomodoro & Stopwatch:** Monotonic timer with `1-Click Deep Work Lockdown` (starts Focus Timer + Ambient Rain Sound + optional Game Mode Aura).
- **`Cmd + K` Universal Command Center:** Jump to any of 20+ modules, run quick actions, toggle Game Mode, or search across tasks, bills, and study topics in milliseconds.
- **Hierarchical Tasks, Habits & Time-Blocking:** Nested checklists, idempotent recurring tasks, timezone-safe streaks (`Asia/Kolkata` default), and 30-day Trash recovery.
- **Digital Wellbeing 2.0 & Minimum Viable Day:** Distraction/doomscroll logging, Urge-Resisted counter, and low-energy day mode.

### 💰 Wealth, Finance & 23-Tab Google Sheets Sync
- **Ledgers, Bills & Envelopes:** Fixed vs. variable expenses, atomic bill payments with undo, multi-account wallet tracking, and 90%/100% envelope alerts.
- **Smart Money Tools:** Subscription Price-Hike Detector, Duplicate & Micro-Leak Scanner, Refund & IOU Tracker, and Indian SIP + Step-Up Wealth Calculator.
- **23-Worksheet Google Sheets Hub:** Automated `values:batchUpdate` sync with native interactive charts, formulas, and a durable exponential-backoff sync queue.

### 📚 Study OS, Career & Personal OS Suite
- **Study OS:** Multi-tier syllabus tracker, Ebbinghaus spaced-repetition queue, Exam Hall Simulator, Mistake Notebook, and 2-column print-ready cheat sheets.
- **Personal Memory OS & Unified Memory Migration:** IndexedDB-first (`focusflow_personal_memory_os_db`) local memory & lesson vault with deterministic automatic capture, sensitive-data blocking, SHA-256 integrity Gatekeeper, visible Google Drive backup (`Google Drive / FocusFlow Backups / Personal Memory Backup.json` via `drive.file` scope), and an idempotent **Import Older Memories** migration system (Mistake Memory, Decision Journal, Nightly Journal, unlocked Time Capsules, plus opt-in Cloud Study Mistakes) with **0 Firestore operations**.
- **Fitness 2.0 & Fitness Passport:** Smart Workout Studio, Exercise Academy, Mobility & Posture Studio, Sports Activity Center, Recovery Center, and SVG Activity Stamp Passport.
- **Standalone Lifestyle Modules:** Personal Diary OS, Device Command Center, Personal Environment Studio, Opportunity OS, 3D My Home, and Avatar Studio.

### ⚔️ Opt-In Game Mode (*Solo Leveling* Flagship + 5 Theme Skins)
- **Default-OFF Zero-Overhead Toggle:** Header pill (`Game Mode: OFF`) opens a 2-step Awakening Setup modal (*Solo Leveling*, *Jujutsu Kaisen*, *Soulsborne*, *Cyberpunk Netrunner*, *Minimal RPG*; `Lite` or `Full Immersion`).
- **Hunter Ranks & 5-Stat System:** `E-Rank` → `Monarch of Shadows` (`0` to `1000` Pomodoros), allocatable `STR / AGI / INT / VIT / LUK` attributes, and rank-colored Focus Edge Aura.
- **Daily Quests, Penalty Zone & Co-op Squad Boss Raids:** 4 daily objectives (`Monarch's Aura` 2x XP), a **15-minute Penalty Zone Recovery Sprint** to rescue missed-day streaks, and a 60-Pomodoro shared Squad Boss HP raid.
- **Loot Drops, Coin Shop, Shadow Legion & Sunday Replay:** Spend Coins on `Streak Freeze Scroll` & `2x Revision Elixir`, summon **Iron / Igris / Tank / Beru / Bellion**, equip flex titles (`Midnight Grinder`, `Bug Exorcist`), and browse your 5-slide **Sunday Executive Replay**.

### 🤖 Son Gemini AI (Opt-In, Default-OFF Agent)
- **Firebase 6-Digit Activation Gate:** Server-side Firestore Security Rules check against unreadable `systemConfig/sonGeminiActivation` (zero secrets in frontend code).
- **Server-Side Gemini Proxy:** `/api/son-gemini/chat` & `/api/son-gemini/status` verify Firebase ID tokens, rotate across up to **5 server-only API keys** (`GEMINI_API_KEY`–`GEMINI_API_KEY_5`) on quota/429 errors, and default to `gemini-3.5-flash-lite`.
- **21 Typed CRUD Tools & Multi-Turn Loop:** Module-level read/create/update/delete permissions, confirmation prompts for destructive/financial writes, prompt-injection tagging, and exportable audit logs.

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 5, Vite 8, Tailwind CSS v4, Motion (`motion/react`), Lucide Icons |
| **3D & Visuals** | Three.js, `@react-three/fiber`, `@react-three/drei`, `qrcode` |
| **Backend & Proxy** | Node.js 22, Express 4, Vercel Serverless (`api/index.js`) |
| **Database & Auth** | Firebase Authentication, Cloud Firestore (Spark Plan), IndexedDB |
| **Integrations** | Google Sheets API v4, Google Drive (`drive.file`), Google Calendar |
| **Testing & CI** | Node.js Test Runner (`tsx`), Firebase Firestore Emulator, GitHub Actions CI |

---

## 🚀 Quick Start

```bash
git clone https://github.com/atifmunshi2122-rgb/Focus-flow.git
cd Focus-flow
npm install
cp .env.example .env.local
npm run dev
```

### Environment Variables
- **Client (`.env.local` / Vercel):** `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.
- **Server-only (Vercel Production, never `VITE_`):** `GEMINI_API_KEY` (primary), optional `GEMINI_API_KEY_2` through `GEMINI_API_KEY_5`, optional `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).

---

## 📜 Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start local Express + Vite dev server |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm test` | Run unit, financial, security, and integration test suites |
| `npm run validate` | Run `typecheck` + `test` |
| `npm run build` | Typecheck, build Vite client, and bundle Vercel serverless `api/index.js` |

---

## 📚 Documentation

| Document | Purpose |
| :--- | :--- |
| [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) | System architecture & data flows |
| [SON_GEMINI_AI_FINAL_REPORT.md](./SON_GEMINI_AI_FINAL_REPORT.md) | Son Gemini AI architecture, activation security & Spark compatibility |
| [PRODUCTION_DEPLOYMENT_GUIDE.md](./PRODUCTION_DEPLOYMENT_GUIDE.md) | Cloud deployment guide |
| [BACKUP_RECOVERY_GUIDE.md](./BACKUP_RECOVERY_GUIDE.md) | Backup, recovery & retention procedures |
| [SECURITY_CHECKLIST.md](./SECURITY_CHECKLIST.md) | Security controls & Firestore isolation |
| [CHANGELOG.md](./CHANGELOG.md) | Release history & feature log |
| [UNIFIED_MEMORY_MIGRATION_AUDIT.md](./UNIFIED_MEMORY_MIGRATION_AUDIT.md) | Legacy memory sources audit & Spark isolation matrix |
| [UNIFIED_MEMORY_MIGRATION_IMPLEMENTATION.md](./UNIFIED_MEMORY_MIGRATION_IMPLEMENTATION.md) | Unified Memory Migration architecture & deduplication |
| [UNIFIED_MEMORY_MIGRATION_TEST_REPORT.md](./UNIFIED_MEMORY_MIGRATION_TEST_REPORT.md) | Migration test results & regression verification |

---

## License & Support

Licensed under the **MIT License**. Built by **Atif Munshi** — live at [focus-flow-by-atif.vercel.app](https://focus-flow-by-atif.vercel.app).
