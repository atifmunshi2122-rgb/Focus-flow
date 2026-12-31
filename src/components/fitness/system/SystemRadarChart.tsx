import React, { useId, useState } from 'react';
import type { RadarAxisPoint, RadarDataset, RadarTimeframe } from '../../../lib/fitness/systemRadarMetrics.ts';
import { SystemWindow } from './SystemWindow.tsx';

interface SystemRadarChartProps {
  title: string;
  label: string;
  dataset: RadarDataset;
  accentColor?: string;
  timeframe?: RadarTimeframe;
  onTimeframeChange?: (tf: RadarTimeframe) => void;
  reducedMotion?: boolean;
}

const TIMEFRAMES: Array<{ id: RadarTimeframe; label: string }> = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: 'lifetime', label: 'ALL' },
];

export const SystemRadarChart: React.FC<SystemRadarChartProps> = ({
  title,
  label,
  dataset,
  accentColor = '#258BFF',
  timeframe,
  onTimeframeChange,
  reducedMotion = false,
}) => {
  const uid = useId().replace(/:/g, '_');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const { axes, hasEnoughData, isPartial, metricKind, emptyReason, supportsTimeframes } = dataset;

  const size = 260;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 84;
  const count = Math.max(3, axes.length);

  const getPoint = (index: number, pct: number) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    const r = (Math.max(0, Math.min(100, pct)) / 100) * radius;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  const toPolygonPoints = (vals: number[]) =>
    vals
      .map((v, i) => {
        const pt = getPoint(i, v);
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(' ');

  const hasPrevious = axes.some((a) => typeof a.previousValue === 'number');
  const currentPoints = toPolygonPoints(axes.map((a) => (a.available ? a.value : 0)));
  const previousPoints = hasPrevious
    ? toPolygonPoints(axes.map((a) => a.previousValue ?? 0))
    : null;

  const activeAxis: RadarAxisPoint | null =
    activeIdx !== null && axes[activeIdx] ? axes[activeIdx] : null;

  const kindBadge =
    metricKind === 'rpg_attributes'
      ? 'RPG Attributes'
      : metricKind === 'focus_telemetry'
      ? 'Focus Telemetry'
      : 'Measured Activity';

  return (
    <SystemWindow
      className="p-4 sm:p-5 space-y-3"
      label={label}
      rightSlot={
        <div className="flex flex-wrap items-center gap-1.5">
          {supportsTimeframes && timeframe && onTimeframeChange && (
            <div className="flex items-center gap-1" role="group" aria-label={`${title} timeframe`}>
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => onTimeframeChange(tf.id)}
                  className={`px-2 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                    timeframe === tf.id
                      ? 'border-[var(--ff-accent)] bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] font-bold'
                      : 'border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          )}
          {hasEnoughData && (
            <button
              type="button"
              onClick={() => setShowTable((v) => !v)}
              aria-expanded={showTable}
              className="px-2 py-0.5 rounded font-mono text-[10px] border border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
            >
              {showTable ? 'Hide Table' : 'Data Table'}
            </button>
          )}
        </div>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{title}</h4>
          <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-[var(--ff-border-color)] text-[var(--ff-text-muted)]">
            {kindBadge}
          </span>
          {isPartial && hasEnoughData && (
            <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300">
              Partial Profile
            </span>
          )}
        </div>
        {hasPrevious && hasEnoughData && (
          <span className="font-mono text-[10px] text-[var(--ff-text-muted)]">
            Solid: Current · Dashed: Previous Period
          </span>
        )}
      </div>

      {!hasEnoughData ? (
        <div className="rounded-xl border border-dashed border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/25 p-6 text-center space-y-1.5">
          <div className="font-mono text-xs uppercase tracking-wider text-[var(--ff-accent-text)]">
            Insufficient Telemetry
          </div>
          <p className="text-xs text-[var(--ff-text-muted)] max-w-md mx-auto">
            {emptyReason || 'Complete real activities to generate this radar profile.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[260px_1fr] items-center gap-4">
            <div className="relative mx-auto w-full max-w-[260px]">
              <svg
                viewBox={`0 0 ${size} ${size}`}
                className="w-full h-auto overflow-visible"
                role="img"
                aria-label={`${title} radar chart`}
              >
                <title>{title}</title>
                <desc>
                  {axes
                    .map((a) => `${a.label}: ${a.available ? `${a.value}% (${a.rawDisplay})` : 'Not logged'}`)
                    .join(', ')}
                </desc>
                <defs>
                  <linearGradient id={`radar-fill-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={accentColor} stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#54D8FF" stopOpacity="0.14" />
                  </linearGradient>
                </defs>

                {[20, 40, 60, 80, 100].map((ring) => (
                  <polygon
                    key={ring}
                    points={toPolygonPoints(axes.map(() => ring))}
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.22)"
                    strokeWidth={ring === 100 ? '1.2' : '0.8'}
                  />
                ))}

                {axes.map((axis, i) => {
                  const outer = getPoint(i, 100);
                  const labelPt = getPoint(i, 122);
                  return (
                    <g key={axis.key}>
                      <line
                        x1={cx}
                        y1={cy}
                        x2={outer.x}
                        y2={outer.y}
                        stroke="rgba(148, 163, 184, 0.22)"
                        strokeWidth="0.9"
                      />
                      <text
                        x={labelPt.x}
                        y={labelPt.y}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize="10"
                        fontFamily="ui-monospace, SFMono-Regular, monospace"
                        fill="currentColor"
                        className={axis.available ? 'text-[var(--ff-text-secondary)]' : 'text-[var(--ff-text-muted)]'}
                      >
                        {axis.label}
                      </text>
                    </g>
                  );
                })}

                {previousPoints && (
                  <polygon
                    points={previousPoints}
                    fill="rgba(167, 139, 250, 0.1)"
                    stroke="rgba(167, 139, 250, 0.75)"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />
                )}

                <polygon
                  points={currentPoints}
                  fill={`url(#radar-fill-${uid})`}
                  stroke={accentColor}
                  strokeWidth="2"
                  className={reducedMotion ? undefined : 'sys-radar-polygon'}
                  style={{
                    transition: reducedMotion ? undefined : 'all 420ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />

                {axes.map((axis, i) => {
                  const pt = getPoint(i, axis.available ? axis.value : 0);
                  const isActive = activeIdx === i;
                  return (
                    <circle
                      key={axis.key}
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 5.5 : 4}
                      fill={axis.available ? (isActive ? '#35D39A' : '#54D8FF') : '#7187A5'}
                      stroke="#070D18"
                      strokeWidth="1.5"
                      tabIndex={0}
                      role="button"
                      aria-label={`${axis.label}: ${axis.available ? `${axis.value}% (${axis.rawDisplay})` : 'Not logged'}`}
                      onMouseEnter={() => setActiveIdx(i)}
                      onMouseLeave={() => setActiveIdx(null)}
                      onFocus={() => setActiveIdx(i)}
                      onBlur={() => setActiveIdx(null)}
                      onClick={() => setActiveIdx((prev) => (prev === i ? null : i))}
                      className="cursor-pointer outline-none"
                    />
                  );
                })}
              </svg>
            </div>

            <div className="space-y-2 text-xs">
              {activeAxis ? (
                <div className="p-3 rounded-xl border border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)]/30 space-y-1">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ff-accent-text)]">
                    {activeAxis.label} · {activeAxis.dateRange}
                  </div>
                  <div className="text-sm font-bold text-[var(--ff-text-primary)]">
                    {activeAxis.available ? `${activeAxis.value}% · ${activeAxis.rawDisplay}` : 'Not logged'}
                  </div>
                  <div className="text-[11px] text-[var(--ff-text-muted)]">
                    Source: {activeAxis.source} · Samples: {activeAxis.sampleCount}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--ff-text-secondary)]">
                    Formula: {activeAxis.formula}
                  </div>
                  {typeof activeAxis.previousValue === 'number' && (
                    <div className="font-mono text-[11px] text-[var(--ff-text-muted)]">
                      Previous: {activeAxis.previousValue}% ({activeAxis.previousRawDisplay}) · Delta:{' '}
                      {activeAxis.value - activeAxis.previousValue >= 0 ? '+' : ''}
                      {activeAxis.value - activeAxis.previousValue}%
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-[var(--ff-text-muted)]">
                  Hover, focus, or tap any radar node for exact unit, source, sample count, and formula.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {axes.map((axis, i) => (
                  <button
                    key={axis.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(i)}
                    onFocus={() => setActiveIdx(i)}
                    onClick={() => setActiveIdx(i)}
                    className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                      activeIdx === i
                        ? 'border-[var(--ff-accent)] bg-[var(--ff-accent-soft)]/30'
                        : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/30'
                    }`}
                  >
                    <span className="font-mono text-[11px] text-[var(--ff-text-secondary)]">{axis.label}</span>
                    <span className="font-mono text-[11px] font-bold text-[var(--ff-text-primary)]">
                      {axis.available ? `${axis.value}%` : 'N/A'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {showTable && (
            <div className="overflow-x-auto rounded-xl border border-[var(--ff-border-color)]">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-[var(--ff-surface-muted)]/50 font-mono text-[10px] uppercase text-[var(--ff-text-muted)]">
                  <tr>
                    <th className="px-2.5 py-1.5">Axis</th>
                    <th className="px-2.5 py-1.5">Raw</th>
                    <th className="px-2.5 py-1.5">Norm</th>
                    <th className="px-2.5 py-1.5">Samples</th>
                    <th className="px-2.5 py-1.5">Source &amp; Formula</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ff-border-color)]/60">
                  {axes.map((a) => (
                    <tr key={a.key}>
                      <td className="px-2.5 py-1.5 font-semibold text-[var(--ff-text-primary)]">{a.label}</td>
                      <td className="px-2.5 py-1.5 font-mono">{a.rawDisplay}</td>
                      <td className="px-2.5 py-1.5 font-mono">{a.available ? `${a.value}%` : 'N/A'}</td>
                      <td className="px-2.5 py-1.5 font-mono">{a.sampleCount}</td>
                      <td className="px-2.5 py-1.5 text-[var(--ff-text-muted)]">
                        {a.source} — {a.formula}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </SystemWindow>
  );
};
