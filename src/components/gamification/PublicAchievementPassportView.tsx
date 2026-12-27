import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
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

const LazyPassportHeroScene = lazy(() => import('./passport/scene/PassportHeroScene.tsx'));

interface Props {
  token: string;
}

const PUBLIC_PASSPORT_TIMEOUT_MS = 12_000;

export function PublicAchievementPassportView({ token }: Props) {
  const [snapshot, setSnapshot] = useState<AchievementPassportSnapshot | null>(null);
  const [status, setStatus] = useState<
    'loading' | 'ready' | 'unavailable' | 'service_unavailable' | 'timeout' | 'error'
  >('loading');
  const [attempt, setAttempt] = useState(0);
  const osReducedMotion = Boolean(useReducedMotion());
  const motionState = usePassportMotion();
  const reducedMotion = osReducedMotion || motionState.reducedMotion;

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, PUBLIC_PASSPORT_TIMEOUT_MS);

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
        if (response.status === 503 || response.status === 502) throw new Error('SERVICE_UNAVAILABLE');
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
        if (timedOut) {
          setStatus('timeout');
          return;
        }
        if (controller.signal.aborted) return;
        const msg = error instanceof Error ? error.message : '';
        if (msg === 'UNAVAILABLE') setStatus('unavailable');
        else if (msg === 'SERVICE_UNAVAILABLE') setStatus('service_unavailable');
        else setStatus('error');
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [token, attempt]);

  if (status === 'loading') {
    const defaultWorld = resolveWorldPresentation('solo_leveling');
    return (
      <main
        className="relative min-h-screen overflow-hidden bg-[#060917] px-4 py-8 text-white sm:px-8 sm:py-12"
        aria-busy="true"
        aria-label="Loading Achievement Passport"
      >
        <AmbientParticleLayer
          world={defaultWorld}
          reducedMotion={reducedMotion}
          density="compact"
          showWorldArtwork={false}
        />
        <div className="relative z-10 mx-auto max-w-5xl space-y-7">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="relative grid h-12 w-12 place-items-center rounded-full border border-sky-400/30 bg-sky-500/10">
              <div className="h-8 w-8 rounded-full border-2 border-sky-400/25 border-t-sky-300 animate-spin" />
            </div>
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.26em] text-sky-300">
              FOCUSFLOW // HUNTER IDENTITY PROTOCOL
            </p>
            <p className="text-xs tracking-wide text-slate-300">Initializing Public Identity Portal…</p>
          </div>

          {/* Hero Identity Chamber Skeleton */}
          <div className="rounded-[2rem] border border-white/10 bg-slate-900/70 p-6 sm:p-10 backdrop-blur-xl animate-pulse space-y-6">
            <div className="flex items-center justify-between gap-3">
              <div className="h-3 w-48 rounded-full bg-white/10" />
              <div className="h-5 w-28 rounded-full bg-white/10" />
            </div>
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-4">
                <div className="h-20 w-20 rounded-2xl bg-sky-500/15" />
                <div className="space-y-2.5">
                  <div className="h-8 w-52 rounded-xl bg-white/10" />
                  <div className="h-4 w-36 rounded-lg bg-sky-400/15" />
                </div>
              </div>
              <div className="h-16 w-full lg:w-64 rounded-2xl bg-white/8" />
            </div>
          </div>

          {/* Progression Telemetry Skeleton Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 animate-pulse">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-28 rounded-2xl border border-white/10 bg-slate-900/60 p-4 space-y-3"
              >
                <div className="h-3 w-24 rounded bg-white/10" />
                <div className="h-7 w-20 rounded bg-white/15" />
                <div className="h-2.5 w-32 rounded bg-white/8" />
              </div>
            ))}
          </div>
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
            This public link may be invalid, revoked, or replaced by a rotated QR code.
          </p>
        </section>
      </main>
    );
  }

  if (status === 'service_unavailable' || status === 'timeout' || status === 'error' || !snapshot) {
    const heading =
      status === 'timeout'
        ? 'Portal request timed out'
        : status === 'service_unavailable'
          ? 'Passport service temporarily unavailable'
          : 'Could not load Passport';
    const message =
      status === 'timeout'
        ? 'The identity portal took too long to respond. Please retry.'
        : status === 'service_unavailable'
          ? 'The FocusFlow Passport service is momentarily unavailable. Please try again shortly.'
          : 'Check your internet connection and try again.';
    return (
      <main className="grid min-h-screen place-items-center bg-[#060917] px-6 text-center text-white">
        <section className="max-w-md rounded-3xl border border-white/12 bg-slate-900/85 p-8 shadow-2xl backdrop-blur-xl">
          <h1 className="text-2xl font-bold tracking-tight">{heading}</h1>
          <p className="mt-2 text-sm text-slate-400">{message}</p>
          <button
            type="button"
            onClick={retry}
            className="cursor-pointer mt-5 inline-flex items-center gap-2 rounded-xl bg-sky-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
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

      {/* Ambient Atmospheric Layer + Shared Lazy 3D Hunter World Backdrop */}
      <AmbientParticleLayer
        world={world}
        reducedMotion={reducedMotion}
        density={motionState.isTouchDevice ? 'compact' : 'portal'}
        showWorldArtwork={false}
      />
      <Suspense fallback={null}>
        <LazyPassportHeroScene
          worldId={worldId}
          reducedMotion={reducedMotion}
          showControls={!motionState.isTouchDevice}
          className="fixed inset-0 z-0 opacity-65"
        />
      </Suspense>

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
