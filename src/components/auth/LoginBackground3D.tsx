import React, { useEffect, useRef } from 'react';
import { motion, useTransform, type MotionValue } from 'motion/react';

interface LoginBackground3DProps {
  mouseX: MotionValue<number>;
  mouseY: MotionValue<number>;
  enableInteractive: boolean;
  reduceMotion: boolean;
  isPageVisible: boolean;
  isLightMode?: boolean;
  variant?: 'login' | 'ready';
}

interface NeuralNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
}

const NODE_COLORS_DARK = [
  'rgba(139, 92, 246, 0.72)', // Electric Violet #8B5CF6
  'rgba(59, 130, 246, 0.72)', // Neon Blue #3B82F6
  'rgba(34, 211, 238, 0.75)', // Cyan #22D3EE
  'rgba(196, 181, 253, 0.65)', // Soft Lavender #C4B5FD
];

const NODE_COLORS_LIGHT = [
  'rgba(124, 58, 237, 0.35)',
  'rgba(59, 130, 246, 0.35)',
  'rgba(6, 182, 212, 0.38)',
];

/**
 * Lightweight atmospheric 3D background with:
 * - Deep Midnight Black / Deep Navy / Dark Violet luxury palette (or refined Light mode)
 * - Soft radial ambient lighting with smooth mouse parallax
 * - Subtle perspective grid horizon
 * - Interactive neural particle network canvas (desktop fine-pointer only, paused when tab hidden, zero leaks)
 */
