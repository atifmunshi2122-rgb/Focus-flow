# Achievement Passport — Visual & Responsive Layout QA Report

## 1. Confirmed Layout Defect & Fix (QR Chamber URL Stacking)
- **Observed Bug:** In `AchievementPassportQrCard.tsx`, the inner chamber used `lg:grid-cols-[auto_1fr]` inside the left split column (`xl:grid-cols-[1.06fr_1fr]`) of `AchievementPassportModuleView.tsx` and applied `break-all` to the public URL `<p>`. Beside the 260px QR frame, this left ~120–160px of horizontal space and forced the URL to wrap vertically character-by-character.
- **Root Fix Applied:**
  - `src/components/gamification/AchievementPassportQrCard.tsx`:
    - Changed inner layout to `grid-cols-1 2xl:grid-cols-[auto_minmax(0,1fr)]` so the URL chamber stacks cleanly on laptop/tablet/mobile and only sits side-by-side when ultra-wide (`2xl+`) width is available.
    - Removed `break-all` and rendered the canonical public URL inside a full-width `min-w-0` container with `overflow-x-auto whitespace-nowrap` and an independent inline **Copy Link** button.
  - `src/components/gamification/AchievementPassportModuleView.tsx`:
    - Updated split columns to `xl:grid-cols-[minmax(0,1.06fr)_minmax(0,1fr)]` with `min-w-0` wrappers to eliminate grid-track blowout and horizontal page overflow.

## 2. QR Scannability & Motion Integrity
- `QRHologramFrame.tsx` keeps the QR image static, crisp (`imageRendering: 'pixelated'`), unrotated, unblurred, on a high-contrast `bg-white` quiet zone.
- Ambient energy rings/particles surround the frame without overlapping QR modules.
- All Passport 2.0 components honor `useReducedMotion()` and remain standalone (zero `AppContext` or `firestoreService` imports).

## 3. Verification Scope & Honest Limitation
- **Verified:** Static CSS/layout audit, TypeScript typecheck, production Vite bundle (`PublicAchievementPassportView` + `AchievementPassportModuleView`), and automated regression checks in `test/achievement_passport.test.ts` (Tests 10, 16, 17).
- **Not Executed in Sandbox:** Live headless browser screenshot capture across desktop/tablet/mobile viewports and live image-based QR decoding from rendered PNG screenshots were not executed in this no-network sandbox environment and remain recommended as a quick post-deploy visual check.
