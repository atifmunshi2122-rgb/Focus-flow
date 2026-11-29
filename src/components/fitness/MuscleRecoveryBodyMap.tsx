import React from 'react';
import { CheckCircle2, Clock, ShieldAlert } from 'lucide-react';
import {
  MUSCLE_GROUPS,
  type MuscleGroup,
} from '../../lib/homeWorkoutEngine.ts';

interface MuscleRecoveryBodyMapProps {
  recoveryMap: Record<MuscleGroup, { status: 'fresh' | 'recovering' | 'fatigued'; hoursAgo: number | null }>;
  selectedMuscle: MuscleGroup | null;
  onSelectMuscle: (muscle: MuscleGroup | null) => void;
}

function statusColors(status: 'fresh' | 'recovering' | 'fatigued') {
  if (status === 'fatigued') {
    return {
      fill: 'rgba(244, 63, 94, 0.55)',
      stroke: '#fb7185',
      badge: 'bg-rose-500/15 text-rose-400 border-rose-500/35',
      text: 'Fatigued · Rest',
    };
  }
  if (status === 'recovering') {
    return {
      fill: 'rgba(245, 158, 11, 0.50)',
      stroke: '#fbbf24',
      badge: 'bg-amber-500/15 text-amber-400 border-amber-500/35',
      text: 'Recovering',
    };
  }
  return {
    fill: 'rgba(16, 185, 129, 0.48)',
    stroke: '#34d399',
    badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35',
    text: 'Fresh · Ready',
  };
}

