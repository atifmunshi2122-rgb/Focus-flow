# Son Gemini AI — Architecture

Son Gemini AI is an independent, default-OFF FocusFlow agent located in `src/features/son-gemini/`.

## Module Layout
- `types/sonGemini.ts` — Core types, limits (`SON_GEMINI_LIMITS`), default DEACTIVATED state, module permission defaults.
- `activation/sonGeminiActivation.ts` — UID-scoped activation state, 6-digit challenge verification adapter, immediate deactivation, dynamic `firebase/firestore` import only when user clicks Activate/Deactivate.
- `providers/geminiProvider.ts` — Provider interface (`NOT_CONFIGURED` default, no fake AI responses, no frontend API keys).
- `permissions/sonGeminiPermissions.ts` — UID-scoped module CRUD permissions & destructive action approval policy.
- `agent/sonGeminiExecutionGuard.ts` — Prompt-injection detection, untrusted-data wrapping, forbidden-key & custom-prototype blocking, argument size cap, operationId deduplication.
- `agent/sonGeminiAgent.ts` — Orchestrator enforcing activation → dedup → tool lookup → permissions → security/schema validation → approval gate → timeout-guarded execution → audit log.
- `tools/sonGeminiToolRegistry.ts` — Typed CRUD tools wired directly to `src/lib/api.ts` and `src/features/personal-memory/`.
- `history/sonGeminiActivityLog.ts` — UID-scoped audit log & chat history with secret redaction.
- `components/SonGeminiControlCenter.tsx` — Settings Control Center UI.
- `components/SonGeminiDashboard.tsx` — Standalone Sidebar tab (`son_gemini`).

## Execution Pipeline
```text
User Request
  → Activation Check (UID + explicit ACTIVATED flag)
  → Operation ID Deduplication
  → Registered Tool Lookup
  → Module CRUD Permission Check
  → Execution Guard (prototype/forbidden keys/size cap)
  → Tool Schema Validation
  → Destructive/Bulk/Finance Approval Gate
  → Existing FocusFlow Repository (api.ts / Memory Gatekeeper)
  → Activity Log Audit Entry
```
