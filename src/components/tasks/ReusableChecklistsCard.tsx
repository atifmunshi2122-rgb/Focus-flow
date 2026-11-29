import React, { useEffect, useState } from 'react';
import { CheckSquare, ClipboardList, Plus, RotateCcw, Square, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export interface ChecklistTemplate {
  id: string;
  title: string;
  items: Array<{ id: string; text: string; checked: boolean }>;
}

const DEFAULT_CHECKLISTS: ChecklistTemplate[] = [
  {
    id: 'chk_exam_hall',
    title: 'Exam Hall Kit',
    items: [
      { id: 'i1', text: 'Printed Admit Card', checked: false },
      { id: 'i2', text: 'College ID Card', checked: false },
      { id: 'i3', text: 'Scientific Calculator', checked: false },
      { id: 'i4', text: '2 Blue/Black Pens + Pencil', checked: false },
      { id: 'i5', text: 'Water Bottle + Analog Watch', checked: false },
    ],
  },
  {
    id: 'chk_travel',
    title: 'Hostel / Home Travel Pack',
    items: [
      { id: 't1', text: 'Laptop + Charger + Earbuds', checked: false },
      { id: 't2', text: 'Phone Powerbank & Cable', checked: false },
      { id: 't3', text: 'Room Keys & Wallet/ID', checked: false },
      { id: 't4', text: 'Clothes & Toiletries', checked: false },
    ],
  },
  {
    id: 'chk_viva',
    title: 'Lab Viva Checklist',
    items: [
      { id: 'v1', text: 'Signed Lab Record / File', checked: false },
      { id: 'v2', text: 'USB / GitHub Code Backup', checked: false },
      { id: 'v3', text: 'Core Viva Formulas Revised', checked: false },
    ],
  },
];

export const ReusableChecklistsCard: React.FC = () => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const storageKey = `ff_reusable_checklists_v1_${uid}`;

  const [lists, setLists] = useState<ChecklistTemplate[]>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_CHECKLISTS;
    } catch {
      return DEFAULT_CHECKLISTS;
    }
  });
  const [activeId, setActiveId] = useState<string>(lists[0]?.id || DEFAULT_CHECKLISTS[0].id);
  const [newItemText, setNewItemText] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(lists));
    } catch {
      // ignore
    }
  }, [storageKey, lists]);

  const activeList = lists.find((l) => l.id === activeId) || lists[0];
  const checkedCount = activeList ? activeList.items.filter((i) => i.checked).length : 0;

  const toggleItem = (itemId: string) => {
    if (!activeList) return;
    setLists((prev) =>
      prev.map((l) =>
        l.id === activeList.id
          ? {
              ...l,
              items: l.items.map((it) => (it.id === itemId ? { ...it, checked: !it.checked } : it)),
            }
          : l
      )
    );
  };

  const resetActiveList = () => {
    if (!activeList) return;
    setLists((prev) =>
      prev.map((l) =>
        l.id === activeList.id
          ? { ...l, items: l.items.map((it) => ({ ...it, checked: false })) }
          : l
      )
    );
    showToast(`Reset "${activeList.title}" checklist`, 'info');
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeList || !newItemText.trim()) return;
    setLists((prev) =>
      prev.map((l) =>
        l.id === activeList.id
          ? {
              ...l,
              items: [...l.items, { id: `it_${Date.now()}`, text: newItemText.trim(), checked: false }],
            }
          : l
      )
    );
    setNewItemText('');
  };

  return (
    <ThemeCard className="mt-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <ClipboardList className="w-4 h-4 text-emerald-400" />
            Reusable Exam-Hall &amp; Travel Checklists
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            1-click resettable packing &amp; exam-day kits so you never forget an admit card or charger
          </p>
        </div>
        {activeList && (
          <div className="flex items-center gap-2">
            <ThemeBadge tone={checkedCount === activeList.items.length ? 'success' : 'neutral'}>
              {checkedCount}/{activeList.items.length} Packed
            </ThemeBadge>
            <ThemeButton variant="secondary" size="xs" onClick={resetActiveList}>
              <RotateCcw className="w-3 h-3" /> Reset Kit
            </ThemeButton>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {lists.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => setActiveId(l.id)}
            className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              l.id === activeList?.id
                ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
            }`}
          >
            {l.title}
          </button>
        ))}
      </div>

      {activeList && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {activeList.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-xs"
              >
                <button
                  type="button"
                  onClick={() => toggleItem(item.id)}
                  className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer"
                >
                  {item.checked ? (
                    <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-[var(--ff-text-muted)] shrink-0" />
                  )}
                  <span className={`truncate ${item.checked ? 'line-through text-[var(--ff-text-muted)]' : 'text-[var(--ff-text-primary)]'}`}>
                    {item.text}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLists((prev) =>
                      prev.map((l) =>
                        l.id === activeList.id
                          ? { ...l, items: l.items.filter((x) => x.id !== item.id) }
                          : l
                      )
                    )
                  }
                  className="p-0.5 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                  aria-label={`Remove ${item.text}`}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddItem} className="flex gap-2">
            <ThemeInput
              placeholder={`Add item to ${activeList.title}...`}
              value={newItemText}
              onChange={(e) => setNewItemText(e.target.value)}
              className="text-xs flex-1"
            />
            <ThemeButton type="submit" variant="secondary" size="xs">
              <Plus className="w-3.5 h-3.5" /> Add
            </ThemeButton>
          </form>
        </div>
      )}
    </ThemeCard>
  );
};

