import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Lock,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { api } from '../../../lib/api.ts';
import { loadUnifiedServerSnapshot } from '../../../features/gamification/unified/unifiedRpgStore.ts';
import {
  COSMETIC_SHOP_CATALOG,
  createDefaultCoinWallet,
  type CoinTransaction,
  type UniversalCoinWalletState,
} from '../../../features/gamification/unified/unifiedCoinWallet.ts';
import {
  analyzeEconomyHealth,
  reconcileWalletLedger,
} from '../../../features/gamification/unified/economyEngine.ts';

const TX_BADGE: Record<CoinTransaction['type'], string> = {
  earn: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200',
  spend: 'border-rose-400/35 bg-rose-500/12 text-rose-200',
  refund: 'border-amber-400/35 bg-amber-500/12 text-amber-200',
  migration: 'border-sky-400/35 bg-sky-500/12 text-sky-200',
};

/**
 * Authoritative Hunter Economy & Ledger Panel (strictly read-only display).
 * - Displays XP & Rank separately from Universal Coins.
 * - Zero Gems invented; zero Finance / real-money coupling.
 * - Zero client-side balance mutation.
 */
export const HunterEconomyPanel: React.FC<{
  uid: string;
  todayStr: string;
}> = ({ uid, todayStr }) => {
  const snap = useMemo(() => loadUnifiedServerSnapshot(uid), [uid]);
  const [serverWallet, setServerWallet] = useState<UniversalCoinWalletState | null>(null);
  const [walletSource, setWalletSource] = useState<'loading' | 'server' | 'summary'>('loading');

  useEffect(() => {
    let active = true;
    setWalletSource('loading');
    void api.getUnifiedWallet().then((res) => {
      if (!active) return;
      if (res?.wallet && (!res.wallet.ownerUid || res.wallet.ownerUid === uid)) {
        setServerWallet(res.wallet);
        setWalletSource('server');
      } else {
        setServerWallet(null);
        setWalletSource('summary');
      }
    });
    return () => {
      active = false;
    };
  }, [uid]);

  const wallet: UniversalCoinWalletState = useMemo(() => {
    if (serverWallet) return serverWallet;
    const base = createDefaultCoinWallet(uid);
    if (!snap?.wallet) return base;
    return {
      ...base,
      balance: snap.wallet.balance,
      totalEarned: snap.wallet.totalEarned,
      totalSpent: snap.wallet.totalSpent,
      migratedLegacyCoins: snap.wallet.migratedLegacyCoins,
      legacyCoinsMigrated: snap.wallet.legacyCoinsMigrated,
      ownedItemIds: [...(snap.wallet.ownedItemIds ?? [])],
    };
  }, [serverWallet, snap?.wallet, uid]);
  const reconciliation = useMemo(() => reconcileWalletLedger(wallet), [wallet]);
  const health = useMemo(() => analyzeEconomyHealth(wallet, todayStr), [wallet, todayStr]);

  const rankLabel = snap?.rankStageId ? snap.rankStageId.replace(/_/g, ' ') : 'Unranked';
  const xpValue = snap?.overallXp ?? 0;

  return (
    <div className="space-y-4">
      {/* Currency Separation Overview */}
      <section className="rounded-2xl border border-amber-400/25 bg-gradient-to-br from-[#0F1326] via-[#091020] to-[#120F24] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-amber-300" aria-hidden="true" />
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-amber-200">
              Hunter Economy &amp; Universal Coin Wallet
            </h2>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
              reconciliation.ok
                ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
            }`}
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            {reconciliation.ok ? 'Ledger Reconciled' : 'Check Ledger'}
          </span>
        </div>

        <p className="text-[11px] text-slate-400">
          XP drives Level &amp; Rank. Virtual Coins power cosmetic &amp; approved in-app unlockables only (0× XP multiplier). No Gems currency exists. Real money in Finance is completely separate.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono">
          <div className="rounded-xl border border-indigo-400/20 bg-slate-950/60 p-3">
            <div className="text-[9px] uppercase text-slate-400">XP (Rank)</div>
            <div className="mt-0.5 inline-flex items-center gap-1 text-lg font-black text-indigo-200 tabular-nums">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {xpValue}
            </div>
            <div className="text-[10px] capitalize text-slate-400 truncate">{rankLabel}</div>
          </div>
          <div className="rounded-xl border border-amber-400/25 bg-slate-950/60 p-3">
            <div className="text-[9px] uppercase text-slate-400">Coin Balance</div>
            <div className="mt-0.5 text-lg font-black text-amber-200 tabular-nums">{wallet.balance}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
            <div className="text-[9px] uppercase text-slate-400">Lifetime Earned</div>
            <div className="mt-0.5 text-lg font-black text-emerald-300 tabular-nums">{wallet.totalEarned}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
            <div className="text-[9px] uppercase text-slate-400">Lifetime Spent</div>
            <div className="mt-0.5 text-lg font-black text-rose-300 tabular-nums">{wallet.totalSpent}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
            <div className="text-[9px] uppercase text-slate-400">Refunded</div>
            <div className="mt-0.5 text-lg font-black text-sky-200 tabular-nums">
              {wallet.totalRefunded ?? 0}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-slate-400">
          <span>Earned today: {health.earnedToday} coins</span>
          <span>Avg daily: {health.averageDailyEarnings} coins</span>
          <span>Spend ratio: {health.spendRatioPercent}%</span>
        </div>

        {health.warnings.length > 0 && (
          <div role="alert" className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-100">
            {health.warnings.join(' ')}
          </div>
        )}
      </section>

      {/* Auditable Transaction Ledger */}
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-3">
        <h3 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
          Immutable Coin Transaction Ledger ({wallet.transactions.length})
        </h3>

        {wallet.transactions.length === 0 ? (
          <p className="text-xs text-slate-400">
            {walletSource === 'loading'
              ? 'Loading authoritative transaction ledger from server…'
              : walletSource === 'summary'
                ? 'Showing cached balance summary (full transaction history loads when signed in & online).'
                : 'No coin transactions recorded yet.'}
          </p>
        ) : (
          <ul className="max-h-72 overflow-y-auto space-y-1.5 pr-1 text-xs">
            {wallet.transactions.slice(0, 60).map((tx) => (
              <li
                key={tx.txId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-slate-950/60 px-3 py-2"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${TX_BADGE[tx.type]}`}>
                      {tx.type}
                    </span>
                    <span className="font-semibold text-white">{tx.note || tx.reason.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="font-mono text-[10px] text-slate-400">
                    {tx.reason.replace(/_/g, ' ')} ·{' '}
                    {typeof tx.balanceBefore === 'number'
                      ? `${tx.balanceBefore} → ${tx.balanceAfter}`
                      : `bal ${tx.balanceAfter}`}{' '}
                    · ref {tx.sourceEventId.slice(0, 28)}
                  </div>
                </div>
                <span
                  className={`shrink-0 font-mono text-xs font-black tabular-nums ${
                    tx.type === 'spend' ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {tx.type === 'spend' ? `-${tx.amount}` : `+${tx.amount}`}c
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Read-Only Cosmetic Catalog Preview */}
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-violet-300" aria-hidden="true" />
            <h3 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-violet-200">
              Cosmetic Shop Catalog (Purchases Executed Server-Side)
            </h3>
          </div>
          <span className="font-mono text-[10px] text-slate-400">0× XP multiplier</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {COSMETIC_SHOP_CATALOG.map((item) => {
            const owned = wallet.ownedItemIds.includes(item.id);
            const canAfford = wallet.balance >= item.costCoins;
            return (
              <div
                key={item.id}
                className="rounded-xl border border-white/10 bg-slate-950/60 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">{item.name}</span>
                  <span className="font-mono text-[10px] uppercase text-violet-200">{item.rarity}</span>
                </div>
                <p className="text-[11px] text-slate-400">{item.description}</p>
                <div className="flex items-center justify-between pt-1 font-mono text-[10px]">
                  <span className="text-amber-200 font-bold">{item.costCoins} coins</span>
                  {owned ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Owned
                    </span>
                  ) : !canAfford ? (
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      Need {item.costCoins - wallet.balance}c
                    </span>
                  ) : (
                    <span className="text-cyan-200">Available in Hunter System</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
