# Son Gemini AI — Gemini API Setup (Waiting for Owner)

Current provider status: **`NOT_CONFIGURED`**.

## Why No API Key Is Embedded
Putting a raw Gemini API key in React components or `VITE_*` variables exposes it in the public JS bundle.

## Supported Next Steps (When Owner Provides Credentials)
1. **Recommended on Firebase Spark:** Evaluate **Firebase AI Logic** (client SDK protected by Firebase App Check) and implement a new adapter satisfying the `GeminiProvider` interface in `src/features/son-gemini/providers/geminiProvider.ts`.
2. **Alternative (Requires Server Proxy):** If using a secret server-side Gemini API key, deploy an approved backend proxy (note: Cloud Functions requires Blaze plan; an external server or Vercel Function proxy must enforce Firebase ID token verification and rate limiting).
3. Never commit API keys to Git or pass them in chat/source files.
