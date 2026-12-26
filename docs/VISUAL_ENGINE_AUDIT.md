# FocusFlow 3D Visual Engine — Pre-Implementation Audit

- **Baseline Commit:** `b2483f5337888f10a823c8d4cfbc5c878f399e03` (`main`)
- **Installed Stack:** `three@^0.187.0`, `@react-three/fiber@^9.8.2`, `@react-three/drei@^10.7.9`, `three-stdlib@^2.36.1`, `react@^19.0.1`, `motion@^12.23.24`
- **Post-Processing Packages:** `@react-three/postprocessing` is **not** installed. Built-in `three/examples/jsm/postprocessing/` (`EffectComposer`, `RenderPass`, `ShaderPass`, `SSRPass`, `OutputPass`) **is** installed and typed via `@types/three@^0.187.0`. No new npm dependencies are required.

## Existing 3D Canvas & Effects Inventory

- `src/components/home/MyHomeView.tsx` — Existing WebGL `<Canvas>` (`shadows`, `dpr={[1, 1.5]}`), linear `<fog>`, `RoomLightingController`, `RoomWeatherEffects`, `MyHomeApartment` (`meshStandardMaterial` oak floor, static 2D `createWindowBackdropTexture` at `[-5.12, 1.95, -0.35]`).
- `src/components/study/SquadWebGLRoom.tsx` — Existing lazy WebGL `<Canvas>` (`shadows`, `dpr={[1, 1.5]}`), linear `<fog>`, `RoomLightingController`, `RoomWeatherEffects`, `StudyRoomEnvironment` (back window at `[0, 2.35, -4.16]` with solid flat sky plane).
- `src/components/avatar/AvatarStudioView.tsx` & `AvatarQAView.tsx` — Existing `<ContactShadows>` usage.
- `src/components/gamification/passport/AmbientParticleLayer.tsx` — Existing lightweight CSS/Motion ambient particles for Passport (reused as non-WebGL / low-tier fallback).
- `src/components/study-room/RoomWeatherEffects.tsx` — Existing Three.js `<points>` rain/snow/sakura/fireflies/dust system (preserved and complemented by shared `AmbientParticleSystem`).
- `src/features/avatar/avatarMaterialService.ts` — Existing avatar PBR tuning (`roughness`/`metalness` clone-and-dispose pattern).
- `src/theme/themeEngine.ts`, `colorHarmonyEngine.ts`, `gradientEngine.ts`, `palettes100.ts` — Existing CSS theme/palette engines (no 3D render-pipeline grading yet).
- `src/features/gamification/worlds/worldRegistry.ts` — Canonical 5-world presentation adapter registry (`solo_leveling`, `jujutsu_kaisen`, `soulsborne`, `cyberpunk`, `minimal_rpg`).
- `public/assets/environments/` — Did not exist (no `.hdr`/`.exr` assets shipped).

## 12-Technology Status Before Implementation

| # | Technology | Pre-Upgrade Status | Reuse / Upgrade Strategy |
|---|---|---|---|
| 1 | PBR Materials | Partially implemented | Add shared 8-preset PBR registry (`materialPresets.ts`) with clearcoat/transmission/emissive |
| 2 | Soft Shadows | Partially implemented | Upgrade `HDRILightingRig` + `RoomLightingController` with quality-scaled map size, radius, bias & `<ContactShadows>` |
| 3 | HDRI Lighting | Missing | Add local procedural PMREM `<Environment frames={1}>` + `<Lightformer>` rigs across 8 presets (0 KB external downloads) |
| 4 | Planar Reflection | Missing | Add `ReflectionSurface` using Drei `<MeshReflectorMaterial>` with mobile/low PBR fallback |
| 5 | Volumetric Fog | Missing (only linear `<fog>`) | Add GLSL height/density-attenuated `VolumetricAtmosphere` shader volume |
| 6 | Particle System | Partially implemented | Preserve `AmbientParticleLayer` & `RoomWeatherEffects`; add unified GPU `AmbientParticleSystem` for all 5 worlds |
| 7 | Colour Grading | Missing | Add scoped WebGL `ShaderPass` inside `ScenePostProcessing` (zero global CSS filters) |
| 8 | Procedural City Generation | Missing | Add seeded `InstancedMesh` `ProceduralCityBackdrop` (4 presets: cyberpunk, modern, fantasy, anime_modern) |
| 9 | Screen-Space Reflection (SSR) | Implemented in `three` addon, unused | Gate genuine `SSRPass` inside `ScenePostProcessing` behind `ultra` + WebGL2 + capability flag + safe fallback |
| 10 | Ocean Wave Spectrum | Missing | Add dual-mode `OceanWaveSurface` (Gerstner multi-frequency Phase 1 + directional spectral wave dispersion Phase 2) |
| 11 | Raymarched Vapour | Missing | Add bounded-volume GLSL FBM `RaymarchedVapour` (never full-screen by default, layered fallback on mobile/low) |
| 12 | God Rays | Missing | Add reusable GLSL light-shaft `GodRayController` anchored to light direction |