export const LoginBackground3D: React.FC<LoginBackground3DProps> = ({
  mouseX,
  mouseY,
  enableInteractive,
  reduceMotion,
  isPageVisible,
  isLightMode = false,
  variant = 'login',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: -9999,
    y: -9999,
    active: false,
  });

  const shiftX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [-20, 20] : [0, 0]);
  const shiftY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [-16, 16] : [0, 0]);
  const counterX = useTransform(mouseX, [-0.5, 0.5], enableInteractive ? [14, -14] : [0, 0]);
  const counterY = useTransform(mouseY, [-0.5, 0.5], enableInteractive ? [12, -12] : [0, 0]);

  // Lightweight neural particle constellation on desktop only
  useEffect(() => {
    if (!enableInteractive || reduceMotion || !isPageVisible) return;
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const colors = isLightMode ? NODE_COLORS_LIGHT : NODE_COLORS_DARK;
    const nodeCount = 26;
    const nodes: NeuralNode[] = Array.from({ length: nodeCount }, (_, i) => {
      // Deterministic initial spread using golden-ratio distribution
      const gx = ((i * 0.61803398875) % 1) * width;
      const gy = (((i + 3) * 0.38196601125) % 1) * height;
      const angle = (i * 2.39996) % (Math.PI * 2);
      const speed = 0.16 + (i % 4) * 0.05;
      return {
        x: gx,
        y: gy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 1.4 + (i % 3) * 0.65,
        color: colors[i % colors.length],
      };
    });

    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current.x = e.clientX;
      pointerRef.current.y = e.clientY;
      pointerRef.current.active = true;
    };
    const onPointerLeave = () => {
      pointerRef.current.active = false;
    };

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });

    let rafId = 0;
    const linkDist = 148;
    const cursorDist = 175;

    const frame = () => {
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];

        // Gentle cursor proximity attraction/drift
        if (pointerRef.current.active) {
          const dx = pointerRef.current.x - n.x;
          const dy = pointerRef.current.y - n.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > 4 && distSq < cursorDist * cursorDist) {
            const dist = Math.sqrt(distSq);
            const pull = ((cursorDist - dist) / cursorDist) * 0.014;
            n.vx += (dx / dist) * pull;
            n.vy += (dy / dist) * pull;
          }
        }

        // Mild velocity damping to keep motion calm and luxurious
        n.vx *= 0.992;
        n.vy *= 0.992;

        // Keep minimum subtle drift
        const speedSq = n.vx * n.vx + n.vy * n.vy;
        if (speedSq < 0.015) {
          n.vx += (i % 2 === 0 ? 1 : -1) * 0.012;
          n.vy += (i % 3 === 0 ? -1 : 1) * 0.012;
        }

        n.x += n.vx;
        n.y += n.vy;

        if (n.x < -20) n.x = width + 20;
        if (n.x > width + 20) n.x = -20;
        if (n.y < -20) n.y = height + 20;
        if (n.y > height + 20) n.y = -20;
      }

      // Draw subtle neural links
      ctx.lineWidth = 0.85;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < linkDist * linkDist) {
            const alpha = (1 - Math.sqrt(d2) / linkDist) * (isLightMode ? 0.14 : 0.2);
            ctx.strokeStyle = isLightMode
              ? `rgba(99, 102, 241, ${alpha.toFixed(3)})`
              : `rgba(139, 92, 246, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Draw particle nodes
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        ctx.fillStyle = n.color;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [enableInteractive, reduceMotion, isPageVisible, isLightMode]);

  const isReady = variant === 'ready';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden select-none transition-colors duration-500"
      style={{
        background: isLightMode
          ? 'radial-gradient(125% 90% at 25% 0%, #EEF2FF 0%, #F5F3FF 48%, #F8FAFC 100%)'
          : 'radial-gradient(120% 85% at 22% 10%, #17102D 0%, #0B1020 46%, #080A12 100%)',
      }}
    >
      {/* Ambient Radial Lighting Layer */}
      <motion.div
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.9, ease: 'easeOut' }}
        style={{ x: shiftX, y: shiftY }}
        className="absolute inset-0 will-change-transform"
      >
        <div
          className={`absolute -top-40 left-[18%] h-[460px] w-[680px] rounded-full blur-[130px] ${
            isReady
              ? isLightMode
                ? 'bg-emerald-300/25'
                : 'bg-emerald-500/16'
              : isLightMode
                ? 'bg-violet-300/30'
                : 'bg-[#8B5CF6]/18'
          }`}
        />
        <div
          className={`absolute top-[22%] right-[12%] h-[420px] w-[540px] rounded-full blur-[135px] ${
            isLightMode ? 'bg-sky-300/25' : 'bg-[#3B82F6]/14'
          }`}
        />
        <div
          className={`absolute -bottom-44 left-[36%] h-[380px] w-[560px] rounded-full blur-[130px] ${
            isLightMode ? 'bg-cyan-200/30' : 'bg-[#22D3EE]/10'
          }`}
        />
      </motion.div>

      {/* Restrained Geometric Perspective Grid Horizon (tablet/desktop) */}
      <motion.div
        style={{ x: counterX, y: counterY }}
        className="hidden sm:block absolute inset-x-0 bottom-0 h-[42vh] will-change-transform"
      >
        <div
          className={`h-full w-full ${isLightMode ? 'opacity-[0.16]' : 'opacity-[0.12]'}`}
          style={{
            perspective: '540px',
            maskImage: 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, transparent 90%)',
            WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, transparent 90%)',
          }}
        >
          <div
            className="h-full w-full origin-bottom"
            style={{
              transform: 'rotateX(68deg) scale(1.35)',
              backgroundImage: isLightMode
                ? 'linear-gradient(rgba(99, 102, 241, 0.25) 1px, transparent 1px), linear-gradient(90deg, rgba(6, 182, 212, 0.2) 1px, transparent 1px)'
                : 'linear-gradient(rgba(139, 92, 246, 0.3) 1px, transparent 1px), linear-gradient(90deg, rgba(34, 211, 238, 0.22) 1px, transparent 1px)',
              backgroundSize: '52px 52px',
            }}
          />
        </div>
      </motion.div>

      {/* Interactive 3D Portal Backdrop (translucent circular glass layers, violet/cyan rim) */}
      <motion.div
        style={{ x: counterX, y: counterY }}
        className="hidden md:flex pointer-events-none absolute inset-0 items-center justify-center will-change-transform"
      >
        <div className="relative flex items-center justify-center">
          <div
            className={`h-[540px] w-[540px] rounded-full border backdrop-blur-[2px] ${
              isLightMode
                ? 'border-indigo-300/35 bg-gradient-to-tr from-violet-200/10 via-transparent to-cyan-200/15'
                : 'border-[#8B5CF6]/18 bg-gradient-to-tr from-[#8B5CF6]/[0.04] via-transparent to-[#22D3EE]/[0.04] shadow-[0_0_90px_-30px_rgba(139,92,246,0.35)]'
            } ${reduceMotion ? '' : 'ff-login-orb-ring-1'}`}
            style={reduceMotion || !isPageVisible ? { animationPlayState: 'paused' } : undefined}
          />
          <div
            className={`absolute h-[390px] w-[390px] rounded-full border ${
              isLightMode ? 'border-cyan-400/25' : 'border-[#22D3EE]/16'
            } ${reduceMotion ? '' : 'ff-login-orb-ring-2'}`}
            style={reduceMotion || !isPageVisible ? { animationPlayState: 'paused' } : undefined}
          />
          <div
            className={`absolute h-[240px] w-[240px] rounded-full border ${
              isLightMode ? 'border-violet-300/25' : 'border-[#C4B5FD]/14'
            }`}
          />
        </div>
      </motion.div>

      {/* Ultra-fine Dot Matrix */}
      <div
        className={`absolute inset-0 ${isLightMode ? 'opacity-[0.06]' : 'opacity-[0.035]'}`}
        style={{
          backgroundImage: isLightMode
            ? 'radial-gradient(circle at 1px 1px, rgba(79, 70, 229, 0.7) 1px, transparent 0)'
            : 'radial-gradient(circle at 1px 1px, rgba(196, 181, 253, 0.85) 1px, transparent 0)',
          backgroundSize: '30px 30px',
        }}
      />

      {/* Interactive Neural Particle Canvas (desktop fine-pointer only) */}
      {enableInteractive && !reduceMotion && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full opacity-85"
        />
      )}
    </div>
  );
};
