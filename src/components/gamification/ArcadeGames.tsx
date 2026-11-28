import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import {
  ARCADE_THEMES,
  playArcadeSfx,
  type ArcadeDifficulty,
  type ArcadeGameId,
  type ArcadeThemeId,
} from '../../lib/gamingZoneEngine.ts';

export interface ArcadeGameStageProps {
  gameId: ArcadeGameId;
  difficulty: ArcadeDifficulty;
  themeId: ArcadeThemeId;
  sfxMuted: boolean;
  highScore: number;
  onScoreChange: (score: number) => void;
  onGameEnd: (finalScore: number, detail?: string) => void;
}

/* ================================================================== *
 * 1. NEON SNAKE (Canvas, Combos, Pause, Instant Restart, Difficulty)
 * ================================================================== */
const SnakeGame: React.FC<ArcadeGameStageProps> = ({
  difficulty,
  themeId,
  sfxMuted,
  onScoreChange,
  onGameEnd,
}) => {
  const theme = ARCADE_THEMES[themeId];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dirRef = useRef<{ dx: number; dy: number }>({ dx: 1, dy: 0 });
  const pausedRef = useRef(false);
  const [paused, setPaused] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [score, setScore] = useState(0);
  const [runId, setRunId] = useState(0);

  pausedRef.current = paused;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
        return;
      }
      if ((k === 'arrowup' || k === 'w') && dirRef.current.dy !== 1) dirRef.current = { dx: 0, dy: -1 };
      else if ((k === 'arrowdown' || k === 's') && dirRef.current.dy !== -1) dirRef.current = { dx: 0, dy: 1 };
      else if ((k === 'arrowleft' || k === 'a') && dirRef.current.dx !== 1) dirRef.current = { dx: -1, dy: 0 };
      else if ((k === 'arrowright' || k === 'd') && dirRef.current.dx !== -1) dirRef.current = { dx: 1, dy: 0 };
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setScore(0);
    setGameOver(false);
    setPaused(false);
    dirRef.current = { dx: 1, dy: 0 };

    const cols = 20;
    const rows = 15;
    const cell = 16;
    let snake = [
      { x: 6, y: 7 },
      { x: 5, y: 7 },
      { x: 4, y: 7 },
    ];
    let food = { x: 14, y: 7 };
    let localScore = 0;
    let combo = 0;
    let lastEatTs = Date.now();

    const tickMs = difficulty === 'chill' ? 145 : difficulty === 'turbo' ? 82 : 112;

    const id = window.setInterval(() => {
      if (pausedRef.current) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const rawX = snake[0].x + dirRef.current.dx;
      const rawY = snake[0].y + dirRef.current.dy;
      const hitWall =
        difficulty === 'turbo' && (rawX < 0 || rawX >= cols || rawY < 0 || rawY >= rows);
      const head = {
        x: (rawX + cols) % cols,
        y: (rawY + rows) % rows,
      };

      if (hitWall || snake.some((s) => s.x === head.x && s.y === head.y)) {
        playArcadeSfx('gameover', sfxMuted);
        setGameOver(true);
        onGameEnd(localScore, `Snake (${difficulty})`);
        window.clearInterval(id);
        return;
      }

      snake = [head, ...snake];
      if (head.x === food.x && head.y === food.y) {
        const now = Date.now();
        combo = now - lastEatTs < 3500 ? Math.min(5, combo + 1) : 1;
        lastEatTs = now;
        localScore += 10 + (combo - 1) * 5;
        setScore(localScore);
        onScoreChange(localScore);
        playArcadeSfx(combo >= 3 ? 'combo' : 'score', sfxMuted);

        let nextFood = {
          x: Math.floor(Math.random() * cols),
          y: Math.floor(Math.random() * rows),
        };
        for (let tries = 0; tries < 30; tries++) {
          if (!snake.some((s) => s.x === nextFood.x && s.y === nextFood.y)) break;
          nextFood = {
            x: Math.floor(Math.random() * cols),
            y: Math.floor(Math.random() * rows),
          };
        }
        food = nextFood;
      } else {
        snake.pop();
      }

      // Draw
      ctx.fillStyle = theme.bgHex;
      ctx.fillRect(0, 0, 320, 240);

      // Subtle grid
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= 320; x += cell) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 240);
        ctx.stroke();
      }
      for (let y = 0; y <= 240; y += cell) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(320, y);
        ctx.stroke();
      }

      // Food orb
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(food.x * cell + cell / 2, food.y * cell + cell / 2, 5.5, 0, Math.PI * 2);
      ctx.fill();

      // Snake segments
      snake.forEach((seg, idx) => {
        ctx.fillStyle = idx === 0 ? '#34d399' : idx % 2 === 0 ? '#10b981' : '#059669';
        ctx.fillRect(seg.x * cell + 1.5, seg.y * cell + 1.5, cell - 3, cell - 3);
      });
    }, tickMs);

    return () => window.clearInterval(id);
  }, [difficulty, runId, sfxMuted, theme.bgHex]);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative">
        <canvas
          ref={canvasRef}
          width={320}
          height={240}
          className={`rounded-xl border ${theme.borderClass} ${theme.glowClass}`}
        />
        {(paused || gameOver) && (
          <div className="absolute inset-0 rounded-xl bg-slate-950/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-center p-4">
            <div className="text-sm font-bold text-white">
              {gameOver ? `Game Over · ${score} pts` : 'Paused'}
            </div>
            <button
              type="button"
              onClick={() => {
                playArcadeSfx('click', sfxMuted);
                if (gameOver) setRunId((r) => r + 1);
                else setPaused(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
            >
              {gameOver ? <RotateCcw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {gameOver ? 'Play Again' : 'Resume'}
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => dirRef.current.dx !== 1 && (dirRef.current = { dx: -1, dy: 0 })}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          ◀
        </button>
        <button
          type="button"
          onClick={() => dirRef.current.dy !== 1 && (dirRef.current = { dx: 0, dy: -1 })}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          ▲
        </button>
        <button
          type="button"
          onClick={() => dirRef.current.dy !== -1 && (dirRef.current = { dx: 0, dy: 1 })}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          ▼
        </button>
        <button
          type="button"
          onClick={() => dirRef.current.dx !== -1 && (dirRef.current = { dx: 1, dy: 0 })}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          ▶
        </button>
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="ml-2 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
          title="Pause / Resume"
        >
          {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setRunId((r) => r + 1)}
          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
          title="Restart"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

/* ================================================================== *
 * 2. BRICK BREAKER (Breakout — Multi-Layer Bricks, Mouse + Keys)
 * ================================================================== */
const BreakoutGame: React.FC<ArcadeGameStageProps> = ({
  difficulty,
  themeId,
  sfxMuted,
  onScoreChange,
  onGameEnd,
}) => {
  const theme = ARCADE_THEMES[themeId];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paddleXRef = useRef(126);
  const pausedRef = useRef(false);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [score, setScore] = useState(0);
  const [runId, setRunId] = useState(0);

  pausedRef.current = paused;
  const paddleWidth = difficulty === 'chill' ? 80 : difficulty === 'turbo' ? 56 : 68;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') paddleXRef.current = Math.max(4, paddleXRef.current - 22);
      else if (k === 'arrowright' || k === 'd')
        paddleXRef.current = Math.min(316 - paddleWidth, paddleXRef.current + 22);
      else if (k === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paddleWidth]);

  useEffect(() => {
    setScore(0);
    setStatus('playing');
    setPaused(false);
    paddleXRef.current = (320 - paddleWidth) / 2;

    const rows = 5;
    const cols = 8;
    const bw = 34;
    const bh = 12;
    const pad = 4;
    const offsetX = 10;
    const offsetY = 24;
    const rowColors = ['#f43f5e', '#fb923c', '#facc15', '#34d399', '#38bdf8'];

    const bricks: Array<{ x: number; y: number; hp: number; color: string }> = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        bricks.push({
          x: offsetX + c * (bw + pad),
          y: offsetY + r * (bh + pad),
          hp: r === 0 ? 2 : 1,
          color: rowColors[r],
        });
      }
    }

    const baseSpeed = difficulty === 'chill' ? 2.4 : difficulty === 'turbo' ? 3.8 : 3.0;
    let bx = 160;
    let by = 195;
    let vx = baseSpeed * (Math.random() > 0.5 ? 1 : -1);
    let vy = -baseSpeed;
    let localScore = 0;
    let rallyCombo = 0;

    const id = window.setInterval(() => {
      if (pausedRef.current) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      bx += vx;
      by += vy;

      if (bx <= 5 || bx >= 315) {
        vx = -vx;
        playArcadeSfx('bounce', sfxMuted);
      }
      if (by <= 5) {
        vy = Math.abs(vy);
        playArcadeSfx('bounce', sfxMuted);
      }

      // Paddle hit
      const px = paddleXRef.current;
      if (by >= 214 && by <= 224 && bx >= px - 4 && bx <= px + paddleWidth + 4 && vy > 0) {
        const hitPos = (bx - (px + paddleWidth / 2)) / (paddleWidth / 2);
        vx = hitPos * (baseSpeed * 1.35);
        vy = -Math.abs(vy);
        rallyCombo = 0;
        playArcadeSfx('bounce', sfxMuted);
      }

      // Brick collisions
      for (const b of bricks) {
        if (b.hp <= 0) continue;
        if (bx >= b.x - 4 && bx <= b.x + bw + 4 && by >= b.y - 4 && by <= b.y + bh + 4) {
          b.hp -= 1;
          vy = -vy;
          rallyCombo += 1;
          localScore += (b.hp === 0 ? 10 : 5) + Math.min(15, (rallyCombo - 1) * 3);
          setScore(localScore);
          onScoreChange(localScore);
          playArcadeSfx(rallyCombo >= 3 ? 'combo' : 'score', sfxMuted);
          break;
        }
      }

      // Check win
      if (bricks.every((b) => b.hp <= 0)) {
        localScore += 100;
        setScore(localScore);
        onScoreChange(localScore);
        playArcadeSfx('victory', sfxMuted);
        setStatus('won');
        onGameEnd(localScore, 'Brick Breaker Cleared!');
        window.clearInterval(id);
        return;
      }

      // Check loss
      if (by > 246) {
        playArcadeSfx('gameover', sfxMuted);
        setStatus('lost');
        onGameEnd(localScore, `Brick Breaker (${difficulty})`);
        window.clearInterval(id);
        return;
      }

      // Draw
      ctx.fillStyle = theme.bgHex;
      ctx.fillRect(0, 0, 320, 240);

      for (const b of bricks) {
        if (b.hp <= 0) continue;
        ctx.fillStyle = b.color;
        ctx.fillRect(b.x, b.y, bw, bh);
        if (b.hp > 1) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(b.x + 1, b.y + 1, bw - 2, bh - 2);
        }
      }

      ctx.fillStyle = theme.accentHex;
      ctx.fillRect(px, 218, paddleWidth, 8);

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(bx, by, 5, 0, Math.PI * 2);
      ctx.fill();
    }, 18);

    return () => window.clearInterval(id);
  }, [difficulty, paddleWidth, runId, sfxMuted, theme.accentHex, theme.bgHex]);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative">
        <canvas
          ref={canvasRef}
          width={320}
          height={240}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * 320;
            paddleXRef.current = Math.max(4, Math.min(316 - paddleWidth, relX - paddleWidth / 2));
          }}
          className={`rounded-xl border cursor-ew-resize ${theme.borderClass} ${theme.glowClass}`}
        />
        {(paused || status !== 'playing') && (
          <div className="absolute inset-0 rounded-xl bg-slate-950/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 p-4 text-center">
            <div className="text-sm font-bold text-white">
              {status === 'won'
                ? `🎉 Stage Cleared! ${score} pts`
                : status === 'lost'
                  ? `Game Over · ${score} pts`
                  : 'Paused'}
            </div>
            <button
              type="button"
              onClick={() => {
                playArcadeSfx('click', sfxMuted);
                if (status !== 'playing') setRunId((r) => r + 1);
                else setPaused(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold"
            >
              {status !== 'playing' ? <RotateCcw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {status !== 'playing' ? 'Play Again' : 'Resume'}
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => (paddleXRef.current = Math.max(4, paddleXRef.current - 28))}
          className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          ◀ Left
        </button>
        <button
          type="button"
          onClick={() => (paddleXRef.current = Math.min(316 - paddleWidth, paddleXRef.current + 28))}
          className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          Right ▶
        </button>
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setRunId((r) => r + 1)}
          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

/* ================================================================== *
 * 3. CYBER PONG (Upgraded with Lives, Difficulty, Pause, Restart)
 * ================================================================== */
const PongGame: React.FC<ArcadeGameStageProps> = ({
  difficulty,
  themeId,
  sfxMuted,
  onScoreChange,
  onGameEnd,
}) => {
  const theme = ARCADE_THEMES[themeId];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paddleYRef = useRef(95);
  const pausedRef = useRef(false);
  const [paused, setPaused] = useState(false);
  const [lives, setLives] = useState(3);
  const [score, setScore] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [runId, setRunId] = useState(0);

  pausedRef.current = paused;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w') paddleYRef.current = Math.max(8, paddleYRef.current - 24);
      else if (k === 'arrowdown' || k === 's') paddleYRef.current = Math.min(182, paddleYRef.current + 24);
      else if (k === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setScore(0);
    setLives(3);
    setGameOver(false);
    setPaused(false);
    paddleYRef.current = 95;

    const baseSpeed = difficulty === 'chill' ? 2.7 : difficulty === 'turbo' ? 4.1 : 3.3;
    const botTrack = difficulty === 'chill' ? 0.065 : difficulty === 'turbo' ? 0.13 : 0.095;

    let bx = 160;
    let by = 120;
    let bvx = baseSpeed;
    let bvy = 2.3;
    let botY = 95;
    let localScore = 0;
    let localLives = 3;

    const id = window.setInterval(() => {
      if (pausedRef.current) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      bx += bvx;
      by += bvy;
      if (by <= 6 || by >= 234) {
        bvy = -bvy;
        playArcadeSfx('bounce', sfxMuted);
      }

      botY += (by - (botY + 25)) * botTrack;
      botY = Math.max(8, Math.min(182, botY));

      // Player paddle
      if (bx <= 22 && bx >= 10 && by >= paddleYRef.current - 4 && by <= paddleYRef.current + 54 && bvx < 0) {
        bvx = Math.min(6.5, Math.abs(bvx) * 1.05);
        localScore += 5;
        setScore(localScore);
        onScoreChange(localScore);
        playArcadeSfx('score', sfxMuted);
      }

      // Bot paddle
      if (bx >= 298 && bx <= 310 && by >= botY - 4 && by <= botY + 54 && bvx > 0) {
        bvx = -Math.abs(bvx);
        playArcadeSfx('bounce', sfxMuted);
      }

      // Missed by player
      if (bx < 0) {
        localLives -= 1;
        setLives(localLives);
        if (localLives <= 0) {
          playArcadeSfx('gameover', sfxMuted);
          setGameOver(true);
          onGameEnd(localScore, `Cyber Pong (${difficulty})`);
          window.clearInterval(id);
          return;
        }
        playArcadeSfx('bounce', sfxMuted);
        bx = 160;
        by = 120;
        bvx = baseSpeed;
        bvy = (Math.random() > 0.5 ? 1 : -1) * 2.2;
      }

      // Scored on bot
      if (bx > 320) {
        localScore += 20;
        setScore(localScore);
        onScoreChange(localScore);
        playArcadeSfx('combo', sfxMuted);
        bx = 160;
        by = 120;
        bvx = -baseSpeed;
      }

      ctx.fillStyle = theme.bgHex;
      ctx.fillRect(0, 0, 320, 240);
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(160, 0);
      ctx.lineTo(160, 240);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(14, paddleYRef.current, 8, 50);
      ctx.fillStyle = '#c084fc';
      ctx.fillRect(298, botY, 8, 50);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(bx, by, 5, 0, Math.PI * 2);
      ctx.fill();
    }, 20);

    return () => window.clearInterval(id);
  }, [difficulty, runId, sfxMuted, theme.bgHex]);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="text-[11px] font-semibold text-rose-300">
        Lives: {'❤️'.repeat(Math.max(0, lives))}{'🖤'.repeat(Math.max(0, 3 - lives))}
      </div>
      <div className="relative">
        <canvas
          ref={canvasRef}
          width={320}
          height={240}
          className={`rounded-xl border ${theme.borderClass} ${theme.glowClass}`}
        />
        {(paused || gameOver) && (
          <div className="absolute inset-0 rounded-xl bg-slate-950/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 p-4">
            <div className="text-sm font-bold text-white">
              {gameOver ? `Match Over · ${score} pts` : 'Paused'}
            </div>
            <button
              type="button"
              onClick={() => {
                playArcadeSfx('click', sfxMuted);
                if (gameOver) setRunId((r) => r + 1);
                else setPaused(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold"
            >
              {gameOver ? <RotateCcw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {gameOver ? 'Play Again' : 'Resume'}
            </button>
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => (paddleYRef.current = Math.max(8, paddleYRef.current - 28))}
          className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          ▲ Up
        </button>
        <button
          type="button"
          onClick={() => (paddleYRef.current = Math.min(182, paddleYRef.current + 28))}
          className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          ▼ Down
        </button>
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setRunId((r) => r + 1)}
          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

/* ================================================================== *
 * 4. 2048 FOCUS GRID (4x4 Sliding Tiles, Keyboard + Touch)
 * ================================================================== */
function spawnTile(board: number[]): number[] {
  const empty: number[] = [];
  board.forEach((v, i) => {
    if (v === 0) empty.push(i);
  });
  if (empty.length === 0) return board;
  const idx = empty[Math.floor(Math.random() * empty.length)];
  const next = [...board];
  next[idx] = Math.random() < 0.9 ? 2 : 4;
  return next;
}

function slideLine(line: number[]): { line: number[]; gained: number } {
  const nonZero = line.filter((v) => v !== 0);
  const merged: number[] = [];
  let gained = 0;
  for (let i = 0; i < nonZero.length; i++) {
    if (nonZero[i] === nonZero[i + 1]) {
      const val = nonZero[i] * 2;
      merged.push(val);
      gained += val;
      i++;
    } else {
      merged.push(nonZero[i]);
    }
  }
  while (merged.length < 4) merged.push(0);
  return { line: merged, gained };
}

function canMove2048(b: number[]): boolean {
  if (b.some((v) => v === 0)) return true;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const v = b[r * 4 + c];
      if (c < 3 && b[r * 4 + c + 1] === v) return true;
      if (r < 3 && b[(r + 1) * 4 + c] === v) return true;
    }
  }
  return false;
}

const TILE_COLORS: Record<number, string> = {
  0: 'bg-slate-900/80 text-transparent',
  2: 'bg-slate-700 text-slate-100',
  4: 'bg-indigo-800 text-indigo-100',
  8: 'bg-indigo-600 text-white',
  16: 'bg-violet-600 text-white',
  32: 'bg-fuchsia-600 text-white',
  64: 'bg-rose-600 text-white',
  128: 'bg-amber-500 text-slate-950',
  256: 'bg-amber-400 text-slate-950',
  512: 'bg-emerald-400 text-slate-950',
  1024: 'bg-cyan-400 text-slate-950',
  2048: 'bg-yellow-300 text-slate-950 shadow-[0_0_16px_rgba(253,224,71,0.75)]',
};

const Game2048: React.FC<ArcadeGameStageProps> = ({ themeId, sfxMuted, onScoreChange, onGameEnd }) => {
  const theme = ARCADE_THEMES[themeId];
  const makeFresh = () => spawnTile(spawnTile(Array(16).fill(0)));
  const [board, setBoard] = useState<number[]>(() => makeFresh());
  const [score, setScore] = useState(0);
  const [gameOver, setGameOver] = useState(false);

  const move = useCallback(
    (dir: 'left' | 'right' | 'up' | 'down') => {
      if (gameOver) return;
      const next = Array(16).fill(0);
      let gained = 0;

      for (let i = 0; i < 4; i++) {
        const line: number[] = [];
        for (let j = 0; j < 4; j++) {
          if (dir === 'left') line.push(board[i * 4 + j]);
          else if (dir === 'right') line.push(board[i * 4 + (3 - j)]);
          else if (dir === 'up') line.push(board[j * 4 + i]);
          else line.push(board[(3 - j) * 4 + i]);
        }
        const res = slideLine(line);
        gained += res.gained;
        for (let j = 0; j < 4; j++) {
          if (dir === 'left') next[i * 4 + j] = res.line[j];
          else if (dir === 'right') next[i * 4 + (3 - j)] = res.line[j];
          else if (dir === 'up') next[j * 4 + i] = res.line[j];
          else next[(3 - j) * 4 + i] = res.line[j];
        }
      }

      const changed = next.some((v, idx) => v !== board[idx]);
      if (!changed) return;

      const withSpawn = spawnTile(next);
      const nextScore = score + gained;
      setBoard(withSpawn);
      setScore(nextScore);
      onScoreChange(nextScore);
      playArcadeSfx(gained >= 32 ? 'combo' : gained > 0 ? 'score' : 'click', sfxMuted);

      if (!canMove2048(withSpawn)) {
        setGameOver(true);
        playArcadeSfx('gameover', sfxMuted);
        onGameEnd(nextScore, `2048 · Max tile ${Math.max(...withSpawn)}`);
      }
    },
    [board, gameOver, onGameEnd, onScoreChange, score, sfxMuted]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
      if (k === 'arrowleft' || k === 'a') move('left');
      else if (k === 'arrowright' || k === 'd') move('right');
      else if (k === 'arrowup' || k === 'w') move('up');
      else if (k === 'arrowdown' || k === 's') move('down');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move]);

  const restart = () => {
    playArcadeSfx('click', sfxMuted);
    setBoard(makeFresh());
    setScore(0);
    setGameOver(false);
    onScoreChange(0);
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className={`relative grid grid-cols-4 gap-2 p-2.5 rounded-2xl bg-slate-950/90 border ${theme.borderClass} ${theme.glowClass}`}>
        {board.map((val, idx) => (
          <div
            key={idx}
            className={`w-14 h-14 sm:w-16 sm:h-16 rounded-xl flex items-center justify-center font-extrabold text-base sm:text-lg transition-all ${
              TILE_COLORS[val] || 'bg-yellow-300 text-slate-950'
            }`}
          >
            {val || ''}
          </div>
        ))}
        {gameOver && (
          <div className="absolute inset-0 rounded-2xl bg-slate-950/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2">
            <div className="text-sm font-bold text-white">No Moves Left · {score} pts</div>
            <button
              type="button"
              onClick={restart}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Play Again
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 text-xs">
        <button type="button" onClick={() => move('left')} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20">◀</button>
        <button type="button" onClick={() => move('up')} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20">▲</button>
        <button type="button" onClick={() => move('down')} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20">▼</button>
        <button type="button" onClick={() => move('right')} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20">▶</button>
        <button type="button" onClick={restart} className="ml-2 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20" title="Restart">
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

/* ================================================================== *
 * 5. MEMORY MATRIX (Working-Memory Pattern Recall)
 * ================================================================== */
const MemoryMatrixGame: React.FC<ArcadeGameStageProps> = ({
  difficulty,
  themeId,
  sfxMuted,
  onScoreChange,
  onGameEnd,
}) => {
  const theme = ARCADE_THEMES[themeId];
  const [level, setLevel] = useState(1);
  const [score, setScore] = useState(0);
  const [phase, setPhase] = useState<'preview' | 'recall' | 'gameover'>('preview');
  const [pattern, setPattern] = useState<number[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [wrongTile, setWrongTile] = useState<number | null>(null);

  const gridSize = level <= 2 ? 3 : level <= 5 ? 4 : 5;
  const tileCount = Math.min(gridSize * gridSize - 2, 2 + level);

  const startLevel = useCallback(
    (lvl: number) => {
      const size = lvl <= 2 ? 3 : lvl <= 5 ? 4 : 5;
      const total = size * size;
      const count = Math.min(total - 2, 2 + lvl);
      const chosen = new Set<number>();
      while (chosen.size < count) {
        chosen.add(Math.floor(Math.random() * total));
      }
      setPattern(Array.from(chosen));
      setSelected([]);
      setWrongTile(null);
      setPhase('preview');
    },
    []
  );

  useEffect(() => {
    startLevel(1);
  }, [startLevel]);

  useEffect(() => {
    if (phase !== 'preview') return;
    const ms = difficulty === 'chill' ? 1800 : difficulty === 'turbo' ? 950 : 1350;
    const t = window.setTimeout(() => setPhase('recall'), ms);
    return () => window.clearTimeout(t);
  }, [phase, difficulty, level]);

  const handleTileClick = (idx: number) => {
    if (phase !== 'recall' || selected.includes(idx)) return;
    if (pattern.includes(idx)) {
      const nextSel = [...selected, idx];
      setSelected(nextSel);
      if (nextSel.length === pattern.length) {
        const nextScore = score + level * 30;
        setScore(nextScore);
        onScoreChange(nextScore);
        playArcadeSfx('levelup', sfxMuted);
        const nextLvl = level + 1;
        setLevel(nextLvl);
        window.setTimeout(() => startLevel(nextLvl), 420);
      } else {
        playArcadeSfx('score', sfxMuted);
      }
    } else {
      setWrongTile(idx);
      setPhase('gameover');
      playArcadeSfx('gameover', sfxMuted);
      onGameEnd(score, `Memory Matrix · Reached Lv.${level}`);
    }
  };

  const restart = () => {
    playArcadeSfx('click', sfxMuted);
    setLevel(1);
    setScore(0);
    onScoreChange(0);
    startLevel(1);
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center gap-3 text-xs">
        <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 font-semibold">
          Level {level} ({gridSize}×{gridSize})
        </span>
        <span className="text-slate-300">
          {phase === 'preview'
            ? `Memorize ${tileCount} glowing tiles...`
            : phase === 'recall'
              ? `Recall ${selected.length}/${pattern.length}`
              : 'Pattern missed!'}
        </span>
      </div>

      <div
        className={`relative grid gap-2 p-3 rounded-2xl bg-slate-950/90 border ${theme.borderClass} ${theme.glowClass}`}
        style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: gridSize * gridSize }).map((_, idx) => {
          const isLit =
            (phase === 'preview' && pattern.includes(idx)) ||
            (phase === 'recall' && selected.includes(idx)) ||
            (phase === 'gameover' && pattern.includes(idx));
          const isWrong = wrongTile === idx;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleTileClick(idx)}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl border transition-all ${
                isWrong
                  ? 'bg-rose-500 border-rose-300 scale-95'
                  : isLit
                    ? 'bg-emerald-400 border-emerald-200 shadow-[0_0_14px_rgba(52,211,153,0.7)]'
                    : 'bg-slate-800/80 border-white/10 hover:bg-slate-700/80'
              }`}
            />
          );
        })}

        {phase === 'gameover' && (
          <div className="absolute inset-0 rounded-2xl bg-slate-950/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2">
            <div className="text-sm font-bold text-white">Level {level} · {score} pts</div>
            <button
              type="button"
              onClick={restart}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-bold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Play Again
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/* ================================================================== *
 * 6. CODE SPRINT (60s CS & Study Typing Speed Test)
 * ================================================================== */
const CS_WORDS = [
  'algorithm', 'binary', 'compiler', 'database', 'recursion', 'pointer', 'pipeline', 'cache',
  'mutex', 'thread', 'deadlock', 'btree', 'hash', 'graph', 'matrix', 'vector', 'promise',
  'async', 'await', 'closure', 'schema', 'index', 'query', 'commit', 'branch', 'deploy',
  'kernel', 'register', 'opcode', 'stack', 'queue', 'heap', 'focus', 'streak', 'module',
  'interface', 'generic', 'runtime', 'latency', 'throughput', 'encrypt', 'socket', 'packet',
];

const CodeSprintGame: React.FC<ArcadeGameStageProps> = ({
  difficulty,
  themeId,
  sfxMuted,
  onScoreChange,
  onGameEnd,
}) => {
  const theme = ARCADE_THEMES[themeId];
  const durationSec = difficulty === 'chill' ? 45 : 60;
  const [timeLeft, setTimeLeft] = useState(durationSec);
  const [started, setStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  const [input, setInput] = useState('');
  const [wordIdx, setWordIdx] = useState(0);
  const [correctWords, setCorrectWords] = useState(0);
  const [totalAttempts, setTotalAttempts] = useState(0);

  const wordList = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < 120; i++) {
      out.push(CS_WORDS[Math.floor(Math.random() * CS_WORDS.length)]);
    }
    return out;
  }, [finished]);

  useEffect(() => {
    if (!started || finished) return;
    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setFinished(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [started, finished]);

  const elapsedSec = Math.max(1, durationSec - timeLeft);
  const liveWpm = Math.round((correctWords / elapsedSec) * 60);
  const accuracy = totalAttempts > 0 ? Math.round((correctWords / totalAttempts) * 100) : 100;

  useEffect(() => {
    if (finished) {
      playArcadeSfx('victory', sfxMuted);
      onScoreChange(liveWpm);
      onGameEnd(liveWpm, `Code Sprint · ${liveWpm} WPM (${accuracy}% acc)`);
    }
  }, [finished]);

  const handleChange = (val: string) => {
    if (finished) return;
    if (!started) setStarted(true);
    if (val.endsWith(' ')) {
      const typed = val.trim();
      const target = wordList[wordIdx];
      setTotalAttempts((n) => n + 1);
      if (typed === target) {
        setCorrectWords((c) => {
          const next = c + 1;
          const wpmNow = Math.round((next / Math.max(1, durationSec - timeLeft)) * 60);
          onScoreChange(wpmNow);
          return next;
        });
        playArcadeSfx('score', sfxMuted);
      } else {
        playArcadeSfx('bounce', sfxMuted);
      }
      setWordIdx((i) => i + 1);
      setInput('');
    } else {
      setInput(val);
    }
  };

  const restart = () => {
    playArcadeSfx('click', sfxMuted);
    setTimeLeft(durationSec);
    setStarted(false);
    setFinished(false);
    setInput('');
    setWordIdx(0);
    setCorrectWords(0);
    setTotalAttempts(0);
    onScoreChange(0);
  };

  return (
    <div className={`w-full max-w-md rounded-2xl p-4 bg-slate-950/90 border ${theme.borderClass} ${theme.glowClass} space-y-3`}>
      <div className="flex items-center justify-between text-xs">
        <span className="font-mono font-bold text-amber-300">⏱ {timeLeft}s</span>
        <span className="font-mono font-bold text-emerald-300">{liveWpm} WPM</span>
        <span className="font-mono text-sky-300">{accuracy}% Acc</span>
      </div>

      <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 flex flex-wrap gap-2 text-sm font-mono min-h-[72px]">
        {wordList.slice(wordIdx, wordIdx + 10).map((w, idx) => (
          <span
            key={`${wordIdx}-${idx}`}
            className={
              idx === 0
                ? 'px-2 py-0.5 rounded bg-indigo-500/35 text-white font-bold border border-indigo-400/50'
                : 'text-slate-400'
            }
          >
            {w}
          </span>
        ))}
      </div>

      {finished ? (
        <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35">
          <div className="text-xs">
            <div className="font-bold text-white">Sprint Done · {liveWpm} WPM</div>
            <div className="text-emerald-200">{correctWords} words · {accuracy}% accuracy</div>
          </div>
          <button
            type="button"
            onClick={restart}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-bold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => handleChange(e.target.value)}
            placeholder="Type highlighted word + Space..."
            className="flex-1 rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-indigo-400"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            onClick={restart}
            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs"
            title="Restart"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

/* ================================================================== *
 * 7. BINARY & MENTAL MATH BLITZ (30s Rapid-Fire CS Quiz)
 * ================================================================== */
interface BlitzQuestion {
  prompt: string;
  tag: 'BINARY' | 'MATH';
  answer: number;
  options: number[];
}

function makeBlitzQuestion(difficulty: ArcadeDifficulty): BlitzQuestion {
  const isBinary = Math.random() < 0.45;
  if (isBinary) {
    const maxVal = difficulty === 'chill' ? 15 : difficulty === 'turbo' ? 63 : 31;
    const ans = 2 + Math.floor(Math.random() * (maxVal - 1));
    const bits = difficulty === 'chill' ? 4 : difficulty === 'turbo' ? 6 : 5;
    const binStr = ans.toString(2).padStart(bits, '0');
    const opts = new Set<number>([ans]);
    while (opts.size < 4) {
      const delta = (Math.floor(Math.random() * 9) - 4) || 1;
      const cand = Math.max(1, ans + delta);
      opts.add(cand);
    }
    return {
      prompt: `0b${binStr} = ?`,
      tag: 'BINARY',
      answer: ans,
      options: Array.from(opts).sort(() => Math.random() - 0.5),
    };
  }

  const ops = difficulty === 'chill' ? ['+', '-'] : ['+', '-', '×'];
  const op = ops[Math.floor(Math.random() * ops.length)];
  const a = op === '×' ? 3 + Math.floor(Math.random() * 11) : 8 + Math.floor(Math.random() * 35);
  const b = op === '×' ? 2 + Math.floor(Math.random() * 9) : 4 + Math.floor(Math.random() * 25);
  const ans = op === '+' ? a + b : op === '-' ? a - b : a * b;
  const opts = new Set<number>([ans]);
  while (opts.size < 4) {
    const delta = (Math.floor(Math.random() * 11) - 5) || 2;
    opts.add(ans + delta);
  }
  return {
    prompt: `${a} ${op} ${b} = ?`,
    tag: 'MATH',
    answer: ans,
    options: Array.from(opts).sort(() => Math.random() - 0.5),
  };
}

const BinaryMathBlitzGame: React.FC<ArcadeGameStageProps> = ({
  difficulty,
  themeId,
  sfxMuted,
  onScoreChange,
  onGameEnd,
}) => {
  const theme = ARCADE_THEMES[themeId];
  const [timeLeft, setTimeLeft] = useState(30);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [finished, setFinished] = useState(false);
  const [question, setQuestion] = useState<BlitzQuestion>(() => makeBlitzQuestion(difficulty));

  useEffect(() => {
    if (finished) return;
    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setFinished(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [finished]);

  useEffect(() => {
    if (finished) {
      playArcadeSfx('victory', sfxMuted);
      onGameEnd(score, `Binary & Math Blitz (${difficulty})`);
    }
  }, [finished]);

  const answerOption = useCallback(
    (opt: number) => {
      if (finished) return;
      if (opt === question.answer) {
        const nextStreak = streak + 1;
        const pts = 15 + Math.min(20, (nextStreak - 1) * 5);
        const nextScore = score + pts;
        setStreak(nextStreak);
        setScore(nextScore);
        onScoreChange(nextScore);
        playArcadeSfx(nextStreak >= 3 ? 'combo' : 'score', sfxMuted);
      } else {
        setStreak(0);
        playArcadeSfx('gameover', sfxMuted);
      }
      setQuestion(makeBlitzQuestion(difficulty));
    },
    [difficulty, finished, onScoreChange, question.answer, score, sfxMuted, streak]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const idx = ['1', '2', '3', '4'].indexOf(e.key);
      if (idx >= 0 && question.options[idx] !== undefined) {
        answerOption(question.options[idx]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answerOption, question.options]);

  const restart = () => {
    playArcadeSfx('click', sfxMuted);
    setTimeLeft(30);
    setScore(0);
    setStreak(0);
    setFinished(false);
    setQuestion(makeBlitzQuestion(difficulty));
    onScoreChange(0);
  };

  return (
    <div className={`w-full max-w-md rounded-2xl p-4 bg-slate-950/90 border ${theme.borderClass} ${theme.glowClass} space-y-3`}>
      <div className="flex items-center justify-between text-xs">
        <span className="font-mono font-bold text-amber-300">⏱ {timeLeft}s</span>
        <span className="px-2 py-0.5 rounded bg-indigo-500/25 text-indigo-200 font-bold text-[10px]">
          {question.tag}
        </span>
        <span className="font-mono text-emerald-300">🔥 {streak}x Streak</span>
      </div>

      {finished ? (
        <div className="py-6 text-center space-y-3">
          <div className="text-lg font-extrabold text-white">Time&apos;s Up! · {score} pts</div>
          <button
            type="button"
            onClick={restart}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Play Again
          </button>
        </div>
      ) : (
        <>
          <div className="py-5 text-center text-2xl font-mono font-extrabold text-white tracking-wider">
            {question.prompt}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {question.options.map((opt, idx) => (
              <button
                key={`${opt}-${idx}`}
                type="button"
                onClick={() => answerOption(opt)}
                className="py-3 px-3 rounded-xl bg-white/[0.06] hover:bg-indigo-500/30 border border-white/10 hover:border-indigo-400/50 text-sm font-mono font-bold text-white transition flex items-center justify-between"
              >
                <span className="text-[10px] text-slate-400">[{idx + 1}]</span>
                <span>{opt}</span>
                <span className="w-3" />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

/* ================================================================== *
 * UNIFIED ARCADE STAGE ROUTER
 * ================================================================== */
export const ArcadeGameStage: React.FC<ArcadeGameStageProps> = (props) => {
  switch (props.gameId) {
    case 'snake':
      return <SnakeGame {...props} />;
    case 'breakout':
      return <BreakoutGame {...props} />;
    case 'pong':
      return <PongGame {...props} />;
    case '2048':
      return <Game2048 {...props} />;
    case 'memory':
      return <MemoryMatrixGame {...props} />;
    case 'typing':
      return <CodeSprintGame {...props} />;
    case 'mathblitz':
      return <BinaryMathBlitzGame {...props} />;
  }
};
