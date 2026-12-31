import React, { useRef } from 'react';
import {
  BarChart3,
  Clock,
  Dumbbell,
  Shield,
  ShoppingBag,
  Swords,
  User,
} from 'lucide-react';

export type PrimarySystemTab =
  | 'home'
  | 'train'
  | 'boss'
  | 'focus'
  | 'store'
  | 'stats'
  | 'profile';

export const PRIMARY_SYSTEM_TABS: Array<{
  id: PrimarySystemTab;
  label: string;
  ariaLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'home', label: 'HOME', ariaLabel: 'Home Dashboard', icon: Shield },
  { id: 'train', label: 'TRAIN', ariaLabel: 'Training and Workouts', icon: Dumbbell },
  { id: 'boss', label: 'BOSS', ariaLabel: 'Boss Arena, Dungeons, and Journey', icon: Swords },
  { id: 'focus', label: 'FOCUS', ariaLabel: 'Focus Timer', icon: Clock },
  { id: 'store', label: 'STORE', ariaLabel: 'System Store and Inventory', icon: ShoppingBag },
  { id: 'stats', label: 'STATS', ariaLabel: 'Analytics, Achievements, and Community', icon: BarChart3 },
  { id: 'profile', label: 'PROFILE', ariaLabel: 'Hunter Profile and Settings', icon: User },
];

interface SystemPrimaryNavProps {
  activeTab: PrimarySystemTab;
  accentColor: string;
  onSelect: (tab: PrimarySystemTab) => void;
  reducedMotion?: boolean;
}

export const SystemPrimaryNav: React.FC<SystemPrimaryNavProps> = ({
  activeTab,
  accentColor,
  onSelect,
  reducedMotion = false,
}) => {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % PRIMARY_SYSTEM_TABS.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + PRIMARY_SYSTEM_TABS.length) % PRIMARY_SYSTEM_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = PRIMARY_SYSTEM_TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const target = PRIMARY_SYSTEM_TABS[nextIdx];
      onSelect(target.id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <nav
      aria-label="THE SYSTEM primary navigation"
      className="w-full rounded-xl border p-1 overflow-x-auto snap-x snap-mandatory"
      style={{
        backgroundColor: 'rgba(8, 13, 24, 0.92)',
        borderColor: '#1e293f',
      }}
    >
      <div role="tablist" aria-orientation="horizontal" className="flex items-center gap-1 min-w-max sm:min-w-0">
        {PRIMARY_SYSTEM_TABS.map((tab, idx) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={tab.ariaLabel}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(tab.id)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={`snap-start relative flex-1 min-w-[78px] sm:min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2.5 rounded-lg text-[11px] font-mono font-bold tracking-wider whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
                reducedMotion ? '' : 'transition-all duration-200'
              }`}
              style={
                active
                  ? {
                      color: '#f8fafc',
                      backgroundColor: `${accentColor}24`,
                      boxShadow: `inset 0 -2px 0 ${accentColor}, 0 0 14px ${accentColor}2e`,
                    }
                  : {
                      color: '#94a3b8',
                      backgroundColor: 'transparent',
                    }
              }
            >
              <Icon
                className="w-3.5 h-3.5 shrink-0"
              />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
