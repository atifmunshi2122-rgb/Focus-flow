# Opportunity OS — Initial Audit

**Date:** 2026-12-24  
**Branch:** `main`

## Separation from Existing Systems
- `CareerOsView.tsx` remains untouched (continues managing job applications).
- **Opportunity OS** is an independent standalone module (`opportunity_os` NavTab) focused on scholarships, hackathons, competitions, certifications, workshops, and community programs.
- Storage key: `ff_opportunity_os_v1_<uid>` — zero `firestore.rules` or `storage.rules` modifications.
- Zero AI APIs, zero fabricated listings, zero scraping; all links validated with `isSafeHttpUrl` (`http:` / `https:` only).
