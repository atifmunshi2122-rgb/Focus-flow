import React, { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Dumbbell,
  Edit3,
  HeartPulse,
  Shield,
  Target,
} from 'lucide-react';
import {
  HEALTH_DAY_OPTIONS,
  HEALTH_EQUIPMENT_OPTIONS,
  HEALTH_GOAL_OPTIONS,
  HEALTH_LIMITATION_OPTIONS,
  type DaySlug,
  type ExperienceLevel,
  type HealthEquipmentId,
  type HealthLimitationId,
  type HealthSystemGoal,
  type HealthSystemProfile,
  type HealthSystemRole,
  type UnitSystem,
} from '../../../lib/fitness/healthSystemEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';

export interface HunterProfileSettingsPanelProps {
  profile: HealthSystemProfile;
  hunterLevel: number;
  hunterRank: string;
  totalQuestsCompleted: number;
  defeatedBossCount: number;
  onUpdateProfile: (updates: Partial<HealthSystemProfile>) => void;
  onConfirmLimitationChange: (nextLimitations: HealthLimitationId[]) => Promise<boolean>;
  onJumpToSection?: (sectionId: 'sound' | 'animation' | 'backup' | 'cloud') => void;
  onUiClick?: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const DEFAULT_TRAINING_DAYS: DaySlug[] = ['mon', 'tue', 'thu', 'fri'];

const RANK_ACCENT_STYLES: Record<string, string> = {
  E: 'border-slate-400/40 bg-slate-500/10 text-slate-300',
  D: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300',
  C: 'border-sky-400/40 bg-sky-500/10 text-sky-300',
  B: 'border-indigo-400/40 bg-indigo-500/10 text-indigo-300',
  A: 'border-purple-400/40 bg-purple-500/10 text-purple-300',
  S: 'border-amber-400/50 bg-amber-500/15 text-amber-300',
};

export const HunterProfileSettingsPanel: React.FC<HunterProfileSettingsPanelProps> = ({
  profile,
  hunterLevel,
  hunterRank,
  totalQuestsCompleted,
  defeatedBossCount,
  onUpdateProfile,
  onConfirmLimitationChange,
  onJumpToSection,
  onUiClick,
  showToast,
}) => {
  const [editingIdentity, setEditingIdentity] = useState(false);
  const [draftCodename, setDraftCodename] = useState(profile.codename || 'Hunter');
  const [draftAge, setDraftAge] = useState(profile.age ? String(profile.age) : '');
  const [draftHeight, setDraftHeight] = useState(profile.heightCm ? String(profile.heightCm) : '');
  const [draftWeight, setDraftWeight] = useState(profile.weightKg ? String(profile.weightKg) : '');
  const [draftBio, setDraftBio] = useState(profile.bioNote || '');
  const [draftObjective, setDraftObjective] = useState(profile.customObjectiveTitle || '');
  const [draftUnit, setDraftUnit] = useState<UnitSystem>(profile.unitSystem || 'metric');
  const [formError, setFormError] = useState<string | null>(null);

  const [openTraining, setOpenTraining] = useState(true);
  const [openLimitations, setOpenLimitations] = useState(true);
  const [openGuide, setOpenGuide] = useState(false);

  useEffect(() => {
    if (!editingIdentity) {
      setDraftCodename(profile.codename || 'Hunter');
      setDraftAge(profile.age ? String(profile.age) : '');
      setDraftHeight(profile.heightCm ? String(profile.heightCm) : '');
      setDraftWeight(profile.weightKg ? String(profile.weightKg) : '');
      setDraftBio(profile.bioNote || '');
      setDraftObjective(profile.customObjectiveTitle || '');
      setDraftUnit(profile.unitSystem || 'metric');
      setFormError(null);
    }
  }, [profile, editingIdentity]);

  const activeDays: DaySlug[] =
    profile.trainingDaysOfWeek && profile.trainingDaysOfWeek.length > 0
      ? profile.trainingDaysOfWeek
      : DEFAULT_TRAINING_DAYS;

  const isIdentityDirty =
    draftCodename !== (profile.codename || 'Hunter') ||
    draftAge !== (profile.age ? String(profile.age) : '') ||
    draftHeight !== (profile.heightCm ? String(profile.heightCm) : '') ||
    draftWeight !== (profile.weightKg ? String(profile.weightKg) : '') ||
    draftBio !== (profile.bioNote || '') ||
    draftObjective !== (profile.customObjectiveTitle || '') ||
    draftUnit !== (profile.unitSystem || 'metric');

  const handleSaveIdentity = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draftCodename.trim();
    if (!trimmedName || trimmedName.length > 40) {
      setFormError('Hunter codename must be between 1 and 40 characters.');
      return;
    }

    const parsedAge = draftAge.trim() ? Number(draftAge) : null;
    if (parsedAge !== null && (!Number.isFinite(parsedAge) || parsedAge < 13 || parsedAge > 110)) {
      setFormError('Age must be between 13 and 110, or left blank.');
      return;
    }

    const parsedHeight = draftHeight.trim() ? Number(draftHeight) : null;
    if (parsedHeight !== null && (!Number.isFinite(parsedHeight) || parsedHeight < 80 || parsedHeight > 250)) {
      setFormError('Height must be between 80 and 250 cm, or left blank.');
      return;
    }

    const parsedWeight = draftWeight.trim() ? Number(draftWeight) : null;
    if (parsedWeight !== null && (!Number.isFinite(parsedWeight) || parsedWeight < 25 || parsedWeight > 300)) {
      setFormError('Weight must be between 25 and 300 kg, or left blank.');
      return;
    }

    setFormError(null);
    onUpdateProfile({
      codename: trimmedName,
      age: parsedAge,
      heightCm: parsedHeight,
      weightKg: parsedWeight,
      bioNote: draftBio.trim().slice(0, 160),
      customObjectiveTitle: draftObjective.trim().slice(0, 80),
      unitSystem: draftUnit,
    });
    setEditingIdentity(false);
    showToast('Hunter profile updated', 'success');
  };

