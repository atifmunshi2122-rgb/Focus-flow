export type AmbientPreset = 'off' | 'rain' | 'drone' | 'ocean' | 'cafe';
export type AmbientLayerId =
  | 'rain'
  | 'cafe'
  | 'lofi'
  | 'ocean'
  | 'drone'
  | 'brownNoise'
  | 'pinkNoise'
  | 'vinyl'
  | 'binaural40hz';
export type AmbientMixerState = Record<AmbientLayerId, number>;

export interface AmbientMixerPreset {
  id: string;
  name: string;
  layers: AmbientMixerState;
  builtIn?: boolean;
}

export const DEFAULT_MIXER_STATE: AmbientMixerState = {
  rain: 0,
  cafe: 0,
  lofi: 0,
  ocean: 0,
  drone: 0,
  brownNoise: 0,
  pinkNoise: 0,
  vinyl: 0,
  binaural40hz: 0,
};

export const BUILT_IN_MIXER_PRESETS: AmbientMixerPreset[] = [
  {
    id: 'monsoon_study',
    name: 'Monsoon Study',
    layers: { ...DEFAULT_MIXER_STATE, rain: 0.45, lofi: 0.30, vinyl: 0.12 },
    builtIn: true,
  },
  {
    id: 'night_coder',
    name: 'Night Coder',
    layers: { ...DEFAULT_MIXER_STATE, rain: 0.25, lofi: 0.40, drone: 0.18 },
    builtIn: true,
  },
  {
    id: 'cafe_focus',
    name: 'Cafe Focus',
    layers: { ...DEFAULT_MIXER_STATE, cafe: 0.45, lofi: 0.25 },
    builtIn: true,
  },
  {
    id: 'deep_ocean',
    name: 'Deep Ocean',
    layers: { ...DEFAULT_MIXER_STATE, ocean: 0.45, drone: 0.22 },
    builtIn: true,
  },
  {
    id: 'gamma_40hz_focus',
    name: 'Gamma 40Hz Study',
    layers: { ...DEFAULT_MIXER_STATE, brownNoise: 0.35, binaural40hz: 0.25, vinyl: 0.10 },
    builtIn: true,
  },
];

const MIXER_PRESETS_STORAGE_KEY = 'ff_ambient_mixer_presets_v1';

interface ActiveNodes {
  masterGain: GainNode;
  cleanup: () => void;
}

let sharedCtx: AudioContext | null = null;
let currentNodes: ActiveNodes | null = null;
let currentPreset: AmbientPreset = 'off';
let currentVolume = 0.35;

function getOrCreateContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedCtx = new AudioCtx();
  }
  return sharedCtx;
}

function createNoiseBuffer(ctx: AudioContext, durationSeconds = 4): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const frameCount = sampleRate * durationSeconds;
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  let lastOut = 0;
  for (let i = 0; i < frameCount; i++) {
    const white = Math.random() * 2 - 1;
    // Brown-ish deterministic smoothing
    lastOut = (lastOut + 0.03 * white) / 1.03;
    data[i] = Math.max(-1, Math.min(1, lastOut * 3.2));
  }
  return buffer;
}

export function stopSoundscape(): void {
  if (currentNodes) {
    try {
      currentNodes.cleanup();
    } catch {
      // Ignore already disconnected Web Audio nodes
    }
    currentNodes = null;
  }
  currentPreset = 'off';
}

export function setSoundscapeVolume(volume: number): void {
  currentVolume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.35));
  if (currentNodes && sharedCtx) {
    currentNodes.masterGain.gain.setTargetAtTime(currentVolume, sharedCtx.currentTime, 0.08);
  }
}

export function getActiveSoundscape(): { preset: AmbientPreset; volume: number } {
  return { preset: currentPreset, volume: currentVolume };
}

