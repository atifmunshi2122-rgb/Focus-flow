# FocusFlow — Firebase Spark Cost Report (Study RPG × Hunter Integration)

## Summary

The Study RPG × Hunter System final integration is **100% Firebase Spark-compatible** and introduces **zero** new Firestore collections, listeners, polling loops, or paid Firebase dependencies.

## Delta Resource Impact

| Resource | Added by This Integration | Notes |
|---|---:|---|
| New Firestore collections | **0** | All Hunter state, Academic Tracking settings, retry queue, and import checkpoints use UID-scoped `localStorage` |
| New Firestore snapshot listeners | **0** | Event updates propagate via in-page `CustomEvent` (`GAME_MODE_EVENT`, `PROGRESSION_UPDATED_EVENT`) |
| Background polling | **0** | None added |
| Additional Firestore reads (Academic Tracking toggle / panel) | **0** | Reads `localStorage` and `clientDataCache.getStudyTopics()` only |
| Additional Firestore reads (Historical Import preview / confirm) | **0** | Uses already-cached Study OS topics only |
| Additional Firestore writes (Hunter Academic XP) | **0** | Written locally via `saveHunterState()` |
| Changes to `firestore.rules` | **None** | Untouched |
| Changes to Firebase production config | **None** | Untouched |

## Existing Server-Authoritative Study RPG Flow

- Signed-in Study RPG XP awards continue using the existing `api.awardXP` flow unchanged.
- Historical Academic Progress Import explicitly bypasses `api.awardXP` to prevent re-awarding XP or creating extra Firestore writes.