export const MuscleRecoveryBodyMap: React.FC<MuscleRecoveryBodyMapProps> = ({
  recoveryMap,
  selectedMuscle,
  onSelectMuscle,
}) => {
  const chest = statusColors(recoveryMap.chest_triceps.status);
  const shoulders = statusColors(recoveryMap.shoulders.status);
  const core = statusColors(recoveryMap.core.status);
  const legs = statusColors(recoveryMap.legs_glutes.status);
  const back = statusColors(recoveryMap.back_posture.status);

  const toggle = (m: MuscleGroup) => onSelectMuscle(selectedMuscle === m ? null : m);

  return (
    <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)]">Muscle Recovery Map</h3>
          <p className="text-[11px] text-[var(--ff-text-muted)]">Tap any zone to filter matching routines</p>
        </div>
        {selectedMuscle && (
          <button
            type="button"
            onClick={() => onSelectMuscle(null)}
            className="cursor-pointer px-2 py-0.5 rounded-lg bg-[var(--ff-surface-muted)] text-[11px] font-semibold text-[var(--ff-accent-text)] hover:underline"
          >
            Show All
          </button>
        )}
      </div>

      {/* Interactive Front & Back Silhouette */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#071122] border border-white/10 p-3">
        {/* FRONT VIEW */}
        <div className="flex flex-col items-center">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Front</span>
          <svg viewBox="0 0 120 210" className="w-28 h-44" role="img" aria-label="Front muscle recovery map">
            {/* Head */}
            <circle cx="60" cy="20" r="12" fill="rgba(148,163,184,0.22)" stroke="rgba(148,163,184,0.5)" strokeWidth="1.5" />
            {/* Shoulders */}
            <g onClick={() => toggle('shoulders')} className="cursor-pointer">
              <ellipse cx="34" cy="48" rx="11" ry="9" fill={shoulders.fill} stroke={selectedMuscle === 'shoulders' ? '#ffffff' : shoulders.stroke} strokeWidth={selectedMuscle === 'shoulders' ? 2.5 : 1.5} />
              <ellipse cx="86" cy="48" rx="11" ry="9" fill={shoulders.fill} stroke={selectedMuscle === 'shoulders' ? '#ffffff' : shoulders.stroke} strokeWidth={selectedMuscle === 'shoulders' ? 2.5 : 1.5} />
            </g>
            {/* Chest & Triceps */}
            <g onClick={() => toggle('chest_triceps')} className="cursor-pointer">
              <rect x="42" y="42" width="36" height="24" rx="8" fill={chest.fill} stroke={selectedMuscle === 'chest_triceps' ? '#ffffff' : chest.stroke} strokeWidth={selectedMuscle === 'chest_triceps' ? 2.5 : 1.5} />
              <rect x="24" y="58" width="12" height="34" rx="6" fill={chest.fill} stroke={chest.stroke} strokeWidth="1.2" />
              <rect x="84" y="58" width="12" height="34" rx="6" fill={chest.fill} stroke={chest.stroke} strokeWidth="1.2" />
            </g>
            {/* Core */}
            <rect
              x="44"
              y="70"
              width="32"
              height="38"
              rx="8"
              fill={core.fill}
              stroke={selectedMuscle === 'core' ? '#ffffff' : core.stroke}
              strokeWidth={selectedMuscle === 'core' ? 2.5 : 1.5}
              onClick={() => toggle('core')}
              className="cursor-pointer"
            />
            {/* Legs */}
            <g onClick={() => toggle('legs_glutes')} className="cursor-pointer">
              <rect x="40" y="114" width="16" height="78" rx="8" fill={legs.fill} stroke={selectedMuscle === 'legs_glutes' ? '#ffffff' : legs.stroke} strokeWidth={selectedMuscle === 'legs_glutes' ? 2.5 : 1.5} />
              <rect x="64" y="114" width="16" height="78" rx="8" fill={legs.fill} stroke={selectedMuscle === 'legs_glutes' ? '#ffffff' : legs.stroke} strokeWidth={selectedMuscle === 'legs_glutes' ? 2.5 : 1.5} />
            </g>
          </svg>
        </div>

        {/* BACK VIEW */}
        <div className="flex flex-col items-center">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Back</span>
          <svg viewBox="0 0 120 210" className="w-28 h-44" role="img" aria-label="Back muscle recovery map">
            <circle cx="60" cy="20" r="12" fill="rgba(148,163,184,0.22)" stroke="rgba(148,163,184,0.5)" strokeWidth="1.5" />
            {/* Rear Shoulders */}
            <g onClick={() => toggle('shoulders')} className="cursor-pointer">
              <ellipse cx="34" cy="48" rx="10" ry="8" fill={shoulders.fill} stroke={selectedMuscle === 'shoulders' ? '#ffffff' : shoulders.stroke} strokeWidth={selectedMuscle === 'shoulders' ? 2.5 : 1.5} />
              <ellipse cx="86" cy="48" rx="10" ry="8" fill={shoulders.fill} stroke={selectedMuscle === 'shoulders' ? '#ffffff' : shoulders.stroke} strokeWidth={selectedMuscle === 'shoulders' ? 2.5 : 1.5} />
            </g>
            {/* Upper & Lower Back / Posture */}
            <path
              d="M40 42 L80 42 L74 106 L46 106 Z"
              fill={back.fill}
              stroke={selectedMuscle === 'back_posture' ? '#ffffff' : back.stroke}
              strokeWidth={selectedMuscle === 'back_posture' ? 2.5 : 1.5}
              strokeLinejoin="round"
              onClick={() => toggle('back_posture')}
              className="cursor-pointer"
            />
            {/* Glutes & Hamstrings */}
            <g onClick={() => toggle('legs_glutes')} className="cursor-pointer">
              <rect x="40" y="112" width="17" height="80" rx="8" fill={legs.fill} stroke={selectedMuscle === 'legs_glutes' ? '#ffffff' : legs.stroke} strokeWidth={selectedMuscle === 'legs_glutes' ? 2.5 : 1.5} />
              <rect x="63" y="112" width="17" height="80" rx="8" fill={legs.fill} stroke={selectedMuscle === 'legs_glutes' ? '#ffffff' : legs.stroke} strokeWidth={selectedMuscle === 'legs_glutes' ? 2.5 : 1.5} />
            </g>
          </svg>
        </div>
      </div>

      {/* Interactive Status Legend */}
      <div className="space-y-1.5">
        {MUSCLE_GROUPS.map((m) => {
          const rec = recoveryMap[m.id];
          const style = statusColors(rec.status);
          const isSelected = selectedMuscle === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => toggle(m.id)}
              className={`cursor-pointer w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs transition ${
                isSelected
                  ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)]'
                  : 'bg-[var(--ff-surface-muted)] border-transparent hover:border-[var(--ff-border-strong)]'
              }`}
            >
              <span className="font-semibold text-[var(--ff-text-primary)]">{m.label}</span>
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${style.badge}`}>
                {rec.status === 'fresh' ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : rec.status === 'recovering' ? (
                  <Clock className="w-3 h-3" />
                ) : (
                  <ShieldAlert className="w-3 h-3" />
                )}
                {style.text}
                {rec.hoursAgo !== null ? ` · ${rec.hoursAgo}h` : ''}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default MuscleRecoveryBodyMap;