export async function startSoundscape(
  preset: AmbientPreset,
  volume = currentVolume
): Promise<AmbientPreset> {
  if (preset === 'off') {
    stopSoundscape();
  stopAmbientMixer();
    return 'off';
  }

  const ctx = getOrCreateContext();
  if (!ctx) return 'off';

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return 'off';
    }
  }

  stopSoundscape();
  stopAmbientMixer();
  currentVolume = Math.max(0, Math.min(1, volume));
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  masterGain.gain.exponentialRampToValueAtTime(Math.max(0.01, currentVolume), ctx.currentTime + 0.45);
  masterGain.connect(ctx.destination);

  const stoppers: Array<() => void> = [];

  if (preset === 'rain' || preset === 'ocean' || preset === 'cafe') {
    const source = ctx.createBufferSource();
    source.buffer = createNoiseBuffer(ctx, 5);
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = preset === 'rain' ? 'lowpass' : preset === 'cafe' ? 'bandpass' : 'lowpass';
    filter.frequency.setValueAtTime(
      preset === 'rain' ? 780 : preset === 'cafe' ? 520 : 380,
      ctx.currentTime
    );
    filter.Q.setValueAtTime(preset === 'cafe' ? 0.65 : 0.9, ctx.currentTime);

    if (preset === 'ocean') {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.11, ctx.currentTime);
      lfoGain.gain.setValueAtTime(240, ctx.currentTime);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      stoppers.push(() => {
        lfo.stop();
        lfo.disconnect();
      });
    }

    source.connect(filter);
    filter.connect(masterGain);
    source.start();
    stoppers.push(() => {
      source.stop();
      source.disconnect();
    });
  } else if (preset === 'drone') {
    const freqs = [110, 164.81, 220];
    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.18, ctx.currentTime);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, ctx.currentTime);
    oscGain.connect(filter);
    filter.connect(masterGain);

    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.connect(oscGain);
      osc.start();
      stoppers.push(() => {
        osc.stop();
        osc.disconnect();
      });
    }
  }

  currentNodes = {
    masterGain,
    cleanup: () => {
      stoppers.forEach((fn) => fn());
      masterGain.disconnect();
    },
  };
  currentPreset = preset;
  return preset;
}

const activeMixerLayers = new Map<AmbientLayerId, ActiveNodes>();
let mixerState: AmbientMixerState = { ...DEFAULT_MIXER_STATE };

function startSingleLayerNode(
  ctx: AudioContext,
  layer: AmbientLayerId,
  volume: number
): ActiveNodes {
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  masterGain.gain.exponentialRampToValueAtTime(Math.max(0.005, volume), ctx.currentTime + 0.35);
  masterGain.connect(ctx.destination);
  const stoppers: Array<() => void> = [];

  if (layer === 'rain' || layer === 'ocean' || layer === 'cafe') {
    const source = ctx.createBufferSource();
    source.buffer = createNoiseBuffer(ctx, 5);
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = layer === 'rain' ? 'lowpass' : layer === 'cafe' ? 'bandpass' : 'lowpass';
    filter.frequency.setValueAtTime(
      layer === 'rain' ? 780 : layer === 'cafe' ? 520 : 380,
      ctx.currentTime
    );
    filter.Q.setValueAtTime(layer === 'cafe' ? 0.65 : 0.9, ctx.currentTime);

    if (layer === 'ocean') {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.11, ctx.currentTime);
      lfoGain.gain.setValueAtTime(240, ctx.currentTime);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      stoppers.push(() => {
        lfo.stop();
        lfo.disconnect();
      });
    }

    source.connect(filter);
    filter.connect(masterGain);
    source.start();
    stoppers.push(() => {
      source.stop();
      source.disconnect();
    });
  } else if (layer === 'lofi') {
    // Warm Lo-Fi minor-9th pad chord with gentle lowpass warmth
    const freqs = [174.61, 220.0, 261.63, 329.63, 392.0];
    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.11, ctx.currentTime);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, ctx.currentTime);
    oscGain.connect(filter);
    filter.connect(masterGain);

    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.connect(oscGain);
      osc.start();
      stoppers.push(() => {
        osc.stop();
        osc.disconnect();
      });
    }
  } else if (layer === 'drone') {
    const freqs = [110, 164.81, 220];
    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.16, ctx.currentTime);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, ctx.currentTime);
    oscGain.connect(filter);
    filter.connect(masterGain);

    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.connect(oscGain);
      osc.start();
      stoppers.push(() => {
        osc.stop();
        osc.disconnect();
      });
    }
  } else if (layer === 'brownNoise') {
    const source = ctx.createBufferSource();
    source.buffer = createNoiseBuffer(ctx, 5);
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280, ctx.currentTime);
    source.connect(filter);
    filter.connect(masterGain);
    source.start();
    stoppers.push(() => {
      source.stop();
      source.disconnect();
    });
  } else if (layer === 'pinkNoise') {
    const sampleRate = ctx.sampleRate;
    const frameCount = sampleRate * 4;
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < frameCount; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11));
      b6 = white * 0.115926;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(masterGain);
    source.start();
    stoppers.push(() => {
      source.stop();
      source.disconnect();
    });
  } else if (layer === 'vinyl') {
    const sampleRate = ctx.sampleRate;
    const frameCount = sampleRate * 4;
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      const pop = Math.random() < 0.0018 ? (Math.random() * 2 - 1) * 0.75 : 0;
      const hiss = (Math.random() * 2 - 1) * 0.035;
      data[i] = pop + hiss;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, ctx.currentTime);
    filter.Q.setValueAtTime(0.8, ctx.currentTime);
    source.connect(filter);
    filter.connect(masterGain);
    source.start();
    stoppers.push(() => {
      source.stop();
      source.disconnect();
    });
  } else if (layer === 'binaural40hz') {
    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.14, ctx.currentTime);
    oscGain.connect(masterGain);

    const oscL = ctx.createOscillator();
    const oscR = ctx.createOscillator();
    oscL.type = 'sine';
    oscR.type = 'sine';
    oscL.frequency.setValueAtTime(200, ctx.currentTime);
    oscR.frequency.setValueAtTime(240, ctx.currentTime); // 40Hz Gamma beat

    if (typeof ctx.createStereoPanner === 'function') {
      const panL = ctx.createStereoPanner();
      const panR = ctx.createStereoPanner();
      panL.pan.setValueAtTime(-0.85, ctx.currentTime);
      panR.pan.setValueAtTime(0.85, ctx.currentTime);
      oscL.connect(panL);
      panL.connect(oscGain);
      oscR.connect(panR);
      panR.connect(oscGain);
    } else {
      oscL.connect(oscGain);
      oscR.connect(oscGain);
    }
    oscL.start();
    oscR.start();
    stoppers.push(() => {
      oscL.stop();
      oscR.stop();
      oscL.disconnect();
      oscR.disconnect();
    });
  }

  return {
    masterGain,
    cleanup: () => {
      stoppers.forEach((fn) => fn());
      masterGain.disconnect();
    },
  };
}

