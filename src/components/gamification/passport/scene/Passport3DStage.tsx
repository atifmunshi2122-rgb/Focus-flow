import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import {
  probeVisualCapabilities,
  resolveVisualQualityProfile,
} from '../../../../features/visual-effects/effectCapabilities.ts';
import type {
  VisualQualityProfile,
  VisualQualitySelection,
} from '../../../../features/visual-effects/qualityProfiles.ts';
import { useSceneVisibility } from '../../../../features/visual-effects/performanceController.ts';
import { Passport3DQualityController } from './Passport3DQualityController.tsx';

class StageErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: Error) {
    if (import.meta.env?.DEV) {
      console.warn('[Passport3DStage] 3D chamber error — falling back cleanly:', error.message);
    }
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export interface Passport3DStageProps {
  testId?: string;
  reducedMotion: boolean;
  cameraPosition?: [number, number, number];
  fov?: number;
  heightClassName?: string;
  className?: string;
  showControls?: boolean;
  extraControls?: React.ReactNode;
  fallback?: React.ReactNode;
  onResetView?: () => void;
  ariaLabel: string;
  children: (ctx: {
    quality: VisualQualityProfile;
    visible: boolean;
    resetSeq: number;
  }) => React.ReactNode;
}

/**
 * Unified single-Canvas 3D chamber shell shared by the Passport Rank Chamber,
 * Trophy Chamber, and Milestone Chronicle.
 * Automatically handles WebGL capability checks, context-loss recovery,
 * IntersectionObserver viewport pausing, and graceful 2D fallback.
 */
export const Passport3DStage: React.FC<Passport3DStageProps> = ({
  testId = 'passport-3d-chamber',
  reducedMotion,
  cameraPosition = [0, 1.4, 6.2],
  fov = 40,
  heightClassName = 'h-[300px] sm:h-[360px]',
  className = '',
  showControls = true,
  extraControls,
  fallback = null,
  onResetView,
  ariaLabel,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const contextCleanupRef = useRef<(() => void) | null>(null);
  const visible = useSceneVisibility(containerRef);
  const [qualitySelection, setQualitySelection] = useState<VisualQualitySelection>('auto');
  const [contextLost, setContextLost] = useState(false);
  const [resetSeq, setResetSeq] = useState(0);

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

  const handleReset = () => {
    setResetSeq((n) => n + 1);
    onResetView?.();
  };

  if (!canRenderCanvas) {
    return (
      <div
        ref={containerRef}
        data-testid={testId}
        data-visual-quality={quality.id}
        data-webgl-fallback="true"
        className={className}
      >
        {fallback}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      data-visual-quality={quality.id}
      role="region"
      aria-label={ariaLabel}
      className={`relative w-full overflow-hidden rounded-2xl border border-white/12 bg-slate-950/75 shadow-inner ${heightClassName} ${className}`.trim()}
    >
      <StageErrorBoundary
        fallback={
          fallback ?? (
            <div
              role="status"
              data-testid={`${testId}-fallback`}
              className="grid h-full w-full place-items-center bg-slate-950/75 px-4 text-center text-xs font-mono text-slate-300"
            >
              3D view unavailable — showing full 2D Passport details below.
            </div>
          )
        }
      >
        <Canvas
          shadows={quality.shadowMapSize > 0}
          dpr={quality.dpr}
          frameloop={visible ? 'always' : 'demand'}
          gl={{
            antialias: quality.id !== 'balanced',
            alpha: true,
            powerPreference: 'high-performance',
          }}
          camera={{ position: cameraPosition, fov, near: 0.1, far: 60 }}
          style={{ width: '100%', height: '100%' }}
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
          {children({ quality, visible, resetSeq })}
        </Canvas>
      </StageErrorBoundary>

      {showControls && (
        <div className="pointer-events-none absolute bottom-2.5 right-2.5 z-20 flex max-w-[calc(100%-1.25rem)] justify-end">
          <Passport3DQualityController
            qualitySelection={qualitySelection}
            resolvedQuality={quality.id}
            onQualityChange={setQualitySelection}
            onResetView={handleReset}
            extraControls={extraControls}
          />
        </div>
      )}
    </div>
  );
};

export default Passport3DStage;
