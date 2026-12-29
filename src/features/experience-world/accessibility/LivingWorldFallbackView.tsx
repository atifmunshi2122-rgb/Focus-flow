import React from 'react';
import {
  LIVING_WORLD_CATALOG,
  type LivingWorldRoomDefinition,
} from '../catalog/worldCatalog.ts';
import type { ExperienceActionCallbacks } from '../adapters/experienceAdapters.ts';
import {
  LIVING_WORLD_INTERACTIVE_OBJECTS,
  activateInteractiveObject,
  type InteractiveCollectibleDescriptor,
} from '../objects/interactiveObjects.ts';
import type { AvatarCosmeticPresentation } from '../avatar/avatarEvolutionAdapter.ts';

export interface LivingWorldFallbackViewProps {
  rooms?: readonly LivingWorldRoomDefinition[];
  collectibles?: readonly InteractiveCollectibleDescriptor[];
  avatar?: AvatarCosmeticPresentation | null;
  callbacks: ExperienceActionCallbacks;
  reason?: string;
  onClose?: () => void;
}

/**
 * Accessible 2D fallback & semantic keyboard control surface for the Living 3D World.
 * Guarantees every essential FocusFlow action remains 100% reachable without WebGL
 * or with reduced motion enabled.
 */
export const LivingWorldFallbackView: React.FC<LivingWorldFallbackViewProps> = ({
  rooms = LIVING_WORLD_CATALOG,
  collectibles = [],
  avatar = null,
  callbacks,
  reason,
  onClose,
}) => {
  return (
    <section
      aria-label="Living World 2D Navigation"
      className="rounded-2xl border border-slate-700/60 bg-slate-900/90 p-5 text-slate-100 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">Living World Hub (2D Accessible View)</h2>
          <p className="text-xs text-slate-400">
            {reason || 'Select any FocusFlow destination or collectible below.'}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-medium hover:bg-slate-800"
          >
            Back
          </button>
        )}
      </div>

      {avatar && (
        <div className="rounded-xl border border-slate-700/70 bg-slate-800/60 px-4 py-3 flex items-center justify-between text-xs">
          <div>
            <span className="font-semibold">{avatar.displayRankTitle}</span>
            <span className="ml-2 text-slate-400">Lv.{avatar.badgeLevel}</span>
          </div>
          {avatar.isPreviewOnly && avatar.previewBadgeText && (
            <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300">
              {avatar.previewBadgeText}
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {rooms.map((room) => (
          <button
            key={room.id}
            type="button"
            onClick={() => callbacks.onOpenRoute(room.targetRouteTab)}
            className="text-left rounded-xl border border-slate-700/70 bg-slate-800/50 p-3.5 hover:border-sky-400/60 focus:outline-none focus:ring-2 focus:ring-sky-400"
          >
            <div className="text-sm font-semibold">{room.label}</div>
            <div className="mt-1 text-xs text-slate-400">{room.description}</div>
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Interactive Room Objects (2D Keyboard Shortcuts)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {LIVING_WORLD_INTERACTIVE_OBJECTS.map((obj) => (
            <button
              key={obj.id}
              type="button"
              onClick={() => activateInteractiveObject(obj.id, callbacks)}
              className="text-left rounded-xl border border-slate-700/60 bg-slate-800/40 p-2.5 hover:border-sky-400/60 focus:outline-none focus:ring-2 focus:ring-sky-400"
            >
              <div className="text-xs font-semibold text-slate-100">{obj.label}</div>
              <div className="text-[10px] text-sky-300/80">{obj.roomLabel}</div>
              <div className="mt-0.5 text-[11px] text-slate-400">{obj.description}</div>
            </button>
          ))}
        </div>
      </div>

      {collectibles.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Collectibles
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {collectibles.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => callbacks.onInspectAchievement?.(item.id)}
                className="flex items-center justify-between rounded-lg border border-slate-700/60 bg-slate-800/40 px-3 py-2 text-xs hover:border-emerald-400/50"
              >
                <span className="font-medium">{item.title}</span>
                <span className="text-slate-400">{item.inspectLabel}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
