# Achievement Passport 3.0 — Product Requirements Document (PRD)

**Brand Identity:** `FOCUSFLOW // HUNTER IDENTITY PROTOCOL`  
**Baseline:** `8156bd7` on `main`

## Vision

Upgrade the Public Achievement Passport (`/passport/:token`) and the In-App Passport Forge preview into a cohesive, futuristic, read-only Hunter Identity portal — preserving all existing QR token security, allowlist privacy, and Firebase Spark constraints.

## Section Order

1. **Cinematic Identity Hero** (`PassportIdentityHero`) — avatar, display name, Hunter world, rank emblem/placeholder, rank title, equipped title, academic level badge (if allowed), and Hunter XP bar.
2. **Hunter Rank Showcase** (`HunterRankShowcase`) — current rank, next rank unlock requirement, animated progress bar, and honest Rank Evolution History (no fabricated history).
3. **Progression Telemetry** (`PassportProgressionTelemetry`) — Focus, Hunter, and Academic telemetry grouped cleanly; omits unverified metrics.
4. **Personal Best Records** (`PassportPersonalRecords`) — verified record chamber (streak, mastered topics, cleared gates).
5. **Achievement Trophy Chamber** (`PassportAchievementGallery`) — rarity filter, search, and actual unlock dates.
6. **Academic Achievement Archive** (`PassportAcademicArchive`) — distinct Hunter Academic XP/Level vs Study RPG Level; aggregated data only.
7. **Milestone Chronicle** (`PassportMilestoneChronicle`) — initial 5 milestones with client-side **View All Milestones** expansion and category filters.
8. **Shareable Identity Card** (`PassportIdentityShareCard`) — Copy Link & native Web Share from published snapshot only.
9. **Read-Only Privacy Footer** — snapshot disclosure and zero-login notice.

## Out of Scope (This Phase)

- Rank image artwork generation (architecture & 35-slot manifest prepared for a future phase).
- Raster poster image export (no heavy `html2canvas`/`html-to-image` dependency added).
- Server-side changes to QR token hashing or Firestore security rules.
