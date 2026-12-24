# Personal Memory OS — Hybrid Storage Usage Report

**Date:** 2026-12-24  
**Firebase Plan:** Spark (Free Plan)

## Cost & Quota Controls
- **No Blaze / Cloud Functions / Cloud Run / Firebase Storage / SQL added.**
- **Classifier:** Protects `pinned`, `importance: high|critical`, and relationship-linked records from archive suggestions.
- **Optimizer:** Flags documents > 128 KB conservatively and computes estimated archivable byte reduction (explicitly labeled as local estimates, not billed Firestore totals).
- **Rules safety:** `firestore.rules` was **NOT modified**.
