import React, { useEffect, useRef, useState } from 'react';
import { GitBranch, Link2, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput, ThemeSelect } from '../ui/ThemePrimitives.tsx';

export type ConceptMastery = 'weak' | 'moderate' | 'strong';

export interface MindMapNode {
  id: string;
  label: string;
  x: number;
  y: number;
  mastery: ConceptMastery;
}

export interface MindMapEdge {
  id: string;
  from: string;
  to: string;
}

interface MindMapState {
  nodes: MindMapNode[];
  edges: MindMapEdge[];
}

const DEFAULT_MINDMAP: MindMapState = {
  nodes: [
    { id: 'n1', label: 'OS & Concurrency', x: 180, y: 40, mastery: 'strong' },
    { id: 'n2', label: 'Deadlocks (Coffman)', x: 60, y: 150, mastery: 'moderate' },
    { id: 'n3', label: 'Virtual Memory & TLB', x: 300, y: 150, mastery: 'weak' },
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n2' },
    { id: 'e2', from: 'n1', to: 'n3' },
  ],
};

const MASTERY_STYLES: Record<ConceptMastery, string> = {
  weak: 'bg-rose-500/20 border-rose-400/60 text-rose-200',
  moderate: 'bg-amber-500/20 border-amber-400/60 text-amber-200',
  strong: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200',
};

export const ConceptMindMapCanvas: React.FC = () => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const storageKey = `ff_concept_mindmap_v1_${uid}`;

  const [mapState, setMapState] = useState<MindMapState>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : DEFAULT_MINDMAP;
    } catch {
      return DEFAULT_MINDMAP;
    }
  });
  const [label, setLabel] = useState('');
  const [mastery, setMastery] = useState<ConceptMastery>('moderate');
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const draggingRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(mapState));
    } catch {
      // ignore
    }
  }, [storageKey, mapState]);

  const handleAddNode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    const next: MindMapNode = {
      id: `n_${Date.now()}`,
      label: label.trim(),
      x: 40 + ((mapState.nodes.length * 55) % 340),
      y: 40 + ((mapState.nodes.length * 40) % 180),
      mastery,
    };
    setMapState((prev) => ({ ...prev, nodes: [...prev.nodes, next] }));
    setLabel('');
  };

  const handleNodePointerDown = (e: React.PointerEvent, node: MindMapNode) => {
    if (connectFromId) {
      if (connectFromId !== node.id) {
        const exists = mapState.edges.some(
          (edge) =>
            (edge.from === connectFromId && edge.to === node.id) ||
            (edge.from === node.id && edge.to === connectFromId)
        );
        if (!exists) {
          setMapState((prev) => ({
            ...prev,
            edges: [...prev.edges, { id: `e_${Date.now()}`, from: connectFromId, to: node.id }],
          }));
        }
      }
      setConnectFromId(null);
      return;
    }
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    draggingRef.current = {
      id: node.id,
      offsetX: e.clientX - rect.left - node.x,
      offsetY: e.clientY - rect.top - node.y,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    const drag = draggingRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!drag || !rect) return;
    const nextX = Math.max(8, Math.min(rect.width - 140, e.clientX - rect.left - drag.offsetX));
    const nextY = Math.max(8, Math.min(rect.height - 48, e.clientY - rect.top - drag.offsetY));
    setMapState((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === drag.id ? { ...n, x: Math.round(nextX), y: Math.round(nextY) } : n)),
    }));
  };

  const handleCanvasPointerUp = () => {
    draggingRef.current = null;
  };

  const cycleMastery = (id: string) => {
    const order: ConceptMastery[] = ['weak', 'moderate', 'strong'];
    setMapState((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== id) return n;
        const next = order[(order.indexOf(n.mastery) + 1) % order.length];
        return { ...n, mastery: next };
      }),
    }));
  };

  const deleteNode = (id: string) => {
    setMapState((prev) => ({
      nodes: prev.nodes.filter((n) => n.id !== id),
      edges: prev.edges.filter((e) => e.from !== id && e.to !== id),
    }));
  };

  return (
    <ThemeCard className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <GitBranch className="w-4 h-4 text-emerald-400" />
            Offline Concept Mind-Map Canvas
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Drag nodes to organize topics, click link icon to draw arrows, and double-click a node to toggle Weak / Moderate / Strong
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <ThemeBadge tone="danger">Weak</ThemeBadge>
          <ThemeBadge tone="warning">Moderate</ThemeBadge>
          <ThemeBadge tone="success">Strong</ThemeBadge>
        </div>
      </div>

      <form onSubmit={handleAddNode} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <ThemeInput
          placeholder="Concept node (e.g., B+ Trees)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="text-xs sm:col-span-2"
        />
        <ThemeSelect
          value={mastery}
          onChange={(e) => setMastery(e.target.value as ConceptMastery)}
          className="text-xs"
        >
          <option value="weak">Weak (Rose)</option>
          <option value="moderate">Moderate (Amber)</option>
          <option value="strong">Strong (Emerald)</option>
        </ThemeSelect>
        <ThemeButton type="submit" variant="primary" size="sm" className="justify-center">
          <Plus className="w-3.5 h-3.5" /> Add Node
        </ThemeButton>
      </form>

      {connectFromId && (
        <div className="text-xs text-indigo-300 bg-indigo-500/10 border border-indigo-500/30 rounded-lg px-3 py-1.5 flex items-center justify-between">
          <span>Click another node to connect an arrow...</span>
          <button type="button" onClick={() => setConnectFromId(null)} className="underline cursor-pointer">
            Cancel
          </button>
        </div>
      )}

      <div
        ref={canvasRef}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerLeave={handleCanvasPointerUp}
        className="relative w-full h-72 rounded-2xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] overflow-hidden select-none touch-none"
      >
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          <defs>
            <marker id="ff-mindmap-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8 Z" fill="rgba(148,163,184,0.75)" />
            </marker>
          </defs>
          {mapState.edges.map((edge) => {
            const from = mapState.nodes.find((n) => n.id === edge.from);
            const to = mapState.nodes.find((n) => n.id === edge.to);
            if (!from || !to) return null;
            return (
              <line
                key={edge.id}
                x1={from.x + 65}
                y1={from.y + 18}
                x2={to.x + 65}
                y2={to.y + 18}
                stroke="rgba(148,163,184,0.55)"
                strokeWidth="2"
                markerEnd="url(#ff-mindmap-arrow)"
              />
            );
          })}
        </svg>

        {mapState.nodes.map((node) => (
          <div
            key={node.id}
            onPointerDown={(e) => handleNodePointerDown(e, node)}
            onDoubleClick={() => cycleMastery(node.id)}
            style={{ left: node.x, top: node.y }}
            className={`absolute px-2.5 py-1.5 rounded-xl border text-xs font-bold shadow-sm cursor-grab active:cursor-grabbing flex items-center gap-1.5 max-w-[170px] ${MASTERY_STYLES[node.mastery]} ${
              connectFromId === node.id ? 'ring-2 ring-indigo-400' : ''
            }`}
          >
            <span className="truncate">{node.label}</span>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                setConnectFromId(node.id);
                showToast(`Select target node to link from "${node.label}"`, 'info');
              }}
              className="p-0.5 rounded hover:bg-black/20 cursor-pointer shrink-0"
              title="Connect arrow to another node"
              aria-label={`Link from ${node.label}`}
            >
              <Link2 className="w-3 h-3" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => deleteNode(node.id)}
              className="p-0.5 rounded hover:bg-black/20 cursor-pointer shrink-0"
              title="Remove node"
              aria-label={`Delete ${node.label}`}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>
    </ThemeCard>
  );
};

