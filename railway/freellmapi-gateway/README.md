# FocusFlow — Railway Private FreeLLMAPI Gateway

Lightweight zero-dependency Node.js 22+ reverse gateway designed to sit on Railway between Vercel (`https://focus-flow-by-atif.vercel.app`) and a **private** `freellmapi` service (no public domain on `freellmapi`).

## Architecture

```text
Vercel FocusFlow Backend (/api/intelligence/*)
  ── HTTPS + Bearer GATEWAY_SHARED_SECRET ──▶
Railway freellmapi-gateway (public *.up.railway.app)
  ── Railway Private Network + Bearer FREELLMAPI_API_KEY ──▶
Railway freellmapi (private only, SQLite volume)
```

## Exact Allowlisted Endpoints

- `GET /v1/models`
- `POST /v1/chat/completions` (supports SSE streaming)
- `POST /v1/responses`
- `POST /v1/messages`
- `POST /v1/embeddings`

Every other route returns `404`; wrong HTTP methods on allowlisted paths return `405`.

## Required Environment Variables

| Variable | Description |
|---|---|
| `GATEWAY_SHARED_SECRET` | High-entropy server-to-server secret shared with Vercel |
| `FREELLMAPI_API_KEY` | Private FreeLLMAPI unified API key (never sent to Vercel or browsers) |
| `FREELLMAPI_INTERNAL_BASE_URL` | Fixed internal Railway origin (e.g. `http://freellmapi.railway.internal:<PORT>`) |
| `GATEWAY_TIMEOUT_MS` | Upstream timeout in milliseconds (default: `30000`) |
| `GATEWAY_MAX_CONCURRENT_REQUESTS` | Maximum in-flight requests before returning `503` + `Retry-After` (default: `32`) |
| `GATEWAY_SHUTDOWN_DRAIN_MS` | Graceful `SIGTERM`/`SIGINT` drain window in milliseconds (default: `10000`) |
| `PORT` | Listening port provided by Railway (default: `8080`) |

## Local Test Command

```bash
node --test railway/freellmapi-gateway/server.test.mjs
```
