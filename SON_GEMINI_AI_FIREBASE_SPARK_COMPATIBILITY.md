# Son Gemini AI — Firebase Spark Compatibility

- **Zero Cloud Functions / Cloud Run / SQL / paid backend required.**
- **Zero Firestore reads/writes while deactivated.** `firebase/firestore` is dynamically imported inside `createFirestoreActivationAdapter()` only when a user clicks Activate or Deactivate.
- **No continuous Firestore listeners** are registered by Son Gemini AI.
- **Storage footprint:** Only 1 tiny `users/{uid}/sonGeminiConfig/state` document per activated user (plus 1 transient proof doc deleted immediately after activation).
- **Existing app data:** Tool operations call existing `src/lib/api.ts` and Personal Memory Gatekeeper paths with no duplicate database.
