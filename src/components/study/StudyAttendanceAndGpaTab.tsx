import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  GraduationCap,
  Plus,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import type { StudySubject } from '../../types/study.ts';
import {
  computeAttendanceStats,
  computeSgpaAndTarget,
  GRADE_SCALE_10,
  loadAttendanceRecords,
  loadGpaProfile,
  saveAttendanceRecords,
  saveGpaProfile,
  type AttendanceSubjectRecord,
  type GpaHistoryProfile,
} from '../../lib/studyPowerPackEngine.ts';
import { playTactileSfx } from '../../lib/tactileAudio.ts';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
  ThemeInput,
  ThemeProgressBar,
  ThemeSelect,
} from '../ui/ThemePrimitives.tsx';
import { UniversalSheetImportModal } from '../common/UniversalSheetImportModal.tsx';

interface StudyAttendanceAndGpaTabProps {
  subjects: StudySubject[];
}

export const StudyAttendanceAndGpaTab: React.FC<StudyAttendanceAndGpaTabProps> = ({
  subjects,
}) => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';

  const [records, setRecords] = useState<AttendanceSubjectRecord[]>(() => loadAttendanceRecords(uid));
  const [gpaProfile, setGpaProfile] = useState<GpaHistoryProfile>(() => loadGpaProfile(uid));
  const [newSubName, setNewSubName] = useState('');
  const [newCredits, setNewCredits] = useState('4');
  const [newHeld, setNewHeld] = useState('10');
  const [newAttended, setNewAttended] = useState('8');
  const [sheetImportOpen, setSheetImportOpen] = useState(false);

  // Sync from localStorage when uid changes
  useEffect(() => {
    setRecords(loadAttendanceRecords(uid));
    setGpaProfile(loadGpaProfile(uid));
  }, [uid]);

  const persistRecords = (next: AttendanceSubjectRecord[]) => {
    setRecords(next);
    saveAttendanceRecords(uid, next);
  };

  const updateGpaProfile = (patch: Partial<GpaHistoryProfile>) => {
    const next = { ...gpaProfile, ...patch };
    setGpaProfile(next);
    saveGpaProfile(uid, next);
  };

  const handleImportFromStudySubjects = () => {
    const existingNames = new Set(records.map((r) => r.subjectName.toLowerCase()));
    const toAdd: AttendanceSubjectRecord[] = subjects
      .filter((s) => !s.deletedAt && !existingNames.has(s.name.toLowerCase()))
      .map((s, idx) => ({
        id: `att_${Date.now()}_${idx}`,
        subjectCode: s.code,
        subjectName: s.name,
        attended: 0,
        held: 0,
        targetPct: 75,
        credits: 4,
        gradePoint: 8,
        updatedAt: new Date().toISOString(),
      }));
    if (toAdd.length === 0) {
      showToast('All Study OS subjects are already in your Attendance & GPA list.', 'info');
      return;
    }
    persistRecords([...records, ...toAdd]);
    playTactileSfx('pop');
    showToast(`Added ${toAdd.length} subject(s) from Study OS`, 'success');
  };

  const handleAddSubject = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newSubName.trim();
    if (!name) return;
    const held = Math.max(0, Math.floor(Number(newHeld) || 0));
    const attended = Math.min(held, Math.max(0, Math.floor(Number(newAttended) || 0)));
    const credits = Math.max(1, Math.min(10, Number(newCredits) || 3));

    const item: AttendanceSubjectRecord = {
      id: `att_${Date.now()}`,
      subjectCode: name.slice(0, 6).toUpperCase().replace(/\s+/g, ''),
      subjectName: name,
      attended,
      held,
      targetPct: 75,
      credits,
      gradePoint: 8,
      updatedAt: new Date().toISOString(),
    };
    persistRecords([...records, item]);
    setNewSubName('');
    playTactileSfx('pop');
    showToast(`Added "${name}" to Attendance & GPA Tracker`, 'success');
  };

  const handleLogClass = (id: string, attendedClass: boolean) => {
    const next = records.map((r) =>
      r.id === id
        ? {
            ...r,
            held: r.held + 1,
            attended: r.attended + (attendedClass ? 1 : 0),
            updatedAt: new Date().toISOString(),
          }
        : r
    );
    persistRecords(next);
    playTactileSfx(attendedClass ? 'toggle_on' : 'toggle_off');
  };

  const handleUpdateRecord = (id: string, patch: Partial<AttendanceSubjectRecord>) => {
    const next = records.map((r) =>
      r.id === id ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r
    );
    persistRecords(next);
  };

  const handleDeleteRecord = (id: string) => {
    persistRecords(records.filter((r) => r.id !== id));
  };

  const overallAttendance = useMemo(() => {
    const totalHeld = records.reduce((s, r) => s + r.held, 0);
    const totalAttended = records.reduce((s, r) => s + r.attended, 0);
    return computeAttendanceStats(totalAttended, totalHeld, 75);
  }, [records]);

  const gpaSummary = useMemo(
    () => computeSgpaAndTarget(records, gpaProfile),
    [records, gpaProfile]
  );

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-500" />
            75% Attendance Safe-Bunk &amp; SGPA/CGPA Predictor
          </h2>
          <p className="text-xs text-[var(--ff-text-muted)] mt-0.5">
            Track exact safe bunks per subject and simulate semester SGPA to hit your target CGPA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => setSheetImportOpen(true)}
            title="Import Attendance & Marks from Google Sheet or CSV"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
            <span>Import Sheet</span>
          </ThemeButton>
          {subjects.length > 0 && (
            <ThemeButton variant="secondary" size="sm" onClick={handleImportFromStudySubjects}>
              <GraduationCap className="w-4 h-4" />
              <span>Sync Study Subjects</span>
            </ThemeButton>
          )}
        </div>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <ThemeCard className="p-4">
          <span className="text-[11px] font-semibold uppercase text-[var(--ff-text-muted)] block">
            Overall Attendance
          </span>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--ff-text-primary)] mt-1">
            {overallAttendance.percentage}%
          </div>
          <div className="mt-1">
            <ThemeBadge tone={overallAttendance.statusTone}>{overallAttendance.statusLabel}</ThemeBadge>
          </div>
        </ThemeCard>

        <ThemeCard className="p-4">
          <span className="text-[11px] font-semibold uppercase text-[var(--ff-text-muted)] block">
            Projected SGPA
          </span>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--ff-accent-text)] mt-1">
            {gpaSummary.currentSgpa.toFixed(2)}
          </div>
          <span className="text-[11px] text-[var(--ff-text-muted)]">
            Across {gpaSummary.currentCredits} semester credits
          </span>
        </ThemeCard>

        <ThemeCard className="p-4">
          <span className="text-[11px] font-semibold uppercase text-[var(--ff-text-muted)] block">
            Projected CGPA
          </span>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-500 mt-1">
            {gpaSummary.projectedCgpa.toFixed(2)}
          </div>
          <span className="text-[11px] text-[var(--ff-text-muted)]">
            Target: {gpaProfile.targetCgpa.toFixed(2)}
          </span>
        </ThemeCard>

        <ThemeCard className="p-4">
          <span className="text-[11px] font-semibold uppercase text-[var(--ff-text-muted)] block">
            SGPA Needed for Target
          </span>
          <div
            className="text-2xl font-extrabold font-mono tabular-nums mt-1"
            style={{
              color:
                gpaSummary.requiredSgpaForTarget === null
                  ? 'var(--ff-text-muted)'
                  : gpaSummary.targetAchievable
                  ? 'var(--ff-success)'
                  : 'var(--ff-danger)',
            }}
          >
            {gpaSummary.requiredSgpaForTarget === null
              ? '—'
              : gpaSummary.requiredSgpaForTarget > 10
              ? `${gpaSummary.requiredSgpaForTarget.toFixed(2)} (>10)`
              : Math.max(0, gpaSummary.requiredSgpaForTarget).toFixed(2)}
          </div>
          <span className="text-[11px] text-[var(--ff-text-muted)]">
            {gpaSummary.targetAchievable ? 'Achievable this sem' : 'Needs multiple semesters'}
          </span>
        </ThemeCard>
      </div>

      {/* Add Subject Form + CGPA Baseline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <ThemeCard className="lg:col-span-7 p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-secondary)]">
            Add Subject to Tracker
          </h3>
          <form onSubmit={handleAddSubject} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
            <div className="col-span-2 sm:col-span-5">
              <label className="text-[10px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Subject Name
              </label>
              <ThemeInput
                value={newSubName}
                onChange={(e) => setNewSubName(e.target.value)}
                placeholder="e.g. DBMS, COA, Algorithms"
                required
              />
            </div>
            <div className="col-span-1 sm:col-span-2">
              <label className="text-[10px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Attended
              </label>
              <ThemeInput
                type="number"
                min="0"
                value={newAttended}
                onChange={(e) => setNewAttended(e.target.value)}
              />
            </div>
            <div className="col-span-1 sm:col-span-2">
              <label className="text-[10px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Held
              </label>
              <ThemeInput
                type="number"
                min="0"
                value={newHeld}
                onChange={(e) => setNewHeld(e.target.value)}
              />
            </div>
            <div className="col-span-1 sm:col-span-1">
              <label className="text-[10px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Cr
              </label>
              <ThemeInput
                type="number"
                min="1"
                max="10"
                value={newCredits}
                onChange={(e) => setNewCredits(e.target.value)}
              />
            </div>
            <div className="col-span-1 sm:col-span-2">
              <ThemeButton type="submit" variant="primary" size="sm" className="w-full">
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </ThemeButton>
            </div>
          </form>
        </ThemeCard>

        <ThemeCard className="lg:col-span-5 p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-secondary)] flex items-center gap-1.5">
            <Calculator className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
            <span>CGPA Target Simulator</span>
          </h3>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Prev CGPA
              </label>
              <ThemeInput
                type="number"
                step="0.01"
                min="0"
                max="10"
                value={gpaProfile.previousCgpa}
                onChange={(e) => updateGpaProfile({ previousCgpa: Number(e.target.value) || 0 })}
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Done Credits
              </label>
              <ThemeInput
                type="number"
                min="0"
                max="240"
                value={gpaProfile.completedCredits}
                onChange={(e) => updateGpaProfile({ completedCredits: Number(e.target.value) || 0 })}
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                Target CGPA
              </label>
              <ThemeInput
                type="number"
                step="0.05"
                min="0"
                max="10"
                value={gpaProfile.targetCgpa}
                onChange={(e) => updateGpaProfile({ targetCgpa: Number(e.target.value) || 0 })}
              />
            </div>
          </div>
        </ThemeCard>
      </div>

      {/* Subject Cards */}
      {records.length === 0 ? (
        <ThemeCard className="p-10 text-center text-xs text-[var(--ff-text-muted)] space-y-2">
          <p className="text-sm font-semibold text-[var(--ff-text-primary)]">No subjects in Attendance &amp; GPA tracker yet</p>
          <p>Add a subject above, sync your Study OS subjects, or import from Google Sheets / CSV.</p>
        </ThemeCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {records.map((rec) => {
            const stats = computeAttendanceStats(rec.attended, rec.held, rec.targetPct);
            return (
              <ThemeCard key={rec.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-[var(--ff-text-primary)] truncate">
                      {rec.subjectName}
                    </h4>
                    <span className="text-[11px] font-mono text-[var(--ff-text-muted)]">
                      {rec.attended} / {rec.held} classes • Target {rec.targetPct}%
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-base font-extrabold font-mono tabular-nums text-[var(--ff-text-primary)]">
                      {stats.percentage}%
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteRecord(rec.id)}
                      className="p-1 text-[var(--ff-text-muted)] hover:text-rose-400 rounded-lg cursor-pointer"
                      aria-label={`Remove ${rec.subjectName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <ThemeProgressBar
                  value={Math.min(100, stats.percentage)}
                  tone={stats.statusTone === 'danger' ? 'danger' : stats.statusTone === 'warning' ? 'warning' : 'success'}
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ThemeBadge tone={stats.statusTone}>{stats.statusLabel}</ThemeBadge>

                  <div className="flex items-center gap-1.5">
                    <ThemeButton
                      variant="success"
                      size="xs"
                      onClick={() => handleLogClass(rec.id, true)}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>+ Attended</span>
                    </ThemeButton>
                    <ThemeButton
                      variant="danger"
                      size="xs"
                      onClick={() => handleLogClass(rec.id, false)}
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>+ Bunked</span>
                    </ThemeButton>
                  </div>
                </div>

                {/* Inline Credits + Expected Grade for SGPA */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--ff-border-color)]">
                  <div>
                    <label className="text-[10px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                      Credits
                    </label>
                    <ThemeInput
                      type="number"
                      min="1"
                      max="10"
                      value={rec.credits}
                      onChange={(e) =>
                        handleUpdateRecord(rec.id, {
                          credits: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                        })
                      }
                      className="text-xs py-1"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-[var(--ff-text-muted)] block mb-1">
                      Expected Grade
                    </label>
                    <ThemeSelect
                      value={String(rec.gradePoint)}
                      onChange={(e) =>
                        handleUpdateRecord(rec.id, { gradePoint: Number(e.target.value) || 0 })
                      }
                      className="text-xs py-1"
                    >
                      {GRADE_SCALE_10.map((g) => (
                        <option key={g.points} value={String(g.points)}>
                          {g.label}
                        </option>
                      ))}
                    </ThemeSelect>
                  </div>
                </div>
              </ThemeCard>
            );
          })}
        </div>
      )}

      <UniversalSheetImportModal
        isOpen={sheetImportOpen}
        onClose={() => setSheetImportOpen(false)}
        target="study_attendance"
        onImported={() => setRecords(loadAttendanceRecords(uid))}
      />
    </div>
  );
};
