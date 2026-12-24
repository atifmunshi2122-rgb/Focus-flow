import React, { useMemo, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { calculateStepUpSip } from '../../lib/sipCalculator.ts';
import { ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

function formatInr(val: number): string {
  return `₹${Math.round(val).toLocaleString('en-IN')}`;
}

export const SipStepUpCalculatorCard: React.FC = () => {
  const [monthlySip, setMonthlySip] = useState('5000');
  const [stepUpPct, setStepUpPct] = useState('10');
  const [returnPct, setReturnPct] = useState('12');
  const [years, setYears] = useState('10');
  const [inflationPct, setInflationPct] = useState('6');
  const [showTable, setShowTable] = useState(false);

  const result = useMemo(
    () =>
      calculateStepUpSip({
        monthlySip: Number(monthlySip) || 0,
        annualStepUpPct: Number(stepUpPct) || 0,
        annualReturnPct: Number(returnPct) || 0,
        years: Number(years) || 1,
        inflationPct: Number(inflationPct) || 0,
      }),
    [monthlySip, stepUpPct, returnPct, years, inflationPct]
  );

  return (
    <ThemeCard className="p-5 space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
          <TrendingUp className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            SIP + Step-Up Wealth &amp; LTCG Calculator
          </h3>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Pure Indian finance math · 12.5% equity LTCG above ₹1.25L exemption · inflation-adjusted real value.
          </p>
        </div>
      </div>

      {/* Inputs */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <label className="text-[11px] text-[var(--ff-text-muted)] space-y-1">
          <span>Monthly SIP (₹)</span>
          <ThemeInput
            type="number"
            min="100"
            value={monthlySip}
            onChange={(e) => setMonthlySip(e.target.value)}
            className="font-mono"
          />
        </label>
        <label className="text-[11px] text-[var(--ff-text-muted)] space-y-1">
          <span>Step-Up % / yr</span>
          <ThemeInput
            type="number"
            min="0"
            max="50"
            value={stepUpPct}
            onChange={(e) => setStepUpPct(e.target.value)}
            className="font-mono"
          />
        </label>
        <label className="text-[11px] text-[var(--ff-text-muted)] space-y-1">
          <span>Return % / yr</span>
          <ThemeInput
            type="number"
            min="0"
            max="35"
            step="0.5"
            value={returnPct}
            onChange={(e) => setReturnPct(e.target.value)}
            className="font-mono"
          />
        </label>
        <label className="text-[11px] text-[var(--ff-text-muted)] space-y-1">
          <span>Years</span>
          <ThemeInput
            type="number"
            min="1"
            max="40"
            value={years}
            onChange={(e) => setYears(e.target.value)}
            className="font-mono"
          />
        </label>
        <label className="text-[11px] text-[var(--ff-text-muted)] space-y-1">
          <span>Inflation %</span>
          <ThemeInput
            type="number"
            min="0"
            max="20"
            step="0.5"
            value={inflationPct}
            onChange={(e) => setInflationPct(e.target.value)}
            className="font-mono"
          />
        </label>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)]">
          <div className="text-[11px] text-[var(--ff-text-muted)]">Total Invested</div>
          <div className="text-base font-mono font-bold text-[var(--ff-text-primary)] mt-0.5">
            {formatInr(result.totalInvested)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
          <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Final Corpus (Pre-Tax)</div>
          <div className="text-base font-mono font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
            {formatInr(result.finalCorpus)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
          <div className="text-[11px] text-amber-700 dark:text-amber-300">Est. LTCG Tax (12.5%)</div>
          <div className="text-base font-mono font-bold text-amber-700 dark:text-amber-300 mt-0.5">
            {formatInr(result.estimatedLtcgTax)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30">
          <div className="text-[11px] text-indigo-700 dark:text-indigo-300">Real Value (Post-Tax)</div>
          <div className="text-base font-mono font-bold text-indigo-700 dark:text-indigo-300 mt-0.5">
            {formatInr(result.postTaxRealValue)}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setShowTable((v) => !v)}
        className="text-xs font-semibold text-[var(--ff-accent-text)] hover:underline"
      >
        {showTable ? 'Hide' : 'Show'} year-by-year compounding table ({result.years.length} yrs)
      </button>

      {showTable && (
        <div className="overflow-x-auto rounded-xl border border-[var(--ff-border-color)] max-h-64 overflow-y-auto">
          <table className="w-full text-xs font-mono text-right">
            <thead className="sticky top-0 bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)] border-b border-[var(--ff-border-color)]">
              <tr>
                <th className="py-2 px-3 text-left">Year</th>
                <th className="py-2 px-3">SIP / mo</th>
                <th className="py-2 px-3">Total Invested</th>
                <th className="py-2 px-3">Est. Corpus</th>
                <th className="py-2 px-3">Real Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ff-border-color)]/50">
              {result.years.map((row) => (
                <tr key={row.year} className="hover:bg-[var(--ff-surface-muted)]/30">
                  <td className="py-1.5 px-3 text-left font-bold">Yr {row.year}</td>
                  <td className="py-1.5 px-3">{formatInr(row.monthlySip)}</td>
                  <td className="py-1.5 px-3">{formatInr(row.totalInvested)}</td>
                  <td className="py-1.5 px-3 text-emerald-700 dark:text-emerald-300 font-semibold">{formatInr(row.corpus)}</td>
                  <td className="py-1.5 px-3 text-indigo-700 dark:text-indigo-300">{formatInr(row.realValue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ThemeCard>
  );
};
