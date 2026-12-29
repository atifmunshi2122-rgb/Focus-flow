export type DynamicWeatherKind = 'clear' | 'rain' | 'snow' | 'sakura' | 'storm';

export interface DynamicSkyState {
  phase: 'dawn' | 'day' | 'sunset' | 'night';
  skyColor: string;
  fogColor: string;
  sunIntensity: number;
  ambientIntensity: number;
  wetSurfaceRoughnessMultiplier: number;
  lightningFlash: number;
}

export function computeDynamicSkyState(
  hourOfDay: number,
  weather: DynamicWeatherKind = 'clear',
  elapsedSec = 0
): DynamicSkyState {
  const h = ((hourOfDay % 24) + 24) % 24;
  let phase: DynamicSkyState['phase'] = 'day';
  let skyColor = '#38bdf8';
  let fogColor = '#0f172a';
  let sunIntensity = 1.4;
  let ambientIntensity = 0.7;

  if (h >= 5 && h < 8) {
    phase = 'dawn';
    skyColor = '#fb923c';
    fogColor = '#1e1b4b';
    sunIntensity = 0.95;
    ambientIntensity = 0.55;
  } else if (h >= 17 && h < 20) {
    phase = 'sunset';
    skyColor = '#ea580c';
    fogColor = '#1e1328';
    sunIntensity = 1.05;
    ambientIntensity = 0.5;
  } else if (h >= 20 || h < 5) {
    phase = 'night';
    skyColor = '#0f172a';
    fogColor = '#060914';
    sunIntensity = 0.45;
    ambientIntensity = 0.35;
  }

  const isWet = weather === 'rain' || weather === 'storm';
  const wetSurfaceRoughnessMultiplier = isWet ? 0.38 : 1.0;

  let lightningFlash = 0;
  if (weather === 'storm') {
    const cycle = elapsedSec % 9.5;
    if (cycle < 0.14) lightningFlash = 0.9;
    else if (cycle > 0.22 && cycle < 0.34) lightningFlash = 0.55;
  }

  return {
    phase,
    skyColor,
    fogColor,
    sunIntensity: isWet ? sunIntensity * 0.72 : sunIntensity,
    ambientIntensity,
    wetSurfaceRoughnessMultiplier,
    lightningFlash,
  };
}