  const handleToggleEquipment = (id: HealthEquipmentId) => {
    onUiClick?.();
    const current = profile.equipment.length > 0 ? profile.equipment : (['bodyweight'] as HealthEquipmentId[]);
    if (current.includes(id)) {
      if (current.length <= 1) {
        showToast('At least one equipment option must remain selected', 'info');
        return;
      }
      onUpdateProfile({ equipment: current.filter((item) => item !== id) });
    } else {
      onUpdateProfile({ equipment: [...current, id] });
    }
  };

  const handleToggleTrainingDay = (day: DaySlug) => {
    onUiClick?.();
    if (activeDays.includes(day)) {
      if (activeDays.length <= 1) {
        showToast('Select at least 1 training day per week', 'info');
        return;
      }
      const next = activeDays.filter((d) => d !== day);
      onUpdateProfile({
        trainingDaysOfWeek: next,
        trainingDaysPerWeek: next.length,
      });
    } else {
      const order = HEALTH_DAY_OPTIONS.map((d) => d.id);
      const next = [...activeDays, day].sort((a, b) => order.indexOf(a) - order.indexOf(b));
      onUpdateProfile({
        trainingDaysOfWeek: next,
        trainingDaysPerWeek: next.length,
      });
    }
  };

  const handleToggleLimitation = async (id: HealthLimitationId) => {
    onUiClick?.();
    let next: HealthLimitationId[];
    if (id === 'none') {
      next = ['none'];
    } else {
      const withoutNone = profile.limitations.filter((item) => item !== 'none');
      if (withoutNone.includes(id)) {
        const filtered = withoutNone.filter((item) => item !== id);
        next = filtered.length === 0 ? ['none'] : filtered;
      } else {
        next = [...withoutNone, id];
      }
    }
    const confirmed = await onConfirmLimitationChange(next);
    if (confirmed) {
      onUpdateProfile({ limitations: next });
      showToast('Training limitations updated for future workouts', 'success');
    }
  };

