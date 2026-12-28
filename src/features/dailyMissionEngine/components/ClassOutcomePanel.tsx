import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookCheck,
  ClipboardList,
  History,
  Plus,
  Send,
} from 'lucide-react';
import { api } from '../../../lib/api.ts';
import type { StudyTopic } from '../../../types/study.ts';
import {
  formatMinuteToTime,
  type CollegeScheduleConfig,
  type ResolvedCollegeBlock,
  type ResolvedCollegeDaySchedule,
} from '../engine/collegeScheduleEngine.ts';
import {
  approveFollowUpToStudyPlanTask,
  buildClassOccurrenceId,
  buildSubjectAcademicHistory,
  createClassFollowUp,
  detectHomeworkDeadlineConflicts,
  getClassOutcomeStatus,
  loadClassOutcomeStore,
  recordClassOutcome,
  saveClassOutcomeStore,
  suggestMissedClassRecovery,
  updateFollowUpStatus,
  type ClassOutcomeStatus,
  type ClassOutcomeStoreState,
  type FollowUpKind,
  type HomeworkStatus,
} from '../engine/classOutcomeEngine.ts';

interface ClassOutcomePanelProps {
  uid?: string | null;
  collegeConfig: CollegeScheduleConfig;
  todayResolved: ResolvedCollegeDaySchedule;
  studyTopics?: readonly StudyTopic[];
}

const OUTCOME_LABELS: Record<ClassOutcomeStatus, string> = {
  scheduled: 'Scheduled',
  attended: 'Attended',
  partially_attended: 'Partially Attended',
  absent: 'Absent',
  cancelled: 'Cancelled',
};

const FOLLOWUP_KIND_LABELS: Record<FollowUpKind, string> = {
  lecture_notes: 'Lecture Notes',
  topic_revision: 'Topic Revision',
  homework: 'Homework',
  assignment: 'Assignment',
  lab_report: 'Practical / Lab Report',
};

const HOMEWORK_STATUS_LABELS: Record<HomeworkStatus, string> = {
  pending: 'Pending',
  active: 'Active',
  completed: 'Completed',
  submitted: 'Submitted',
};

