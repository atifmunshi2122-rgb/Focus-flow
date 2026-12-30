# FocusFlow — Squad Management Audit

**Audit Scope:** Inspection of `server/socialService.ts`, `server/routes/social.routes.ts`, `src/lib/leaderboardService.ts`, and `src/components/social/SocialHubView.tsx`. Zero code modified.

## 1. Squad Lifecycle & Roles Matrix

| Capability | Backend (`socialService.ts`) | Frontend (`SocialHubView.tsx`) | Status |
|---|---|---|---|
| Create Squad (`private` / `public` / `unlisted`) | `createSocialSquad` (`lines 368-412`) | `CreateSquadForm.tsx` | **Implemented** |
| Invite Member (25-member cap, block check) | `inviteToSocialSquad` (`lines 443-492`) | Partial | **Partial** |
| Respond to Squad Invitation | `respondSquadInvitation` (`lines 494-530`) | Implemented | **Implemented** |
| Role Management (`promote`, `demote`, `transfer_ownership`, `remove`) | `manageSocialSquadMember` (`lines 532-594`) | **Missing UI** | **Backend Only** |
| Leave Squad / Delete Squad (Owner) | `manageSocialSquadMember('leave')`, `deleteSocialSquad` (`596`) | Partial | **Partial** |
| Squad Challenges (`focus_hours`, `tasks`, `topics`) | `getSquadWeeklyChallenges` (`lines 909-978`) | Read-only bars | **No Claim Flow** |

## 2. Confirmed Squad Management Findings

### SQM-01 (P1) — Role Management & Ownership Transfer UI Completely Missing
- **Files:** `server/routes/social.routes.ts:257-277`, `server/socialService.ts:532-594`, `src/components/social/SocialHubView.tsx`
- **Problem:** The backend already validates and executes `promote`, `demote`, `remove`, and `transfer_ownership` with strict owner/moderator permission checks, but zero components in `src/` call `POST /social/squads/:id/members` for role changes or ownership transfer.
- **Recommended Fix:** Add a **Members & Roles** panel inside Squad Details (visible when `myRole === 'owner' || myRole === 'moderator'`) with Promote, Demote, Remove, and Transfer Ownership (owner-only with `confirmAction`).
- **Acceptance Criteria:** Squad owners can promote moderators, transfer ownership, and remove members directly from Squad Details.

### SQM-02 (P2) — Squad Invitations Lack Expiration TTL & Join-Request Approval
- **File:** `server/socialService.ts:443-530`
- **Problem:** Unlike `roomInvitations` (`ROOM_INVITE_TTL_MS = 15m`), `squadInvitations` never expire, and there is no "Request to Join" approval workflow for discoverable squads.
- **Recommended Fix:** Add `expiresAt` (e.g., 7 days) on `squadInvitations` and an optional `joinRequests` approval queue for `public` squads with approval required.
- **Acceptance Criteria:** Expired squad invites are rejected cleanly, and owners/moderators can approve or decline join requests.
