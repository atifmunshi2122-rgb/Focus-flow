import { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Lock, RefreshCw, Shield } from 'lucide-react';
import type {
  AchievementPassportSnapshot,
  PassportThemeId,
} from '../../features/achievement-passport/types.ts';
import { resolveWorldPresentation } from '../../features/gamification/worlds/worldRegistry.ts';
import { usePassportMotion, PASSPORT_EASE } from './passport/passportMotion.ts';
import { AmbientParticleLayer } from './passport/AmbientParticleLayer.tsx';
import { PassportPortalIntro } from './passport/PassportPortalIntro.tsx';
import { IdentityRevealPanel } from './passport/IdentityRevealPanel.tsx';

interface Props {
  token: string;
}

export function PublicAchievementPassportView({ token }: Props) {
  const [snapshot, setSnapshot] = useState<AchievementPassportSnapshot | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const osReducedMotion = Boolean(useReducedMotion());
  const motionState = usePassportMotion();
  const reducedMotion = osReducedMotion || motionState.reducedMotion;

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');

    fetch(`/api/public/achievement-passport/${encodeURIComponent(token)}`, {
      method: 'GET',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        if (response.status === 404) throw new Error('UNAVAILABLE');
        if (!response.ok) throw new Error('NETWORK');
        return (await response.json()) as { snapshot?: AchievementPassportSnapshot };
      })
      .then((data) => {
        if (!data?.snapshot || data.snapshot.schemaVersion !== 1) {
          throw new Error('UNAVAILABLE');
        }
        setSnapshot(data.snapshot);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setStatus(
          error instanceof Error && error.message === 'UNAVAILABLE' ? 'unavailable' : 'error'
        );
      });

    return () => controller.abort();
  }, [token, attempt]);

  if (status === 'loading') {
    const defaultWorld = resolveWorldPresentation('solo_leveling');
    return (
      <main
        className="relative grid min-h-screen place-items-center overflow-hidden bg-[#060917] px-6 text-white"
        aria-busy="true"
      >
        <AmbientParticleLayer
          world={defaultWorld}
          reducedMotion={reducedMotion}
          density="compact"
          showWorldArtwork={false}
        />
        <div className="relative z-10 flex flex-col items-center gap-4 text-center">
          <div className="relative grid h-14 w-14 place-items-center rounded-full border border-sky-400/30 bg-sky-500/10">
            <div className="h-10 w-10 rounded-full border-2 border-sky-400/25 border-t-sky-300 animate-spin" />
          </div>
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.26em] text-sky-300">
            FOCUSFLOW // HUNTER IDENTITY PROTOCOL
          </p>
          <p className="text-sm tracking-wide text-slate-300">Initializing Public Identity Portal…</p>
        </div>
      </main>
    );
  }

  if (status === 'unavailable') {
    return (
      <main className="grid min-h-screen place-items-center bg-[#060917] px-6 text-center text-white">
        <section className="max-w-md rounded-3xl border border-white/12 bg-slate-900/85 p-8 shadow-2xl backdrop-blur-xl">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-white/15 bg-white/5 text-slate-300">
            <Shield className="h-7 w-7" aria-hidden="true" />
          </div>
          <p className="mt-4 font-mono text-[10px] font-bold uppercase tracking-[0.24em] text-slate-400">
            FOCUSFLOW // IDENTITY PORTAL
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Passport unavailable</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            This public link may have been revoked, rotated, or may not exist.
          </p>
        </section>
      </main>
    );
  }

  if (status === 'error' || !snapshot) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#060917] px-6 text-center text-white">
        <section className="max-w-md rounded-3xl border border-white/12 bg-slate-900/85 p-8 shadow-2xl backdrop-blur-xl">
          <h1 className="text-2xl font-bold tracking-tight">Could not load Passport</h1>
          <p className="mt-2 text-sm text-slate-400">
            Check your internet connection and try again.
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-sky-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
        </section>
      </main>
    );
  }

  const worldId: PassportThemeId = snapshot.themeId || 'solo_leveling';
  const world = resolveWorldPresentation(worldId);

  return (
    <main
      className="relative min-h-screen overflow-x-hidden px-4 py-8 text-white sm:px-8 sm:py-12"
      style={{
        backgroundColor: world.palette.voidBg,
      }}
    >
      {/* Sleek Protocol Opening Sequence */}
      <PassportPortalIntro
        world={world}
        rankCode={snapshot.rankCode}
        displayName={snapshot.displayName}
        reducedMotion={reducedMotion}
      />

      {/* Ambient Atmospheric Layer */}
      <AmbientParticleLayer
        world={world}
        reducedMotion={reducedMotion}
        density={motionState.isTouchDevice ? 'compact' : 'portal'}
        showWorldArtwork={false}
      />

      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reducedMotion ? { duration: 0.01 } : { duration: 0.45, ease: PASSPORT_EASE }}
        className="relative z-10 mx-auto max-w-5xl space-y-8"
      >
        <IdentityRevealPanel
          snapshot={snapshot}
          reducedMotion={reducedMotion}
          allow3DTilt={motionState.allow3DTilt}
          renderAvatar={(avatarUrl, displayName) => (
            <div
              className="relative shrink-0 rounded-2xl p-[2px]"
              style={{
                background: `linear-gradient(135deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
              }}
            >
              <img
                src={avatarUrl}
                alt={`${displayName || 'FocusFlow player'} avatar`}
                width={76}
                height={76}
                referrerPolicy="no-referrer"
                className="h-16 w-16 rounded-[14px] bg-slate-950 object-cover sm:h-[76px] sm:w-[76px]"
              />
            </div>
          )}
        />

        {/* Protocol Identity Disclosure & Privacy Footer */}
        <footer className="rounded-2xl border border-white/10 bg-black/30 p-5 backdrop-blur-md text-xs text-slate-400">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-slate-200 font-semibold">
              <Shield className="h-4 w-4 shrink-0" style={{ color: world.palette.primaryAccent }} />
              <span>FOCUSFLOW // HUNTER IDENTITY PROTOCOL</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-300">
                <Lock className="h-3 w-3" aria-hidden="true" />
                READ-ONLY PUBLIC PORTAL
              </span>
              <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-slate-300">
                Owner-published FocusFlow snapshot
              </span>
            </div>
          </div>

          <p className="mt-3 leading-relaxed">
            Published {new Date(snapshot.publishedAt).toLocaleString()}. This portal is strictly
            read-only and requires no account login. Private tasks, financial records, notes, diary
            entries, mistake logs, email, and user IDs are never exposed.
          </p>
        </footer>
      </motion.div>
    </main>
  );
}
