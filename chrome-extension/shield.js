// FocusFlow Digital Wellbeing 2.0 — Event-Driven Focus Shield, YouTube Study Mode & Mini Pomodoro Pill (shield.js)
// Uses 100% safe DOM APIs (createElement + textContent — ZERO innerHTML interpolation).
// Zero 5-second background polling: reacts to page load, tab visibility, SPA URL changes,
// and push messages from background.js. Updates countdown live locally while visible.

(function () {
  let countdownTimer = null;
  let liveSecondsLeft = 0;
  let tempAllowTimer = null;
  let pillTimer = null;
  let pillSecondsLeft = 0;
  let pillDismissed = false;
  let frictionInterval = null;

  function formatTime(secs) {
    const s = Math.max(0, Math.round(secs || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function stopCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    if (frictionInterval) {
      clearInterval(frictionInterval);
      frictionInterval = null;
    }
  }

  function stopPillTimer() {
    if (pillTimer) {
      clearInterval(pillTimer);
      pillTimer = null;
    }
  }

  function removeShield() {
    stopCountdown();
    const existing = document.getElementById('ff-focus-shield-overlay');
    if (existing) existing.remove();
  }

  // 1. YouTube Distraction-Free Study Mode
  function syncYouTubeStudyMode(enabled) {
    const styleId = 'ff-yt-study-mode';
    const existing = document.getElementById(styleId);
    if (!enabled) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = [
      'ytd-rich-shelf-renderer[is-shorts], ytd-reel-shelf-renderer, a[title="Shorts"], ytd-mini-guide-entry-renderer[aria-label="Shorts"] { display: none !important; }',
      'ytd-browse[page-subtype="home"] #contents.ytd-rich-grid-renderer { display: none !important; }',
      '#secondary, #related, ytd-watch-next-secondary-results-renderer { display: none !important; }',
      '#comments, ytd-comments { display: none !important; }',
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  // 2. Floating Draggable Mini Pomodoro Pill (for Study/Productivity pages)
  function removeMiniPill() {
    stopPillTimer();
    const existing = document.getElementById('ff-mini-pomo-pill');
    if (existing) existing.remove();
  }

  function syncMiniPomodoroPill(res) {
    if (!res || res.shouldBlock || !res.focusRunning || pillDismissed) {
      removeMiniPill();
      return;
    }
    pillSecondsLeft = Math.max(0, Math.round(res.focusSecondsLeft || 0));
    const existing = document.getElementById('ff-mini-pomo-pill');
    if (existing) {
      const timeEl = document.getElementById('ff-mini-pomo-time');
      const subjEl = document.getElementById('ff-mini-pomo-subj');
      if (subjEl) subjEl.textContent = res.focusSubject || 'Focus';
      if (timeEl) timeEl.textContent = pillSecondsLeft > 0 ? formatTime(pillSecondsLeft) : 'Active';
      return;
    }

    const pill = document.createElement('div');
    pill.id = 'ff-mini-pomo-pill';
    pill.style.cssText = [
      'position:fixed',
      'bottom:18px',
      'right:18px',
      'z-index:2147483640',
      'display:flex',
      'align-items:center',
      'gap:8px',
      'padding:8px 12px',
      'border-radius:999px',
      'background:rgba(15,18,28,0.92)',
      'backdrop-filter:blur(12px)',
      'border:1px solid rgba(99,102,241,0.45)',
      'box-shadow:0 10px 30px rgba(0,0,0,0.45)',
      'color:#f8fafc',
      'font-family:Inter,system-ui,-apple-system,sans-serif',
      'font-size:12px',
      'cursor:grab',
      'user-select:none',
    ].join(';');

    const dot = document.createElement('span');
    dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#10b981;flex-shrink:0;';

    const subj = document.createElement('span');
    subj.id = 'ff-mini-pomo-subj';
    subj.textContent = res.focusSubject || 'Focus';
    subj.style.cssText = 'font-weight:600;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

    const timeEl = document.createElement('span');
    timeEl.id = 'ff-mini-pomo-time';
    timeEl.textContent = pillSecondsLeft > 0 ? formatTime(pillSecondsLeft) : 'Active';
    timeEl.style.cssText = 'font-family:ui-monospace,monospace;font-weight:700;color:#a5b4fc;';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.title = 'Hide timer pill on this page';
    closeBtn.style.cssText = 'background:transparent;border:none;color:#94a3b8;font-size:14px;cursor:pointer;padding:0 2px;line-height:1;';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      pillDismissed = true;
      removeMiniPill();
    });

    // Make draggable
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;
    pill.addEventListener('mousedown', (e) => {
      if (e.target === closeBtn) return;
      dragging = true;
      pill.style.cursor = 'grabbing';
      const rect = pill.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      startLeft = rect.left;
      startTop = rect.top;
      pill.style.right = 'auto';
      pill.style.bottom = 'auto';
      pill.style.left = `${startLeft}px`;
      pill.style.top = `${startTop}px`;
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const nx = Math.max(8, Math.min(window.innerWidth - 160, startLeft + (e.clientX - startX)));
      const ny = Math.max(8, Math.min(window.innerHeight - 44, startTop + (e.clientY - startY)));
      pill.style.left = `${nx}px`;
      pill.style.top = `${ny}px`;
    });
    window.addEventListener('mouseup', () => {
      if (dragging) {
        dragging = false;
        pill.style.cursor = 'grab';
      }
    });

    pill.appendChild(dot);
    pill.appendChild(subj);
    pill.appendChild(timeEl);
    pill.appendChild(closeBtn);
    document.documentElement.appendChild(pill);

    stopPillTimer();
    if (pillSecondsLeft > 0) {
      pillTimer = setInterval(() => {
        pillSecondsLeft = Math.max(0, pillSecondsLeft - 1);
        const t = document.getElementById('ff-mini-pomo-time');
        if (t) t.textContent = pillSecondsLeft > 0 ? formatTime(pillSecondsLeft) : 'Active';
      }, 1000);
    }
  }

  // 3. Context-Switch Guard Warning
  function syncContextSwitchGuard(res) {
    const existing = document.getElementById('ff-context-switch-guard');
    const warn = res && res.contextSwitchWarning;
    if (!warn || !warn.active || res.shouldBlock) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;

    const banner = document.createElement('div');
    banner.id = 'ff-context-switch-guard';
    banner.style.cssText = [
      'position:fixed',
      'top:14px',
      'right:14px',
      'z-index:2147483641',
      'display:flex',
      'align-items:center',
      'gap:8px',
      'padding:8px 12px',
      'border-radius:12px',
      'background:rgba(120,53,15,0.92)',
      'border:1px solid rgba(251,191,36,0.45)',
      'color:#fef3c7',
      'font-family:Inter,system-ui,-apple-system,sans-serif',
      'font-size:11px',
      'font-weight:600',
      'box-shadow:0 8px 24px rgba(0,0,0,0.4)',
    ].join(';');

    const text = document.createElement('span');
    text.textContent = `High context switching (${warn.switchesIn2Min} switches / ${warn.openTabs} tabs). Stay anchored!`;

    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = '×';
    dismiss.style.cssText = 'background:transparent;border:none;color:#fde68a;font-size:14px;cursor:pointer;';
    dismiss.addEventListener('click', () => banner.remove());

    banner.appendChild(text);
    banner.appendChild(dismiss);
    document.documentElement.appendChild(banner);
  }

  // 4. Shopping & Impulse-Spend Guard Banner (Focus + Finance Crossover)
  let shoppingDismissed = false;
  function syncShoppingGuard(res) {
    const existing = document.getElementById('ff-shopping-guard');
    const sg = res && res.shoppingGuard;
    if (!sg || !sg.active || res.shouldBlock || shoppingDismissed) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;

    const bar = document.createElement('div');
    bar.id = 'ff-shopping-guard';
    bar.style.cssText = [
      'position:fixed',
      'top:12px',
      'left:50%',
      'transform:translateX(-50%)',
      'z-index:2147483639',
      'display:flex',
      'align-items:center',
      'gap:10px',
      'padding:8px 14px',
      'border-radius:999px',
      'background:rgba(15,23,42,0.94)',
      'backdrop-filter:blur(12px)',
      'border:1px solid rgba(16,185,129,0.45)',
      'box-shadow:0 10px 28px rgba(0,0,0,0.45)',
      'color:#f8fafc',
      'font-family:Inter,system-ui,-apple-system,sans-serif',
      'font-size:12px',
    ].join(';');

    const msg = document.createElement('span');
    const budgetText =
      typeof sg.safeToSpend === 'number'
        ? `Today's Safe-to-Spend: ₹${sg.safeToSpend.toLocaleString()} · `
        : '';
    msg.textContent = `🛒 ${budgetText}Need vs Want?`;
    msg.style.cssText = 'font-weight:600;color:#a7f3d0;';

    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.textContent = '10s Pause';
    pauseBtn.style.cssText =
      'padding:4px 9px;border-radius:999px;border:1px solid rgba(16,185,129,0.45);background:rgba(16,185,129,0.18);color:#6ee7b7;font-size:11px;font-weight:600;cursor:pointer;';
    pauseBtn.addEventListener('click', () => {
      pauseBtn.disabled = true;
      let left = 10;
      pauseBtn.textContent = `Breathe ${left}s`;
      const iv = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(iv);
          pauseBtn.textContent = 'Intentional ✓';
        } else {
          pauseBtn.textContent = `Breathe ${left}s`;
        }
      }, 1000);
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.style.cssText = 'background:transparent;border:none;color:#94a3b8;font-size:14px;cursor:pointer;';
    closeBtn.addEventListener('click', () => {
      shoppingDismissed = true;
      bar.remove();
    });

    bar.appendChild(msg);
    bar.appendChild(pauseBtn);
    bar.appendChild(closeBtn);
    document.documentElement.appendChild(bar);
  }

  function buildBodyText(res, secsLeft) {
    const host = location.hostname.replace(/^www\./, '');
    if (res.reason === 'daily_limit') {
      return `You have spent ${Math.round((res.usedSeconds || 0) / 60)}m on ${host} today.`;
    }
    return `Your focus policy currently restricts ${host}${secsLeft > 0 ? ` (${formatTime(secsLeft)} remaining)` : ''}. Shield unlocks automatically during breaks.`;
  }

  function renderShield(res) {
    removeMiniPill();
    liveSecondsLeft = Math.max(0, Math.round(res.focusSecondsLeft || 0));
    const existingBody = document.getElementById('ff-focus-shield-body');
    if (document.getElementById('ff-focus-shield-overlay')) {
      if (existingBody) existingBody.textContent = buildBodyText(res, liveSecondsLeft);
      return;
    }

    const host = location.hostname.replace(/^www\./, '');
    const isDailyLimit = res.reason === 'daily_limit';
    const isStudyOnly = res.reason === 'study_only';
    const isShorts = res.reason === 'shorts_guard';
    const isScheduled = res.reason === 'scheduled_focus';
    const isWindDown = res.reason === 'wind_down';

    const badgeText = isDailyLimit
      ? 'Daily Limit Reached'
      : isWindDown
        ? 'Late-Night Wind-Down (12:30–6:00)'
        : isShorts
          ? 'YouTube Shorts Protection'
          : isStudyOnly
            ? 'Study-Only Mode Active'
            : isScheduled
              ? 'Scheduled Focus Window'
              : 'FocusFlow Shield Active';

    const titleText = isDailyLimit
      ? `Daily limit (${res.limitMinutes}m) reached`
      : isWindDown
        ? 'Sleep hygiene wind-down active'
        : isShorts
          ? 'YouTube Shorts paused during Focus'
        : isStudyOnly
          ? 'Only Study & Productivity sites allowed'
          : res.focusSubject
            ? `Stay locked in on ${res.focusSubject}`
            : 'Focus session in progress';

    const overlay = document.createElement('div');
    overlay.id = 'ff-focus-shield-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:2147483647',
      'background:rgba(5,6,10,0.95)',
      'backdrop-filter:blur(20px)',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'font-family:Inter,system-ui,-apple-system,sans-serif',
      'color:#f8fafc',
      'padding:24px',
    ].join(';');

    const card = document.createElement('div');
    card.style.cssText =
      'max-width:450px;width:100%;background:#11131a;border:1px solid rgba(255,255,255,0.12);border-radius:20px;padding:28px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,0.65);';

    const badge = document.createElement('div');
    badge.textContent = badgeText;
    badge.style.cssText = `display:inline-flex;align-items:center;padding:5px 12px;border-radius:999px;background:${
      isDailyLimit || isShorts ? 'rgba(244,63,94,0.18)' : 'rgba(99,102,241,0.18)'
    };color:${
      isDailyLimit || isShorts ? '#fb7185' : '#818cf8'
    };font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:14px;`;

    const heading = document.createElement('h2');
    heading.textContent = titleText;
    heading.style.cssText = 'margin:0 0 8px;font-size:20px;font-weight:700;color:#ffffff;';

    const body = document.createElement('p');
    body.id = 'ff-focus-shield-body';
    body.textContent = buildBodyText(res, liveSecondsLeft);
    body.style.cssText = 'margin:0 0 14px;font-size:13px;line-height:1.5;color:#94a3b8;';

    // Live Streak & Timer Strip
    const statsStrip = document.createElement('div');
    statsStrip.style.cssText =
      'display:flex;justify-content:center;gap:12px;margin-bottom:18px;font-size:11px;color:#cbd5e1;';
    const blockedStat = document.createElement('span');
    blockedStat.textContent = `🛡️ ${res.blockedTodayCount || 0} blocked today`;
    blockedStat.style.cssText = 'padding:4px 10px;border-radius:8px;background:rgba(255,255,255,0.05);';
    statsStrip.appendChild(blockedStat);

    if (liveSecondsLeft > 0) {
      const timerStat = document.createElement('span');
      timerStat.id = 'ff-focus-shield-timer-chip';
      timerStat.textContent = `⏱ ${formatTime(liveSecondsLeft)}`;
      timerStat.style.cssText = 'padding:4px 10px;border-radius:8px;background:rgba(99,102,241,0.15);color:#a5b4fc;font-family:ui-monospace,monospace;font-weight:700;';
      statsStrip.appendChild(timerStat);
    }

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap;';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.textContent = 'Back to Study';
    backBtn.style.cssText =
      'padding:10px 18px;border-radius:12px;border:none;background:#6366f1;color:#fff;font-weight:600;font-size:13px;cursor:pointer;';
    backBtn.addEventListener('click', () => {
      backBtn.disabled = true;
      backBtn.textContent = 'Returning...';
      try {
        chrome.runtime.sendMessage({ type: 'REDIRECT_TO_FOCUSFLOW' }, (resp) => {
          if (chrome.runtime.lastError || !resp || !resp.ok) {
            window.location.replace('https://focus-flow-by-atif.vercel.app');
          }
        });
      } catch {
        window.location.replace('https://focus-flow-by-atif.vercel.app');
      }
    });
    actions.appendChild(backBtn);

    // Friction gate container (Anti-Cheat)
    const frictionBox = document.createElement('div');
    frictionBox.style.cssText =
      'display:none;margin-top:16px;padding:12px;border-radius:12px;background:rgba(244,63,94,0.08);border:1px solid rgba(244,63,94,0.25);text-align:left;';

    if (!res.strictNoBypass) {
      const allow5Btn = document.createElement('button');
      allow5Btn.type = 'button';
      allow5Btn.textContent = 'Allow 5 min';
      allow5Btn.style.cssText =
        'padding:10px 16px;border-radius:12px;border:1px solid rgba(255,255,255,0.14);background:transparent;color:#cbd5e1;font-weight:600;font-size:12px;cursor:pointer;';

      const grantTempAllow = () => {
        try {
          chrome.runtime.sendMessage(
            { type: 'GRANT_TEMP_PERMISSION', domain: host, reason: res.reason, manualOverride: false },
            (resp) => {
              if (chrome.runtime.lastError) return;
              if (resp && resp.ok) {
                removeShield();
                scheduleTempAllowRecheck(resp.expiresAtMs);
              }
            }
          );
        } catch {
          // ignore
        }
      };

      const frictionPrompt = document.createElement('div');
      frictionPrompt.style.cssText = 'font-size:11px;color:#fda4af;margin-bottom:8px;font-weight:600;';
      frictionPrompt.textContent = 'Wait 15s or type "I am breaking my focus" to unlock 5 min:';

      const frictionInput = document.createElement('input');
      frictionInput.type = 'text';
      frictionInput.placeholder = 'I am breaking my focus';
      frictionInput.style.cssText =
        'width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:#0b0d14;color:#f8fafc;font-size:12px;margin-bottom:8px;';

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Unlock in 15s';
      confirmBtn.style.cssText =
        'width:100%;padding:8px 12px;border-radius:8px;border:none;background:#e11d48;color:#fff;font-size:12px;font-weight:600;cursor:pointer;opacity:0.5;';

      const updateFrictionReady = (secsLeft) => {
        const typedOk = frictionInput.value.trim().toLowerCase() === 'i am breaking my focus';
        const ready = typedOk || secsLeft <= 0;
        confirmBtn.disabled = !ready;
        confirmBtn.style.opacity = ready ? '1' : '0.5';
        confirmBtn.textContent = ready ? 'Confirm 5m Break' : `Unlock in ${secsLeft}s`;
      };

      let frictionSecs = 15;
      frictionInput.addEventListener('input', () => updateFrictionReady(frictionSecs));
      confirmBtn.addEventListener('click', grantTempAllow);

      frictionBox.appendChild(frictionPrompt);
      frictionBox.appendChild(frictionInput);
      frictionBox.appendChild(confirmBtn);

      allow5Btn.addEventListener('click', () => {
        allow5Btn.style.display = 'none';
        frictionBox.style.display = 'block';
        frictionSecs = 15;
        updateFrictionReady(frictionSecs);
        if (frictionInterval) clearInterval(frictionInterval);
        frictionInterval = setInterval(() => {
          frictionSecs = Math.max(0, frictionSecs - 1);
          updateFrictionReady(frictionSecs);
          if (frictionSecs <= 0 && frictionInterval) {
            clearInterval(frictionInterval);
            frictionInterval = null;
          }
        }, 1000);
      });
      actions.appendChild(allow5Btn);
    }

    const note = document.createElement('div');
    note.textContent = 'FocusFlow Digital Wellbeing 2.0 · Browser Shield';
    note.style.cssText = 'margin-top:16px;font-size:10px;color:#64748b;';

    card.appendChild(badge);
    card.appendChild(heading);
    card.appendChild(body);
    card.appendChild(statsStrip);
    card.appendChild(actions);
    card.appendChild(frictionBox);
    card.appendChild(note);
    overlay.appendChild(card);
    document.documentElement.appendChild(overlay);

    // Local 1-second countdown while overlay is visible (zero service worker wakeups)
    stopCountdown();
    if (liveSecondsLeft > 0) {
      countdownTimer = setInterval(() => {
        liveSecondsLeft = Math.max(0, liveSecondsLeft - 1);
        const bodyEl = document.getElementById('ff-focus-shield-body');
        if (bodyEl) bodyEl.textContent = buildBodyText(res, liveSecondsLeft);
        const chipEl = document.getElementById('ff-focus-shield-timer-chip');
        if (chipEl) chipEl.textContent = `⏱ ${formatTime(liveSecondsLeft)}`;
        if (liveSecondsLeft === 0) {
          stopCountdown();
          checkShield();
        }
      }, 1000);
    }
  }

  function scheduleTempAllowRecheck(expiresAtMs) {
    if (tempAllowTimer) clearTimeout(tempAllowTimer);
    if (!expiresAtMs) return;
    const delayMs = Math.max(1000, expiresAtMs - Date.now() + 500);
    tempAllowTimer = setTimeout(() => {
      if (document.visibilityState === 'visible') checkShield();
    }, delayMs);
  }

  function checkShield() {
    if (document.visibilityState !== 'visible') return;
    try {
      chrome.runtime.sendMessage(
        {
          type: 'GET_SHIELD_STATUS',
          domain: location.hostname,
          url: location.href,
          title: document.title || '',
        },
        (res) => {
          if (chrome.runtime.lastError || !res) return;
          syncYouTubeStudyMode(Boolean(res.youtubeStudyMode));
          syncContextSwitchGuard(res);
          syncShoppingGuard(res);
          if (res.shouldBlock) {
            renderShield(res);
          } else {
            removeShield();
            syncMiniPomodoroPill(res);
            if (res.tempAllowExpiresAtMs) {
              scheduleTempAllowRecheck(res.tempAllowExpiresAtMs);
            }
          }
        }
      );
    } catch {
      // extension reloaded
    }
  }

  // Event-driven triggers (no 5s background polling)
  checkShield();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkShield();
  });
  window.addEventListener('popstate', checkShield);
  window.addEventListener('yt-navigate-finish', checkShield);
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'SHIELD_STATE_CHANGED') {
      checkShield();
    }
  });
})();
