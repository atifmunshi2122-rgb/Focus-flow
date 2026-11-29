import React from 'react';
import type { ExerciseAnimKind } from '../../lib/homeWorkoutEngine.ts';

interface ExerciseVisualSvgProps {
  kind: ExerciseAnimKind;
  active?: boolean;
}

/**
 * Pure SVG Animated Bodyweight Posture Demo (zero external images/GIFs).
 */
export const ExerciseVisualSvg: React.FC<ExerciseVisualSvgProps> = ({ kind, active = true }) => {
  const animState = active ? 'running' : 'paused';

  return (
    <div className="w-44 h-28 mx-auto rounded-2xl bg-slate-900/90 border border-emerald-400/25 flex items-center justify-center overflow-hidden">
      <style>{`
        @keyframes ffPushupBob {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(10px); }
        }
        @keyframes ffSquatBob {
          0%, 100% { transform: translateY(0px) scaleY(1); }
          50% { transform: translateY(12px) scaleY(0.84); }
        }
        @keyframes ffJumpBob {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-10px); }
        }
        @keyframes ffPlankPulse {
          0%, 100% { opacity: 0.92; }
          50% { opacity: 1; }
        }
        @keyframes ffStretchSway {
          0%, 100% { transform: rotate(-6deg); }
          50% { transform: rotate(6deg); }
        }
      `}</style>

      <svg viewBox="0 0 180 110" className="w-full h-full">
        {/* Floor line */}
        <line x1="16" y1="94" x2="164" y2="94" stroke="rgba(52,211,153,0.35)" strokeWidth="2" strokeLinecap="round" />

        {kind === 'pushup' && (
          <g style={{ animation: 'ffPushupBob 1.6s ease-in-out infinite', animationPlayState: animState }}>
            <circle cx="132" cy="54" r="8" fill="#34d399" />
            <line x1="124" y1="60" x2="54" y2="74" stroke="#34d399" strokeWidth="6" strokeLinecap="round" />
            <line x1="54" y1="74" x2="34" y2="91" stroke="#10b981" strokeWidth="5" strokeLinecap="round" />
            <line x1="118" y1="62" x2="122" y2="91" stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
          </g>
        )}

        {kind === 'plank' && (
          <g style={{ animation: 'ffPlankPulse 1.8s ease-in-out infinite', animationPlayState: animState }}>
            <circle cx="134" cy="64" r="8" fill="#34d399" />
            <line x1="126" y1="69" x2="54" y2="74" stroke="#34d399" strokeWidth="6" strokeLinecap="round" />
            <line x1="54" y1="74" x2="34" y2="91" stroke="#10b981" strokeWidth="5" strokeLinecap="round" />
            <line x1="120" y1="71" x2="116" y2="90" stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
            <line x1="116" y1="90" x2="132" y2="90" stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
            <text x="90" y="34" textAnchor="middle" fill="#a7f3d0" fontSize="9" fontWeight="bold">
              BRACE CORE · FLAT LINE
            </text>
          </g>
        )}

        {kind === 'squat' && (
          <g
            style={{
              transformOrigin: '90px 92px',
              animation: 'ffSquatBob 1.7s ease-in-out infinite',
              animationPlayState: animState,
            }}
          >
            <circle cx="90" cy="26" r="8" fill="#34d399" />
            <line x1="90" y1="36" x2="86" y2="62" stroke="#34d399" strokeWidth="6" strokeLinecap="round" />
            <line x1="88" y1="44" x2="114" y2="48" stroke="#38bdf8" strokeWidth="4.5" strokeLinecap="round" />
            <line x1="86" y1="62" x2="102" y2="76" stroke="#10b981" strokeWidth="5" strokeLinecap="round" />
            <line x1="102" y1="76" x2="92" y2="92" stroke="#10b981" strokeWidth="5" strokeLinecap="round" />
          </g>
        )}

        {kind === 'lunge' && (
          <g style={{ animation: 'ffPushupBob 1.7s ease-in-out infinite', animationPlayState: animState }}>
            <circle cx="92" cy="24" r="8" fill="#34d399" />
            <line x1="92" y1="34" x2="92" y2="60" stroke="#34d399" strokeWidth="6" strokeLinecap="round" />
            <line x1="92" y1="60" x2="116" y2="68" stroke="#10b981" strokeWidth="5" strokeLinecap="round" />
            <line x1="116" y1="68" x2="116" y2="92" stroke="#10b981" strokeWidth="5" strokeLinecap="round" />
            <line x1="92" y1="60" x2="72" y2="78" stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
            <line x1="72" y1="78" x2="54" y2="90" stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
          </g>
        )}

        {kind === 'jumping' && (
          <g style={{ animation: 'ffJumpBob 0.75s ease-in-out infinite', animationPlayState: animState }}>
            <circle cx="90" cy="24" r="8" fill="#facc15" />
            <line x1="90" y1="34" x2="90" y2="62" stroke="#34d399" strokeWidth="6" strokeLinecap="round" />
            <line x1="90" y1="40" x2="64" y2="20" stroke="#38bdf8" strokeWidth="4.5" strokeLinecap="round" />
            <line x1="90" y1="40" x2="116" y2="20" stroke="#38bdf8" strokeWidth="4.5" strokeLinecap="round" />
            <line x1="90" y1="62" x2="70" y2="88" stroke="#10b981" strokeWidth="5" strokeLinecap="round" />
            <line x1="90" y1="62" x2="110" y2="88" stroke="#10b981" strokeWidth="5" strokeLinecap="round" />
          </g>
        )}

        {kind === 'core_floor' && (
          <g style={{ animation: 'ffStretchSway 1.8s ease-in-out infinite', transformOrigin: '90px 84px', animationPlayState: animState }}>
            <circle cx="48" cy="78" r="8" fill="#34d399" />
            <line x1="56" y1="84" x2="96" y2="86" stroke="#34d399" strokeWidth="6" strokeLinecap="round" />
            <line x1="96" y1="86" x2="138" y2="58" stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
          </g>
        )}

        {kind === 'stretch' && (
          <g style={{ transformOrigin: '90px 86px', animation: 'ffStretchSway 2.4s ease-in-out infinite', animationPlayState: animState }}>
            <circle cx="90" cy="28" r="8" fill="#a78bfa" />
            <line x1="90" y1="38" x2="90" y2="66" stroke="#a78bfa" strokeWidth="6" strokeLinecap="round" />
            <line x1="90" y1="44" x2="68" y2="26" stroke="#38bdf8" strokeWidth="4.5" strokeLinecap="round" />
            <line x1="90" y1="44" x2="112" y2="26" stroke="#38bdf8" strokeWidth="4.5" strokeLinecap="round" />
            <line x1="90" y1="66" x2="78" y2="92" stroke="#34d399" strokeWidth="5" strokeLinecap="round" />
            <line x1="90" y1="66" x2="102" y2="92" stroke="#34d399" strokeWidth="5" strokeLinecap="round" />
          </g>
        )}
      </svg>
    </div>
  );
};

export default ExerciseVisualSvg;