export const ClassOutcomePanel: React.FC<ClassOutcomePanelProps> = ({
  uid,
  collegeConfig,
  todayResolved,
  studyTopics = [],
}) => {
  const [store, setStore] = useState<ClassOutcomeStoreState>(() =>
    loadClassOutcomeStore(uid)
  );
  useEffect(() => {
    setStore(loadClassOutcomeStore(uid));
  }, [uid]);
  const [selectedOccurrenceId, setSelectedOccurrenceId] = useState('');
  const [followUpKind, setFollowUpKind] = useState<FollowUpKind>('homework');
  const [followUpTitle, setFollowUpTitle] = useState('');
  const [followUpDesc, setFollowUpDesc] = useState('');
  const [followUpDeadline, setFollowUpDeadline] = useState('');
  const [followUpMinutes, setFollowUpMinutes] = useState('30');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const commitStore = (next: ClassOutcomeStoreState) => {
    const saved = saveClassOutcomeStore(uid, next);
    setStore(saved);
  };

  const todayClasses = useMemo(
    () =>
      todayResolved.allBlocks.filter(
        (b) =>
          b.kind === 'college_class' &&
          !b.sourceBlockId.startsWith('campus_gap_')
      ),
    [todayResolved.allBlocks]
  );

  const recoverySuggestions = useMemo(() => {
    const list = [];
    for (const out of Object.values(store.outcomes)) {
      if (
        out.dateStr === todayResolved.dateStr &&
        (out.status === 'absent' || out.status === 'partially_attended')
      ) {
        list.push(
          ...suggestMissedClassRecovery({
            outcome: out,
            collegeConfig,
            studyTopics,
            uid: uid || 'guest',
          })
        );
      }
    }
    return list;
  }, [store.outcomes, todayResolved.dateStr, collegeConfig, studyTopics, uid]);

  const deadlineConflicts = useMemo(
    () =>
      detectHomeworkDeadlineConflicts({
        store,
        collegeConfig,
      }),
    [store, collegeConfig]
  );

  const subjectHistory = useMemo(
    () => buildSubjectAcademicHistory(store),
    [store]
  );

  const followUpsList = useMemo(
    () =>
      Object.values(store.followUps).sort((a, b) =>
        (a.deadlineDate || a.dateStr).localeCompare(b.deadlineDate || b.dateStr)
      ),
    [store.followUps]
  );

  const outcomeHistory = useMemo(
    () =>
      Object.values(store.outcomes)
        .sort((a, b) => b.dateStr.localeCompare(a.dateStr))
        .slice(0, 12),
    [store.outcomes]
  );

  const handleSetOutcome = (
    blk: ResolvedCollegeBlock,
    status: ClassOutcomeStatus
  ) => {
    const res = recordClassOutcome(store, {
      dateStr: todayResolved.dateStr,
      recurringBlockId: blk.sourceBlockId,
      subjectName: blk.subjectName || blk.title,
      subjectCode: blk.linkedSubjectCode || blk.subjectCode,
      classType: blk.classType,
      startTime: formatMinuteToTime(blk.startMinute),
      endTime: formatMinuteToTime(blk.endMinute),
      status,
    });
    commitStore(res.store);
    if (!selectedOccurrenceId) {
      setSelectedOccurrenceId(res.record.occurrenceId);
    }
  };

  const handleCreateFollowUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!followUpTitle.trim()) return;
    const targetBlk =
      todayClasses.find(
        (b) =>
          buildClassOccurrenceId(
            uid || 'guest',
            todayResolved.dateStr,
            b.sourceBlockId
          ) === selectedOccurrenceId
      ) ?? todayClasses[0];

    const occId = targetBlk
      ? buildClassOccurrenceId(
          uid || 'guest',
          todayResolved.dateStr,
          targetBlk.sourceBlockId
        )
      : `class_occ:${uid || 'guest'}:${todayResolved.dateStr}:general`;

    const res = createClassFollowUp(store, {
      occurrenceId: occId,
      recurringBlockId: targetBlk?.sourceBlockId || 'general',
      dateStr: todayResolved.dateStr,
      kind: followUpKind,
      title: followUpTitle.trim(),
      description: followUpDesc.trim() || undefined,
      subjectCode: targetBlk?.linkedSubjectCode || targetBlk?.subjectCode,
      subjectName: targetBlk?.subjectName || targetBlk?.title || 'Academic Follow-up',
      estimatedMinutes: Number(followUpMinutes) || 30,
      deadlineDate: followUpDeadline || undefined,
    });

    commitStore(res.store);
    setStatusMessage(
      res.duplicatePrevented
        ? 'Duplicate follow-up prevented — existing record preserved.'
        : `Added ${FOLLOWUP_KIND_LABELS[followUpKind]}: "${res.followUp.title}".`
    );
    if (!res.duplicatePrevented) {
      setFollowUpTitle('');
      setFollowUpDesc('');
    }
  };

  const handleApproveToStudyOs = async (followUpId: string) => {
    const res = await approveFollowUpToStudyPlanTask({
      store,
      followUpId,
      approvedByUser: true,
      collegeConfig,
      saveStudyPlanTask: (task) => api.saveStudyPlanTask(task),
    });
    commitStore(res.store);
    setStatusMessage(res.reason);
  };

  return (
    <div className="space-y-4">
      {/* Today's Classes & Attendance Status */}
      <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-200">
            <BookCheck className="h-4 w-4" />
            <span>Today&apos;s Classes &amp; Attendance Outcome ({todayResolved.dateStr})</span>
          </div>
          {statusMessage && (
            <span className="text-[11px] text-cyan-200">{statusMessage}</span>
          )}
        </div>

        {todayClasses.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {todayClasses.map((blk) => {
              const occId = buildClassOccurrenceId(
                uid || 'guest',
                todayResolved.dateStr,
                blk.sourceBlockId
              );
              const currentStatus = getClassOutcomeStatus(
                store,
                uid || 'guest',
                todayResolved.dateStr,
                blk
              );
              return (
                <div
                  key={occId}
                  className="rounded-xl border border-white/10 bg-slate-900/75 p-3 text-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {blk.subjectName || blk.title}
                    </span>
                    <span className="font-mono text-[10px] text-cyan-200">
                      {formatMinuteToTime(blk.startMinute)}–{formatMinuteToTime(blk.endMinute)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <select
                      aria-label={`Attendance for ${blk.subjectName || blk.title}`}
                      value={currentStatus}
                      onChange={(e) =>
                        handleSetOutcome(blk, e.target.value as ClassOutcomeStatus)
                      }
                      className="rounded-lg border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
                    >
                      {(Object.keys(OUTCOME_LABELS) as ClassOutcomeStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {OUTCOME_LABELS[st]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setSelectedOccurrenceId(occId)}
                      className="cursor-pointer rounded-lg border border-indigo-400/35 bg-indigo-500/15 px-2 py-1 font-mono text-[10px] text-indigo-100 hover:bg-indigo-500/30"
                    >
                      Add Follow-up
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            No classes scheduled today for outcome recording.
          </p>
        )}

        {/* Missed-Class Recovery Suggestions */}
        {recoverySuggestions.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-white/8">
            <div className="font-mono text-[10px] font-bold uppercase text-amber-200">
              Missed / Partial Class Recovery Suggestions
            </div>
            {recoverySuggestions.map((rec) => (
              <div
                key={rec.id}
                className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100"
              >
                {rec.reason}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Quick Follow-up & Homework Management */}
      <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
        <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-200">
          <ClipboardList className="h-4 w-4" />
          <span>Lecture Follow-ups, Homework &amp; Assignment Deadlines</span>
        </div>

        <form onSubmit={handleCreateFollowUp} className="grid grid-cols-1 sm:grid-cols-6 gap-2">
          <select
            value={followUpKind}
            onChange={(e) => setFollowUpKind(e.target.value as FollowUpKind)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          >
            {(Object.keys(FOLLOWUP_KIND_LABELS) as FollowUpKind[]).map((k) => (
              <option key={k} value={k}>
                {FOLLOWUP_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={followUpTitle}
            onChange={(e) => setFollowUpTitle(e.target.value)}
            placeholder="Follow-up / assignment title"
            className="sm:col-span-2 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
          />
          <input
            type="date"
            aria-label="Follow-up deadline"
            value={followUpDeadline}
            onChange={(e) => setFollowUpDeadline(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          <input
            type="number"
            min={5}
            max={240}
            value={followUpMinutes}
            onChange={(e) => setFollowUpMinutes(e.target.value)}
            placeholder="Min"
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          <button
            type="submit"
            className="cursor-pointer inline-flex items-center justify-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-950 hover:bg-cyan-400"
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
          <input
            type="text"
            value={followUpDesc}
            onChange={(e) => setFollowUpDesc(e.target.value)}
            placeholder="Optional description or notes"
            className="sm:col-span-6 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
          />
        </form>

        {deadlineConflicts.length > 0 && (
          <div className="space-y-1">
            {deadlineConflicts.map((c) => (
              <div
                key={`${c.followUpId}-${c.conflictType}`}
                className="flex items-center gap-2 rounded-lg border border-rose-400/35 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-100"
              >
                <AlertTriangle className="h-3.5 w-3.5 text-rose-300 shrink-0" />
                <span>{c.reason}</span>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {followUpsList.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2 text-xs"
            >
              <div>
                <div className="font-semibold text-white">
                  {item.title}{' '}
                  <span className="font-mono text-[10px] text-cyan-200">
                    [{FOLLOWUP_KIND_LABELS[item.kind]}]
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  {item.subjectName}
                  {item.deadlineDate ? ` · Due ${item.deadlineDate}` : ''} · {item.estimatedMinutes}m
                </div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label={`Status for ${item.title}`}
                  value={item.status}
                  onChange={(e) =>
                    commitStore(
                      updateFollowUpStatus(
                        store,
                        item.id,
                        e.target.value as HomeworkStatus
                      )
                    )
                  }
                  className="rounded-lg border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
                >
                  {(Object.keys(HOMEWORK_STATUS_LABELS) as HomeworkStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {HOMEWORK_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
                {!item.studyPlanTaskId ? (
                  <button
                    type="button"
                    onClick={() => void handleApproveToStudyOs(item.id)}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-white hover:bg-indigo-400"
                  >
                    <Send className="h-3 w-3" /> Send to Study OS
                  </button>
                ) : (
                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] text-emerald-200">
                    In Study OS
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Class Outcome History & Subject-Wise Academic History */}
      {(outcomeHistory.length > 0 || subjectHistory.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-2.5">
            <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">
              <History className="h-4 w-4" />
              <span>Class Outcome History</span>
            </div>
            {outcomeHistory.map((out) => (
              <div
                key={out.occurrenceId}
                className="flex items-center justify-between rounded-lg border border-white/8 bg-slate-900/70 px-3 py-1.5 text-xs"
              >
                <span>
                  <strong className="font-mono text-cyan-200">{out.dateStr}</strong> · {out.subjectName}
                </span>
                <span className="font-mono text-[10px] uppercase text-slate-300">
                  {OUTCOME_LABELS[out.status]}
                </span>
              </div>
            ))}
          </section>

          <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-2.5">
            <div className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">
              Subject-Wise Academic History
            </div>
            {subjectHistory.map((sub) => (
              <div
                key={sub.subjectKey}
                className="rounded-lg border border-white/8 bg-slate-900/70 px-3 py-2 text-xs space-y-1"
              >
                <div className="font-semibold text-white">{sub.subjectName}</div>
                <div className="font-mono text-[10px] text-slate-300">
                  Attended: {sub.attendedCount} · Partial: {sub.partiallyAttendedCount} · Absent: {sub.absentCount} · Follow-ups: {sub.completedOrSubmittedFollowUps}/{sub.pendingFollowUps + sub.completedOrSubmittedFollowUps}
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  );
};

export default ClassOutcomePanel;
