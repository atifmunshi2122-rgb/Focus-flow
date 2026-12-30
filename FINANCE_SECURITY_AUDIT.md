# FocusFlow — Finance Security Audit

**Audit Scope:** Source-code-only inspection (zero code modifications).  
**Repository:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock` (`feat/health-system-p0-p7` / `3022484`)

---

## 1. Security Controls Verified

| Control | Status | Evidence |
|---|---|---|
| Firestore Owner Isolation (`isOwner(userId)`) | **PASS** | `firestore.rules:415-439` — `/users/{userId}/expenses/{expenseId}` and `/bills/{billId}` enforce `isOwner(userId)`, `request.resource.data.userId == userId`, and `affectedKeys().hasOnly(...)`. |
| Firestore Positive Integer Amount Validation | **PASS** | `firestore.rules:421` — `isPositivePaise(request.resource.data.amountPaise)`. |
| API Authentication & Ownership (`canAccess`) | **PASS** | `server/routes/finance.routes.ts:5, 437, 709, 942, 1181, 1372` & `server/routes/shared.ts:117` (`itemUserId === authUserId`). |
| Category Ownership Fallback | **NOTE** | `server/routes/finance.routes.ts:531-555` — Allows reading shared system/default categories (`c.userId === 'usr_atif_default'` or `'system'`), scoped read-only. |

---

## 2. Confirmed Security & Privacy Findings

### FSEC-01 (P1) — Missing Idempotency Keys on Core Mutation Endpoints
- **File:** `server/routes/finance.routes.ts` (lines 305, 484, 742, 1227, 1397)
- **Problem:** While `POST /finance/bills/:id/pay` (line 1094) and Monthly Allowance deposits support `idempotencyKey`, `POST /finance/income`, `POST /finance/expenses`, `POST /finance/recurring`, `POST /finance/savings-goals`, and `POST /envelopes` do not accept or deduplicate an `idempotencyKey`.
- **Real-World Impact:** Mobile network retries or double-taps can create duplicate financial transactions.
- **Recommended Solution:** Support optional `idempotencyKey` (bounded TTL cache or per-record key check) on all `POST` financial creation routes.
- **Dependencies:** None.
- **Acceptance Criteria:** Re-sending the same `POST /finance/expenses` request with identical `idempotencyKey` returns the existing record without creating a duplicate.

### FSEC-02 (P2) — Client-Local `localStorage` Storage of Receipt Photos, Wallets & IOUs
- **Files:** `src/components/finance/TransactionsLedger.tsx` (line 65), `src/components/finance/MultiAccountWalletCard.tsx` (line 37), `src/components/finance/RefundIouTrackerCard.tsx` (line 47)
- **Problem:** Receipt images and local wallet/IOU records are stored unencrypted in browser `localStorage` (though UID-prefixed) and are excluded from server-side account deletion/export endpoints.
- **Real-World Impact:** Account deletion or cross-device logout/export workflows do not include or purge local-only `receiptsByTxId` if not explicitly cleared on sign-out.
- **Recommended Solution:** Ensure logout/account-deletion cleanup clears all `ff_wallet_*`, `ff_refund_iou_*`, and `receiptsByTxId` keys, or move them to authenticated Firestore storage.
- **Dependencies:** `FIN-01`.
- **Acceptance Criteria:** Account deletion and sign-out leave zero residual financial/receipt data in `localStorage`.

### FSEC-03 (P3) — Category Lookup Falls Back to Substring Match (`includes`)
- **File:** `server/routes/finance.routes.ts` (lines 538–541, 553–554)
- **Problem:** When resolving `categoryId` or `categoryName`, the endpoint uses `.toLowerCase().includes(...)`, which can misclassify a category if one name is a substring of another.
- **Recommended Solution:** Prefer exact case-insensitive match first, and only use curated alias mapping instead of arbitrary substring matching.
- **Dependencies:** None.
- **Acceptance Criteria:** Creating an expense with an exact category name never resolves to an unintended substring match.
