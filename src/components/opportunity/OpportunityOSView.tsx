import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  CheckCircle2,
  Compass,
  Download,
  ExternalLink,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  OPPORTUNITY_CATEGORIES,
  PIPELINE_STATUSES,
  buildOpportunityCsvExport,
  buildOpportunityJsonBackup,
  classifyDeadline,
  computeOpportunityAnalytics,
  evaluateEligibility,
  isSafeHttpUrl,
  loadOpportunityStore,
  restoreOpportunity,
  saveOpportunityStore,
  softDeleteOpportunity,
  updateOpportunityStatus,
} from '../../lib/opportunity/opportunityEngine.ts';
import type {
  OpportunityCategory,
  OpportunityRecord,
  OpportunityStatus,
  OpportunityStore,
  VerificationStatus,
} from '../../types/opportunity.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

type OppTab = 'overview' | 'list' | 'pipeline' | 'eligibility' | 'analytics';

export const OpportunityOSView: React.FC = () => {
  const { user, firebaseUser, settings, showToast, confirmAction } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const [lastDeletedId, setLastDeletedId] = useState<string | null>(null);
  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const [store, setStore] = useState<OpportunityStore>(() => loadOpportunityStore(uid));
  const [tab, setTab] = useState<OppTab>('overview');
  const [showAddForm, setShowAddForm] = useState(false);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | OpportunityCategory>('all');

  // Add Opportunity form
  const [title, setTitle] = useState('');
  const [org, setOrg] = useState('');
  const [category, setCategory] = useState<OpportunityCategory>('academic');
  const [subcategory, setSubcategory] = useState('Scholarship');
  const [deadline, setDeadline] = useState('');
  const [url, setUrl] = useState('');
  const [verification, setVerification] = useState<VerificationStatus>('needs_verification');
  const [reqBranch, setReqBranch] = useState('');
  const [reqMinYear, setReqMinYear] = useState('');

  useEffect(() => {
    setStore(loadOpportunityStore(uid));
  }, [uid]);

  const persist = (next: OpportunityStore) => {
    setStore(next);
    saveOpportunityStore(uid, next);
  };

  const analytics = useMemo(
    () => computeOpportunityAnalytics(store.opportunities, todayStr),
    [store.opportunities, todayStr]
  );

  const visibleOpps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return store.opportunities.filter((o) => {
      if (o.deletedAt) return false;
      if (catFilter !== 'all' && o.category !== catFilter) return false;
      if (q) {
        const hay = `${o.title} ${o.organization} ${o.subcategory} ${o.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [store.opportunities, search, catFilter]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      showToast('Enter an opportunity title', 'error');
      return;
    }
    if (url.trim() && !isSafeHttpUrl(url)) {
      showToast('URL must start with https:// or http://', 'error');
      return;
    }
    const now = new Date().toISOString();
    const record: OpportunityRecord = {
      id: `opp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid,
      title: title.trim(),
      category,
      subcategory,
      organization: org.trim() || 'Unknown Organization',
      description: '',
      officialWebsite: url.trim() || undefined,
      applicationUrl: url.trim() || undefined,
      mode: 'unknown',
      cost: 'unknown',
      applicationDeadline: deadline || undefined,
      requiredDocuments: [],
      checklist: [
        { id: `chk_1_${Date.now()}`, label: 'Verify official eligibility requirements', done: false },
        { id: `chk_2_${Date.now()}`, label: 'Prepare required documents', done: false },
      ],
      eligibilityReq: {
        requiredBranch: reqBranch.trim() || undefined,
        minYear: reqMinYear ? Number(reqMinYear) : undefined,
      },
      verificationStatus: verification,
      lastVerifiedAt: verification === 'verified_by_user' ? now : undefined,
      status: 'saved',
      statusHistory: [{ status: 'saved', at: now, note: 'Added by user' }],
      favourite: false,
      tags: [],
      notes: '',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    persist({ ...store, opportunities: [record, ...store.opportunities] });
    setTitle('');
    setOrg('');
    setDeadline('');
    setUrl('');
    setReqBranch('');
    setReqMinYear('');
    showToast(`Added "${record.title}" to Opportunity OS`, 'success');
  };

  const handleStatusChange = (oppId: string, nextStatus: OpportunityStatus) => {
    const existing = store.opportunities.find((o) => o.id === oppId);
    if (!existing || existing.status === nextStatus) return;
    persist({
      ...store,
      opportunities: updateOpportunityStatus(store.opportunities, oppId, nextStatus),
    });
    showToast(`Status updated to ${nextStatus}`, 'success');
  };

  const handleSoftDelete = async (opp: OpportunityRecord) => {
    const confirmed = await confirmAction({
      title: 'Delete Opportunity',
      message: 'Move this opportunity to Trash? You can undo or restore it anytime.',
      itemLabel: opp.title,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
    });
    if (!confirmed) return;
    persist({
      ...store,
      opportunities: softDeleteOpportunity(store.opportunities, opp.id),
    });
    setLastDeletedId(opp.id);
    showToast('Opportunity moved to trash', 'info');
  };

  const handleRestore = (oppId: string) => {
    persist({
      ...store,
      opportunities: restoreOpportunity(store.opportunities, oppId),
    });
    if (lastDeletedId === oppId) {
      setLastDeletedId(null);
    }
    showToast('Opportunity restored', 'success');
  };

  const deletedOpportunities = useMemo(
    () => store.opportunities.filter((o) => Boolean(o.deletedAt)),
    [store.opportunities]
  );
  const lastDeletedOpp = useMemo(
    () => (lastDeletedId ? deletedOpportunities.find((o) => o.id === lastDeletedId) || null : null),
    [deletedOpportunities, lastDeletedId]
  );

  const downloadFile = (text: string, filename: string, mime: string) => {
    const blob = new Blob([text], { type: mime });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="space-y-5">
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-[var(--ff-text-primary)]">Opportunity OS</h1>
              <p className="text-xs text-[var(--ff-text-muted)]">
                User-managed scholarships, hackathons, competitions, certifications &amp; programs · zero fabricated listings.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ThemeButton
              variant="secondary"
              size="sm"
              onClick={() => downloadFile(buildOpportunityCsvExport(store.opportunities), `opportunities-${todayStr}.csv`, 'text/csv')}
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </ThemeButton>
            <ThemeButton
              variant="secondary"
              size="sm"
              onClick={() =>
                downloadFile(
                  JSON.stringify(buildOpportunityJsonBackup(store), null, 2),
                  `opportunity-os-backup-${todayStr}.json`,
                  'application/json'
                )
              }
            >
              <Download className="w-3.5 h-3.5" /> JSON Backup
            </ThemeButton>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Total Saved</div>
            <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">{analytics.total}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Due ≤ 7 Days</div>
            <div className="text-lg font-mono font-bold text-amber-700 dark:text-amber-300">{analytics.dueSoonCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Needs Verification</div>
            <div className="text-lg font-mono font-bold text-sky-700 dark:text-sky-300">{analytics.unverifiedCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Applied</div>
            <div className="text-lg font-mono font-bold text-emerald-700 dark:text-emerald-300">{analytics.appliedCount}</div>
          </div>
        </div>
      </ThemeCard>

      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'overview', label: 'Add Opportunity', icon: Plus },
            { id: 'list', label: `My Opportunities (${analytics.total})`, icon: Bookmark },
            { id: 'pipeline', label: 'Application Pipeline', icon: CheckCircle2 },
            { id: 'eligibility', label: 'Eligibility Profile', icon: ShieldCheck },
            { id: 'analytics', label: 'Analytics & Funnel', icon: BarChart3 },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <ThemeButton key={t.id} variant={tab === t.id ? 'primary' : 'secondary'} size="sm" onClick={() => setTab(t.id)}>
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </ThemeButton>
          );
        })}
      </div>

      {tab === 'overview' && (
        <div className="space-y-4">
          <ThemeCard className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Add Verified Opportunity (Manual Entry)
                </h3>
                <p className="text-xs text-[var(--ff-text-muted)]">
                  Record scholarships, hackathons, fellowships, or deadlines with verification status.
                </p>
              </div>
              <ThemeButton
                type="button"
                variant={showAddForm ? 'secondary' : 'primary'}
                size="sm"
                aria-expanded={showAddForm}
                onClick={() => setShowAddForm((prev) => !prev)}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showAddForm ? 'Hide Form' : 'Add Opportunity'}</span>
              </ThemeButton>
            </div>
            {showAddForm && (
              <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs pt-2 border-t border-[var(--ff-border-color)]/60">
                <ThemeInput placeholder="Title *" value={title} onChange={(e) => setTitle(e.target.value)} />
                <ThemeInput placeholder="Organization" value={org} onChange={(e) => setOrg(e.target.value)} />
                <select
                  value={category}
                  onChange={(e) => {
                    const c = e.target.value as OpportunityCategory;
                    setCategory(c);
                    const meta = OPPORTUNITY_CATEGORIES.find((x) => x.id === c);
                    if (meta) setSubcategory(meta.subcategories[0]);
                  }}
                  className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  {OPPORTUNITY_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
                <select
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  {(OPPORTUNITY_CATEGORIES.find((x) => x.id === category)?.subcategories || []).map((sub) => (
                    <option key={sub} value={sub}>{sub}</option>
                  ))}
                </select>
                <ThemeInput type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} aria-label="Application deadline" />
                <ThemeInput placeholder="Official URL (https://...)" value={url} onChange={(e) => setUrl(e.target.value)} />
                <select
                  value={verification}
                  onChange={(e) => setVerification(e.target.value as VerificationStatus)}
                  className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="needs_verification">Needs Verification</option>
                  <option value="official_source">Official Source Available</option>
                  <option value="verified_by_user">Verified by User</option>
                </select>
                <ThemeInput placeholder="Req Branch (optional)" value={reqBranch} onChange={(e) => setReqBranch(e.target.value)} />
                <ThemeInput type="number" min="1" max="6" placeholder="Min Year (optional)" value={reqMinYear} onChange={(e) => setReqMinYear(e.target.value)} />
                <ThemeButton type="submit" variant="primary" size="sm">
                  <Plus className="w-4 h-4" /> Save Opportunity
                </ThemeButton>
              </form>
            )}
          </ThemeCard>

          <ThemeCard className="p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                Recent Opportunities ({visibleOpps.length})
              </h3>
              <button
                type="button"
                onClick={() => setTab('list')}
                className="text-xs font-semibold text-[var(--ff-accent-text)] hover:underline cursor-pointer"
              >
                View All →
              </button>
            </div>
            {visibleOpps.length === 0 ? (
              <p className="text-xs text-[var(--ff-text-muted)]">
                No opportunities saved yet. Click &ldquo;Add Opportunity&rdquo; above to add one.
              </p>
            ) : (
              <div className="space-y-2">
                {visibleOpps.slice(0, 4).map((opp) => (
                  <div
                    key={opp.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)] text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--ff-text-primary)] truncate">{opp.title}</div>
                      <div className="text-[11px] text-[var(--ff-text-muted)] truncate">
                        {opp.organization || opp.subcategory}
                        {opp.applicationDeadline ? ` • Due ${opp.applicationDeadline}` : ''}
                      </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] shrink-0">
                      {opp.status.replace('_', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </ThemeCard>
        </div>
      )}

      {tab === 'list' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ff-text-muted)]" />
              <ThemeInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search opportunities..." className="pl-8 text-xs" />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as 'all' | OpportunityCategory)}
              className="h-10 rounded-xl px-3 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="all">All Categories</option>
              {OPPORTUNITY_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>
          {visibleOpps.length === 0 ? (
            <ThemeCard className="p-8 text-center text-xs text-[var(--ff-text-muted)]">
              No opportunities saved yet. Add scholarships, hackathons, or programs manually from official sources.
            </ThemeCard>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleOpps.map((o) => {
                const dl = classifyDeadline(o.applicationDeadline, todayStr);
                const elig = evaluateEligibility(store.profile, o);
                return (
                  <ThemeCard key={o.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{o.title}</h4>
                        <div className="text-[11px] text-[var(--ff-text-muted)]">{o.organization} · {o.subcategory}</div>
                      </div>
                      <ThemeBadge tone={dl.bucket === 'overdue' ? 'danger' : dl.bucket === 'due_soon' || dl.bucket === 'due_today' ? 'warning' : 'info'}>
                        {o.applicationDeadline || 'No deadline'}
                      </ThemeBadge>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <ThemeBadge tone="neutral">{o.status}</ThemeBadge>
                      <ThemeBadge tone={o.verificationStatus === 'verified_by_user' ? 'success' : 'warning'}>
                        {o.verificationStatus.replace(/_/g, ' ')}
                      </ThemeBadge>
                      <ThemeBadge tone={elig.outcome === 'meets_known' ? 'success' : elig.outcome === 'does_not_meet' ? 'danger' : 'info'}>
                        Eligibility: {elig.outcome.replace(/_/g, ' ')}
                      </ThemeBadge>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-[var(--ff-border-color)]/50">
                      <select
                        value={o.status}
                        onChange={(e) => handleStatusChange(o.id, e.target.value as OpportunityStatus)}
                        className="h-8 rounded-lg px-2 text-[11px] ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                      >
                        {PIPELINE_STATUSES.map((st) => (
                          <option key={st.id} value={st.id}>{st.label}</option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1.5">
                        {isSafeHttpUrl(o.officialWebsite) && (
                          <a href={o.officialWebsite} target="_blank" rel="noopener noreferrer" className="p-1.5 rounded-lg text-sky-700 dark:text-sky-300 hover:bg-sky-500/10" title="Open Official Source">
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSoftDelete(o)}
                          className="p-1.5 rounded-lg text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"
                          aria-label={`Delete ${o.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </ThemeCard>
                );
              })}
            </div>
          )}

          {lastDeletedOpp && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs">
              <span className="text-[var(--ff-text-primary)]">
                Moved <strong>{lastDeletedOpp.title}</strong> to Trash.
              </span>
              <ThemeButton variant="secondary" size="sm" onClick={() => handleRestore(lastDeletedOpp.id)}>
                <RotateCcw className="w-3.5 h-3.5" /> Undo Delete
              </ThemeButton>
            </div>
          )}

          {deletedOpportunities.length > 0 && (
            <ThemeCard className="p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-secondary)]">
                <span>Recently Deleted ({deletedOpportunities.length})</span>
                <span className="text-[11px] font-normal text-[var(--ff-text-muted)]">Excluded from active lists &amp; CSV exports</span>
              </div>
              <div className="space-y-1.5">
                {deletedOpportunities.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--ff-surface-muted)]/40 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-[var(--ff-text-primary)]">{d.title}</span>
                      {d.organization && <span className="text-[var(--ff-text-muted)]"> · {d.organization}</span>}
                    </div>
                    <ThemeButton variant="secondary" size="sm" onClick={() => handleRestore(d.id)}>
                      <RotateCcw className="w-3.5 h-3.5" /> Restore
                    </ThemeButton>
                  </div>
                ))}
              </div>
            </ThemeCard>
          )}
        </div>
      )}

      {tab === 'pipeline' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {PIPELINE_STATUSES.slice(0, 4).map((col) => {
            const items = store.opportunities.filter((o) => !o.deletedAt && o.status === col.id);
            return (
              <ThemeCard key={col.id} className="p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>{col.label}</span>
                  <ThemeBadge tone="neutral">{items.length}</ThemeBadge>
                </div>
                {items.map((item) => (
                  <div key={item.id} className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/50 text-xs space-y-1">
                    <div className="font-semibold truncate">{item.title}</div>
                    <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">{item.applicationDeadline || 'No deadline'}</div>
                  </div>
                ))}
              </ThemeCard>
            );
          })}
        </div>
      )}

      {tab === 'eligibility' && (
        <ThemeCard className="p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Optional Academic Profile (Used for Deterministic Eligibility Checks)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <ThemeInput
              placeholder="Education Level (e.g. Undergraduate)"
              value={store.profile.educationLevel || ''}
              onChange={(e) => persist({ ...store, profile: { ...store.profile, educationLevel: e.target.value } })}
            />
            <ThemeInput
              placeholder="Branch (e.g. CSE)"
              value={store.profile.branch || ''}
              onChange={(e) => persist({ ...store, profile: { ...store.profile, branch: e.target.value } })}
            />
            <ThemeInput
              type="number"
              placeholder="Current Year (e.g. 2)"
              value={store.profile.currentYear ?? ''}
              onChange={(e) =>
                persist({
                  ...store,
                  profile: {
                    ...store.profile,
                    currentYear: e.target.value ? Number(e.target.value) : undefined,
                  },
                })
              }
            />
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Honesty rule: blank profile fields are shown as &ldquo;Needs More Information&rdquo;, never as failing eligibility.
          </p>
        </ThemeCard>
      )}

      {tab === 'analytics' && (
        <ThemeCard className="p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Application Funnel (Actual Counts)</h3>
          <div className="space-y-2">
            {analytics.funnel.map((f) => (
              <div key={f.status} className="flex items-center justify-between gap-2">
                <span className="font-medium text-[var(--ff-text-secondary)]">{f.label}</span>
                <span className="font-mono font-bold text-[var(--ff-text-primary)]">{f.count}</span>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}
    </div>
  );
};

export default OpportunityOSView;
