import React, { useState } from 'react';
import { Check, Copy, Share2, Shield } from 'lucide-react';
import type { AchievementPassportSnapshot } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { resolveRankArtworkEntry } from './artwork/RankArtworkManifest.ts';
import { RankArtworkFrame } from './artwork/RankArtworkFrame.tsx';

interface PassportIdentityShareCardProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  shareUrl?: string;
}

/**
 * Compact shareable identity card built exclusively from the already-published
 * public snapshot. Never exposes hidden metrics or private fields.
 * Raster image download is intentionally deferred to a future phase (no heavy export dep).
 */
export const PassportIdentityShareCard: React.FC<PassportIdentityShareCardProps> = ({
  snapshot,
  world,
  reducedMotion,
  shareUrl,
}) => {
  const [copied, setCopied] = useState(false);
  const rankEntry = resolveRankArtworkEntry(world.worldId, snapshot.rankId || snapshot.rankCode);

  const effectiveUrl =
    shareUrl || (typeof window !== 'undefined' ? window.location.href : '');

  const handleCopy = async () => {
    if (!effectiveUrl || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(effectiveUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleNativeShare = async () => {
    if (!effectiveUrl || typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: `${snapshot.displayName || 'FocusFlow Hunter'} — Achievement Passport`,
        text: `Check out my FocusFlow Hunter Identity Passport`,
        url: effectiveUrl,
      });
    } catch {
      // user cancelled or unsupported
    }
  };

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <section
      aria-label="Shareable Identity Card"
      className="relative overflow-hidden rounded-3xl border border-white/15 p-5 sm:p-6 shadow-xl backdrop-blur-xl"
      style={{
        background: `linear-gradient(135deg, ${world.palette.voidBg}, ${world.palette.primaryAccent}14 60%, ${world.palette.secondaryAccent}12)`,
      }}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4 min-w-0">
          {snapshot.rankCode && (
            <RankArtworkFrame
              entry={rankEntry}
              world={world}
              displayLabel={snapshot.rankCode}
              size="sm"
              reducedMotion={reducedMotion}
            />
          )}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">
              <Shield className="h-3 w-3" style={{ color: world.palette.primaryAccent }} />
              FOCUSFLOW PASSPORT
            </div>
            <div className="text-lg font-black text-white truncate">
              {snapshot.displayName || 'FocusFlow Hunter'}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-300">
              <span>{world.environmentTag}</span>
              {snapshot.rankCode && (
                <>
                  <span>•</span>
                  <span className="font-semibold text-white">{snapshot.rankCode}</span>
                </>
              )}
              {snapshot.level !== undefined && (
                <>
                  <span>•</span>
                  <span className="font-mono">Lv.{snapshot.level}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/15"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy Link
              </>
            )}
          </button>
          {canNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              Share
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
