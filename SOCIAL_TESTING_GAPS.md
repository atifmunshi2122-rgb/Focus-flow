# FocusFlow — Social & Squads Testing Gaps

**Audit Scope:** Existing test inspection + live execution. Zero code modified.

## 1. Executed & Passed Tests
- `node --import tsx --import ./test/test_bootstrap.ts --test test/social_phase6.test.ts test/career_cloud_and_social_sync.test.ts test/bugfixes_5_security_recurrence_notifications_squads.test.ts`: **9 passed, 0 failed** (covers user search without email leakage, friend request/block rules, squad roles/chat membership/rate limit, shared timer transitions, account switch state clearing, and squad ownership transfer/invite index).
- **Live Browser QA (`http://localhost:3000/#social`):** Verified Guest Mode rendering, zero console errors, and zero horizontal overflow on `1440x900` and `375x812`.

## 2. Unexecuted / Missing Test Coverage
1. **Multi-User Authenticated Playwright E2E:** Friend request send -> accept -> block -> unblock -> squad invite -> promote/transfer ownership -> shared timer -> chat across two authenticated accounts.
2. **Firestore Security Rules Emulator Tests for Social Chat & Squads:** Verifying non-member read/write rejection on `studyChatMessages` and `studySquads`.
3. **Pagination & Large Member List Tests:** 25-member squad rendering + `StudyChat` cursor pagination (`>60` messages).
4. **Notification Deduplication & Challenge XP Claim Idempotency Tests:** Pending implementation of `SPRIV-02` and `SADV-01`.
5. **Automated Accessibility (`axe-core`) & Light/Dark Theme Contrast Regression Tests:** Especially after migrating `StudyChat.css` to `--ff-*` tokens.