  const rankBadgeClass = RANK_ACCENT_STYLES[hunterRank] || RANK_ACCENT_STYLES.E;
  const currentGoalLabel =
    HEALTH_GOAL_OPTIONS.find((g) => g.id === profile.goal)?.label || profile.goal;

  return (
    <div className="space-y-4">
      {/* A. HUNTER PROFILE HEADER & INLINE EDITOR */}
      <ThemeCard className="p-5 space-y-4 text-xs border-[var(--ff-accent-border)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${rankBadgeClass}`}
            >
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-base font-bold text-[var(--ff-text-primary)]">
                  {profile.codename || 'Hunter'}
                </h4>
                <ThemeBadge tone="info">Rank {hunterRank}</ThemeBadge>
                <ThemeBadge tone="neutral">Lv. {hunterLevel}</ThemeBadge>
              </div>
              <p className="text-[11px] text-[var(--ff-text-muted)] mt-0.5">
                {profile.role === 'student' ? 'Student Mode' : 'General Mode'} · {currentGoalLabel} ·{' '}
                {activeDays.length}d/wk · {totalQuestsCompleted} Quests · {defeatedBossCount} Bosses
              </p>
            </div>
          </div>

          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => {
              onUiClick?.();
              setEditingIdentity((prev) => !prev);
            }}
          >
            <Edit3 className="w-3.5 h-3.5 mr-1" />
            {editingIdentity ? 'Close Editor' : 'Edit Profile'}
          </ThemeButton>
        </div>

