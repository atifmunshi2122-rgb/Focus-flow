# System Architecture Specification

**FocusFlow & Finance** is an enterprise-grade, deterministic productivity and personal finance management platform. This document specifies the comprehensive system architecture, data flow paths, security boundaries, and component interactions.

---

## 1. High-Level Architectural Topology

```mermaid
flowchart TD
    subgraph ClientTier["Client Tier (Browser)"]
        UI["React 19 Application\n(Tailwind CSS v4 + Motion)"]
        State["AppContext & Local State\n(Paise Math & Monotonic Clocks)"]
        UI <--> State
    end

    subgraph SecurityProxy["Application Proxy Tier (Node.js / Express)"]
        RateLimiter["Sliding-Window Rate Limiter\n(300 req/min)"]
        AuthFilter["RSA-SHA256 JWT Validator\n(Google Public x509 Certs)"]
        Sanitizer["Sensitive Log Sanitizer\n(Redacts PII/Credentials)"]
        SyncQueue["Durable Sync Queue Service\n(Exponential Backoff + Jitter)"]
        RateLimiter --> AuthFilter --> SyncQueue
    end

    subgraph PrimaryDatabase["Primary Database (Authoritative Source of Truth)"]
        Firestore["Cloud Firestore\n- 15 Subcollections\n- Field Validation Rules\n- Atomic writeBatch Commits"]
    end

    subgraph SecondaryAnalytics["Secondary Analytics & Reporting Layer"]
        Sheets["Google Sheets API v4\n- 23 Master Worksheets\n- 5 Native Interactive Charts\n- Decoupled Cell Formats"]
    end

    ClientTier -- "REST / Health / Sync Queue" --> SecurityProxy
    ClientTier -- "Direct Real-time Sync\n(Firestore SDK with Rules)" --> Firestore
    SecurityProxy -- "Batch Ingestion / Queue Persist" --> Firestore
    SecurityProxy -- "values:batchUpdate (Raw Data & Formulas)" --> Sheets
```

---

## 2. Core Architectural Pillars

### 2.1 Single Authoritative Source of Truth (Cloud Firestore)
- **Role:** Primary database storing all user accounts, tasks, focus sessions, financial transactions, envelopes, and bills.
- **Data Integrity:** Double-entry consistency via integer paise ($1\text{ INR} = 100\text{ paise}$).
- **Security Boundaries:** Enforced via `firestore.rules` preventing cross-user data leakage and validating document schemas at the database engine level.

### 2.2 Secondary Analytical Reporting & SheetHub Layer (Google Sheets)
- **Role:** User-authorized executive presentation, automated formulas, data export, and incremental SheetHub inspection/writeback (supporting distinct `spreadsheets.readonly`, `spreadsheets`, and `spreadsheets` + `drive.file` OAuth scope modes).
- **Decoupled Architecture:** Schema formatting (`batchUpdate`) runs once during initialization to configure headers, banding, cell borders, number formats (`₹#,##0.00`), dropdowns, and 5 native charts. Routine sync invokes `values:batchUpdate`, preserving visual formatting completely.
- **Non-Destructive Resync:** Historical rebuilds clear data cells only (`values:batchClear` on `A2:Z`) while keeping Row 1 headers and chart definitions untouched.

### 2.3 Express Security & Ingestion Proxy
- **Role:** Handles protected server-side integrations, rate limiting, and durable sync orchestration.
- **Token Verification:** Verifies Google OAuth2 ID tokens and Firebase JWTs server-side before processing requests.
- **Rate Limiting:** Protects backend endpoints against brute force and denial-of-service using a memory-efficient sliding-window algorithm.

---

## 3. Data Flow & Transaction Sequences

### 3.1 Atomic Bill Payment & Financial Ledger Update

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Client as React Client (AppContext)
    participant FS as Cloud Firestore
    participant Queue as Durable Sync Queue
    participant Sheets as Google Sheets API

    User->>Client: Click "Pay Bill"
    Client->>Client: Generate idempotency token & validate bill status
    Client->>FS: Firestore writeBatch()
    Note over FS: 1. Update bill status = 'PAID'<br/>2. Insert paymentHistory record<br/>3. Insert expenseTransaction record<br/>4. Deduct envelope allocated balance
    FS-->>Client: Batch Commit Success (200 OK)
    Client->>Queue: Enqueue sync mutation ('bill', 'expense')
    Queue->>Sheets: values:batchUpdate (Append rows to Bills_Payments & Fixed_Expenses)
    Sheets-->>Queue: Success (200 OK)
    Queue-->>Client: Queue status = 'completed'
