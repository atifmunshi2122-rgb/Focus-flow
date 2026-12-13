import { api } from './api.ts';
import { resolveCategoryByKeywordRules } from './csvExpenseImporter.ts';
import { getTodayDateString } from './dateTime.ts';
import { parseQuickCommand } from './quickCommandParser.ts';
import { BUILT_IN_MIXER_PRESETS, setAmbientMixerLayers, stopAmbientMixer } from './ambientAudio.ts';
import { isTactileSfxEnabled, playTactileSfx, setTactileSfxEnabled } from './tactileAudio.ts';
import { triggerMicroConfetti } from './microConfetti.ts';
import { haptics } from './haptics.ts';
import type { NavTab } from '../context/AppContext.tsx';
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

const THEME_QUICK_ALIASES: Array<{ id: string; label: string; keywords: string[] }> = [
  { id: 'oled', label: 'OLED True Pitch-Black (#000000)', keywords: ['oled', 'black', 'pitch', 'amoled'] },
  { id: 'glassmorphism', label: 'Glassmorphism (Frosted)', keywords: ['glass', 'glassmorphism', 'frosted'] },
  { id: 'minimalism', label: 'Minimalism (Hairline)', keywords: ['minimal', 'minimalism', 'clean'] },
  { id: 'editorial', label: 'Editorial Serif', keywords: ['editorial', 'serif', 'magazine'] },
  { id: 'aurora', label: 'Aurora Ambient', keywords: ['aurora', 'northern', 'mesh'] },
  { id: 'cyberpunk', label: 'Cyberpunk HUD', keywords: ['cyber', 'cyberpunk', 'neon'] },
];

