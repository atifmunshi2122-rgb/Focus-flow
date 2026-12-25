# FocusFlow AI (Son Gemini + FreeAI) — Provider Integration Guide

## 1. Architecture Summary
FocusFlow AI (internal module ID `son_gemini`, visible branding **FocusFlow AI — Powered by Gemini or FreeAI**) supports **two independent, server-proxied AI providers**:
1. **Google Gemini (Preserved Intact):** Uses `GEMINI_API_KEY`..`GEMINI_API_KEY_5` and `GEMINI_MODEL` (default `gemini-3.5-flash-lite`) via `generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` with `x-goog-api-key`.
2. **FreeAI (OpenAI-Compatible Gateway):** Uses `FREEAI_API_KEY`, `FREEAI_BASE_URL` (default `https://www.freeai.com/api/v1`), and `FREEAI_MODEL` (default `auto/coding:free`) via `POST /chat/completions` and `GET /models` with `Authorization: Bearer <FREEAI_API_KEY>`.

## 2. Key Guarantees
- **Zero Silent Fallback:** Selecting Google Gemini NEVER silently falls back to FreeAI on error, and selecting FreeAI NEVER silently falls back to Google Gemini. Errors surface clearly to the user.
- **Exact Tool Name Restoration:** `buildToolSanitizationMaps` + `restoreOriginalToolName` maintain a deterministic bijective map so underscored tool names (e.g., `personal_memory.create`) are never corrupted.
- **Single Output-Token Limit:** FreeAI requests send `max_tokens` only (never both `max_tokens` and `max_completion_tokens`).
- **SSE Streaming & Bounded Retries:** `parseOpenAISsePayload` handles comments/heartbeats, text deltas, indexed multi-tool-call deltas, usage, `[DONE]`, and rejects interrupted streams without executing incomplete tool calls. `fetchWithBoundedRetry` retries transient `429/502/503/504` with `Retry-After` (capped at 3s) and never retries `400/401/403/404`.
- **Manual-Only Endpoints:** `GET /api/son-gemini/models` and `POST /api/son-gemini/test-connection` trigger only on explicit user button clicks, never on app load.
- **Default OFF & Privacy Notice:** FocusFlow AI remains **DEACTIVATED** by default until verified with the 6-digit Firebase Activation Code. When FreeAI is selected, the Control Center displays an explicit **External AI Privacy Notice** warning that free-tier third-party upstream providers may log or train on prompts.

## 3. Required Server Environment Variables
| Variable | Required For | Default |
|---|---|---|
| `GEMINI_API_KEY` (and optional `_2`..`_5`) | Google Gemini | *(none)* |
| `GEMINI_MODEL` | Google Gemini | `gemini-3.5-flash-lite` |
| `FREEAI_API_KEY` | FreeAI | *(none)* |
| `FREEAI_MODEL` | FreeAI | `auto/coding:free` |
| `FREEAI_BASE_URL` | FreeAI | `https://www.freeai.com/api/v1` |
| `SON_AI_DEFAULT_PROVIDER` | Server default | `gemini` |
