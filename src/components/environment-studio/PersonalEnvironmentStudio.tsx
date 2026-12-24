import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  Layers,
  LayoutGrid,
  Plus,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  DEFAULT_WIDGETS,
  duplicateEnvironment,
  loadEnvironmentStudioStore,
  moveWidgetOrder,
  saveEnvironmentStudioStore,
  validateEnvironmentImport,
} from '../../lib/environmentStudio/environmentStudioEngine.ts';
import type {
  EnvironmentProfile,
  EnvironmentStudioStore,
} from '../../types/environmentStudio.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

type StudioTab = 'environments' | 'builder' | 'collections';

const BG_GRADIENTS: Record<EnvironmentProfile['backgroundStyle'], string> = {
  glass_dark: 'from-slate-900 via-indigo-950/60 to-slate-900',
  aurora: 'from-indigo-950/80 via-fuchsia-950/40 to-sky-950/70',
  minimal_slate: 'from-slate-900 to-slate-800/90',
  warm_paper: 'from-amber-950/40 via-stone-900 to-amber-950/30',
  forest_mist: 'from-emerald-950/70 via-slate-900 to-teal-950/50',
};

export const PersonalEnvironmentStudio: React.FC = () => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const [store, setStore] = useState<EnvironmentStudioStore>(() => loadEnvironmentStudioStore(uid));
  const [tab, setTab] = useState<StudioTab>('environments');
  const [newName, setNewName] = useState('');
  const [newCollection, setNewCollection] = useState('Study Collection');

  useEffect(() => {
    setStore(loadEnvironmentStudioStore(uid));
  }, [uid]);

  const persist = (next: EnvironmentStudioStore) => {
    setStore(next);
    saveEnvironmentStudioStore(uid, next);
  };

  const activeEnv = useMemo(
    () => store.environments.find((e) => e.id === store.activeEnvironmentId) || store.environments[0] || null,
    [store]
  );

  const handleActivate = (envId: string) => {
    const now = new Date().toISOString();
    persist({
      ...store,
      activeEnvironmentId: envId,
      environments: store.environments.map((e) => (e.id === envId ? { ...e, lastUsedAt: now } : e)),
    });
    showToast('Workspace environment activated', 'success');
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      showToast('Enter an environment name', 'error');
      return;
    }
    const now = new Date().toISOString();
    const env: EnvironmentProfile = {
      id: `env_${Date.now()}`,
      name: newName.trim(),
      description: 'Custom interactive workspace environment.',
      category: 'custom',
      collection: newCollection,
      backgroundStyle: 'glass_dark',
      accentColor: '#6366f1',
      ambientPreset: 'off',
      reducedMotionPreferred: false,
      favourite: false,
      archived: false,
      widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })),
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    persist({
      ...store,
      environments: [env, ...store.environments],
      activeEnvironmentId: env.id,
    });
    setNewName('');
    showToast(`Created environment "${env.name}"`, 'success');
  };

  const updateActiveEnv = (patch: Partial<EnvironmentProfile>) => {
    if (!activeEnv) return;
    persist({
      ...store,
      environments: store.environments.map((e) =>
        e.id === activeEnv.id ? { ...e, ...patch, updatedAt: new Date().toISOString() } : e
      ),
    });
  };

  const handleExportActive = () => {
    if (!activeEnv) return;
    const blob = new Blob([JSON.stringify(activeEnv, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `environment-${activeEnv.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Environment preset exported', 'success');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = validateEnvironmentImport(parsed);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      persist({ ...store, environments: [res.environment, ...store.environments] });
      showToast(`Imported "${res.environment.name}"`, 'success');
    } catch {
      showToast('Invalid JSON preset file', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <ThemeCard className={`p-5 bg-gradient-to-br ${BG_GRADIENTS[activeEnv?.backgroundStyle || 'glass_dark']} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-indigo-500/20 text-indigo-700 dark:text-indigo-300">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-white">Personal Environment Studio</h1>
              <p className="text-xs text-slate-300">
                Active: <strong className="text-white">{activeEnv?.name || 'None'}</strong> · Ambient:{' '}
                <span className="font-mono">{activeEnv?.ambientPreset || 'off'}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ThemeButton variant="secondary" size="sm" onClick={handleExportActive}>
              <Download className="w-3.5 h-3.5" /> Export Preset
            </ThemeButton>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Import
              <input type="file" accept="application/json" onChange={handleImport} className="hidden" />
            </label>
          </div>
        </div>
      </ThemeCard>

      <div className="flex flex-wrap gap-2">
        <ThemeButton variant={tab === 'environments' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('environments')}>
          <Layers className="w-3.5 h-3.5" /> My Environments ({store.environments.length})
        </ThemeButton>
        <ThemeButton variant={tab === 'builder' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('builder')}>
          <LayoutGrid className="w-3.5 h-3.5" /> Layout Builder
        </ThemeButton>
        <ThemeButton variant={tab === 'collections' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('collections')}>
          <Star className="w-3.5 h-3.5" /> Collections ({store.collections.length})
        </ThemeButton>
      </div>

      {tab === 'environments' && (
        <div className="space-y-4">
          <form onSubmit={handleCreate} className="flex flex-wrap gap-2">
            <ThemeInput placeholder="New environment name..." value={newName} onChange={(e) => setNewName(e.target.value)} className="flex-1 min-w-[200px]" />
            <select
              value={newCollection}
              onChange={(e) => setNewCollection(e.target.value)}
              className="h-10 rounded-xl px-3 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              {store.collections.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <ThemeButton type="submit" variant="primary" size="sm">
              <Plus className="w-4 h-4" /> Create
            </ThemeButton>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {store.environments.map((env) => {
              const isActive = env.id === activeEnv?.id;
              return (
                <ThemeCard key={env.id} className={`p-4 space-y-2.5 border ${isActive ? 'border-[var(--ff-accent)]' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{env.name}</h4>
                      <span className="text-[10px] text-[var(--ff-text-muted)]">{env.collection}</span>
                    </div>
                    <ThemeBadge tone={isActive ? 'success' : 'neutral'}>
                      {isActive ? 'Active' : env.category}
                    </ThemeBadge>
                  </div>
                  <p className="text-[11px] text-[var(--ff-text-secondary)]">{env.description}</p>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[var(--ff-border-color)]/50">
                    <ThemeButton variant={isActive ? 'secondary' : 'primary'} size="sm" onClick={() => handleActivate(env.id)}>
                      {isActive ? 'Selected' : 'Activate'}
                    </ThemeButton>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => persist({ ...store, environments: [...store.environments, duplicateEnvironment(env)] })}
                        className="p-1.5 rounded-lg hover:bg-[var(--ff-surface-muted)]"
                        title="Duplicate"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          persist({
                            ...store,
                            environments: store.environments.map((x) =>
                              x.id === env.id ? { ...x, favourite: !x.favourite } : x
                            ),
                          })
                        }
                        className="p-1.5 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-[var(--ff-surface-muted)]"
                        title="Favourite"
                      >
                        <Star className={`w-3.5 h-3.5 ${env.favourite ? 'fill-current' : ''}`} />
                      </button>
                      {store.environments.length > 1 && (
                        <button
                          type="button"
                          onClick={() => persist({ ...store, environments: store.environments.filter((x) => x.id !== env.id) })}
                          className="p-1.5 rounded-lg text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </ThemeCard>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'builder' && activeEnv && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ThemeCard className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Widget Layout ({activeEnv.name})
            </h3>
            <div className="space-y-2 text-xs">
              {[...activeEnv.widgets].sort((a, b) => a.order - b.order).map((w) => (
                <div key={w.id} className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)] flex items-center justify-between gap-2">
                  <span className={w.hidden ? 'line-through text-[var(--ff-text-muted)]' : 'font-semibold'}>
                    {w.label}
                  </span>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => updateActiveEnv({ widgets: moveWidgetOrder(activeEnv.widgets, w.id, -1) })} className="p-1 rounded hover:bg-white/10" title="Move Up"><ArrowUp className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => updateActiveEnv({ widgets: moveWidgetOrder(activeEnv.widgets, w.id, 1) })} className="p-1 rounded hover:bg-white/10" title="Move Down"><ArrowDown className="w-3.5 h-3.5" /></button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveEnv({
                          widgets: activeEnv.widgets.map((x) => (x.id === w.id ? { ...x, hidden: !x.hidden } : x)),
                        })
                      }
                      className="p-1 rounded hover:bg-white/10"
                      title="Show / Hide"
                    >
                      {w.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <ThemeButton variant="ghost" size="sm" onClick={() => updateActiveEnv({ widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })) })}>
              Restore Default Layout
            </ThemeButton>
          </ThemeCard>

          <ThemeCard className="p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Scene &amp; Ambient Settings</h3>
            <label className="block space-y-1">
              <span className="text-[var(--ff-text-muted)]">Backdrop Style</span>
              <select
                value={activeEnv.backgroundStyle}
                onChange={(e) => updateActiveEnv({ backgroundStyle: e.target.value as EnvironmentProfile['backgroundStyle'] })}
                className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                <option value="glass_dark">Glass Dark</option>
                <option value="aurora">Aurora Glow</option>
                <option value="minimal_slate">Minimal Slate</option>
                <option value="warm_paper">Warm Paper</option>
                <option value="forest_mist">Forest Mist</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--ff-text-muted)]">Ambient Preset</span>
              <select
                value={activeEnv.ambientPreset}
                onChange={(e) => updateActiveEnv({ ambientPreset: e.target.value as EnvironmentProfile['ambientPreset'] })}
                className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                <option value="off">Off</option>
                <option value="rain">Rain</option>
                <option value="drone">Warm Drone</option>
                <option value="ocean">Ocean</option>
                <option value="cafe">Soft Cafe</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={activeEnv.reducedMotionPreferred}
                onChange={(e) => updateActiveEnv({ reducedMotionPreferred: e.target.checked })}
              />
              Prefer reduced motion in this environment
            </label>
          </ThemeCard>
        </div>
      )}

      {tab === 'collections' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {store.collections.map((col) => {
            const count = store.environments.filter((e) => e.collection === col).length;
            return (
              <ThemeCard key={col} className="p-4 space-y-1">
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{col}</h4>
                <p className="text-xs font-mono text-[var(--ff-text-muted)]">{count} environment(s)</p>
              </ThemeCard>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default PersonalEnvironmentStudio;
