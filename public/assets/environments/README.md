# Local 3D Environment Assets

FocusFlow's 3D Visual Engine uses **local procedural PMREM HDRI rigs** (`HDRILightingRig.tsx` + `src/features/visual-effects/environmentPresets.ts` powered by Drei `<Environment frames={1}>` and `<Lightformer>`).

Benefits:
- **0 KB** binary download at runtime
- **100% offline / Firebase Spark compatible**
- **World-specific lighting** for all 8 environments (`solo_leveling`, `jujutsu_kaisen`, `soulsborne`, `cyberpunk`, `minimal_rpg`, `neutral_home`, `study_studio`, `ocean_horizon`)
- Graceful directional/hemisphere light fallback when WebGL PMREM generation fails

If you later add compressed `.hdr` / `.exr` studio maps here, keep each file under 500 KB and register its relative path via `optionalHdriFile` in `src/features/visual-effects/environmentPresets.ts`.