export function stopAmbientMixer(): void {
  activeMixerLayers.forEach((node) => {
    try {
      node.cleanup();
    } catch {
      // Ignore already disconnected nodes
    }
  });
  activeMixerLayers.clear();
  mixerState = { ...DEFAULT_MIXER_STATE };
}

export function fadeOutAndStopAmbientMixer(fadeMs = 600): void {
  if (!sharedCtx || activeMixerLayers.size === 0) {
    stopAmbientMixer();
    return;
  }
  const endTime = sharedCtx.currentTime + Math.max(0.1, fadeMs / 1000);
  activeMixerLayers.forEach((node) => {
    try {
      node.masterGain.gain.exponentialRampToValueAtTime(0.0001, endTime);
    } catch {
      // ignore
    }
  });
  setTimeout(() => stopAmbientMixer(), fadeMs + 50);
}

export function getAmbientMixerState(): AmbientMixerState {
  return { ...mixerState };
}

export async function setAmbientMixerLayers(
  nextLayers: Partial<AmbientMixerState>
): Promise<AmbientMixerState> {
  const merged: AmbientMixerState = {
    ...mixerState,
    ...nextLayers,
  };
  mixerState = merged;

  const hasAny = (Object.values(merged) as number[]).some((v) => v > 0.01);
  if (!hasAny) {
    stopAmbientMixer();
    return { ...DEFAULT_MIXER_STATE };
  }

  // Stop single-preset soundscape when multi-layer mixer is active
  stopSoundscape();

  const ctx = getOrCreateContext();
  if (!ctx) return merged;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return merged;
    }
  }

  (Object.keys(merged) as AmbientLayerId[]).forEach((layer) => {
    const vol = Math.max(0, Math.min(0.9, Number(merged[layer]) || 0));
    const existing = activeMixerLayers.get(layer);
    if (vol <= 0.01) {
      if (existing) {
        try {
          existing.cleanup();
        } catch {
          // ignore
        }
        activeMixerLayers.delete(layer);
      }
    } else if (existing) {
      existing.masterGain.gain.setTargetAtTime(vol, ctx.currentTime, 0.08);
    } else {
      activeMixerLayers.set(layer, startSingleLayerNode(ctx, layer, vol));
    }
  });

  return { ...mixerState };
}

export function loadCustomMixerPresets(): AmbientMixerPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(MIXER_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomMixerPreset(
  name: string,
  layers: AmbientMixerState
): AmbientMixerPreset[] {
  const cleanName = name.trim().slice(0, 32);
  if (!cleanName || typeof window === 'undefined') return loadCustomMixerPresets();
  const existing = loadCustomMixerPresets();
  const next: AmbientMixerPreset[] = [
    ...existing.filter((p) => p.name.toLowerCase() !== cleanName.toLowerCase()),
    {
      id: `mix_${Date.now().toString(36)}`,
      name: cleanName,
      layers: { ...layers },
    },
  ];
  try {
    window.localStorage.setItem(MIXER_PRESETS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteCustomMixerPreset(id: string): AmbientMixerPreset[] {
  const next = loadCustomMixerPresets().filter((p) => p.id !== id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(MIXER_PRESETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}
