// FocusFlow Digital Wellbeing 2.0 — Event-Driven Focus Shield (shield.js)
// Uses 100% safe DOM APIs (createElement + textContent — ZERO innerHTML interpolation).
// Zero 5-second background polling: reacts to page load, tab visibility, SPA URL changes,
// and push messages from background.js. Updates countdown live locally while visible.

(function () {
  let countdownTimer = null;
  let liveSecondsLeft = 0;
  let tempAllowTimer = null;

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
  }

  function removeShield() {
    stopCountdown();
    const existing = document.getElementById('ff-focus-shield-overlay');
    if (existing) existing.remove();
  }

  function buildBodyText(res, secsLeft) {
    const host = location.hostname.replace(/^www\./, '');
    if (res.reason === 'daily_limit') {
      return `You have spent ${Math.round((res.usedSeconds || 0) / 60)}m on ${host} today.`;
    }
    return `Your focus policy currently restricts ${host}${secsLeft > 0 ? ` (${formatTime(secsLeft)} remaining)` : ''}. Shield unlocks automatically during breaks.`;
  }

  function renderShield(res) {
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

    const badgeText = isDailyLimit
      ? 'Daily Limit Reached'
      : isShorts
        ? 'YouTube Shorts Protection'
        : isStudyOnly
          ? 'Study-Only Mode Active'
          : isScheduled
            ? 'Scheduled Focus Window'
            : 'FocusFlow Shield Active';

    const titleText = isDailyLimit
      ? `Daily limit (${res.limitMinutes}m) reached`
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
      'max-width:440px;width:100%;background:#11131a;border:1px solid rgba(255,255,255,0.12);border-radius:20px;padding:28px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,0.65);';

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
    body.style.cssText = 'margin:0 0 20px;font-size:13px;line-height:1.5;color:#94a3b8;';

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap;';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.textContent = 'Back to Study';
    backBtn.style.cssText =
      'padding:10px 18px;border-radius:12px;border:none;background:#6366f1;color:#fff;font-weight:600;font-size:13px;cursor:pointer;';
    backBtn.addEventListener('click', () => {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        try {
          chrome.runtime.sendMessage({ type: 'REDIRECT_TO_FOCUSFLOW' }, () => {
            void chrome.runtime.lastError;
          });
        } catch {
          window.location.href = 'https://focus-flow-by-atif.vercel.app';
        }
      }
    });
    actions.appendChild(backBtn);

    if (!res.strictNoBypass) {
      const allow5Btn = document.createElement('button');
      allow5Btn.type = 'button';
      allow5Btn.textContent = 'Allow 5 min';
      allow5Btn.style.cssText =
        'padding:10px 16px;border-radius:12px;border:1px solid rgba(255,255,255,0.14);background:transparent;color:#cbd5e1;font-weight:600;font-size:12px;cursor:pointer;';
      allow5Btn.addEventListener('click', () => {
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
      });
      actions.appendChild(allow5Btn);
    }

    const note = document.createElement('div');
    note.textContent = 'FocusFlow Digital Wellbeing 2.0 · Browser Shield';
    note.style.cssText = 'margin-top:16px;font-size:10px;color:#64748b;';

    card.appendChild(badge);
    card.appendChild(heading);
    card.appendChild(body);
    card.appendChild(actions);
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
          if (res.shouldBlock) {
            renderShield(res);
          } else {
            removeShield();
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