        {!editingIdentity ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[var(--ff-border-color)]">
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/30 border border-[var(--ff-border-color)]">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Equipment</div>
              <div className="font-semibold text-[var(--ff-text-primary)] mt-0.5 truncate">
                {profile.equipment.length} selected
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/30 border border-[var(--ff-border-color)]">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Schedule</div>
              <div className="font-semibold text-[var(--ff-text-primary)] mt-0.5 truncate">
                {activeDays.map((d) => d.toUpperCase()).join(', ')}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/30 border border-[var(--ff-border-color)]">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Body Metrics</div>
              <div className="font-semibold text-[var(--ff-text-primary)] mt-0.5 truncate">
                {profile.weightKg ? `${profile.weightKg} kg` : '—'} ·{' '}
                {profile.heightCm ? `${profile.heightCm} cm` : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/30 border border-[var(--ff-border-color)]">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Unit System</div>
              <div className="font-semibold text-[var(--ff-text-primary)] mt-0.5 capitalize">
                {profile.unitSystem}
              </div>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSaveIdentity}
            className="space-y-3 pt-3 border-t border-[var(--ff-border-color)]"
          >
            {formError && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-400/30 text-rose-300 text-[11px]">
                {formError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">
                  Hunter Codename
                </label>
                <ThemeInput
                  value={draftCodename}
                  onChange={(e) => setDraftCodename(e.target.value)}
                  maxLength={40}
                  placeholder="Hunter"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">
                  Unit System
                </label>
                <select
                  value={draftUnit}
                  onChange={(e) => setDraftUnit(e.target.value as UnitSystem)}
                  className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="metric">Metric (kg / cm)</option>
                  <option value="imperial">Imperial (lb / ft)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">
                  Age (optional)
                </label>
                <ThemeInput
                  type="number"
                  value={draftAge}
                  onChange={(e) => setDraftAge(e.target.value)}
                  placeholder="e.g. 22"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="font-semibold text-[var(--ff-text-secondary)]">
                    Height (cm)
                  </label>
                  <ThemeInput
                    type="number"
                    value={draftHeight}
                    onChange={(e) => setDraftHeight(e.target.value)}
                    placeholder="172"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[var(--ff-text-secondary)]">
                    Weight (kg)
                  </label>
                  <ThemeInput
                    type="number"
                    value={draftWeight}
                    onChange={(e) => setDraftWeight(e.target.value)}
                    placeholder="68"
                  />
                </div>
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">
                  Custom Daily Objective
                </label>
                <ThemeInput
                  value={draftObjective}
                  onChange={(e) => setDraftObjective(e.target.value)}
                  placeholder="e.g. 20 min mobility + 8,000 steps"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">
                  Hunter Note (optional)
                </label>
                <ThemeInput
                  value={draftBio}
                  onChange={(e) => setDraftBio(e.target.value)}
                  maxLength={160}
                  placeholder="Short training focus or personal note"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[var(--ff-text-muted)]">
                {isIdentityDirty ? 'Unsaved profile changes' : 'All changes saved'}
              </span>
              <div className="flex gap-2">
                <ThemeButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setEditingIdentity(false);
                    setFormError(null);
                  }}
                >
                  Cancel
                </ThemeButton>
                <ThemeButton type="submit" variant="primary" size="sm">
                  Save Profile
                </ThemeButton>
              </div>
            </div>
          </form>
        )}
      </ThemeCard>

      {/* B. TRAINING CONFIGURATION */}
      <ThemeCard id="health-settings-training" className="p-5 space-y-4 text-xs">
        <button
          type="button"
          onClick={() => setOpenTraining((v) => !v)}
          className="w-full flex items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <Dumbbell className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Training Configuration
              </h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Mode, fitness goal, equipment &amp; weekly training/rest schedule
              </p>
            </div>
          </div>
          {openTraining ? (
            <ChevronUp className="w-4 h-4 text-[var(--ff-text-muted)]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--ff-text-muted)]" />
          )}
        </button>

        {openTraining && (
          <div className="space-y-4 pt-2 border-t border-[var(--ff-border-color)]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">
                  Training Mode (Role)
                </label>
                <select
                  value={profile.role}
                  onChange={(e) => {
                    onUiClick?.();
                    onUpdateProfile({ role: e.target.value as HealthSystemRole });
                    showToast('Training mode updated', 'info');
                  }}
                  className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="general">General (Full Routine)</option>
                  <option value="student">Student (Study-Friendly Schedules)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">
                  Experience Level
                </label>
                <select
                  value={profile.experienceLevel}
                  onChange={(e) => {
                    onUiClick?.();
                    onUpdateProfile({ experienceLevel: e.target.value as ExperienceLevel });
                    showToast('Experience level updated', 'info');
                  }}
                  className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="beginner">Beginner (0–6 months)</option>
                  <option value="intermediate">Intermediate (6–24 months)</option>
                  <option value="advanced">Advanced (2+ years)</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--ff-text-secondary)]">
                <Target className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                <span>Training Goal</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {HEALTH_GOAL_OPTIONS.map((opt) => {
                  const active = profile.goal === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        onUpdateProfile({ goal: opt.id as HealthSystemGoal });
                        showToast(`Goal set to ${opt.label}`, 'info');
                      }}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        active
                          ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                          : 'bg-[var(--ff-surface-muted)]/30 border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                      }`}
                    >
                      <div className="font-bold">{opt.label}</div>
                      <div className="text-[10px] opacity-80 mt-0.5 line-clamp-2">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-[var(--ff-text-secondary)]">
                Available Equipment
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {HEALTH_EQUIPMENT_OPTIONS.map((opt) => {
                  const active = profile.equipment.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleToggleEquipment(opt.id)}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        active
                          ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                          : 'bg-[var(--ff-surface-muted)]/30 border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                      }`}
                    >
                      <div className="font-bold">{opt.label}</div>
                      <div className="text-[10px] opacity-80">{opt.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--ff-text-secondary)]">
                  <CalendarDays className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                  <span>Weekly Training &amp; Rest Schedule</span>
                </div>
                <span className="text-[11px] text-[var(--ff-text-muted)]">
                  {activeDays.length} Training · {7 - activeDays.length} Rest
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {HEALTH_DAY_OPTIONS.map((d) => {
                  const isTraining = activeDays.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => handleToggleTrainingDay(d.id)}
                      className={`py-2 px-1 rounded-xl border text-center transition-all ${
                        isTraining
                          ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)] font-bold'
                          : 'bg-[var(--ff-surface-muted)]/20 border-[var(--ff-border-color)] text-[var(--ff-text-muted)]'
                      }`}
                    >
                      <div className="text-[11px]">{d.short}</div>
                      <div className="text-[9px] uppercase mt-0.5">
                        {isTraining ? 'Train' : 'Rest'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </ThemeCard>

      {/* C. HEALTH & TRAINING LIMITATIONS */}
      <ThemeCard id="health-settings-limitations" className="p-5 space-y-3 text-xs">
        <button
          type="button"
          onClick={() => setOpenLimitations((v) => !v)}
          className="w-full flex items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Health &amp; Training Limitations
              </h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Filter incompatible exercises safely without altering workout history
              </p>
            </div>
          </div>
          {openLimitations ? (
            <ChevronUp className="w-4 h-4 text-[var(--ff-text-muted)]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--ff-text-muted)]" />
          )}
        </button>

        {openLimitations && (
          <div className="space-y-3 pt-2 border-t border-[var(--ff-border-color)]">
            <p className="text-[11px] text-[var(--ff-text-muted)] leading-relaxed">
              These selections only filter suggested exercises in your Training tab. FocusFlow does
              not provide medical diagnoses and preserves all historical workout logs.
            </p>
            <div className="flex flex-wrap gap-2">
              {HEALTH_LIMITATION_OPTIONS.map((opt) => {
                const active = profile.limitations.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void handleToggleLimitation(opt.id)}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-medium transition-all ${
                      active
                        ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                        : 'bg-[var(--ff-surface-muted)]/30 border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </ThemeCard>

      {/* D. SYSTEM GUIDE & SECTION LINKS */}
      <ThemeCard className="p-5 space-y-3 text-xs">
        <button
          type="button"
          onClick={() => setOpenGuide((v) => !v)}
          className="w-full flex items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                System Configuration Guide
              </h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Quick reference &amp; shortcuts to every Health System preference
              </p>
            </div>
          </div>
          {openGuide ? (
            <ChevronUp className="w-4 h-4 text-[var(--ff-text-muted)]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--ff-text-muted)]" />
          )}
        </button>

        {openGuide && (
          <div className="space-y-2.5 pt-2 border-t border-[var(--ff-border-color)] text-[11px] text-[var(--ff-text-secondary)]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/20 border border-[var(--ff-border-color)]">
                <span className="font-bold text-[var(--ff-text-primary)]">Training &amp; Schedule:</span>{' '}
                Choose General or Student mode, pick your goal, equipment, and training vs rest days.
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/20 border border-[var(--ff-border-color)]">
                <span className="font-bold text-[var(--ff-text-primary)]">Health Limitations:</span>{' '}
                Select joint or impact restrictions to filter suggested exercises safely.
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/20 border border-[var(--ff-border-color)]">
                <span className="font-bold text-[var(--ff-text-primary)]">Sound &amp; Animation:</span>{' '}
                Control procedural Web Audio effects, timer ticks, 5s countdown beeps, and motion intensity.
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/20 border border-[var(--ff-border-color)]">
                <span className="font-bold text-[var(--ff-text-primary)]">Backup &amp; Sync:</span>{' '}
                Export or restore validated JSON backups scoped to Health System without touching other modules.
              </div>
            </div>
            {onJumpToSection && (
              <div className="flex flex-wrap gap-2 pt-1">
                <ThemeButton variant="secondary" size="sm" onClick={() => onJumpToSection('sound')}>
                  <Activity className="w-3 h-3 mr-1" /> Sound Settings
                </ThemeButton>
                <ThemeButton variant="secondary" size="sm" onClick={() => onJumpToSection('animation')}>
                  Animation Settings
                </ThemeButton>
                <ThemeButton variant="secondary" size="sm" onClick={() => onJumpToSection('backup')}>
                  Backup &amp; Restore
                </ThemeButton>
                <ThemeButton variant="secondary" size="sm" onClick={() => onJumpToSection('cloud')}>
                  Cloud Sync Status
                </ThemeButton>
              </div>
            )}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
