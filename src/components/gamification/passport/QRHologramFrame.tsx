import React from 'react';
import { motion } from 'motion/react';
import { QrCode } from 'lucide-react';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';

interface QRHologramFrameProps {
  qrDataUrl: string | null;
  qrError: string | null;
  isPublished: boolean;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  statusLabel?: string;
}

/**
 * Futuristic holographic QR energy chamber.
 * CRITICAL INVARIANT: The inner QR image itself sits on a crisp solid white
 * quiet-zone container and is NEVER rotated, skewed, blurred, or overlaid so
 * camera scanning works reliably across every screen brightness & angle.
 */
export const QRHologramFrame: React.FC<QRHologramFrameProps> = ({
  qrDataUrl,
  qrError,
  isPublished,
  world,
  reducedMotion,
  statusLabel,
}) => {
  const accent = world.palette.primaryAccent;
  const secondary = world.palette.secondaryAccent;

  return (
    <div className="relative mx-auto flex flex-col items-center">
      {/* Outer Ambient Halo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-4 rounded-[2rem] opacity-55 blur-xl"
        style={{
          background: isPublished
            ? `radial-gradient(circle at 50% 50%, ${accent}45, ${secondary}20 55%, transparent 75%)`
            : `radial-gradient(circle at 50% 50%, ${accent}22, transparent 70%)`,
        }}
      />

      {/* Chamber Container (subtle float applies ONLY to outer frame when enabled & safe) */}
      <motion.div
        animate={reducedMotion ? undefined : { y: [0, -4, 0] }}
        transition={
          reducedMotion
            ? undefined
            : { duration: 4.6, repeat: Infinity, ease: 'easeInOut' }
        }
        className="relative flex flex-col items-center rounded-[1.75rem] border p-4 sm:p-5 backdrop-blur-xl shadow-2xl"
        style={{
          background: `linear-gradient(155deg, ${world.palette.surfaceElevated}, ${world.palette.voidBg})`,
          borderColor: isPublished ? world.palette.borderActive : world.palette.borderSubtle,
          boxShadow: isPublished
            ? `0 20px 55px rgba(0,0,0,0.62), 0 0 32px ${accent}26`
            : '0 16px 40px rgba(0,0,0,0.48)',
        }}
      >
        {/* Metallic Corner Brackets */}
        {[
          'top-2 left-2 border-t-2 border-l-2 rounded-tl-lg',
          'top-2 right-2 border-t-2 border-r-2 rounded-tr-lg',
          'bottom-2 left-2 border-b-2 border-l-2 rounded-bl-lg',
          'bottom-2 right-2 border-b-2 border-r-2 rounded-br-lg',
        ].map((cls, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={`pointer-events-none absolute h-4 w-4 ${cls}`}
            style={{ borderColor: isPublished ? accent : world.palette.borderSubtle }}
          />
        ))}

        {/* Perimeter Scanline Ring (purely outside the white QR quiet zone) */}
        {isPublished && !reducedMotion && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-2.5 overflow-hidden rounded-2xl"
          >
            <motion.div
              className="h-0.5 w-full opacity-75"
              style={{
                background: `linear-gradient(90deg, transparent 0%, ${accent} 50%, ${secondary} 75%, transparent 100%)`,
                boxShadow: `0 0 12px ${accent}`,
              }}
              animate={{ y: [0, 212, 0] }}
              transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
            />
          </div>
        )}

        {/* Crisp, Unaltered QR Surface */}
        <div className="relative z-10 flex h-[196px] w-[196px] items-center justify-center rounded-2xl bg-white p-3 shadow-inner ring-1 ring-black/10">
          {isPublished ? (
            qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR code for your public Achievement Passport"
                width={176}
                height={176}
                className="block h-[172px] w-[172px]"
                style={{ imageRendering: 'pixelated' }}
              />
            ) : (
              <div className="grid h-full w-full place-items-center text-center text-xs font-medium text-slate-700">
                {qrError || 'Forging holographic QR…'}
              </div>
            )
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-950 px-4 text-center text-slate-200">
              <div
                className="grid h-12 w-12 place-items-center rounded-2xl border"
                style={{
                  borderColor: world.palette.borderActive,
                  backgroundColor: `${accent}18`,
                }}
              >
                <QrCode className="h-6 w-6" style={{ color: accent }} aria-hidden="true" />
              </div>
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300">
                CHAMBER STANDBY
              </span>
              <span className="text-[11px] leading-snug text-slate-400">
                Publish below to mint your live QR signal
              </span>
            </div>
          )}
        </div>

        {/* Bottom Telemetry Readout */}
        <div className="mt-3 flex items-center justify-between gap-2 px-1 text-[10px] font-mono uppercase tracking-[0.2em]">
          <span className="text-slate-400">PROTOCOL BEACON</span>
          <span
            className="font-bold"
            style={{ color: isPublished ? '#34D399' : world.palette.primaryAccent }}
          >
            {statusLabel || (isPublished ? 'ACTIVE' : 'OFFLINE')}
          </span>
        </div>
      </motion.div>
    </div>
  );
};
