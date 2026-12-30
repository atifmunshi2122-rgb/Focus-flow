# Security Policy

## Supported Versions

Security updates and patches are provided for the active `main` branch (`v2.1.x`).

| Version / Branch | Supported |
| --- | --- |
| `main` (`v2.1.x`) | Yes |
| Older snapshots | No |

## Reporting a Vulnerability

If you discover a security or privacy vulnerability in **FocusFlow & Finance**, **please do not open a public GitHub issue**.

Instead, report it privately via GitHub Security Advisories (**Security → Advisories → Report a vulnerability**) on `atifmunshi2122-rgb/Focus-flow`, including:

- A clear description of the vulnerability and affected files/endpoints.
- Steps to reproduce or a minimal proof-of-concept.
- Potential impact (e.g., cross-UID data access, token exposure, rule bypass).

## Response & Disclosure Process

1. **Acknowledgement:** Reports are triaged as quickly as possible.
2. **Verification & Fix:** Confirmed issues are fixed on a private branch, covered by regression/emulator tests, and verified before release.
3. **Release & Notification:** Once patched on `main` and deployed, release notes / advisories are published without exposing exploitable user data.

## Architectural Security Boundaries

- **Firestore Security Rules:** Default-deny with owner-only (`request.auth.uid == userId`) isolation.
- **Serverless Secrets:** Service-account keys, `INTEGRATION_ENCRYPTION_KEY`, `CRON_SECRET`, and `YOUTUBE_DATA_API_KEY` must remain server-only (never prefixed with `VITE_`).
- **Health & Personal Data:** Sensitive health metrics and private notes are owner-scoped and excluded from public ranking projections.