```

---

## 4. Subsystem Specifications

### 4.1 Financial Engine (`src/lib/financial.ts`)
- **Arithmetic Rule:** Strict integer math. All amounts are multiplied by 100 upon input and formatted with `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`.
- **Classification Engine:** Segregates expenses into Fixed (Rent, Utilities, Insurance, Subscriptions) and Variable (Groceries, Dining, Travel, Leisure).
- **Audit Trails:** Reversed payments retain the original transaction with `status: 'reversed'`, recording the timestamp and operator ID.

### 4.2 Time & Recurrence Engine (`src/lib/dateTime.ts`)
- **Timezone Standard:** Locked to `Asia/Kolkata` (`UTC+05:30`) with full UTC serialization.
- **Recurrence Logic:** Month-end clamping ensures that a bill due on the 31st defaults to the 28th/29th of February or the 30th of April without overflowing into subsequent months.
- **Idempotency Keys:** Recurring generation formats composite keys: `rec_{ruleId}_{YYYY-MM}`.

### 4.3 Google Sheets 23-Worksheet Architecture (`src/lib/googleSheetsService.ts`)
The workbook structure spans 23 dedicated worksheets with deterministic integer `sheetId`s:

```
[100] Executive_Dashboard ★    [108] Focus_Monthly           [116] Budgets
[101] Finance_Dashboard        [109] Tasks                   [117] Savings_Goals
[102] Productivity_Dashboard   [110] Task_Analytics          [118] Finance_Daily
[103] Focus_Sessions           [111] Productivity_Goals      [119] Finance_Weekly
[104] Focus_Daily              [112] Income                  [120] Finance_Monthly
[105] Focus_Weekly             [113] Fixed_Expenses          [121] Sync_Log
[106] Focus_Monthly            [114] Variable_Expenses       [122] Settings
[107] Focus_Weekly             [115] Bills_Payments
```

Embedded native charts:
1. **Income vs. Expense Column Chart** (`Executive_Dashboard` at row 17)
2. **Weekly Focus Hours Trendline** (`Productivity_Dashboard` at row 18)
3. **Fixed vs. Variable Expense Donut** (`Finance_Dashboard` at row 18)
4. **Net Savings Trajectory Area Chart** (`Finance_Dashboard` at row 34)
5. **Pomodoro Completion Frequency Column** (`Productivity_Dashboard` at row 34)

---

## 5. Security & Isolation Matrix

| Component | Security Mechanism | Threat Mitigation |
| :--- | :--- | :--- |
| **Client Routing** | Route guards and authentication state listeners | Prevents unauthorized UI access |
| **API Endpoints** | In-memory sliding-window rate limiter (300 req/min) | Mitigates brute-force and DoS attacks |
| **Authentication** | Cryptographic RSA-SHA256 signature verification | Prevents token spoofing and identity forgery |
| **Firestore Database** | Subcollection isolation & strict field validation rules | Enforces strict multi-tenant data boundaries |
| **Logging Subsystem** | Regex-based credential and PII masking | Prevents credential leaks in monitoring logs |
| **HTTP Transport** | `Strict-Transport-Security`, `nosniff`, `SAMEORIGIN` | Defends against MITM, clickjacking, MIME-sniffing |

---

## 6. Post-Audit Architecture & Integrity Guarantees

- **Authoritative XP & Quest Lifecycle:** Authenticated XP and level state are owned by `server/gamificationService.ts` and persisted atomically via Firestore transactions in `server/gamificationFirestoreStore.ts` (`users/{uid}/gamification/state` + deterministic `users/{uid}/gamificationEvents/{tx.id}` with `source:sourceId` uniqueness). On Vercel production, missing Firebase Admin credentials or Firestore transaction errors return HTTP `503` instead of falling back to ephemeral `/tmp` JSON.
- **System Quest Popup (`src/features/gamification/systemPopup/systemPopupStore.ts`):** Local-first presentation and FIFO notification queue backed by IndexedDB-first hydration (`hydrateSystemPopupFromIndexedDb`) with timestamp-checked `localStorage` fallback. Daily (`YYYY-MM-DD`) and Weekly (`YYYY-Www`) quests roll over in `Asia/Kolkata` by default while preserving completed history and personal quests. System quests advance only from verified completion events (never manual claims or failed API calls); personal quests are labeled `SELF-REPORTED` and never mint cloud-verified XP.
- **Finance Validation:** `src/lib/currency.ts` uses unified half-up rounding at the 3rd decimal place for both string and numeric inputs. Express `POST`/`PUT` endpoints for envelopes and subscriptions enforce strict field allowlists, non-negative safe-integer paise (`<= 1_000_000_000_000`), enum checks, and real calendar dates (`parseIsoDate`).
- **Gemini Usage Limits:** Upstream API keys are sent in the `x-goog-api-key` header (never URL query strings). Per-UID daily request, daily token, and concurrency limits are enforced **per-instance (best-effort)** in serverless memory (`scope: 'per_instance_best_effort'`). Distributed global quotas require shared durable storage with explicit cost/Spark trade-offs.
- **Chrome Extension Privacy:** See `chrome-extension/README.md` for host permission disclosures, `captureTitles` opt-in (`false` by default), `localRetentionDays` (`30` days default), excluded domains, and local vs cloud aggregate boundaries.
- **Runtime Matrix:** `package.json` targets Node `22.x` (`engines.node: "22.x"`). Full `npm audit`, `tsc --noEmit`, emulator rules tests, and production builds require `node_modules` / CI execution.

---

## 7. Personal Memory OS (IndexedDB Local-First + Google Drive Backup)

- **Firebase Spark Isolation:** Personal Memory OS (`src/features/personal-memory/`) performs **0 Firestore reads, 0 Firestore writes, and 0 Firestore deletes**, uses zero Firestore listeners/Storage, and leaves `firestore.rules` untouched.
- **Primary Storage (IndexedDB):** `src/features/personal-memory/engine/personalMemoryIndexedDb.ts` stores each user's `PersonalMemoryStore` in `focusflow_personal_memory_os_db` (`memory_stores` object store, keyed by `uid`) with `onupgradeneeded`, `onerror`, `onblocked`, and transaction failure handling, plus `updatedAt`-checked `localStorage` migration and fallback. Deleted memory IDs are recorded in `deletedIds` tombstones so deleted records never resurrect on merge/restore.
- **Deterministic Automatic Capture:** `autoCaptureMemoryEvent()` in `personalMemoryEngine.ts` captures observed facts (`confidence: 1.0`) and inferred patterns (`confidence: 0.1–0.95`) across Study Mistakes, Repeated Task Misses, Productivity Patterns, Habit Patterns, Important Decisions, User Preferences, and Lessons Learned. It blocks passwords/API keys/tokens/financial credentials, deduplicates by `sourceEventId`, increments `occurrenceCount` on matching `dedupeKey`, and surfaces non-repetitive recurrence reminders with Dismiss, Remind Later, and Mark Resolved actions.
- **Google Drive Visible Backup (`drive.file` OAuth):** `requestGoogleDriveFileOnlyToken()` in `src/lib/googleAuthGis.ts` requests incremental `https://www.googleapis.com/auth/drive.file` permission only when the user connects Google Drive. Access tokens remain strictly in React memory (never persisted in `localStorage`, `IndexedDB`, or backup JSON). `driveMemoryBackupService.ts` stores one consolidated SHA-256-verified JSON file at `Google Drive / FocusFlow Backups / Personal Memory Backup.json`, caches folder/file IDs to avoid repeated searches, skips uploads when the SHA-256 checksum is unchanged, debounces auto-backups, retries transient failures with capped exponential backoff, handles 401/403 token expiration/revocation cleanly, and compares `updatedAt` timestamps before restore so newer local memories are never silently overwritten.
- **Manual Google Cloud Console Setup Required:** Ensure the Google Cloud project OAuth 2.0 Web Client (`VITE_GOOGLE_OAUTH_CLIENT_ID` / configured client ID) has the Google Drive API enabled, Authorized JavaScript origins configured for your local/production domains, and `https://www.googleapis.com/auth/drive.file` listed on the OAuth consent screen.

