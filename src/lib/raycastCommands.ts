import { api } from './api.ts';
import { resolveCategoryByKeywordRules } from './csvExpenseImporter.ts';
import { getTodayDateString } from './dateTime.ts';
import { BUILT_IN_MIXER_PRESETS, setAmbientMixerLayers, stopAmbientMixer } from './ambientAudio.ts';
import { isTactileSfxEnabled, playTactileSfx, setTactileSfxEnabled } from './tactileAudio.ts';
import { triggerMicroConfetti } from './microConfetti.ts';
import type { UniversalSearchHit } from './searchEngine.tsx';

/**
 * Safe deterministic arithmetic evaluator for Raycast-style inline calculator.
 * Supports +, -, *, /, %, parentheses, decimals (strictly numeric tokens only).
 */
export function evalSafeArithmetic(raw: string): number | null {
  const expr = raw.trim().replace(/^=/, '').trim();
  if (!expr || !/[0-9]/.test(expr) || !/[+\-*/%]/.test(expr)) return null;
  if (!/^[0-9+\-*/().%\s]+$/.test(expr)) return null;
  try {
    const val = Function(`"use strict"; return (${expr});`)();
    if (typeof val === 'number' && Number.isFinite(val)) {
      return Math.round(val * 10000) / 10000;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildRaycastSmartHits(params: {
  query: string;
  closePalette: () => void;
  openCinemaZen: () => void;
  triggerRefresh: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}): UniversalSearchHit[] {
  const { query, closePalette, openCinemaZen, triggerRefresh, showToast } = params;
  const trimmed = query.trim();
  const hits: UniversalSearchHit[] = [];

  // 1. Live Inline Calculator (= 1450 * 1.18 or 2500 / 12)
  const calcResult = evalSafeArithmetic(trimmed);
  if (calcResult !== null) {
    const formatted = calcResult.toLocaleString();
    hits.push({
      id: 'raycast_calc',
      filterGroup: 'actions',
      groupLabel: 'Instant Calculator',
      title: `= ${formatted}`,
      subtitle: `Press Enter to copy result of ${trimmed.replace(/^=/, '').trim()}`,
      iconName: 'Sparkles',
      badge: 'Calculator',
      badgeTone: 'accent',
      score: 1000,
      run: () => {
        playTactileSfx('pop');
        if (navigator.clipboard) {
          void navigator.clipboard.writeText(String(calcResult)).catch(() => {});
        }
        closePalette();
        showToast(`Copied ${formatted} to clipboard`, 'success');
      },
    });
  }

  // 2. Quick-Log Task ("task finish DBMS viva")
  const taskMatch = trimmed.match(/^task\s+(.+)$/i);
  if (taskMatch && taskMatch[1].trim()) {
    const taskTitle = taskMatch[1].trim();
    hits.push({
      id: 'raycast_quick_task',
      filterGroup: 'actions',
      groupLabel: 'Quick Commands',
      title: `Create Task: "${taskTitle}"`,
      subtitle: 'Instant Quick-Log · Due Today',
      iconName: 'CheckSquare',
      badge: 'Quick Add',
      badgeTone: 'success',
      score: 990,
      run: () => {
        playTactileSfx('pop');
        closePalette();
        void api
          .createTask({
            title: taskTitle,
            description: 'Created via ⌘K Command Palette',
            priority: 'medium',
            estimatedPomodoros: 1,
            dueDate: getTodayDateString(),
          })
          .then(() => {
            triggerMicroConfetti({ particleCount: 24 });
            triggerRefresh();
            showToast(`Task created: "${taskTitle}"`, 'success');
          })
          .catch(() => showToast('Could not create task', 'error'));
      },
    });
  }

  // 3. Quick-Log Expense ("spend 180 lunch" or "pay 250 coffee")
  const spendMatch = trimmed.match(/^(?:spend|pay|expense)\s+(\d+(?:\.\d{1,2})?)\s+(.+)$/i);
  if (spendMatch) {
    const rupees = Number(spendMatch[1]);
    const desc = spendMatch[2].trim();
    if (Number.isFinite(rupees) && rupees > 0 && desc) {
      hits.push({
        id: 'raycast_quick_expense',
        filterGroup: 'actions',
        groupLabel: 'Quick Commands',
        title: `Log Expense: ₹${rupees} — ${desc}`,
        subtitle: 'Instant Quick-Log · Today (UPI/Bank)',
        iconName: 'Wallet',
        badge: 'Quick Spend',
        badgeTone: 'warning',
        score: 990,
        run: () => {
          playTactileSfx('pop');
          closePalette();
          void api
            .getCategories()
            .catch(() => [])
            .then((cats) => {
              const resolved = resolveCategoryByKeywordRules(desc, cats);
              return api.createExpense({
                type: 'variable',
                categoryId: resolved.id,
                amountPaise: Math.round(rupees * 100),
                date: getTodayDateString(),
                description: desc,
                paymentMethod: 'upi_bank',
                notes: 'Logged via ⌘K Command Palette',
              });
            })
            .then(() => {
              triggerRefresh();
              showToast(`Logged ₹${rupees} (${desc})`, 'success');
            })
            .catch(() => showToast('Could not log expense', 'error'));
        },
      });
    }
  }

  // 4. Cinema Zen Mode
  const lower = trimmed.toLowerCase();
  if (!lower || 'zen cinema flip clock fullscreen focus'.includes(lower) || lower.includes('zen')) {
    hits.push({
      id: 'raycast_cinema_zen',
      filterGroup: 'actions',
      groupLabel: 'Focus Atmosphere',
      title: 'Enter Cinema Zen Focus Mode',
      subtitle: 'Full-screen Mechanical Flip Clock & Ambient Visualizer',
      iconName: 'Timer',
      badge: 'Zen',
      badgeTone: 'accent',
      score: lower ? 850 : 60,
      run: () => {
        playTactileSfx('chime');
        closePalette();
        openCinemaZen();
      },
    });
  }

  // 5. Tactile UI Sound Pack Toggle
  if (lower && ('sound audio tactile click sfx mute'.includes(lower) || lower.includes('sound') || lower.includes('sfx'))) {
    const enabled = isTactileSfxEnabled();
    hits.push({
      id: 'raycast_toggle_tactile_sfx',
      filterGroup: 'actions',
      groupLabel: 'Audio & Haptics',
      title: enabled ? 'Mute Tactile UI Click Sounds' : 'Enable Tactile UI Click Sounds',
      subtitle: 'Subtle synthetic Web Audio feedback on tabs & actions',
      iconName: 'Sparkles',
      badge: enabled ? 'ON' : 'OFF',
      badgeTone: enabled ? 'success' : 'neutral',
      score: 820,
      run: () => {
        const next = !enabled;
        setTactileSfxEnabled(next);
        if (next) playTactileSfx('toggle_on');
        closePalette();
        showToast(next ? 'Tactile UI Sounds enabled' : 'Tactile UI Sounds muted', 'info');
      },
    });
  }

  // 6. Multi-Layer Ambient Soundscape Quick Switch
  if (lower && (lower.includes('rain') || lower.includes('lofi') || lower.includes('monsoon') || lower.includes('ambient') || lower.includes('cafe'))) {
    for (const preset of BUILT_IN_MIXER_PRESETS) {
      hits.push({
        id: `raycast_vibe_${preset.id}`,
        filterGroup: 'actions',
        groupLabel: 'Ambient Soundscapes',
        title: `Play Ambient Vibe: ${preset.name}`,
        subtitle: 'Multi-layer Web Audio focus soundscape',
        iconName: 'Sparkles',
        badge: 'Audio',
        badgeTone: 'accent',
        score: 810,
        run: () => {
          playTactileSfx('pop');
          closePalette();
          void setAmbientMixerLayers(preset.layers);
          showToast(`Playing ambient vibe: ${preset.name}`, 'success');
        },
      });
    }
    hits.push({
      id: 'raycast_vibe_mute',
      filterGroup: 'actions',
      groupLabel: 'Ambient Soundscapes',
      title: 'Mute All Ambient Soundscapes',
      subtitle: 'Stop all active ambient mixer layers',
      iconName: 'Sparkles',
      badge: 'Audio',
      badgeTone: 'neutral',
      score: 800,
      run: () => {
        stopAmbientMixer();
        closePalette();
        showToast('Ambient soundscape muted', 'info');
      },
    });
  }

  return hits;
}
