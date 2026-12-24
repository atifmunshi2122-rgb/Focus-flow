# Son Gemini AI — Permission Model

## Module-Level CRUD Controls
Each of the 20 FocusFlow module IDs has independent `read`, `create`, `update`, and `delete` flags stored per authenticated UID.
- **Default `delete` OFF** for `finance`, `recovery`, and `sheet_hub`.
- The agent has **no tool** to edit its own permissions or erase its security activity log.

## Autonomous vs Protected Actions
- **Routine (allowed when `allowRoutineAutonomousActions` is ON):** READ/search, creating tasks, habits, or Personal Memory entries, updating non-sensitive fields.
- **Protected (always requires explicit user approval when enabled):**
  - Any `DELETE` operation
  - Any tool with `requiresConfirmation: true` or `isBulkOrDestructive: true`
  - Any `UPDATE` or `DELETE` on `finance`
  - Any write on `recovery`

## Forbidden Arguments
`validateToolArgsSecurity()` blocks custom prototypes and forbidden keys: `__proto__`, `constructor`, `prototype`, `uid`, `userId`, `ownerUid`, `activationCode`, `submittedCode`, `apiKey`, `accessToken`, `refreshToken`, `password`.
