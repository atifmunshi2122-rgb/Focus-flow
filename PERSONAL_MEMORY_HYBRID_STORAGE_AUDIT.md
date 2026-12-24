# Personal Memory OS — Balanced Hybrid Storage Audit

**Date:** 2026-12-24  
**Branch:** `main` (uncommitted & **not pushed/deployed** per instructions)

## Four-Layer Architecture
1. **Firestore (Primary Active Target):** Active memories, important/pinned memories, active mistakes/lessons, compact archive references (`firestore.rules` untouched; proposed additive rule documented in `PERSONAL_MEMORY_GATEKEEPER_AUDIT.md`).
2. **Google Drive (Backup & Archive):** `PersonalMemory_Master.json` via `drive.file` scope (in-memory token only, updated in place by file ID).
3. **IndexedDB / Local Working Layer:** Drafts, offline cache, pending queue, popup history, Spark estimates.
4. **Memory Gatekeeper:** Client-side validation (`ALLOWED`, `REJECTED`, `DUPLICATE`, `CONFLICT`, `INVALID_SCHEMA`, `UNAUTHORIZED`, `SIZE_LIMIT_EXCEEDED`), SHA-256 verification, and 90-day archive-candidate classification (**suggestions only** — never auto-archives or deletes).
