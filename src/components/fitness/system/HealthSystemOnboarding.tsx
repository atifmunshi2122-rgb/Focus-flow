import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Dumbbell,
  HeartPulse,
  ShieldCheck,
  Sparkles,
  Target,
  User,
} from 'lucide-react';
import type {
  ExperienceLevel,
  HealthEquipmentId,
  HealthLimitationId,
  HealthSystemGoal,
  HealthSystemProfile,
  HealthSystemRole,
  RunningAbility,
} from '../../../lib/fitness/healthSystemEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';

interface HealthSystemOnboardingProps {
  initialProfile: HealthSystemProfile;
  onComplete: (profile: HealthSystemProfile) => void;
  onCancel?: () => void;
}

const EQUIPMENT_OPTIONS: Array<{ id: HealthEquipmentId; label: string; sub: string }> = [
  { id: 'bodyweight', label: 'Bodyweight Only', sub: 'Zero gear required' },
  { id: 'dumbbells', label: 'Dumbbells', sub: 'Home or gym pair' },
  { id: 'barbell_rack', label: 'Barbell & Rack', sub: 'Compound strength lifts' },
  { id: 'full_gym', label: 'Full Gym', sub: 'Machines, cables & free weights' },
  { id: 'resistance_bands', label: 'Resistance Bands', sub: 'Portable tension training' },
  { id: 'pullup_bar', label: 'Pull-Up Bar', sub: 'Upper back & core work' },
];

const LIMITATION_OPTIONS: Array<{ id: HealthLimitationId; label: string }> = [
  { id: 'none', label: 'No known limitations' },
  { id: 'knees', label: 'Knees' },
  { id: 'lower_back', label: 'Lower back' },
  { id: 'shoulders', label: 'Shoulders' },
  { id: 'wrists', label: 'Wrists' },
  { id: 'elbows', label: 'Elbows' },
  { id: 'neck', label: 'Neck' },
  { id: 'hips', label: 'Hips' },
  { id: 'ankles_feet', label: 'Ankles and feet' },
  { id: 'heart_breathing', label: 'Heart or breathing limitations' },
  { id: 'low_impact_only', label: 'Low-impact only' },
];

const GOAL_OPTIONS: Array<{ id: HealthSystemGoal; label: string; desc: string }> = [
  { id: 'strength', label: 'Strength', desc: 'Progressive resistance & compound power' },
  { id: 'endurance', label: 'Endurance', desc: 'Stamina, cardio capacity & work rate' },
  { id: 'balanced', label: 'Balanced', desc: 'All-around Hunter conditioning & mobility' },
  { id: 'fat_loss', label: 'Fat Loss', desc: 'Sustainable conditioning & daily activity' },
];

