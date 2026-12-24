# Personal Memory Gatekeeper & Drive Backup — Audit

**Date:** 2026-12-24  
**Branch:** `main`

## Existing Findings
- `src/lib/googleAuthGis.ts` already implements `requestGoogleDriveToken` with narrow scope `https://www.googleapis.com/auth/drive.file`.
- `firestore.rules` was inspected and **NOT modified or overwritten**.
- No existing `personalMemory` collection rule exists in `firestore.rules`, so live cloud writes to a new Firestore collection are intentionally gated off until the user approves & deploys an additive rule patch.

## Proposed Additive Firestore Rules Patch (NOT APPLIED)
```firestore
// Proposed minimal additive rule for active Personal Memory OS records:
match /users/{userId}/personalMemories/{docId} {
  allow read, write: if request.auth != null && request.auth.uid == userId;
}
```
> Apply and emulator-test only after explicit user approval. Never overwrite existing rules.
