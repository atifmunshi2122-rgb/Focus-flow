import React, { useEffect, useState } from 'react';
import { Gamepad2, Globe2, Send, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import {
  DREAM_GLOBE_CITIES,
  type DreamGlobeDestination,
  type PaperAirplaneMessage,
} from '../../features/home/homeDreamAndArcade.ts';
import {
  ARCADE_GAMES,
  type ArcadeDifficulty,
  type ArcadeGameId,
} from '../../lib/gamingZoneEngine.ts';
import { ArcadeGameStage } from '../gamification/ArcadeGames.tsx';

/* ------------------------------------------------------------------ *
 * 1. Playable 2-Minute Break Retro Arcade (All 7 Zero-AI Games)
 * ------------------------------------------------------------------ */
export const ArcadeMiniGameModal: React.FC<{
  highScore: number;
  onUpdateHighScore: (score: number) => void;
  onClose: () => void;
}> = ({ highScore, onUpdateHighScore, onClose }) => {
  const [gameMode, setGameMode] = useState<ArcadeGameId>('snake');
  const [difficulty, setDifficulty] = useState<ArcadeDifficulty>('normal');
  const [score, setScore] = useState(0);
  const [breakSecLeft, setBreakSecLeft] = useState(120);
  const [sfxMuted, setSfxMuted] = useState(false);

  useEffect(() => {
    if (breakSecLeft <= 0) return;
    const id = window.setInterval(() => {
      setBreakSecLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [breakSecLeft <= 0]);

  const currentMeta = ARCADE_GAMES.find((g) => g.id === gameMode) || ARCADE_GAMES[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-purple-400/35 bg-[#090d24] text-slate-100 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Gamepad2 className="w-5 h-5 text-purple-300" />
            <div>
              <h3 className="text-sm font-bold text-white">Focus Break Arcade · 7 Games</h3>
              <p className="text-[11px] text-purple-200/80">
                Break Left: {Math.floor(breakSecLeft / 60)}:{String(breakSecLeft % 60).padStart(2, '0')} · Best: {Math.max(highScore, score)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSfxMuted((m) => !m)}
              className="p-1.5 rounded-lg hover:bg-white/10"
              title={sfxMuted ? 'Unmute 8-bit SFX' : 'Mute 8-bit SFX'}
            >
              {sfxMuted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4 text-emerald-300" />}
            </button>
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3 flex flex-col items-center">
          {/* Game Selector Pills */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 w-full text-[11px]">
            {ARCADE_GAMES.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setGameMode(g.id);
                  setScore(0);
                }}
                className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                  gameMode === g.id
                    ? 'bg-indigo-500 text-white'
                    : 'bg-white/10 text-slate-300 hover:bg-white/15'
                }`}
              >
                {g.emoji} {g.title}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between w-full text-xs">
            <div className="flex gap-1 bg-white/5 p-0.5 rounded-lg border border-white/10 text-[10px]">
              {(['chill', 'normal', 'turbo'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDifficulty(d)}
                  className={`px-2 py-0.5 rounded capitalize font-bold ${
                    difficulty === d ? 'bg-purple-500 text-white' : 'text-slate-400'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
            <span className="font-mono font-bold text-amber-300">
              Score: {score} {currentMeta.scoreUnit}
            </span>
          </div>

          {breakSecLeft <= 0 ? (
            <div className="w-full py-10 px-4 rounded-xl border border-purple-400/30 bg-white/5 text-center space-y-3">
              <p className="text-sm font-bold text-white">2-Minute Break Complete!</p>
              <p className="text-xs text-slate-300">
                Final Score: <span className="font-mono font-bold text-amber-300">{score}</span> · Best:{' '}
                <span className="font-mono font-bold text-emerald-300">{Math.max(highScore, score)}</span>
              </p>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-bold text-white transition"
              >
                Return to Focus
              </button>
            </div>
          ) : (
            <ArcadeGameStage
              gameId={gameMode}
              difficulty={difficulty}
              themeId="cyber_neon"
              sfxMuted={sfxMuted}
              highScore={highScore}
              onScoreChange={(s) => {
                setScore(s);
                if (s > highScore) onUpdateHighScore(s);
              }}
              onGameEnd={(finalScore) => {
                if (finalScore > highScore) onUpdateHighScore(finalScore);
              }}
            />
          )}

          <p className="text-[10px] text-slate-400">{currentMeta.controlsHint}</p>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ *
 * 2. Paper Airplane Squad / Vault Message Inbox Modal
 * ------------------------------------------------------------------ */
export const PaperAirplaneInboxModal: React.FC<{
  messages: PaperAirplaneMessage[];
  onMarkAllRead: () => void;
  onSendSelfNote: (text: string) => void;
  onClose: () => void;
}> = ({ messages, onMarkAllRead, onSendSelfNote, onClose }) => {
  const [draft, setDraft] = useState('');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0b1530]/95 text-slate-100 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center">
              <Send className="w-4 h-4 text-sky-300" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Paper Airplane Notes</h3>
              <p className="text-[11px] text-slate-300/75">Squad & Partner encouragement notes landed on desk</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 max-h-[68vh] overflow-y-auto">
          {messages.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4">
              No paper airplane messages yet. Send a motivating reminder below!
            </p>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl border p-3 text-xs ${
                  m.read ? 'border-white/10 bg-white/[0.03]' : 'border-sky-400/40 bg-sky-500/12'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] text-sky-200 font-semibold">
                  <span>
                    ✈️ {m.senderName} ({m.sourceLabel})
                  </span>
                  {!m.read && <span className="px-1.5 py-0.5 rounded bg-sky-500/30 text-[9px]">NEW</span>}
                </div>
                <p className="mt-1 text-slate-100">{m.message}</p>
              </div>
            ))
          )}

          {messages.some((m) => !m.read) && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="w-full py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium"
            >
              Mark All Read
            </button>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              onSendSelfNote(draft.trim());
              setDraft('');
            }}
            className="flex gap-2 pt-2 border-t border-white/10"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Fly a quick encouragement note..."
              className="flex-1 rounded-lg bg-slate-950/70 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold"
            >
              Fly ✈️
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ *
 * 3. Dream Globe Destination Selector Modal
 * ------------------------------------------------------------------ */
export const DreamGlobeModal: React.FC<{
  current: DreamGlobeDestination;
  bestSavingsPct: number;
  onSelectDestination: (dest: DreamGlobeDestination) => void;
  onClose: () => void;
}> = ({ current, bestSavingsPct, onSelectDestination, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
    <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0b1530]/95 text-slate-100 shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center">
            <Globe2 className="w-4.5 h-4.5 text-amber-300" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">3D Dream Globe Milestone</h3>
            <p className="text-[11px] text-amber-200">
              Flight Progress: {bestSavingsPct}% toward {current.city}
            </p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-2.5">
        {DREAM_GLOBE_CITIES.map((city) => {
          const active = city.id === current.id;
          return (
            <button
              key={city.id}
              type="button"
              onClick={() => {
                onSelectDestination(city);
                onClose();
              }}
              className={`w-full text-left flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs transition ${
                active
                  ? 'bg-amber-500/20 border-amber-400/50 text-white'
                  : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-slate-200'
              }`}
            >
              <div>
                <div className="font-semibold">
                  📍 {city.city}, {city.country}
                </div>
                <div className="text-[11px] text-slate-400">{city.goalLabel}</div>
              </div>
              {active && <Sparkles className="w-4 h-4 text-amber-300" />}
            </button>
          );
        })}
      </div>
    </div>
  </div>
);

