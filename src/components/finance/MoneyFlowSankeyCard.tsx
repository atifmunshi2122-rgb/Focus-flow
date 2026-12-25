import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { GitBranch, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import type { FinanceSummaryData } from '../../types/index.ts';
import { formatCurrency } from '../../lib/currency.ts';
import {
  buildMoneyFlowSankey,
  getConnectedSankeySubset,
  type SankeyLink,
  type SankeyNode,
} from '../../lib/sankeyFlowEngine.ts';
import { ThemeCard } from '../ui/ThemePrimitives.tsx';
import { EmptyStateIllustration, useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { MOTION_EASING } from '../../theme/motionTokens.ts';

interface MoneyFlowSankeyCardProps {
  data: FinanceSummaryData;
}

export const MoneyFlowSankeyCard: React.FC<MoneyFlowSankeyCardProps> = ({ data }) => {
  const { currency } = useApp();
  const { isDisabled } = useMotionPreferences();

  const [mode, setMode] = useState<'full' | 'expenses_only'>('full');
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [activeLinkId, setActiveLinkId] = useState<string | null>(null);

  const graph = useMemo(
    () => buildMoneyFlowSankey(data, { width: 880, height: 340, maxCategories: 6, mode }),
    [data, mode]
  );

  const hasSelection = Boolean(activeNodeId || activeLinkId);
  const highlight = useMemo(
    () => getConnectedSankeySubset(graph, activeNodeId, activeLinkId),
    [graph, activeNodeId, activeLinkId]
  );

  const activeNode: SankeyNode | null = useMemo(
    () => (activeNodeId ? graph.nodes.find((n) => n.id === activeNodeId) || null : null),
    [graph.nodes, activeNodeId]
  );

  const activeLink: SankeyLink | null = useMemo(
    () => (activeLinkId ? graph.links.find((l) => l.id === activeLinkId) || null : null),
    [graph.links, activeLinkId]
  );

  const clearHover = () => {
    setActiveNodeId(null);
    setActiveLinkId(null);
  };

  return (
    <ThemeCard className="overflow-hidden">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: 'var(--ff-accent-soft)',
              color: 'var(--ff-accent-text)',
            }}
          >
            <GitBranch className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Money-Flow Sankey
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/12 text-emerald-400 border border-emerald-500/25">
                <Sparkles className="w-2.5 h-2.5" />
                Live Cashflow
              </span>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Hover or tap any stream to trace where every rupee flows.
            </p>
          </div>
        </div>

        {/* Mode Toggle */}
        <div className="inline-flex items-center p-0.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] self-start sm:self-auto">
          {(
            [
              { id: 'full', label: 'Full Cashflow' },
              { id: 'expenses_only', label: 'Spending Split' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                clearHover();
              }}
              className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                mode === tab.id
                  ? 'bg-[var(--ff-accent)] text-white shadow-xs'
                  : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Inspection HUD Strip */}
      <div className="mb-3 min-h-[36px] px-3 py-2 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] flex flex-wrap items-center justify-between gap-2 text-xs">
        {activeLink ? (
          <>
            <div className="flex items-center gap-2 font-semibold text-[var(--ff-text-primary)]">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: activeLink.targetColor }}
              />
              <span>
                {activeLink.sourceLabel} → {activeLink.targetLabel}
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono tabular-nums">
              <span className="font-bold text-[var(--ff-text-primary)]">
                {formatCurrency(activeLink.valuePaise, currency)}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--ff-surface-muted)] text-[var(--ff-accent-text)] font-semibold">
                {activeLink.pctOfTotal}% of flow
              </span>
            </div>
          </>
        ) : activeNode ? (
          <>
            <div className="flex items-center gap-2 font-semibold text-[var(--ff-text-primary)]">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: activeNode.color }}
              />
              <span>{activeNode.label}</span>
              {activeNode.sublabel && (
                <span className="text-[11px] font-normal text-[var(--ff-text-muted)]">
                  ({activeNode.sublabel})
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 font-mono tabular-nums">
              <span className="font-bold text-[var(--ff-text-primary)]">
                {formatCurrency(activeNode.valuePaise, currency)}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--ff-surface-muted)] text-[var(--ff-accent-text)] font-semibold">
                {activeNode.pctOfTotal}% share
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 text-[var(--ff-text-muted)]">
              {graph.isDeficit ? (
                <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
              ) : (
                <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>
                {graph.totalVolumePaise > 0
                  ? graph.isDeficit
                    ? 'Expenses exceeded income in this period — reserve drawdown highlighted.'
                    : `Retaining ${graph.savingsRatePct}% of income as net surplus.`
                  : 'Add income or expenses to visualize your cashflow streams.'}
              </span>
            </div>
            {graph.topCategoryName && (
              <span className="text-[11px] font-mono text-[var(--ff-text-secondary)]">
                Top drain:{' '}
                <strong className="text-[var(--ff-text-primary)]">
                  {graph.topCategoryName} ({formatCurrency(graph.topCategoryPaise, currency)})
                </strong>
              </span>
            )}
          </>
        )}
      </div>

      {/* SVG Sankey Canvas */}
      {graph.nodes.length === 0 ? (
        <EmptyStateIllustration
          icon={<GitBranch className="w-6 h-6" />}
          title="No cashflow data in selected range"
          description="Log income or expense transactions to generate your interactive Sankey money flow."
        />
      ) : (
        <div
          className="w-full overflow-x-auto pb-1"
          onMouseLeave={clearHover}
        >
          <svg
            viewBox={`0 0 ${graph.width} ${graph.height}`}
            className="w-full min-w-[600px] h-auto select-none"
            role="img"
            aria-label="Interactive Money-Flow Sankey Diagram"
          >
            <defs>
              {graph.links.map((link) => (
                <linearGradient
                  key={`grad-${link.id}`}
                  id={`sankey-grad-${link.id}`}
                  x1="0%"
                  y1="0%"
                  x2="100%"
                  y2="0%"
                >
                  <stop offset="0%" stopColor={link.sourceColor} stopOpacity="0.65" />
                  <stop offset="100%" stopColor={link.targetColor} stopOpacity="0.65" />
                </linearGradient>
              ))}
            </defs>

            {/* Column Titles */}
            <text
              x={148}
              y={14}
              textAnchor="end"
              dx={-10}
              className="fill-[var(--ff-text-muted)] text-[10px] font-semibold uppercase tracking-wider"
            >
              {mode === 'expenses_only' ? 'Total Outflow' : 'Inflow'}
            </text>
            <text
              x={graph.width / 2}
              y={14}
              textAnchor="middle"
              className="fill-[var(--ff-text-muted)] text-[10px] font-semibold uppercase tracking-wider"
            >
              Allocation
            </text>
            <text
              x={graph.width - 148}
              y={14}
              textAnchor="start"
              dx={10}
              className="fill-[var(--ff-text-muted)] text-[10px] font-semibold uppercase tracking-wider"
            >
              Destinations
            </text>

            {/* Ribbon Links */}
            <g>
              {graph.links.map((link, idx) => {
                const isHighlighted = !hasSelection || highlight.linkIds.has(link.id);
                const isExact = activeLinkId === link.id;
                return (
                  <motion.path
                    key={link.id}
                    d={link.path}
                    fill={`url(#sankey-grad-${link.id})`}
                    initial={isDisabled ? false : { opacity: 0 }}
                    animate={{
                      opacity: isExact ? 0.92 : isHighlighted ? 0.52 : 0.1,
                    }}
                    transition={{
                      duration: isDisabled ? 0.01 : 0.3,
                      delay: isDisabled || hasSelection ? 0 : idx * 0.025,
                      ease: MOTION_EASING.decelerate,
                    }}
                    className="cursor-pointer transition-opacity"
                    onMouseEnter={() => {
                      setActiveNodeId(null);
                      setActiveLinkId(link.id);
                    }}
                    onClick={() => {
                      setActiveNodeId(null);
                      setActiveLinkId((prev) => (prev === link.id ? null : link.id));
                    }}
                  />
                );
              })}
            </g>

            {/* Nodes + Labels */}
            <g>
              {graph.nodes.map((node) => {
                const isHighlighted = !hasSelection || highlight.nodeIds.has(node.id);
                const labelOnLeft = node.column === 0;
                const labelOnRight = node.column === 2;
                const labelX = labelOnLeft
                  ? node.x - 10
                  : labelOnRight
                  ? node.x + node.width + 10
                  : node.x + node.width / 2;
                const labelY =
                  node.column === 1
                    ? Math.max(28, node.y - 6)
                    : node.y + node.height / 2;
                const textAnchor = labelOnLeft ? 'end' : labelOnRight ? 'start' : 'middle';
                const truncatedLabel =
                  node.label.length > 18 ? `${node.label.slice(0, 17)}…` : node.label;

                return (
                  <g
                    key={node.id}
                    className="cursor-pointer"
                    style={{
                      opacity: isHighlighted ? 1 : 0.25,
                      transition: 'opacity 180ms ease',
                    }}
                    onMouseEnter={() => {
                      setActiveLinkId(null);
                      setActiveNodeId(node.id);
                    }}
                    onClick={() => {
                      setActiveLinkId(null);
                      setActiveNodeId((prev) => (prev === node.id ? null : node.id));
                    }}
                  >
                    <rect
                      x={node.x}
                      y={node.y}
                      width={node.width}
                      height={node.height}
                      rx={4}
                      fill={node.color}
                      stroke="rgba(255,255,255,0.18)"
                      strokeWidth={1}
                    />
                    <text
                      x={labelX}
                      y={node.column === 1 ? labelY : labelY - 4}
                      textAnchor={textAnchor}
                      className="fill-[var(--ff-text-primary)] text-[11px] font-semibold"
                    >
                      {truncatedLabel}
                    </text>
                    <text
                      x={labelX}
                      y={node.column === 1 ? node.y + node.height + 13 : labelY + 10}
                      textAnchor={textAnchor}
                      className="fill-[var(--ff-text-muted)] text-[10px] font-mono"
                    >
                      {formatCurrency(node.valuePaise, currency)} ({node.pctOfTotal}%)
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      )}
    </ThemeCard>
  );
};
