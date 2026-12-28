import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Brain,
  CheckCircle2,
  Download,
  History,
  Layers,
  PauseCircle,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  buildMissionMemoryAdvisory,
  confirmSemanticPreference,
  consolidateUnifiedMemory,
  deleteMemoryEntry,
  exportPermittedMemories,
  loadUnifiedMemoryStore,
  saveUnifiedMemoryStore,
  toggleMemoryLayerPause,
} from '../engine/memoryCoordinator.ts';
import {
  correctMemoryWithPropagation,
  deleteMemoryWithPropagation,
  detectMemoryContradictions,
  retrieveGovernedMemory,
} from '../engine/memoryGovernanceEngine.ts';
import {
  buildSafeMemoryRecommendations,
  respondToBehaviourPattern,
} from '../engine/contextualIntelligenceEngine.ts';
import { getMetacognitiveDashboardSummary } from '../engine/metacognitiveMemoryEngine.ts';
import { detectAndRecoverMetaMemory } from '../engine/metaMemoryEngine.ts';
import {
  createMemoryBudgetGovernor,
  getMemoryResourceDashboard,
} from '../engine/memoryBudgetGovernor.ts';
import { buildSparkSafeCloudCheckpoint } from '../engine/sparkSafeMemoryStorageEngine.ts';
import { exportUnifiedMemoryBackup } from '../engine/memoryBackupPortabilityEngine.ts';
import type {
  MemoryLayerKind,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';

interface MemoryCenterPanelProps {
  uid: string;
}

type CenterSection =
  | 'working'
  | 'learning'
  | 'semantic'
  | 'episodic'
  | 'long_term'
  | 'intelligence'
  | 'workflows_refs'
  | 'metacognition'
  | 'budget'
  | 'conflicts'
  | 'stale';

const LAYER_LABELS: Record<MemoryLayerKind, string> = {
  working: 'Working Context',
  learning: 'Learning Memory',
  semantic: 'Personal Preferences',
  episodic: 'Important Events',
  long_term: 'Long-Term Progress',
};

export const MemoryCenterPanel: React.FC<MemoryCenterPanelProps> = ({ uid }) => {
  const [store, setStore] = useState<UnifiedMemoryStore>(() =>
    loadUnifiedMemoryStore(uid)
  );
  const [section, setSection] = useState<CenterSection>('working');
  const [search, setSearch] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [governor] = useState(() => createMemoryBudgetGovernor());

  useEffect(() => {
    setStore(loadUnifiedMemoryStore(uid));
    setStatusMessage(null);
  }, [uid]);

  const commit = (next: UnifiedMemoryStore) => {
    if (next.userId && uid && next.userId !== uid) return;
    const saved = saveUnifiedMemoryStore(uid, next);
    setStore(saved);
  };

  const nowMs = Date.now();
  const advisory = useMemo(
    () => buildMissionMemoryAdvisory(store, uid),
    [store, uid]
  );
  const contradictions = useMemo(
    () => detectMemoryContradictions(store, uid),
    [store, uid]
  );
  const retrievalPreview = useMemo(
    () => retrieveGovernedMemory(store, uid, { domain: 'study' }),
    [store, uid]
  );

  const q = search.trim().toLowerCase();

  const workingItems = useMemo(
    () =>
      Object.values(store.working).filter(
        (w) =>
          Date.parse(w.expiresAtIso) > nowMs &&
          (!q ||
            (w.temporaryContext || '').toLowerCase().includes(q) ||
            (w.activeMissionId || '').toLowerCase().includes(q))
      ),
    [store.working, nowMs, q]
  );

  const expiredWorking = useMemo(
    () =>
      Object.values(store.working).filter((w) => Date.parse(w.expiresAtIso) <= nowMs),
    [store.working, nowMs]
  );

  const learningItems = useMemo(
    () =>
      Object.values(store.learning).filter(
        (l) =>
          !q ||
          l.conceptName.toLowerCase().includes(q) ||
          l.subjectCode.toLowerCase().includes(q)
      ),
    [store.learning, q]
  );

  const semanticItems = useMemo(
    () =>
      Object.values(store.semantic).filter(
        (s) =>
          s.status !== 'conflicting' &&
          s.status !== 'stale' &&
          (!q ||
            s.label.toLowerCase().includes(q) ||
            s.value.toLowerCase().includes(q))
      ),
    [store.semantic, q]
  );

  const conflictItems = useMemo(
    () =>
      Object.values(store.semantic).filter((s) => s.status === 'conflicting'),
    [store.semantic]
  );

  const staleItems = useMemo(
    () => Object.values(store.semantic).filter((s) => s.status === 'stale'),
    [store.semantic]
  );

  const episodicItems = useMemo(
    () =>
      [...store.episodic]
        .reverse()
        .filter(
          (e) =>
            !q ||
            e.eventType.toLowerCase().includes(q) ||
            e.sourceOs.toLowerCase().includes(q) ||
            e.sourceRecordId.toLowerCase().includes(q)
        )
        .slice(0, 40),
    [store.episodic, q]
  );

  const longTermItems = useMemo(
    () =>
      Object.values(store.longTerm).filter(
        (lt) =>
          !q ||
          lt.title.toLowerCase().includes(q) ||
          lt.summaryText.toLowerCase().includes(q)
      ),
    [store.longTerm, q]
  );

  const successItems = useMemo(
    () => Object.values(store.successMemories ?? {}),
    [store.successMemories]
  );
  const boundaryItems = useMemo(
    () => Object.values(store.personalBoundaries ?? {}),
    [store.personalBoundaries]
  );
  const decisionItems = useMemo(
    () => Object.values(store.decisionMemories ?? {}),
    [store.decisionMemories]
  );
  const patternItems = useMemo(
    () => Object.values(store.behaviourPatterns ?? {}),
    [store.behaviourPatterns]
  );
  const safeRecommendations = useMemo(
    () =>
      buildSafeMemoryRecommendations(store, {
        scope: 'global',
        hour: new Date().getHours(),
      }),
    [store]
  );
  const proceduralItems = useMemo(
    () => Object.values(store.proceduralMemories ?? {}).filter((p) => p.status !== 'deleted'),
    [store.proceduralMemories]
  );
  const prospectiveItems = useMemo(
    () => Object.values(store.prospectiveMemories ?? {}),
    [store.prospectiveMemories]
  );
  const relationshipItems = useMemo(
    () => Object.values(store.relationshipMemories ?? {}).filter((r) => r.status !== 'deleted'),
    [store.relationshipMemories]
  );
  const referenceItems = useMemo(
    () => Object.values(store.referenceMemories ?? {}).filter((r) => r.status !== 'deleted'),
    [store.referenceMemories]
  );
  const metacogSummary = useMemo(
    () => getMetacognitiveDashboardSummary(store),
    [store]
  );

  const handleExport = () => {
    const exported = exportUnifiedMemoryBackup(store, uid);
    if (!exported) return;
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob([JSON.stringify(exported, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `focusflow-memory-backup-v${exported.manifest.schemaVersion}-${uid}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
    setStatusMessage(
      `Exported portable backup archive v${exported.manifest.schemaVersion} (checksum ${exported.manifest.checksum}, secrets excluded).`
    );
  };

  return (
    <div className="space-y-4 rounded-2xl border border-indigo-400/25 bg-slate-950/80 p-4 text-xs text-slate-200">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Brain className="h-5 w-5 text-indigo-300" />
          <div>
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.18em] text-indigo-100">
              Unified Memory Intelligence Center
            </h2>
            <p className="text-[11px] text-slate-400">
              5-layer memory coordinator with strict ownership, provenance, spaced-repetition evidence, and privacy controls.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              commit(consolidateUnifiedMemory(store, uid));
              setStatusMessage('Consolidated memory layers deterministically.');
            }}
            className="cursor-pointer rounded-lg border border-indigo-400/40 bg-indigo-500/15 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-indigo-100 hover:bg-indigo-500/25"
          >
            Consolidate
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-cyan-100 hover:bg-cyan-500/25"
          >
            <Download className="h-3.5 w-3.5" /> Export
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-100">
          {statusMessage}
        </div>
      )}

      {/* Privacy & Category Pause Controls */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/8 bg-slate-900/70 p-2.5">
        <ShieldCheck className="h-4 w-4 text-emerald-300 shrink-0" />
        <span className="font-mono text-[10px] uppercase text-slate-400">
          Layer Controls:
        </span>
        {(Object.keys(LAYER_LABELS) as MemoryLayerKind[]).map((layer) => {
          const paused = store.privacy.pausedLayers.includes(layer);
          return (
            <button
              key={layer}
              type="button"
              onClick={() => commit(toggleMemoryLayerPause(store, uid, layer))}
              className={`cursor-pointer inline-flex items-center gap-1 rounded-lg px-2 py-1 font-mono text-[10px] font-bold ${
                paused
                  ? 'border border-amber-400/40 bg-amber-500/15 text-amber-200'
                  : 'border border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
              }`}
            >
              <PauseCircle className="h-3 w-3" />
              {LAYER_LABELS[layer]}: {paused ? 'Paused' : 'Active'}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            const next = { ...store };
            const rep = detectAndRecoverMetaMemory(next);
            commit(next);
            setStatusMessage(
              `Meta-Memory index verified (${rep.rebuiltIndexCount} indexed, ${rep.recoveredSummaryIds.length} summaries recovered).`
            );
          }}
          className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-indigo-400/35 bg-indigo-500/15 px-2 py-1 font-mono text-[10px] font-bold text-indigo-100 hover:bg-indigo-500/25"
        >
          Verify &amp; Rebuild Index ({Object.keys(store.metaMemory?.indexByMemoryId ?? {}).length})
        </button>
      </div>

      {/* Mission Engine Advisory & Retrieval Traceability */}
      {advisory.personalizedExplanationHint && (
        <div className="rounded-xl border border-cyan-400/25 bg-cyan-500/8 px-3 py-2 text-xs text-cyan-100 space-y-1">
          <div>
            <strong>Why Memory Is Used:</strong> {advisory.personalizedExplanationHint}
            {advisory.weakConceptNames.length > 0 &&
              ` Weak concepts: ${advisory.weakConceptNames.join(', ')}.`}
          </div>
          {retrievalPreview.traces.length > 0 && (
            <div className="text-[10px] text-cyan-200/85">
              Trace: {retrievalPreview.traces.slice(0, 2).map((t) => `${t.whyRetrieved} (${t.freshness})`).join(' · ')}
            </div>
          )}
        </div>
      )}

      {contradictions.length > 0 && (
        <div className="rounded-xl border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          <strong>Contradiction Warning ({contradictions.length}):</strong> {contradictions[0].explanation}
        </div>
      )}

      {/* Search & Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'working', label: `Working (${workingItems.length})` },
              { id: 'learning', label: `Learning (${learningItems.length})` },
              { id: 'semantic', label: `Preferences (${semanticItems.length})` },
              { id: 'episodic', label: `Events (${episodicItems.length})` },
              { id: 'long_term', label: `Long-Term (${longTermItems.length})` },
              {
                id: 'intelligence',
                label: `Patterns & Boundaries (${successItems.length + boundaryItems.length + patternItems.length})`,
              },
              {
                id: 'workflows_refs',
                label: `Workflows & Refs (${proceduralItems.length + prospectiveItems.length + relationshipItems.length + referenceItems.length})`,
              },
              {
                id: 'metacognition',
                label: `Awareness & Gaps (${metacogSummary.openKnowledgeGaps.length + metacogSummary.uncertainConcepts.length})`,
              },
              {
                id: 'budget',
                label: `Spark Budget (${governor.pressureState})`,
              },
              { id: 'conflicts', label: `Conflicts (${conflictItems.length})` },
              {
                id: 'stale',
                label: `Expired/Stale (${staleItems.length + expiredWorking.length})`,
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[10px] font-bold uppercase ${
                section === t.id
                  ? 'bg-indigo-500 text-white'
                  : 'border border-white/10 bg-slate-900 text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search memories..."
            className="rounded-lg border border-white/12 bg-slate-900 pl-8 pr-3 py-1 text-xs text-white"
          />
        </div>
      </div>

      {/* Section Views */}
      {section === 'working' && (
        <div className="space-y-2">
          {workingItems.map((w) => (
            <div
              key={w.id}
              className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2"
            >
              <div>
                <div className="font-semibold text-white">
                  {w.temporaryContext || w.activeMissionId || w.id}
                </div>
                <div className="text-[10px] text-slate-400">
                  Expires: {w.expiresAtIso} · Device: {w.deviceId || 'local'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => commit(deleteMemoryEntry(store, uid, 'working', w.id))}
                className="cursor-pointer text-slate-400 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {workingItems.length === 0 && (
            <p className="text-slate-400">No active working context entries.</p>
          )}
        </div>
      )}

      {section === 'learning' && (
        <div className="space-y-2">
          {learningItems.map((l) => (
            <div
              key={l.id}
              className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2"
            >
              <div>
                <div className="flex items-center gap-2 font-semibold text-white">
                  <BookOpen className="h-3.5 w-3.5 text-cyan-300" />
                  <span>
                    {l.conceptName} ({l.subjectCode})
                  </span>
                  {l.isWeakConcept && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] text-amber-200">
                      Weak Concept
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-400">
                  Understanding: {l.understandingScore}% · Recalls: {l.correctRecalls}/{l.recallAttempts} · Next review: {l.nextReviewAtIso.slice(0, 10)} · Topic: {l.topicId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => commit(deleteMemoryEntry(store, uid, 'learning', l.id))}
                className="cursor-pointer text-slate-400 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {learningItems.length === 0 && (
            <p className="text-slate-400">No concept-level learning records yet.</p>
          )}
        </div>
      )}

      {section === 'semantic' && (
        <div className="space-y-2">
          {semanticItems.map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2"
            >
              <div>
                <div className="font-semibold text-white">
                  {s.label}: <span className="text-cyan-200">{s.value}</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Class: {(s.classification ?? (s.status === 'confirmed' ? 'user_confirmed_preference' : 'observed_behaviour_pattern')).replace(/_/g, ' ')} · Origin: {s.origin || 'system'} · Confidence: {Math.round(s.confidence * 100)}% · Verified: {(s.lastConfirmedAtIso || s.updatedAt).slice(0, 10)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {s.status !== 'confirmed' && (
                  <button
                    type="button"
                    onClick={() =>
                      commit(confirmSemanticPreference(store, uid, s.id))
                    }
                    className="cursor-pointer inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-1 font-mono text-[10px] text-emerald-200"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Confirm
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const nextVal = window.prompt(`Correct value for ${s.label}:`, s.value);
                    if (nextVal !== null && nextVal.trim()) {
                      const res = correctMemoryWithPropagation(store, uid, {
                        memoryId: s.id,
                        correctedValue: nextVal.trim(),
                        reason: 'User correction in Memory Center',
                      });
                      if (res.ok) commit(res.store);
                    }
                  }}
                  className="cursor-pointer rounded bg-indigo-500/20 px-2 py-1 font-mono text-[10px] text-indigo-200"
                >
                  Correct
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commit(deleteMemoryWithPropagation(store, uid, 'semantic', s.id).store)
                  }
                  className="cursor-pointer text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
          {semanticItems.length === 0 && (
            <p className="text-slate-400">No personal preferences stored.</p>
          )}
        </div>
      )}

      {section === 'episodic' && (
        <div className="space-y-2">
          {episodicItems.map((e) => (
            <div
              key={e.eventId}
              className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2"
            >
              <div>
                <div className="flex items-center gap-2 font-semibold text-white">
                  <History className="h-3.5 w-3.5 text-indigo-300" />
                  <span>
                    {e.eventType.replace(/_/g, ' ')} · {e.sourceOs.toUpperCase()}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Source: {e.sourceRecordId} · {e.occurredAtIso}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  commit(deleteMemoryEntry(store, uid, 'episodic', e.eventId))
                }
                className="cursor-pointer text-slate-400 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {episodicItems.length === 0 && (
            <p className="text-slate-400">No episodic events recorded.</p>
          )}
        </div>
      )}

      {section === 'long_term' && (
        <div className="space-y-2">
          {longTermItems.map((lt) => (
            <div
              key={lt.id}
              className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2"
            >
              <div>
                <div className="flex items-center gap-2 font-semibold text-white">
                  <Layers className="h-3.5 w-3.5 text-emerald-300" />
                  <span>{lt.title}</span>
                </div>
                <div className="text-[11px] text-slate-300">{lt.summaryText}</div>
                <div className="text-[10px] text-slate-400">
                  Source events: {lt.sourceEventIds.length} · Refreshed: {lt.refreshedAtIso}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  commit(deleteMemoryEntry(store, uid, 'long_term', lt.id))
                }
                className="cursor-pointer text-slate-400 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {longTermItems.length === 0 && (
            <p className="text-slate-400">No long-term summaries generated yet.</p>
          )}
        </div>
      )}

      {section === 'intelligence' && (
        <div className="space-y-3">
          {safeRecommendations.length > 0 && (
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 space-y-1.5">
              <div className="font-mono text-[10px] font-bold uppercase text-emerald-200">
                Safe Recommendations (Suggestion-Only · Evidence-Backed)
              </div>
              {safeRecommendations.map((rec) => (
                <div key={rec.recommendationId} className="text-xs text-emerald-50">
                  <span className="font-semibold">{rec.title}</span>{' '}
                  <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] uppercase">
                    {rec.epistemicStatus}
                  </span>
                  <div className="text-[11px] text-emerald-200/85">{rec.evidenceSummary}</div>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-2 md:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
              <div className="font-mono text-[10px] font-bold uppercase text-indigo-200">
                Success Memory ({successItems.length})
              </div>
              {successItems.map((s) => (
                <div key={s.successId} className="text-xs text-slate-200">
                  <span className="font-semibold text-white">{s.title}</span> ·{' '}
                  <span className="font-mono text-[10px] text-emerald-300">
                    {s.maturity} ({s.verifiedCount}x)
                  </span>
                </div>
              ))}
              {successItems.length === 0 && (
                <p className="text-[11px] text-slate-400">No verified success patterns recorded yet.</p>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
              <div className="font-mono text-[10px] font-bold uppercase text-amber-200">
                Personal Boundaries ({boundaryItems.length})
              </div>
              {boundaryItems.map((b) => (
                <div key={b.boundaryId} className="text-xs text-slate-200">
                  <span className="font-semibold text-white">{b.label}</span> · {b.rule}
                </div>
              ))}
              {boundaryItems.length === 0 && (
                <p className="text-[11px] text-slate-400">No personal boundaries configured.</p>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
              <div className="font-mono text-[10px] font-bold uppercase text-cyan-200">
                Decision Context ({decisionItems.length})
              </div>
              {decisionItems.map((d) => (
                <div key={d.decisionId} className="text-xs text-slate-200">
                  <span className="font-semibold text-white">{d.decision}</span> ({d.status})
                  {d.userRationale && (
                    <div className="text-[11px] text-slate-400">Reason: {d.userRationale}</div>
                  )}
                </div>
              ))}
              {decisionItems.length === 0 && (
                <p className="text-[11px] text-slate-400">No decision context records.</p>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
              <div className="font-mono text-[10px] font-bold uppercase text-violet-200">
                Behaviour Patterns ({patternItems.length})
              </div>
              {patternItems.map((p) => (
                <div key={p.patternId} className="flex items-center justify-between gap-2 text-xs text-slate-200">
                  <div>
                    <div className="font-semibold text-white">{p.description}</div>
                    <div className="text-[10px] text-slate-400">
                      {p.status} · correlation-only · {p.sampleSize} events
                    </div>
                  </div>
                  {p.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...store };
                        respondToBehaviourPattern(next, p.patternId, 'reject', 'User rejected pattern');
                        commit(next);
                      }}
                      className="cursor-pointer rounded border border-white/15 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20"
                    >
                      Reject
                    </button>
                  )}
                </div>
              ))}
              {patternItems.length === 0 && (
                <p className="text-[11px] text-slate-400">No behaviour patterns detected.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {section === 'workflows_refs' && (
        <div className="grid gap-2 md:grid-cols-2">
          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase text-indigo-200">
              Procedural Workflows ({proceduralItems.length})
            </div>
            {proceduralItems.map((p) => (
              <div key={p.procedureId} className="text-xs text-slate-200">
                <span className="font-semibold text-white">{p.title}</span> · v{p.currentVersion} ({p.origin} · {p.effectivenessStatus})
              </div>
            ))}
            {proceduralItems.length === 0 && (
              <p className="text-[11px] text-slate-400">No procedural workflows saved.</p>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase text-amber-200">
              Prospective Intentions ({prospectiveItems.length})
            </div>
            {prospectiveItems.map((pr) => (
              <div key={pr.prospectiveId} className="text-xs text-slate-200">
                <span className="font-semibold text-white">{pr.intention}</span> · {pr.state} ({pr.triggerKind})
              </div>
            ))}
            {prospectiveItems.length === 0 && (
              <p className="text-[11px] text-slate-400">No pending intentions or reminders.</p>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase text-cyan-200">
              Typed Relationships ({relationshipItems.length})
            </div>
            {relationshipItems.map((rel) => (
              <div key={rel.relationshipId} className="text-xs text-slate-200">
                <span className="font-mono text-[10px] text-cyan-300">{rel.relationshipType}</span> · {rel.sourceMemoryId} → {rel.targetMemoryId}
              </div>
            ))}
            {relationshipItems.length === 0 && (
              <p className="text-[11px] text-slate-400">No typed relationships recorded.</p>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase text-emerald-200">
              Reference Memory ({referenceItems.length})
            </div>
            {referenceItems.map((ref) => (
              <div key={ref.resourceId} className="text-xs text-slate-200">
                <span className="font-semibold text-white">{ref.title}</span> · {ref.resourceType} ({ref.isAvailable ? 'available' : 'unavailable'})
              </div>
            ))}
            {referenceItems.length === 0 && (
              <p className="text-[11px] text-slate-400">No reference resources saved.</p>
            )}
          </div>
        </div>
      )}

      {section === 'metacognition' && (
        <div className="grid gap-2 md:grid-cols-2">
          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase text-indigo-200">
              Confidence Calibration (User Estimate vs Measured Result)
            </div>
            <div className="text-xs text-slate-200">
              Status: <span className="font-semibold text-white">{metacogSummary.calibration.calibrationStatus}</span> · Trend: {metacogSummary.calibration.confidenceTrend}
            </div>
            <div className="text-[11px] text-slate-400">
              User Avg Estimate: {metacogSummary.calibration.averageUserConfidence !== null ? `${Math.round(metacogSummary.calibration.averageUserConfidence * 100)}%` : 'Insufficient data'} · Measured Accuracy: {metacogSummary.calibration.measuredAccuracy !== null ? `${Math.round(metacogSummary.calibration.measuredAccuracy * 100)}%` : 'Insufficient data'}
            </div>
            <div className="text-[11px] text-cyan-200">
              Delayed Recall Retention: {metacogSummary.delayedRecallPassRate !== null ? `${Math.round(metacogSummary.delayedRecallPassRate * 100)}%` : 'Not yet tested'}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase text-emerald-200">
              Verified Knowledge Coverage
            </div>
            <div className="text-[11px] text-slate-300">
              Sustained Mastery: {metacogSummary.stateCounts.mastery_sustained} · Provisional: {metacogSummary.stateCounts.mastery_provisional} · Recall Verified: {metacogSummary.stateCounts.recall_verified} · Uncertain: {metacogSummary.stateCounts.uncertain}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase text-amber-200">
              Knowledge Gaps ({metacogSummary.openKnowledgeGaps.length}) & Uncertain Concepts ({metacogSummary.uncertainConcepts.length})
            </div>
            {metacogSummary.openKnowledgeGaps.map((g) => (
              <div key={g.gapId} className="text-xs text-slate-200">
                <span className="font-semibold text-white">{g.sourceTopicId}</span> ({g.kind}): {g.description}
              </div>
            ))}
            {metacogSummary.openKnowledgeGaps.length === 0 && (
              <p className="text-[11px] text-slate-400">No open knowledge gaps recorded.</p>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase text-rose-200">
              False Mastery Signals ({metacogSummary.falseMasterySignals.length})
            </div>
            {metacogSummary.falseMasterySignals.map((sig) => (
              <div key={sig.signalId} className="text-xs text-rose-100">
                <span className="font-semibold">{sig.patternKind}:</span> {sig.explanation}
              </div>
            ))}
            {metacogSummary.falseMasterySignals.length === 0 && (
              <p className="text-[11px] text-slate-400">No false mastery patterns detected.</p>
            )}
          </div>
        </div>
      )}

      {section === 'budget' && (() => {
        const dash = getMemoryResourceDashboard(governor);
        const checkpoint = buildSparkSafeCloudCheckpoint(store);
        return (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
              <strong>Local Estimate Only:</strong> Metrics below are locally calculated Memory estimates, not actual Firebase Console billing measurements.
            </div>
            <div className="grid gap-2 md:grid-cols-3">
              <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3">
                <div className="font-mono text-[10px] uppercase text-slate-400">Pressure State</div>
                <div className="mt-1 font-bold uppercase text-white">
                  {dash.pressureState} {dash.circuitOpen ? '(Circuit Open)' : ''}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3">
                <div className="font-mono text-[10px] uppercase text-slate-400">Checkpoint Size</div>
                <div className="mt-1 font-bold text-emerald-300">
                  {(checkpoint.byteSize / 1024).toFixed(1)} KB / 750 KB cap
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3">
                <div className="font-mono text-[10px] uppercase text-slate-400">Sync &amp; Prevention</div>
                <div className="mt-1 text-xs text-slate-200">
                  Pending: {dash.pendingSyncCount} · Deferred: {dash.optionalOperationsDeferred} · Dupes Blocked: {dash.duplicateWritesPrevented}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {section === 'conflicts' && (
        <div className="space-y-2">
          {conflictItems.map((c) => (
            <div
              key={c.id}
              className="flex items-center justify-between rounded-xl border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-rose-100"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-300" />
                <span>
                  {c.label}: {c.value}
                </span>
              </div>
              <button
                type="button"
                onClick={() => commit(deleteMemoryEntry(store, uid, 'semantic', c.id))}
                className="cursor-pointer text-rose-200 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          ))}
          {conflictItems.length === 0 && (
            <p className="text-slate-400">No memory conflicts detected.</p>
          )}
        </div>
      )}

      {section === 'stale' && (
        <div className="space-y-2">
          {[...staleItems, ...expiredWorking].map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-amber-100"
            >
              <span>
                {'label' in item ? `${item.label}: ${item.value}` : item.id}
              </span>
              <button
                type="button"
                onClick={() =>
                  commit(
                    deleteMemoryEntry(
                      store,
                      uid,
                      'label' in item ? 'semantic' : 'working',
                      item.id
                    )
                  )
                }
                className="cursor-pointer text-amber-200 hover:text-white"
              >
                Remove
              </button>
            </div>
          ))}
          {staleItems.length === 0 && expiredWorking.length === 0 && (
            <p className="text-slate-400">No expired or stale memories.</p>
          )}
        </div>
      )}
    </div>
  );
};

export default MemoryCenterPanel;
