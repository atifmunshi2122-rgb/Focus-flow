import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import type { GameThemeId } from '../../../../features/gamification/gameMode/gameModeStore.ts';
import {
  probeVisualCapabilities,
  resolveVisualQualityProfile,
} from '../../../../features/visual-effects/effectCapabilities.ts';
import type { VisualQualitySelection } from '../../../../features/visual-effects/qualityProfiles.ts';
import { useSceneVisibility } from '../../../../features/visual-effects/performanceController.ts';
import {
  PassportWorldEnvironment,
  type PassportBackdropMode,
} from './PassportWorldEnvironment.tsx';

class SceneErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: Error) {
    if (import.meta.env?.DEV) {
      console.warn('[PassportHeroScene] 3D scene fell back to 2D artwork:', error.message);
    }
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export interface PassportHeroSceneProps {
  worldId: GameThemeId;
  reducedMotion: boolean;
  className?: string;
  showControls?: boolean;
}

const QUALITY_OPTIONS: Array<{ id: VisualQualitySelection; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'ultra', label: 'Ultra' },
  { id: 'high', label: 'High' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'low', label: 'Low' },
];

const BACKDROP_OPTIONS: Array<{ id: PassportBackdropMode; label: string }> = [
  { id: 'world', label: 'Realm' },
  { id: 'city', label: 'City' },
  { id: 'ocean', label: 'Ocean' },
];

/**
 * Single lazy-loaded WebGL Canvas for the Hunter World Achievement Passport.
 * Safely degrades to null (revealing the crisp CSS/SVG artwork underneath)
 * when WebGL is unavailable, quality is set to Low, or context is lost.
 */
export const PassportHeroScene: React.FC<PassportHeroSceneProps> = ({
  worldId,
  reducedMotion,
  className = '',
  showControls = true,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const contextCleanupRef = useRef<(() => void) | null>(null);
  const visible = useSceneVisibility(containerRef);
  const [qualitySelection, setQualitySelection] = useState<VisualQualitySelection>('auto');
  const [backdropMode, setBackdropMode] = useState<PassportBackdropMode>('world');
  const [contextLost, setContextLost] = useState(false);

  const caps = useMemo(() => probeVisualCapabilities(), []);
  const quality = useMemo(
    () => resolveVisualQualityProfile(caps, qualitySelection, reducedMotion),
    [caps, qualitySelection, reducedMotion]
  );

  useEffect(() => {
    if (!caps.webglAvailable) {
      setContextLost(true);
    }
  }, [caps.webglAvailable]);

  useEffect(() => {
    return () => {
      contextCleanupRef.current?.();
      contextCleanupRef.current = null;
    };
  }, []);

  const canRenderCanvas = caps.webglAvailable && quality.allowWebGLScene && !contextLost;

  return (
    <div
      ref={containerRef}
      data-testid="passport-3d-stage"
      data-visual-quality={quality.id}
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`.trim()}
    >
      {canRenderCanvas && (
        <SceneErrorBoundary
          fallback={
            <div
              role="status"
              data-testid="passport-3d-fallback-notice"
              className="pointer-events-none absolute top-2 right-2 z-20 rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 font-mono text-[10px] text-slate-300 backdrop-blur-md"
            >
              2D Fallback Active
            </div>
          }
        >
          <Canvas
            shadows={quality.shadowMapSize > 0}
            dpr={quality.dpr}
            frameloop={visible ? 'always' : 'demand'}
            gl={{ antialias: quality.id !== 'balanced', alpha: true, powerPreference: 'high-performance' }}
            camera={{ position: [0, 0.9, 5.2], fov: 38, near: 0.1, far: 60 }}
            style={{ width: '100%', height: '100%', opacity: 0.72 }}
            onCreated={({ gl }) => {
              contextCleanupRef.current?.();
              const canvas = gl.domElement;
              const handleLost = (e: Event) => {
                e.preventDefault();
                setContextLost(true);
              };
              const handleRestored = () => {
                setContextLost(false);
              };
              canvas.addEventListener('webglcontextlost', handleLost, false);
              canvas.addEventListener('webglcontextrestored', handleRestored, false);
              contextCleanupRef.current = () => {
                canvas.removeEventListener('webglcontextlost', handleLost, false);
                canvas.removeEventListener('webglcontextrestored', handleRestored, false);
              };
            }}
          >
            <PassportWorldEnvironment
              worldId={worldId}
              quality={quality}
              backdropMode={backdropMode}
              active={visible}
            />
          </Canvas>
        </SceneErrorBoundary>
      )}

      {showControls && (
        <div className="pointer-events-auto absolute bottom-2.5 right-2.5 z-20 flex max-w-[calc(100%-1.25rem)] flex-nowrap items-center gap-1 overflow-x-auto rounded-full border border-white/15 bg-black/65 px-2.5 py-1 text-[10px] backdrop-blur-md no-scrollbar">
          {BACKDROP_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setBackdropMode(opt.id)}
              className={`cursor-pointer shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono transition-colors ${
                backdropMode === opt.id
                  ? 'bg-white/20 text-white font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
          <span className="h-3 w-px shrink-0 bg-white/15 mx-0.5" aria-hidden="true" />
          <select
            id="passport-hero-fx-quality"
            name="passportHeroFxQuality"
            value={qualitySelection}
            onChange={(e) => setQualitySelection(e.target.value as VisualQualitySelection)}
            aria-label="3D Visual Quality"
            className="cursor-pointer shrink-0 bg-transparent font-mono text-slate-200 focus:outline-none"
          >
            {QUALITY_OPTIONS.map((q) => (
              <option key={q.id} value={q.id} className="bg-slate-950 text-white">
                FX: {q.label}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
};

export default PassportHeroScene;
