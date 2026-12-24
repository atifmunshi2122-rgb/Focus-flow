# Son Gemini AI — Activation Security

## Core Rules
- **Default state:** `DEACTIVATED` for every account. Missing, malformed, or mismatched UID records always resolve to `DEACTIVATED`.
- **No hardcoded secret:** No activation code exists anywhere in TypeScript, React, Vite env vars, tests, or Git commits.
- **No client-readable code:** The client never reads `systemConfig/sonGeminiActivation`.
- **Rules untouched:** Existing `firestore.rules` was NOT modified. Proposed additions are in `firestore.rules.son-gemini-proposed` awaiting owner review and manual merge.

## Verification Flow (Proposed)
1. Owner manually creates `systemConfig/sonGeminiActivation` in Firebase Console (`{ activationCode, enabled: true, version: 1, updatedAt }`).
2. User enters 6-digit code in **Settings → Son Gemini AI**. Input clears immediately on submit.
3. App creates a transient proof doc `users/{uid}/sonGeminiActivationProofs/{proofId}`.
4. Firestore Rules compare `submittedCode` server-side against `systemConfig/sonGeminiActivation.activationCode`.
5. On match, app writes `users/{uid}/sonGeminiConfig/state` (`activated: true`, NO code stored) and deletes the proof doc.
6. On mismatch or missing rules, activation stays `DEACTIVATED`.

## Honest Brute-Force Limitation
Firestore Security Rules do **not** provide server-side rate limiting or lockout counters. A 6-digit code has 1,000,000 combinations and **must not** be treated as strong authentication. Combine with Firebase Authentication, Firebase App Check, and periodic code rotation in Firebase Console.