export const HealthSystemOnboarding: React.FC<HealthSystemOnboardingProps> = ({
  initialProfile,
  onComplete,
  onCancel,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [codename, setCodename] = useState(initialProfile.codename || 'Hunter');
  const [heightStr, setHeightStr] = useState(
    initialProfile.heightCm ? String(initialProfile.heightCm) : ''
  );
  const [weightStr, setWeightStr] = useState(
    initialProfile.weightKg ? String(initialProfile.weightKg) : ''
  );
  const [ageStr, setAgeStr] = useState(initialProfile.age ? String(initialProfile.age) : '');
  const [bioNote, setBioNote] = useState(initialProfile.bioNote || '');
  const [equipment, setEquipment] = useState<HealthEquipmentId[]>(
    initialProfile.equipment.length > 0 ? initialProfile.equipment : ['bodyweight']
  );
  const [limitations, setLimitations] = useState<HealthLimitationId[]>(
    initialProfile.limitations.length > 0 ? initialProfile.limitations : ['none']
  );
  const [maxPushups, setMaxPushups] = useState(String(initialProfile.maxPushups ?? 10));
  const [maxSquats, setMaxSquats] = useState(String(initialProfile.maxSquats ?? 15));
  const [runningAbility, setRunningAbility] = useState<RunningAbility>(
    initialProfile.runningAbility || '1km'
  );
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>(
    initialProfile.experienceLevel || 'beginner'
  );
  const [goal, setGoal] = useState<HealthSystemGoal>(initialProfile.goal || 'balanced');
  const [trainingDays, setTrainingDays] = useState(initialProfile.trainingDaysPerWeek || 4);
  const [role, setRole] = useState<HealthSystemRole>(initialProfile.role || 'general');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleEquipment = (id: HealthEquipmentId) => {
    setEquipment((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((item) => item !== id)
          : prev
        : [...prev, id]
    );
  };

  const toggleLimitation = (id: HealthLimitationId) => {
    if (id === 'none') {
      setLimitations(['none']);
      return;
    }
    setLimitations((prev) => {
      const withoutNone = prev.filter((item) => item !== 'none');
      if (withoutNone.includes(id)) {
        const next = withoutNone.filter((item) => item !== id);
        return next.length === 0 ? ['none'] : next;
      }
      return [...withoutNone, id];
    });
  };

  const validateAndNext = () => {
    setErrorMsg(null);
    if (step === 1) {
      if (!codename.trim()) {
        setErrorMsg('Please enter a Hunter codename (or keep "Hunter").');
        return;
      }
      if (heightStr.trim()) {
        const h = Number(heightStr);
        if (!Number.isFinite(h) || h < 90 || h > 250) {
          setErrorMsg('Optional height must be between 90 and 250 cm.');
          return;
        }
      }
      if (weightStr.trim()) {
        const w = Number(weightStr);
        if (!Number.isFinite(w) || w < 25 || w > 300) {
          setErrorMsg('Optional weight must be between 25 and 300 kg.');
          return;
        }
      }
      if (ageStr.trim()) {
        const a = Number(ageStr);
        if (!Number.isFinite(a) || a < 13 || a > 110) {
          setErrorMsg('Optional age must be between 13 and 110.');
          return;
        }
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      setStep(3);
      return;
    }
    if (step === 3) {
      setStep(4);
      return;
    }
    if (step === 4) {
      const push = Number(maxPushups);
      const sq = Number(maxSquats);
      if (!Number.isFinite(push) || push < 0 || push > 300) {
        setErrorMsg('Max push-ups must be between 0 and 300.');
        return;
      }
      if (!Number.isFinite(sq) || sq < 0 || sq > 500) {
        setErrorMsg('Max squats must be between 0 and 500.');
        return;
      }
      setStep(5);
      return;
    }
    if (step === 5) {
      setStep(6);
    }
  };

  const handleFinalize = () => {
    onComplete({
      ...initialProfile,
      codename: codename.trim() || 'Hunter',
      heightCm: heightStr.trim() ? Number(heightStr) : null,
      weightKg: weightStr.trim() ? Number(weightStr) : null,
      age: ageStr.trim() ? Number(ageStr) : null,
      bioNote: bioNote.trim() || undefined,
      equipment,
      limitations,
      maxPushups: Math.max(0, Math.round(Number(maxPushups) || 0)),
      maxSquats: Math.max(0, Math.round(Number(maxSquats) || 0)),
      runningAbility,
      experienceLevel,
      goal,
      trainingDaysPerWeek: trainingDays,
      role,
      onboardingCompleted: true,
      onboardingCompletedAt: new Date().toISOString(),
    });
  };

  if (step === 6) {
    return (
      <ThemeCard className="p-6 sm:p-8 text-center space-y-5 border-[var(--ff-accent-border)]">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 animate-pulse">
          <Sparkles className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <ThemeBadge tone="success">SYSTEM INITIALIZED</ThemeBadge>
          <h2 className="text-xl font-extrabold text-[var(--ff-text-primary)]">
            Welcome, {codename.trim() || 'Hunter'}
          </h2>
          <p className="text-xs text-[var(--ff-text-muted)] max-w-md mx-auto">
            Your Health System profile is calibrated for{' '}
            <strong className="text-[var(--ff-text-primary)]">{goal.replace('_', ' ')}</strong>{' '}
            training ({trainingDays} days/week, {role === 'student' ? 'Student schedule' : 'General mode'}) with{' '}
            {limitations.includes('none') ? 'no restrictions' : `${limitations.length} safety filter(s)`}.
          </p>
        </div>
        <ThemeButton variant="primary" size="md" onClick={handleFinalize}>
          Enter THE SYSTEM Dashboard <ArrowRight className="w-4 h-4 ml-1" />
        </ThemeButton>
      </ThemeCard>
    );
  }

  return (
    <ThemeCard className="p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ff-border-color)] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] flex items-center justify-center">
            {step === 1 ? (
              <User className="w-4 h-4" />
            ) : step === 2 ? (
              <Dumbbell className="w-4 h-4" />
            ) : step === 3 ? (
              <HeartPulse className="w-4 h-4" />
            ) : step === 4 ? (
              <Activity className="w-4 h-4" />
            ) : (
              <Target className="w-4 h-4" />
            )}
          </div>
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-[var(--ff-accent-text)]">
              System Initialization · Step {step} of 5
            </div>
            <h2 className="text-sm sm:text-base font-bold text-[var(--ff-text-primary)]">
              {step === 1 && 'Hunter Identity'}
              {step === 2 && 'Equipment Scan'}
              {step === 3 && 'Health & Limitation Check'}
              {step === 4 && 'Baseline Assessment'}
              {step === 5 && 'Goal Declaration'}
            </h2>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onCancel && (
            <ThemeButton variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </ThemeButton>
          )}
          <ThemeBadge tone="info">{Math.round((step / 5) * 100)}%</ThemeBadge>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {step === 1 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="sm:col-span-2 space-y-1">
            <label className="font-semibold text-[var(--ff-text-secondary)]">Hunter Codename *</label>
            <ThemeInput
              value={codename}
              onChange={(e) => setCodename(e.target.value)}
              placeholder="e.g. Shadow Vanguard"
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-[var(--ff-text-secondary)]">Height (cm, optional)</label>
            <ThemeInput
              type="number"
              value={heightStr}
              onChange={(e) => setHeightStr(e.target.value)}
              placeholder="e.g. 175"
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-[var(--ff-text-secondary)]">Current Weight (kg, optional)</label>
            <ThemeInput
              type="number"
              value={weightStr}
              onChange={(e) => setWeightStr(e.target.value)}
              placeholder="e.g. 70"
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-[var(--ff-text-secondary)]">Age (optional)</label>
            <ThemeInput
              type="number"
              value={ageStr}
              onChange={(e) => setAgeStr(e.target.value)}
              placeholder="e.g. 22"
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-[var(--ff-text-secondary)]">Profile Note (optional)</label>
            <ThemeInput
              value={bioNote}
              onChange={(e) => setBioNote(e.target.value)}
              placeholder="e.g. Morning sessions before class"
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          {EQUIPMENT_OPTIONS.map((opt) => {
            const active = equipment.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => toggleEquipment(opt.id)}
                className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 min-h-[52px] ${
                  active
                    ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)] font-semibold'
                    : 'bg-[var(--ff-surface-muted)]/40 border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                }`}
              >
                <div>
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div className="text-[11px] opacity-80">{opt.sub}</div>
                </div>
                {active && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)] text-[11px] text-[var(--ff-text-muted)] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--ff-accent-text)] shrink-0 mt-0.5" />
            <span>
              Selected limitations filter out unsuitable exercises from recommendations. This system does not diagnose medical conditions or treat injuries.
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {LIMITATION_OPTIONS.map((opt) => {
              const active = limitations.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleLimitation(opt.id)}
                  className={`px-3 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 min-h-[44px] ${
                    active
                      ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)] font-semibold'
                      : 'bg-[var(--ff-surface-muted)]/40 border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                  }`}
                >
                  <span>{opt.label}</span>
                  {active && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="space-y-1">
            <label className="font-semibold text-[var(--ff-text-secondary)]">Max Push-Ups (1 set)</label>
            <ThemeInput
              type="number"
              min={0}
              value={maxPushups}
              onChange={(e) => setMaxPushups(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-[var(--ff-text-secondary)]">Max Squats (1 set)</label>
            <ThemeInput
              type="number"
              min={0}
              value={maxSquats}
              onChange={(e) => setMaxSquats(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-[var(--ff-text-secondary)]">Running Ability</label>
            <select
              value={runningAbility}
              onChange={(e) => setRunningAbility(e.target.value as RunningAbility)}
              className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="beginner">Walking / Light Jog</option>
              <option value="1km">Up to 1 km comfortably</option>
              <option value="5km">5 km steady pace</option>
              <option value="10km_plus">10 km+ endurance</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-[var(--ff-text-secondary)]">Fitness Experience</label>
            <select
              value={experienceLevel}
              onChange={(e) => setExperienceLevel(e.target.value as ExperienceLevel)}
              className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="beginner">Beginner (0–6 months)</option>
              <option value="intermediate">Intermediate (6–24 months)</option>
              <option value="advanced">Advanced (2+ years)</option>
            </select>
          </div>
        </div>
      )}

      {step === 5 && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {GOAL_OPTIONS.map((opt) => {
              const active = goal === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setGoal(opt.id)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    active
                      ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                      : 'bg-[var(--ff-surface-muted)]/40 border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                  }`}
                >
                  <div className="font-bold">{opt.label}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold text-[var(--ff-text-secondary)]">Training Days / Week</label>
              <select
                value={trainingDays}
                onChange={(e) => setTrainingDays(Number(e.target.value))}
                className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                {[2, 3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>{d} days / week</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-[var(--ff-text-secondary)]">Schedule Mode</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as HealthSystemRole)}
                className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                <option value="general">General (Full Routine)</option>
                <option value="student">Student (Study-Friendly Home Workouts)</option>
              </select>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between pt-2 border-t border-[var(--ff-border-color)]">
        <ThemeButton
          variant="secondary"
          size="sm"
          disabled={step === 1}
          onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4 | 5) : s))}
        >
          <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back
        </ThemeButton>
        <ThemeButton variant="primary" size="sm" onClick={validateAndNext}>
          {step === 5 ? 'Complete Setup' : 'Continue'} <ArrowRight className="w-3.5 h-3.5 ml-1" />
        </ThemeButton>
      </div>
    </ThemeCard>
  );
};