export function buildRaycastSmartHits(params: {
  query: string;
  closePalette: () => void;
  openCinemaZen: () => void;
  triggerRefresh: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onNavigate?: (tab: NavTab) => void;
  onStartTimer?: () => void;
  onToggleTheme?: () => void;
  onApplyThemeStyle?: (styleId: string) => void;
  isDarkMode?: boolean;
}): UniversalSearchHit[] {
  const {
    query,
    closePalette,
    openCinemaZen,
    triggerRefresh,
    showToast,
    onNavigate,
    onStartTimer,
    onToggleTheme,
    onApplyThemeStyle,
    isDarkMode,
  } = params;
  const trimmed = query.trim();
  const normalizedCmd = trimmed.replace(/^>\s*/, '').trim();
  const hits: UniversalSearchHit[] = [];

  // 0. Shorthand & Bank/UPI SMS Parser (-180 food biryani, +5000 allowance, t: DBMS lab tomorrow 10am !high, or UPI SMS)
  const parsedQuick = parseQuickCommand(trimmed);
  if (parsedQuick) {
    if (parsedQuick.kind === 'expense') {
      hits.push({
        id: 'raycast_smart_expense',
        filterGroup: 'actions',
        groupLabel: parsedQuick.source === 'upi_sms' ? 'UPI SMS Parser' : 'Shorthand Quick-Add',
        title: `Log Expense: ₹${parsedQuick.amountRupees} — ${parsedQuick.description}`,
        subtitle: `${parsedQuick.categoryHint ? `${parsedQuick.categoryHint} · ` : ''}${parsedQuick.date} · ${parsedQuick.paymentMethod.toUpperCase()}`,
        iconName: 'Wallet',
        badge: parsedQuick.source === 'upi_sms' ? 'UPI SMS' : 'Expense',
        badgeTone: 'warning',
        score: 1020,
        run: () => {
          haptics.success();
          playTactileSfx('pop');
          closePalette();
          void api
            .getCategories()
            .catch(() => [])
            .then((cats) => {
              const lookup = parsedQuick.categoryHint
                ? `${parsedQuick.categoryHint} ${parsedQuick.description}`
                : parsedQuick.description;
              const resolved = resolveCategoryByKeywordRules(lookup, cats);
              return api.createExpense({
                type: 'variable',
                categoryId: resolved.id,
                amountPaise: parsedQuick.amountPaise,
                date: parsedQuick.date,
                description: parsedQuick.description,
                paymentMethod: parsedQuick.paymentMethod,
                notes:
                  parsedQuick.source === 'upi_sms'
                    ? 'Parsed from UPI/Bank SMS via ⌘K'
                    : 'Logged via ⌘K Shorthand',
              });
            })
            .then(() => {
              triggerRefresh();
              showToast(`Logged ₹${parsedQuick.amountRupees} (${parsedQuick.description})`, 'success');
            })
            .catch(() => showToast('Could not log expense', 'error'));
        },
      });
    } else if (parsedQuick.kind === 'income') {
      hits.push({
        id: 'raycast_smart_income',
        filterGroup: 'actions',
        groupLabel: parsedQuick.source === 'upi_sms' ? 'UPI SMS Parser' : 'Shorthand Quick-Add',
        title: `Log Income: +₹${parsedQuick.amountRupees} — ${parsedQuick.sourceName}`,
        subtitle: `${parsedQuick.date} · Instant Credit`,
        iconName: 'Wallet',
        badge: parsedQuick.source === 'upi_sms' ? 'UPI Credit' : 'Income',
        badgeTone: 'success',
        score: 1020,
        run: () => {
          haptics.success();
          playTactileSfx('pop');
          closePalette();
          void api
            .createIncome({
              source: parsedQuick.sourceName,
              amountPaise: parsedQuick.amountPaise,
              date: parsedQuick.date,
              notes:
                parsedQuick.source === 'upi_sms'
                  ? 'Parsed from UPI/Bank SMS via ⌘K'
                  : 'Logged via ⌘K Shorthand',
            })
            .then(() => {
              triggerRefresh();
              showToast(`Logged +₹${parsedQuick.amountRupees} (${parsedQuick.sourceName})`, 'success');
            })
            .catch(() => showToast('Could not log income', 'error'));
        },
      });
    } else if (parsedQuick.kind === 'task') {
      hits.push({
        id: 'raycast_smart_task',
        filterGroup: 'actions',
        groupLabel: 'Shorthand Quick-Add',
        title: `Create Task: "${parsedQuick.title}"`,
        subtitle: `Due ${parsedQuick.dueDate} · Priority ${parsedQuick.priority.toUpperCase()}`,
        iconName: 'CheckSquare',
        badge: 't: Task',
        badgeTone: 'success',
        score: 1020,
        run: () => {
          haptics.success();
          playTactileSfx('pop');
          closePalette();
          void api
            .createTask({
              title: parsedQuick.title,
              description: 'Created via ⌘K Shorthand (t:)',
              priority: parsedQuick.priority,
              estimatedPomodoros: 1,
              dueDate: parsedQuick.dueDate,
            })
            .then(() => {
              triggerMicroConfetti({ particleCount: 24 });
              triggerRefresh();
              showToast(`Task created: "${parsedQuick.title}"`, 'success');
            })
            .catch(() => showToast('Could not create task', 'error'));
        },
      });
    }
  }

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
        haptics.tap();
        playTactileSfx('pop');
        if (navigator.clipboard) {
          void navigator.clipboard.writeText(String(calcResult)).catch(() => {});
        }
        closePalette();
        showToast(`Copied ${formatted} to clipboard`, 'success');
      },
    });
  }

  // 2. Quick-Log Task ("task finish DBMS viva" or "> task finish DBMS viva")
  const taskMatch = normalizedCmd.match(/^task\s+(.+)$/i);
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
        haptics.success();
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

  // 3. Quick-Log Expense ("spend 180 lunch", "pay 250 coffee", or "> 180 coffee")
  const spendMatch =
    normalizedCmd.match(/^(?:spend|pay|expense)\s+(\d+(?:\.\d{1,2})?)\s+(.+)$/i) ||
    (trimmed.startsWith('>') ? normalizedCmd.match(/^(\d+(?:\.\d{1,2})?)\s+(.+)$/i) : null);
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
          haptics.success();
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

  // 4. Instant Focus Launch ("focus" or "focus 45" or "timer 25")
  const focusMatch = normalizedCmd.match(/^(?:focus|timer|pomo)(?:\s+(\d{1,3}))?$/i);
  if (focusMatch && onStartTimer) {
    const mins = focusMatch[1] ? Math.max(5, Math.min(180, Number(focusMatch[1]))) : null;
    hits.push({
      id: 'raycast_quick_focus',
      filterGroup: 'actions',
      groupLabel: 'Quick Commands',
      title: mins ? `Start Focus Session (${mins}m target)` : 'Start Focus Timer Now',
      subtitle: 'Jump to Focus Lab & start Pomodoro immediately',
      iconName: 'Timer',
      badge: mins ? `${mins}m` : 'Start',
      badgeTone: 'accent',
      score: 960,
      run: () => {
        haptics.success();
        playTactileSfx('chime');
        closePalette();
        onNavigate?.('focus');
        onStartTimer();
        showToast(mins ? `Focus started (${mins}m target)` : 'Focus timer started', 'success');
      },
    });
  }

  // 5. Instant Theme / OLED Switch ("theme oled", "oled", "theme light", "theme dark")
  const lower = normalizedCmd.toLowerCase();
  if (lower && (lower.startsWith('theme') || lower.includes('oled') || lower.includes('glass'))) {
    const themeQuery = lower.replace(/^theme\s*/, '').trim();
    if (onToggleTheme && (!themeQuery || themeQuery === 'dark' || themeQuery === 'light' || themeQuery === 'toggle')) {
      hits.push({
        id: 'raycast_theme_mode_toggle',
        filterGroup: 'settings',
        groupLabel: 'Appearance',
        title: isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Instant global appearance toggle',
        iconName: isDarkMode ? 'Sun' : 'Moon',
        badge: 'Theme',
        badgeTone: 'accent',
        score: 940,
        run: () => {
          haptics.tap();
          playTactileSfx('toggle_on');
          closePalette();
          onToggleTheme();
        },
      });
    }
    if (onApplyThemeStyle) {
      for (const preset of THEME_QUICK_ALIASES) {
        if (!themeQuery || preset.keywords.some((kw) => kw.includes(themeQuery) || themeQuery.includes(kw))) {
          hits.push({
            id: `raycast_theme_${preset.id}`,
            filterGroup: 'settings',
            groupLabel: 'Theme Presets',
            title: `Apply Theme: ${preset.label}`,
            subtitle: 'Switch design system instantly without opening Settings',
            iconName: 'Palette',
            badge: preset.id === 'oled' ? 'OLED' : 'Style',
            badgeTone: 'accent',
            score: preset.id === 'oled' ? 950 : 920,
            run: () => {
              haptics.tap();
              playTactileSfx('pop');
              closePalette();
              onApplyThemeStyle(preset.id);
              showToast(`Applied ${preset.label}`, 'success');
            },
          });
        }
      }
    }
  }

  // 6. Dashboard Calm Mode Toggle ("calm", "calm mode", "minimal dashboard")
  if (lower && ('calm mode minimal dashboard clean'.includes(lower) || lower.includes('calm'))) {
    hits.push({
      id: 'raycast_calm_mode',
      filterGroup: 'actions',
      groupLabel: 'Dashboard Focus',
      title: 'Toggle Dashboard Calm Mode',
      subtitle: 'Hide secondary widgets & show only daily essentials',
      iconName: 'LayoutDashboard',
      badge: 'Calm',
      badgeTone: 'success',
      score: 930,
      run: () => {
        haptics.tap();
        playTactileSfx('toggle_on');
        closePalette();
        onNavigate?.('dashboard');
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('ff:toggle-calm-mode'));
        }, 40);
      },
    });
  }

  // 7. Shareable 9:16 Story Card & Focus Receipt ("story", "receipt", "share card")
  if (lower && ('story card receipt share export summary'.includes(lower) || lower.includes('story') || lower.includes('receipt'))) {
    hits.push({
      id: 'raycast_story_card',
      filterGroup: 'actions',
      groupLabel: 'Shareable Cards',
      title: "Open Today's 9:16 Story Card & Receipt",
      subtitle: 'Export branded 1080×1920 story PNG or thermal receipt',
      iconName: 'Receipt',
      badge: '9:16 PNG',
      badgeTone: 'accent',
      score: 925,
      run: () => {
        haptics.tap();
        playTactileSfx('pop');
        closePalette();
        onNavigate?.('dashboard');
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('ff:open-receipt-modal'));
        }, 60);
      },
    });
  }

  // 8. Cinema Zen Mode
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
        haptics.tap();
        playTactileSfx('chime');
        closePalette();
        openCinemaZen();
      },
    });
  }

  // 9. Tactile UI Sound Pack Toggle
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

  // 10. Multi-Layer Ambient Soundscape Quick Switch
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
