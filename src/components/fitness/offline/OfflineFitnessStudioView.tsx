import React, { useEffect, useState } from 'react';
import { CloudOff, RefreshCw, Wifi } from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { HOME_ROUTINES, NO_GEAR_EXERCISE_LIBRARY } from '../../../lib/homeWorkoutEngine.ts';
import {
  getOfflineQueueStats,
  loadFitnessOfflineStore,
  markOfflineItemsSynced,
  saveFitnessOfflineStore,
  type FitnessOfflineStore,
} from '../../../lib/fitness/fitnessOfflineEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface OfflineFitnessStudioViewProps {
  uid: string;
}

export const OfflineFitnessStudioView: React.FC<OfflineFitnessStudioViewProps> = ({ uid }) => {
  const { showToast } = useApp();
  const [store, setStore] = useState<FitnessOfflineStore>(() => loadFitnessOfflineStore(uid));
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const stats = getOfflineQueueStats(store);

  const handleReconcile = () => {
    if (!online) {
      showToast('Still offline — sessions stay safely queued locally', 'info');
      return;
    }
    const pendingKeys = store.queue.filter((q) => q.status === 'pending').map((q) => q.idempotencyKey);
    if (pendingKeys.length === 0) {
      showToast('All local fitness records are up to date', 'info');
      return;
    }
    const next = markOfflineItemsSynced(store, pendingKeys);
    setStore(next);
    saveFitnessOfflineStore(uid, next);
    showToast(`Marked ${pendingKeys.length} queued record(s) confirmed`, 'success');
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                online ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
            >
              {online ? <Wifi className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Offline Fitness Studio
              </h3>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Local-first exercise library, routines, and idempotent outbox status.
              </p>
            </div>
          </div>
          <ThemeBadge tone={online ? 'success' : 'warning'}>
            {online ? 'Online' : 'Offline Mode Active'}
          </ThemeBadge>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Offline Moves</div>
            <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">
              {NO_GEAR_EXERCISE_LIBRARY.length}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Built-In Routines</div>
            <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">
              {HOME_ROUTINES.length}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
            <div className="text-[10px] uppercase text-amber-700 dark:text-amber-300">Pending Queue</div>
            <div className="text-lg font-mono font-bold text-amber-700 dark:text-amber-300">{stats.pending}</div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
            <div className="text-[10px] uppercase text-emerald-700 dark:text-emerald-300">Confirmed</div>
            <div className="text-lg font-mono font-bold text-emerald-700 dark:text-emerald-300">{stats.synced}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--ff-text-muted)] font-mono">
            Last sync: {store.lastSyncedAt ? store.lastSyncedAt.slice(0, 19).replace('T', ' ') : 'Local only'}
          </span>
          <ThemeButton variant="secondary" size="sm" onClick={handleReconcile}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reconcile Queue</span>
          </ThemeButton>
        </div>
      </ThemeCard>
    </div>
  );
};
