import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ChevronRight,
  Circle,
  Code2,
  FileText,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Trophy,
} from 'lucide-react';
import {
  fetchCodeforcesLiveStats,
  fetchLeetCodeLiveStats,
  type CodeforcesSyncStats,
  type LeetCodeSyncStats,
} from '../../lib/codingProfileSync.ts';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  APPLICATION_STAGES,
  computeCareerStats,
  DEFAULT_STARTER_DSA_PROBLEMS,
  mergeCareerOsStores,
  type ApplicationStage,
  type CareerOsStore,
  type DsaDifficulty,
  type JobApplication,
} from '../../lib/careerOsEngine.ts';
import { api } from '../../lib/api.ts';
import { useUidScopedState } from '../../lib/useUidScopedState.ts';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
  ThemeInput,
  ThemeSegmentedControl,
  ThemeSelect,
} from '../ui/ThemePrimitives.tsx';

export const CareerOsView: React.FC = () => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const timeZone = settings?.timezone || DEFAULT_TIMEZONE;

  const [store, setStore] = useUidScopedState<CareerOsStore>(
    'ff_career_os_v1_',
    uid,
    () => ({ applications: [], dsaProblems: DEFAULT_STARTER_DSA_PROBLEMS })
  );
  const [activeSubTab, setActiveSubTab] = useState<'kanban' | 'dsa'>('kanban');

  // Application form state
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [stipendOrCtc, setStipendOrCtc] = useState('');
  const [stage, setStage] = useState<ApplicationStage>('applied');
  const [deadline, setDeadline] = useState('');
  const [editingNoteAppId, setEditingNoteAppId] = useState<string | null>(null);

  // DSA form & filter state
  const [topicFilter, setTopicFilter] = useState<string>('ALL');
  const [dsaTopic, setDsaTopic] = useState('Arrays & Hashing');
  const [dsaTitle, setDsaTitle] = useState('');
  const [dsaDiff, setDsaDiff] = useState<DsaDifficulty>('Medium');
  const [dsaPattern, setDsaPattern] = useState('');

  // Live Codeforces & LeetCode sync state
  const [codingProfiles, setCodingProfiles] = useUidScopedState<{
    cfHandle: string;
    lcUsername: string;
    cfStats: CodeforcesSyncStats | null;
    lcStats: LeetCodeSyncStats | null;
  }>('ff_coding_profiles_v1_', uid, () => ({
    cfHandle: '',
    lcUsername: '',
    cfStats: null,
    lcStats: null,
  }));
  const [syncingCoding, setSyncingCoding] = useState(false);
  const [cloudSyncState, setCloudSyncState] = useState<'local' | 'syncing' | 'synced' | 'offline_queued'>(
    firebaseUser?.uid ? 'syncing' : 'local'
  );
  const careerSeqRef = useRef(0);
  const storeRef = useRef(store);
  storeRef.current = store;
  const codingRef = useRef(codingProfiles);
  codingRef.current = codingProfiles;

  const pushCareerToCloud = (
    nextStore: CareerOsStore,
    nextCoding = codingRef.current
  ) => {
    if (!firebaseUser?.uid) return;
    setCloudSyncState('syncing');
    void api
      .saveCareerOsState({
        applications: nextStore.applications,
        dsaProblems: nextStore.dsaProblems,
        codingProfiles: nextCoding,
        updatedAt: new Date().toISOString(),
      })
      .then((ok) => {
        setCloudSyncState(ok ? 'synced' : 'offline_queued');
      })
      .catch(() => {
        setCloudSyncState('offline_queued');
      });
  };

  const updateStoreAndSync = (updater: (prev: CareerOsStore) => CareerOsStore) => {
    setStore((prev) => {
      const next = updater(prev);
      pushCareerToCloud(next);
      return next;
    });
  };

  const updateCodingAndSync = (
    updater: (prev: typeof codingProfiles) => typeof codingProfiles
  ) => {
    setCodingProfiles((prev) => {
      const next = updater(prev);
      pushCareerToCloud(storeRef.current, next);
      return next;
    });
  };

  // Hydrate & merge Career OS from Firestore on sign-in / account switch
  useEffect(() => {
    if (!firebaseUser?.uid) {
      setCloudSyncState('local');
      return;
    }
    let cancelled = false;
    const seq = ++careerSeqRef.current;
    setCloudSyncState('syncing');

    api
      .getCareerOsState()
      .then((remote) => {
        if (cancelled || seq !== careerSeqRef.current) return;
        const remoteStore = remote
          ? ({
              applications: Array.isArray(remote.applications) ? remote.applications : [],
              dsaProblems: Array.isArray(remote.dsaProblems) ? remote.dsaProblems : [],
            } as Partial<CareerOsStore>)
          : null;
        const { merged, changedVsRemote } = mergeCareerOsStores(
          storeRef.current,
          remoteStore
        );
        setStore(merged);

        const remoteCoding =
          remote?.codingProfiles && typeof remote.codingProfiles === 'object'
            ? (remote.codingProfiles as Partial<typeof codingProfiles>)
            : null;
        if (remoteCoding) {
          setCodingProfiles((prev) => ({
            cfHandle: prev.cfHandle || remoteCoding.cfHandle || '',
            lcUsername: prev.lcUsername || remoteCoding.lcUsername || '',
            cfStats: prev.cfStats || (remoteCoding.cfStats as CodeforcesSyncStats | null) || null,
            lcStats: prev.lcStats || (remoteCoding.lcStats as LeetCodeSyncStats | null) || null,
          }));
        }

        if (changedVsRemote) {
          pushCareerToCloud(merged);
        } else {
          setCloudSyncState('synced');
        }
      })
      .catch(() => {
        if (!cancelled && seq === careerSeqRef.current) {
          setCloudSyncState('offline_queued');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid]);

  const handleSyncCodingProfiles = async () => {
    const cf = codingProfiles.cfHandle.trim();
    const lc = codingProfiles.lcUsername.trim();
    if (!cf && !lc) {
      showToast('Enter a Codeforces handle or LeetCode username first', 'info');
      return;
    }
    setSyncingCoding(true);
    try {
      const [cfRes, lcRes] = await Promise.allSettled([
        cf ? fetchCodeforcesLiveStats(cf) : Promise.resolve(null),
        lc ? fetchLeetCodeLiveStats(lc) : Promise.resolve(null),
      ]);
      const nextCf = cfRes.status === 'fulfilled' && cfRes.value ? cfRes.value : codingProfiles.cfStats;
      const nextLc = lcRes.status === 'fulfilled' && lcRes.value ? lcRes.value : codingProfiles.lcStats;
      updateCodingAndSync((prev) => ({ ...prev, cfStats: nextCf, lcStats: nextLc }));

      const errors: string[] = [];
      if (cf && cfRes.status === 'rejected') errors.push(`CF: ${cfRes.reason instanceof Error ? cfRes.reason.message : 'failed'}`);
      if (lc && lcRes.status === 'rejected') errors.push(`LC: ${lcRes.reason instanceof Error ? lcRes.reason.message : 'failed'}`);
      if (errors.length > 0) {
        showToast(errors.join(' · '), 'error');
      } else {
        showToast('Synced live coding profile stats!', 'success');
      }
    } finally {
      setSyncingCoding(false);
    }
  };

  const stats = useMemo(() => computeCareerStats(store, timeZone), [store, timeZone]);

  const topics = useMemo(() => {
    const set = new Set<string>(store.dsaProblems.map((p) => p.topic));
    return ['ALL', ...Array.from(set)];
  }, [store.dsaProblems]);

  const filteredDsa = useMemo(() => {
    if (topicFilter === 'ALL') return store.dsaProblems;
    return store.dsaProblems.filter((p) => p.topic === topicFilter);
  }, [store.dsaProblems, topicFilter]);

  const handleAddApplication = (e: React.FormEvent) => {
    e.preventDefault();
    if (!company.trim() || !role.trim()) {
      showToast('Enter company and role name', 'info');
      return;
    }
    const next: JobApplication = {
      id: `app_${Date.now()}`,
      company: company.trim(),
      role: role.trim(),
      location: 'Remote / India',
      stipendOrCtc: stipendOrCtc.trim() || 'TBD',
      stage,
      deadline: deadline || '',
      notes: '',
      updatedAt: getTodayDateString(timeZone),
    };
    updateStoreAndSync((prev) => ({ ...prev, applications: [next, ...prev.applications] }));
    setCompany('');
    setRole('');
    setStipendOrCtc('');
    setDeadline('');
    showToast(`Added ${next.company} (${next.role})`, 'success');
  };

  const moveStage = (id: string, nextStage: ApplicationStage) => {
    updateStoreAndSync((prev) => ({
      ...prev,
      applications: prev.applications.map((a) =>
        a.id === id ? { ...a, stage: nextStage, updatedAt: getTodayDateString(timeZone) } : a
      ),
    }));
  };

  const updateAppNotes = (id: string, notes: string) => {
    updateStoreAndSync((prev) => ({
      ...prev,
      applications: prev.applications.map((a) => (a.id === id ? { ...a, notes } : a)),
    }));
  };

  const deleteApplication = (id: string) => {
    updateStoreAndSync((prev) => ({
      ...prev,
      applications: prev.applications.filter((a) => a.id !== id),
    }));
  };

  const handleAddDsa = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dsaTitle.trim()) return;
    updateStoreAndSync((prev) => ({
      ...prev,
      dsaProblems: [
        {
          id: `dsa_${Date.now()}`,
          topic: dsaTopic.trim() || 'General',
          title: dsaTitle.trim(),
          difficulty: dsaDiff,
          pattern: dsaPattern.trim() || 'Core Pattern',
          solved: false,
          revisionNeeded: false,
          notes: '',
        },
        ...prev.dsaProblems,
      ],
    }));
    setDsaTitle('');
    setDsaPattern('');
    showToast('Added DSA problem to sheet', 'success');
  };

  const toggleDsaSolved = (id: string) => {
    const today = getTodayDateString(timeZone);
    updateStoreAndSync((prev) => ({
      ...prev,
      dsaProblems: prev.dsaProblems.map((p) =>
        p.id === id
          ? { ...p, solved: !p.solved, solvedDate: !p.solved ? today : null }
          : p
      ),
    }));
  };

  const toggleDsaRevision = (id: string) => {
    updateStoreAndSync((prev) => ({
      ...prev,
      dsaProblems: prev.dsaProblems.map((p) =>
        p.id === id ? { ...p, revisionNeeded: !p.revisionNeeded } : p
      ),
    }));
  };

  const deleteDsa = (id: string) => {
    updateStoreAndSync((prev) => ({
      ...prev,
      dsaProblems: prev.dsaProblems.filter((p) => p.id !== id),
    }));
  };

  return (
    <div className="space-y-6">
      {/* Header + KPI Strip */}
      <ThemeCard className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="ff-heading text-lg font-bold text-[var(--ff-text-primary)] flex items-center gap-2 flex-wrap">
              <Briefcase className="w-5 h-5 text-indigo-400" />
              Placement, Internship &amp; DSA Career OS
              <ThemeBadge
                tone={
                  cloudSyncState === 'synced'
                    ? 'success'
                    : cloudSyncState === 'offline_queued'
                    ? 'warning'
                    : 'neutral'
                }
              >
                {cloudSyncState === 'synced'
                  ? 'Cloud Synced'
                  : cloudSyncState === 'syncing'
                  ? 'Syncing...'
                  : cloudSyncState === 'offline_queued'
                  ? 'Offline Queued'
                  : 'Local Only'}
              </ThemeBadge>
            </h2>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Track applications from Wishlist to Offer, keep company prep notes, and crush your daily DSA sheet
            </p>
          </div>
          <ThemeSegmentedControl<'kanban' | 'dsa'>
            ariaLabel="Career OS mode"
            value={activeSubTab}
            onChange={setActiveSubTab}
            options={[
              { id: 'kanban', label: `Applications (${stats.totalApps})` },
              { id: 'dsa', label: `DSA Sheet (${stats.solvedCount}/${stats.totalDsa})` },
            ]}
          />
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">Active Pipeline</div>
            <div className="text-xl font-black font-mono text-[var(--ff-text-primary)] mt-0.5">{stats.activePipeline}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">Interviews / Offers</div>
            <div className="text-xl font-black font-mono text-indigo-400 mt-0.5">
              {stats.interviews} <span className="text-xs text-[var(--ff-text-muted)]">/</span>{' '}
              <span className="text-emerald-400">{stats.offers}</span>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">DSA Progress</div>
            <div className="text-xl font-black font-mono text-emerald-400 mt-0.5">{stats.dsaPct}%</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">Solved Today / Revise</div>
            <div className="text-xl font-black font-mono text-[var(--ff-text-primary)] mt-0.5">
              {stats.solvedToday} <span className="text-xs text-amber-400">({stats.revisionCount} rev)</span>
            </div>
          </div>
        </div>
      </ThemeCard>

      {activeSubTab === 'kanban' ? (
        <div className="space-y-4">
          {/* Quick Add Application */}
          <ThemeCard>
            <form onSubmit={handleAddApplication} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
              <ThemeInput
                placeholder="Company (e.g., Razorpay)"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                className="text-xs"
              />
              <ThemeInput
                placeholder="Role (e.g., SDE Intern)"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="text-xs"
              />
              <ThemeInput
                placeholder="Stipend / CTC (e.g., 50k/mo)"
                value={stipendOrCtc}
                onChange={(e) => setStipendOrCtc(e.target.value)}
                className="text-xs"
              />
              <ThemeSelect
                value={stage}
                onChange={(e) => setStage(e.target.value as ApplicationStage)}
                className="text-xs"
              >
                {APPLICATION_STAGES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </ThemeSelect>
              <ThemeInput
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="text-xs"
              />
              <ThemeButton type="submit" variant="primary" size="sm" className="w-full justify-center">
                <Plus className="w-3.5 h-3.5" /> Add Role
              </ThemeButton>
            </form>
          </ThemeCard>

          {/* Kanban Board */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {APPLICATION_STAGES.map((col) => {
              const items = store.applications.filter((a) => a.stage === col.id);
              const nextColIndex = APPLICATION_STAGES.findIndex((s) => s.id === col.id) + 1;
              const nextStage = nextColIndex < APPLICATION_STAGES.length - 1 ? APPLICATION_STAGES[nextColIndex] : null;
              return (
                <ThemeCard key={col.id} className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${col.tone}`}>
                      {col.label}
                    </span>
                    <ThemeBadge tone="neutral">{items.length}</ThemeBadge>
                  </div>

                  {items.length === 0 ? (
                    <p className="text-xs text-[var(--ff-text-muted)] py-3 text-center">No roles in {col.label}</p>
                  ) : (
                    <div className="space-y-2.5">
                      {items.map((app) => (
                        <div
                          key={app.id}
                          className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-[var(--ff-text-primary)] truncate">
                                {app.company}
                              </div>
                              <div className="text-xs text-[var(--ff-text-secondary)] truncate">{app.role}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => deleteApplication(app.id)}
                              className="text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)] p-1"
                              aria-label={`Delete ${app.company}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <ThemeBadge tone="accent">{app.stipendOrCtc}</ThemeBadge>
                            {app.deadline && <ThemeBadge tone="warning">Due {app.deadline}</ThemeBadge>}
                          </div>

                          {editingNoteAppId === app.id ? (
                            <textarea
                              value={app.notes}
                              onChange={(e) => updateAppNotes(app.id, e.target.value)}
                              placeholder="Company prep notes, referral contact, OA topics..."
                              rows={3}
                              className="w-full p-2 rounded-lg bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)] text-xs text-[var(--ff-text-primary)] focus:outline-none focus:border-[var(--ff-accent)]"
                            />
                          ) : (
                            app.notes && (
                              <p className="text-[11px] text-[var(--ff-text-muted)] line-clamp-2">{app.notes}</p>
                            )
                          )}

                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--ff-border-color)]/60">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingNoteAppId((prev) => (prev === app.id ? null : app.id))
                              }
                              className="text-[11px] font-semibold text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FileText className="w-3 h-3" />
                              {editingNoteAppId === app.id ? 'Done Notes' : 'Prep Notes'}
                            </button>

                            <div className="flex items-center gap-1">
                              {nextStage && (
                                <ThemeButton
                                  variant="secondary"
                                  size="xs"
                                  onClick={() => moveStage(app.id, nextStage.id)}
                                >
                                  {nextStage.label} <ChevronRight className="w-3 h-3" />
                                </ThemeButton>
                              )}
                              {col.id === 'offer' && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                                  <Trophy className="w-3.5 h-3.5" /> Landed!
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </ThemeCard>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Live Codeforces & LeetCode Profile Sync */}
          <ThemeCard className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                  <Code2 className="w-4 h-4 text-sky-400" />
                  Live Codeforces &amp; LeetCode Sync
                </h3>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  Auto-sync rating, solved count, and problem streak from public APIs
                </p>
              </div>
              <ThemeButton
                type="button"
                variant="secondary"
                size="sm"
                loading={syncingCoding}
                loadingText="Syncing..."
                onClick={() => void handleSyncCodingProfiles()}
              >
                <RefreshCw className="w-3.5 h-3.5 mr-1" /> Sync Live
              </ThemeButton>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <ThemeInput
                placeholder="Codeforces handle (e.g., tourist)"
                value={codingProfiles.cfHandle}
                onChange={(e) => updateCodingAndSync((prev) => ({ ...prev, cfHandle: e.target.value }))}
                className="text-xs"
              />
              <ThemeInput
                placeholder="LeetCode username"
                value={codingProfiles.lcUsername}
                onChange={(e) => updateCodingAndSync((prev) => ({ ...prev, lcUsername: e.target.value }))}
                className="text-xs"
              />
            </div>

            {(codingProfiles.cfStats || codingProfiles.lcStats) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {codingProfiles.cfStats && (
                  <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[var(--ff-text-primary)]">CF: {codingProfiles.cfStats.handle}</span>
                      <ThemeBadge tone="accent">{codingProfiles.cfStats.rank}</ThemeBadge>
                    </div>
                    <p className="text-[11px] text-[var(--ff-text-secondary)]">
                      Rating <strong className="font-mono">{codingProfiles.cfStats.rating ?? '—'}</strong> (Max {codingProfiles.cfStats.maxRating ?? '—'}) · {codingProfiles.cfStats.uniqueSolvedRecent} recent AC · {codingProfiles.cfStats.streakDays}d streak
                    </p>
                  </div>
                )}
                {codingProfiles.lcStats && (
                  <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[var(--ff-text-primary)]">LC: {codingProfiles.lcStats.username}</span>
                      <ThemeBadge tone="success">{codingProfiles.lcStats.totalSolved} Solved</ThemeBadge>
                    </div>
                    <p className="text-[11px] text-[var(--ff-text-secondary)]">
                      Easy {codingProfiles.lcStats.easySolved} · Med {codingProfiles.lcStats.mediumSolved} · Hard {codingProfiles.lcStats.hardSolved}
                      {codingProfiles.lcStats.ranking ? ` · Rank #${codingProfiles.lcStats.ranking.toLocaleString()}` : ''}
                    </p>
                  </div>
                )}
              </div>
            )}
          </ThemeCard>

          {/* Add DSA Problem + Topic Filter */}
          <ThemeCard className="space-y-3">
            <form onSubmit={handleAddDsa} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <ThemeInput
                placeholder="Topic (e.g., Graphs)"
                value={dsaTopic}
                onChange={(e) => setDsaTopic(e.target.value)}
                className="text-xs"
              />
              <ThemeInput
                placeholder="Problem Title"
                value={dsaTitle}
                onChange={(e) => setDsaTitle(e.target.value)}
                className="text-xs lg:col-span-2"
              />
              <ThemeSelect
                value={dsaDiff}
                onChange={(e) => setDsaDiff(e.target.value as DsaDifficulty)}
                className="text-xs"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </ThemeSelect>
              <ThemeButton type="submit" variant="primary" size="sm" className="justify-center">
                <Plus className="w-3.5 h-3.5" /> Add Problem
              </ThemeButton>
            </form>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {topics.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTopicFilter(t)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                    topicFilter === t
                      ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                      : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </ThemeCard>

          {/* DSA Sheet List */}
          <ThemeCard className="space-y-2">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--ff-border-color)]">
              <span className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                <Code2 className="w-4 h-4 text-emerald-400" /> Curated Daily DSA Sheet
              </span>
              <span className="text-xs font-mono text-[var(--ff-text-muted)]">
                {stats.solvedCount} / {stats.totalDsa} solved ({stats.dsaPct}%)
              </span>
            </div>

            <div className="space-y-1.5">
              {filteredDsa.map((p) => (
                <div
                  key={p.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl border transition ${
                    p.solved
                      ? 'bg-emerald-500/5 border-emerald-500/25'
                      : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)]'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleDsaSolved(p.id)}
                      className="mt-0.5 sm:mt-0 text-emerald-400 cursor-pointer shrink-0"
                      aria-label={`Toggle ${p.title} solved`}
                    >
                      {p.solved ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Circle className="w-4 h-4 text-[var(--ff-text-muted)]" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div className={`text-xs font-bold truncate ${p.solved ? 'line-through text-[var(--ff-text-muted)]' : 'text-[var(--ff-text-primary)]'}`}>
                        {p.title}
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)] flex flex-wrap items-center gap-1.5">
                        <span>{p.topic}</span>
                        <span>· {p.pattern}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <ThemeBadge
                      tone={p.difficulty === 'Easy' ? 'success' : p.difficulty === 'Medium' ? 'warning' : 'danger'}
                    >
                      {p.difficulty}
                    </ThemeBadge>
                    <button
                      type="button"
                      onClick={() => toggleDsaRevision(p.id)}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border cursor-pointer inline-flex items-center gap-1 ${
                        p.revisionNeeded
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                          : 'bg-[var(--ff-surface-elevated)] border-[var(--ff-border-color)] text-[var(--ff-text-muted)]'
                      }`}
                      title="Flag for revision"
                    >
                      <RotateCcw className="w-2.5 h-2.5" /> Revise
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteDsa(p.id)}
                      className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                      aria-label={`Remove ${p.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </ThemeCard>
        </div>
      )}
    </div>
  );
};

