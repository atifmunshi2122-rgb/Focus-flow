/**
 * Deterministic 3-Column Cashflow Sankey Layout Engine (Zero AI, Zero Dependencies)
 * Computes mathematically proportional nodes and smooth cubic Bezier ribbon paths
 * from FinanceSummaryData for interactive SVG rendering.
 */

import type { FinanceSummaryData } from '../types/index.ts';

export type SankeyColumn = 0 | 1 | 2;

export interface SankeyNode {
  id: string;
  label: string;
  sublabel?: string;
  column: SankeyColumn;
  valuePaise: number;
  pctOfTotal: number;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SankeyLink {
  id: string;
  sourceId: string;
  targetId: string;
  sourceLabel: string;
  targetLabel: string;
  valuePaise: number;
  pctOfTotal: number;
  sourceColor: string;
  targetColor: string;
  path: string;
  thickness: number;
}

export interface SankeyGraph {
  width: number;
  height: number;
  totalVolumePaise: number;
  savingsRatePct: number;
  isDeficit: boolean;
  topCategoryName: string | null;
  topCategoryPaise: number;
  nodes: SankeyNode[];
  links: SankeyLink[];
}

export interface SankeyBuildOptions {
  width?: number;
  height?: number;
  maxCategories?: number;
  mode?: 'full' | 'expenses_only';
}

const DEFAULT_WIDTH = 880;
const DEFAULT_HEIGHT = 340;
const NODE_WIDTH = 14;
const PAD_X = 148;
const PAD_TOP = 24;
const PAD_BOTTOM = 24;
const NODE_GAP = 14;
const MIN_NODE_HEIGHT = 12;

interface RawNode {
  id: string;
  label: string;
  sublabel?: string;
  column: SankeyColumn;
  valuePaise: number;
  color: string;
}

interface RawLink {
  sourceId: string;
  targetId: string;
  valuePaise: number;
}

function buildRibbonPath(
  x0: number,
  y0Top: number,
  y0Bot: number,
  x1: number,
  y1Top: number,
  y1Bot: number
): string {
  const dx = x1 - x0;
  const cx1 = x0 + dx * 0.45;
  const cx2 = x1 - dx * 0.45;
  return [
    `M ${x0.toFixed(2)} ${y0Top.toFixed(2)}`,
    `C ${cx1.toFixed(2)} ${y0Top.toFixed(2)}, ${cx2.toFixed(2)} ${y1Top.toFixed(2)}, ${x1.toFixed(2)} ${y1Top.toFixed(2)}`,
    `L ${x1.toFixed(2)} ${y1Bot.toFixed(2)}`,
    `C ${cx2.toFixed(2)} ${y1Bot.toFixed(2)}, ${cx1.toFixed(2)} ${y0Bot.toFixed(2)}, ${x0.toFixed(2)} ${y0Bot.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function buildMoneyFlowSankey(
  data: FinanceSummaryData,
  options: SankeyBuildOptions = {}
): SankeyGraph {
  const width = options.width ?? DEFAULT_WIDTH;
  const height = options.height ?? DEFAULT_HEIGHT;
  const maxCategories = options.maxCategories ?? 6;
  const mode = options.mode ?? 'full';

  const income = Math.max(0, Math.round(data.totalIncomePaise || 0));
  const expense = Math.max(0, Math.round(data.totalExpensePaise || 0));
  const fixedExp = Math.max(0, Math.round(data.fixedExpensesPaise || 0));
  const variableExp = Math.max(0, Math.round(data.variableExpensesPaise || 0));

  const sortedCategories = [...(data.categoryBreakdown || [])]
    .filter((c) => (c.amountPaise || 0) > 0)
    .sort((a, b) => b.amountPaise - a.amountPaise);

  const topCategoryName = sortedCategories[0]?.name ?? null;
  const topCategoryPaise = sortedCategories[0]?.amountPaise ?? 0;

  // Group trailing categories into "Other Categories" to keep visual clarity crisp
  const displayedCategories: Array<{ id: string; name: string; color: string; amountPaise: number }> = [];
  if (sortedCategories.length <= maxCategories) {
    sortedCategories.forEach((c, i) => {
      displayedCategories.push({
        id: `cat_${i}_${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        name: c.name,
        color: c.color || '#6366f1',
        amountPaise: Math.round(c.amountPaise),
      });
    });
  } else {
    sortedCategories.slice(0, maxCategories - 1).forEach((c, i) => {
      displayedCategories.push({
        id: `cat_${i}_${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        name: c.name,
        color: c.color || '#6366f1',
        amountPaise: Math.round(c.amountPaise),
      });
    });
    const otherSum = sortedCategories
      .slice(maxCategories - 1)
      .reduce((sum, c) => sum + Math.round(c.amountPaise), 0);
    if (otherSum > 0) {
      displayedCategories.push({
        id: 'cat_other',
        name: `Other (${sortedCategories.length - (maxCategories - 1)})`,
        color: '#64748b',
        amountPaise: otherSum,
      });
    }
  }

  const effectiveMode: 'full' | 'expenses_only' =
    mode === 'expenses_only' || (income === 0 && expense > 0) ? 'expenses_only' : 'full';

  const totalVolumePaise =
    effectiveMode === 'expenses_only' ? expense : Math.max(income, expense);

  const savingsRatePct =
    income > 0 ? Math.max(0, Math.round(((income - expense) / income) * 1000) / 10) : 0;
  const isDeficit = expense > income && income > 0;

  if (totalVolumePaise <= 0) {
    return {
      width,
      height,
      totalVolumePaise: 0,
      savingsRatePct: 0,
      isDeficit: false,
      topCategoryName,
      topCategoryPaise,
      nodes: [],
      links: [],
    };
  }

  const rawNodes: RawNode[] = [];
  const rawLinks: RawLink[] = [];

  if (effectiveMode === 'expenses_only') {
    // Column 0: Total Outflow
    rawNodes.push({
      id: 'src_outflow',
      label: 'Total Spending',
      sublabel: 'Selected Period',
      column: 0,
      valuePaise: expense,
      color: '#f43f5e',
    });

    // Column 1: Fixed vs Variable
    const midTotal = fixedExp + variableExp;
    const hasSplit = fixedExp > 0 && variableExp > 0;
    if (hasSplit) {
      rawNodes.push({
        id: 'mid_fixed',
        label: 'Fixed Bills',
        column: 1,
        valuePaise: fixedExp,
        color: '#6366f1',
      });
      rawNodes.push({
        id: 'mid_variable',
        label: 'Variable Spend',
        column: 1,
        valuePaise: variableExp,
        color: '#f59e0b',
      });
      rawLinks.push({ sourceId: 'src_outflow', targetId: 'mid_fixed', valuePaise: fixedExp });
      rawLinks.push({ sourceId: 'src_outflow', targetId: 'mid_variable', valuePaise: variableExp });

      // Distribute categories proportionally across Fixed & Variable to preserve exact conservation
      for (const cat of displayedCategories) {
        rawNodes.push({
          id: cat.id,
          label: cat.name,
          column: 2,
          valuePaise: cat.amountPaise,
          color: cat.color,
        });
        const fixedShare = Math.round((cat.amountPaise * fixedExp) / midTotal);
        const varShare = cat.amountPaise - fixedShare;
        if (fixedShare > 0) {
          rawLinks.push({ sourceId: 'mid_fixed', targetId: cat.id, valuePaise: fixedShare });
        }
        if (varShare > 0) {
          rawLinks.push({ sourceId: 'mid_variable', targetId: cat.id, valuePaise: varShare });
        }
      }
    } else {
      rawNodes.push({
        id: 'mid_expenses',
        label: fixedExp > 0 ? 'Fixed Bills' : 'Expenses',
        column: 1,
        valuePaise: expense,
        color: '#f97316',
      });
      rawLinks.push({ sourceId: 'src_outflow', targetId: 'mid_expenses', valuePaise: expense });
      for (const cat of displayedCategories) {
        rawNodes.push({
          id: cat.id,
          label: cat.name,
          column: 2,
          valuePaise: cat.amountPaise,
          color: cat.color,
        });
        rawLinks.push({ sourceId: 'mid_expenses', targetId: cat.id, valuePaise: cat.amountPaise });
      }
    }
  } else {
    // Full Cashflow Mode: Income (+ Deficit if overspent) -> Outflow / Net Savings -> Categories / Retained
    if (income > 0) {
      rawNodes.push({
        id: 'src_income',
        label: 'Total Income',
        sublabel: 'Inflow',
        column: 0,
        valuePaise: income,
        color: '#10b981',
      });
    }
    const deficit = Math.max(0, expense - income);
    if (deficit > 0) {
      rawNodes.push({
        id: 'src_deficit',
        label: 'Reserve Drawdown',
        sublabel: 'Overspend',
        column: 0,
        valuePaise: deficit,
        color: '#f43f5e',
      });
    }

    const surplus = Math.max(0, income - expense);

    if (expense > 0) {
      const fixedPct = expense > 0 ? Math.round((fixedExp / expense) * 100) : 0;
      rawNodes.push({
        id: 'mid_expenses',
        label: 'Total Expenses',
        sublabel: fixedExp > 0 ? `${fixedPct}% fixed` : 'Variable',
        column: 1,
        valuePaise: expense,
        color: '#f97316',
      });

      const fromIncomeToExp = Math.min(income, expense);
      if (fromIncomeToExp > 0) {
        rawLinks.push({
          sourceId: 'src_income',
          targetId: 'mid_expenses',
          valuePaise: fromIncomeToExp,
        });
      }
      if (deficit > 0) {
        rawLinks.push({
          sourceId: 'src_deficit',
          targetId: 'mid_expenses',
          valuePaise: deficit,
        });
      }

      if (displayedCategories.length > 0) {
        for (const cat of displayedCategories) {
          rawNodes.push({
            id: cat.id,
            label: cat.name,
            column: 2,
            valuePaise: cat.amountPaise,
            color: cat.color,
          });
          rawLinks.push({
            sourceId: 'mid_expenses',
            targetId: cat.id,
            valuePaise: cat.amountPaise,
          });
        }
      } else {
        rawNodes.push({
          id: 'cat_uncategorized',
          label: 'General Spend',
          column: 2,
          valuePaise: expense,
          color: '#f97316',
        });
        rawLinks.push({
          sourceId: 'mid_expenses',
          targetId: 'cat_uncategorized',
          valuePaise: expense,
        });
      }
    }

    if (surplus > 0) {
      rawNodes.push({
        id: 'mid_savings',
        label: 'Net Savings',
        sublabel: `${savingsRatePct}% rate`,
        column: 1,
        valuePaise: surplus,
        color: '#10b981',
      });
      rawLinks.push({
        sourceId: 'src_income',
        targetId: 'mid_savings',
        valuePaise: surplus,
      });

      rawNodes.push({
        id: 'dst_retained',
        label: 'Retained Surplus',
        sublabel: 'Available Balance',
        column: 2,
        valuePaise: surplus,
        color: '#14b8a6',
      });
      rawLinks.push({
        sourceId: 'mid_savings',
        targetId: 'dst_retained',
        valuePaise: surplus,
      });
    }
  }

  // Compute column X coordinates
  const innerWidth = width - PAD_X * 2 - NODE_WIDTH;
  const colX: Record<SankeyColumn, number> = {
    0: PAD_X,
    1: PAD_X + innerWidth * 0.48,
    2: PAD_X + innerWidth,
  };

  const innerHeight = height - PAD_TOP - PAD_BOTTOM;

  // Position nodes column-by-column
  const nodeMap = new Map<string, SankeyNode>();
  for (const col of [0, 1, 2] as const) {
    const colRaw = rawNodes.filter((n) => n.column === col);
    if (colRaw.length === 0) continue;

    const totalGaps = Math.max(0, colRaw.length - 1) * NODE_GAP;
    const availableH = Math.max(40, innerHeight - totalGaps);
    const colSum = colRaw.reduce((s, n) => s + n.valuePaise, 0) || 1;

    // First pass: proportional heights with minimum visual floor
    const prelimHeights = colRaw.map((n) =>
      Math.max(MIN_NODE_HEIGHT, (n.valuePaise / colSum) * availableH)
    );
    const prelimTotal = prelimHeights.reduce((s, h) => s + h, 0);
    const scale = prelimTotal > availableH ? availableH / prelimTotal : 1;
    const finalHeights = prelimHeights.map((h) => h * scale);

    const usedHeight = finalHeights.reduce((s, h) => s + h, 0) + totalGaps;
    let cursorY = PAD_TOP + (innerHeight - usedHeight) / 2;

    colRaw.forEach((n, idx) => {
      const h = finalHeights[idx];
      const node: SankeyNode = {
        ...n,
        pctOfTotal: Math.round((n.valuePaise / totalVolumePaise) * 1000) / 10,
        x: colX[col],
        y: cursorY,
        width: NODE_WIDTH,
        height: h,
      };
      nodeMap.set(n.id, node);
      cursorY += h + NODE_GAP;
    });
  }

  // Track vertical offsets for outgoing/incoming links on each node
  const outOffset = new Map<string, number>();
  const inOffset = new Map<string, number>();

  const outTotals = new Map<string, number>();
  const inTotals = new Map<string, number>();
  for (const l of rawLinks) {
    outTotals.set(l.sourceId, (outTotals.get(l.sourceId) || 0) + l.valuePaise);
    inTotals.set(l.targetId, (inTotals.get(l.targetId) || 0) + l.valuePaise);
  }

  const links: SankeyLink[] = [];
  rawLinks.forEach((l, idx) => {
    const src = nodeMap.get(l.sourceId);
    const dst = nodeMap.get(l.targetId);
    if (!src || !dst || l.valuePaise <= 0) return;

    const srcTotal = outTotals.get(src.id) || src.valuePaise || 1;
    const dstTotal = inTotals.get(dst.id) || dst.valuePaise || 1;

    const hSrc = (l.valuePaise / srcTotal) * src.height;
    const hDst = (l.valuePaise / dstTotal) * dst.height;

    const curOut = outOffset.get(src.id) || 0;
    const curIn = inOffset.get(dst.id) || 0;

    const y0Top = src.y + curOut;
    const y0Bot = y0Top + hSrc;
    const y1Top = dst.y + curIn;
    const y1Bot = y1Top + hDst;

    outOffset.set(src.id, curOut + hSrc);
    inOffset.set(dst.id, curIn + hDst);

    links.push({
      id: `lnk_${idx}_${src.id}_${dst.id}`,
      sourceId: src.id,
      targetId: dst.id,
      sourceLabel: src.label,
      targetLabel: dst.label,
      valuePaise: l.valuePaise,
      pctOfTotal: Math.round((l.valuePaise / totalVolumePaise) * 1000) / 10,
      sourceColor: src.color,
      targetColor: dst.color,
      path: buildRibbonPath(src.x + src.width, y0Top, y0Bot, dst.x, y1Top, y1Bot),
      thickness: Math.min(hSrc, hDst),
    });
  });

  return {
    width,
    height,
    totalVolumePaise,
    savingsRatePct,
    isDeficit,
    topCategoryName,
    topCategoryPaise,
    nodes: Array.from(nodeMap.values()),
    links,
  };
}

/**
 * Given a hovered/selected node or link ID, returns the full upstream & downstream
 * connected node IDs and link IDs so unrelated streams can be smoothly dimmed.
 */
export function getConnectedSankeySubset(
  graph: SankeyGraph,
  activeNodeId: string | null,
  activeLinkId: string | null
): { nodeIds: Set<string>; linkIds: Set<string> } {
  const nodeIds = new Set<string>();
  const linkIds = new Set<string>();

  if (activeLinkId) {
    const link = graph.links.find((l) => l.id === activeLinkId);
    if (!link) return { nodeIds, linkIds };
    linkIds.add(link.id);
    nodeIds.add(link.sourceId);
    nodeIds.add(link.targetId);

    // Walk upstream from source and downstream from target
    for (const l of graph.links) {
      if (l.targetId === link.sourceId) {
        linkIds.add(l.id);
        nodeIds.add(l.sourceId);
      }
      if (l.sourceId === link.targetId) {
        linkIds.add(l.id);
        nodeIds.add(l.targetId);
      }
    }
    return { nodeIds, linkIds };
  }

  if (activeNodeId) {
    nodeIds.add(activeNodeId);
    // BFS forward
    const fwdQueue = [activeNodeId];
    while (fwdQueue.length > 0) {
      const cur = fwdQueue.shift()!;
      for (const l of graph.links) {
        if (l.sourceId === cur && !linkIds.has(l.id)) {
          linkIds.add(l.id);
          if (!nodeIds.has(l.targetId)) {
            nodeIds.add(l.targetId);
            fwdQueue.push(l.targetId);
          }
        }
      }
    }
    // BFS backward
    const bwdQueue = [activeNodeId];
    while (bwdQueue.length > 0) {
      const cur = bwdQueue.shift()!;
      for (const l of graph.links) {
        if (l.targetId === cur && !linkIds.has(l.id)) {
          linkIds.add(l.id);
          if (!nodeIds.has(l.sourceId)) {
            nodeIds.add(l.sourceId);
            bwdQueue.push(l.sourceId);
          }
        }
      }
    }
  }

  return { nodeIds, linkIds };
}
