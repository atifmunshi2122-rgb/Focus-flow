function formatDuration(secs) {
  const s = Math.max(0, Math.round(secs || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
}

let resetArmed = false;
let selectedPopupDayOffset = 0; // 0 = today, -1 = yesterday

function getLocalPopupDateStr(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + (offsetDays || 0));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function safeSend(msg, cb) {
  try {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) return;
      if (cb) cb(res);
    });
  } catch {
    // ignore
  }
}

function formatCountdown(totalSecs) {
  const s = Math.max(0, Math.floor(Number(totalSecs || 0)));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

let lastPomodoroSnapshot = null;

function updatePomodoroCountdownUI() {
  const focusBadge = document.getElementById('focus-badge');
  const pomoCard = document.getElementById('pomodoro-live-card');
  const pomoLabel = document.getElementById('pomodoro-live-label');
  const pomoSubject = document.getElementById('pomodoro-live-subject');
  const pomoCountdown = document.getElementById('pomodoro-countdown');

  if (!lastPomodoroSnapshot) return;
  const s = lastPomodoroSnapshot;
  const isActive = (s.focusRunning || s.isBreak) && s.trackingEnabled;
  const elapsed = s.receivedAtMs ? Math.max(0, Math.floor((Date.now() - s.receivedAtMs) / 1000)) : 0;
  const liveSecs = Math.max(0, Number(s.focusSecondsLeft || 0) - elapsed);
  const clockStr = formatCountdown(liveSecs);

  if (focusBadge) {
    if (!s.trackingEnabled) {
      focusBadge.textContent = 'Paused';
      focusBadge.className = 'pill paused';
    } else if (s.focusRunning && !s.isBreak) {
      const prefix = s.focusSubject ? `Focus · ${s.focusSubject}` : 'Focus';
      focusBadge.textContent = liveSecs > 0 ? `${prefix} · ${clockStr}` : prefix;
      focusBadge.className = 'pill active';
    } else if (s.isBreak) {
      focusBadge.textContent = liveSecs > 0 ? `Break · ${clockStr}` : 'Break';
      focusBadge.className = 'pill active';
    } else {
      focusBadge.textContent = 'Standby';
      focusBadge.className = 'pill';
    }
  }

  if (pomoCard && pomoLabel && pomoSubject && pomoCountdown) {
    if (isActive && liveSecs > 0) {
      pomoCard.style.display = 'flex';
      pomoCard.style.borderColor = s.isBreak ? '#10b981' : '#4f46e5';
      pomoLabel.textContent = s.isBreak ? 'Pomodoro Break' : 'Pomodoro Focus';
      pomoLabel.style.color = s.isBreak ? '#6ee7b7' : '#a5b4fc';
      pomoSubject.textContent = s.focusSubject ? `Subject: ${s.focusSubject}` : 'Synced with FocusFlow App';
      pomoCountdown.textContent = clockStr;
    } else {
      pomoCard.style.display = 'none';
    }
  }
}

function render(snapshot) {
  if (!snapshot) return;

  const dateLabel = document.getElementById('date-label');
  const focusBadge = document.getElementById('focus-badge');
  const accountCard = document.getElementById('account-card');
  const accountName = document.getElementById('account-name');
  const accountEmail = document.getElementById('account-email');
  const connectBtn = document.getElementById('connect-account-btn');
  const unlinkBtn = document.getElementById('unlink-account-btn');
  const studyEl = document.getElementById('study-time');
  const prodEl = document.getElementById('prod-time');
  const wasteEl = document.getElementById('waste-time');
  const shieldToggle = document.getElementById('shield-toggle');
  const trackingToggle = document.getElementById('tracking-toggle');
  const syncStatus = document.getElementById('sync-status');
  const syncTime = document.getElementById('sync-time');
  const sitesCount = document.getElementById('sites-count');
  const listEl = document.getElementById('domain-list');

  if (dateLabel) dateLabel.textContent = snapshot.dateStr || 'Today';
  lastPomodoroSnapshot = {
    trackingEnabled: snapshot.trackingEnabled,
    focusRunning: Boolean(snapshot.focusRunning),
    isBreak: Boolean(snapshot.isBreak),
    focusSubject: snapshot.focusSubject || null,
    focusSecondsLeft: Number(snapshot.focusSecondsLeft || 0),
    receivedAtMs: Date.now(),
  };
  updatePomodoroCountdownUI();

  // Connected FocusFlow / Google Account Card
  const acct = snapshot.pairedAccount;
  const codeConnectBox = document.getElementById('code-connect-box');
  if (accountCard && accountName && accountEmail && connectBtn && unlinkBtn) {
    if (acct && (acct.email || acct.displayName)) {
      accountCard.className = 'account-card linked';
      accountName.textContent = acct.viaCode && acct.codeUsed
        ? `${acct.displayName || 'FocusFlow Account'} · ${acct.codeUsed}`
        : (acct.displayName || 'FocusFlow Account');
      accountEmail.textContent = acct.viaCode
        ? `${acct.email || 'Connected'} (via Code)`
        : (acct.email || 'Connected to FocusFlow');
      connectBtn.style.display = 'none';
      unlinkBtn.style.display = 'inline-block';
      unlinkBtn.textContent = acct.viaCode ? 'Disconnect' : 'Sign Out';
      if (codeConnectBox) codeConnectBox.style.display = 'none';
    } else {
      accountCard.className = 'account-card';
      accountName.textContent = 'Not signed in';
      accountEmail.textContent = 'Sign in with Google or enter a Connection Code';
      connectBtn.style.display = 'inline-block';
      unlinkBtn.style.display = 'none';
      if (codeConnectBox) codeConnectBox.style.display = 'block';
    }
  }

  if (shieldToggle) shieldToggle.checked = Boolean(snapshot.shieldEnabled);
  if (trackingToggle) trackingToggle.checked = snapshot.trackingEnabled !== false;
  const windDownToggle = document.getElementById('winddown-toggle');
  if (windDownToggle) windDownToggle.checked = snapshot.windDownEnabled !== false;

  const restoreBtn = document.getElementById('restore-snoozed-btn');
  const snoozedCount = Array.isArray(snapshot.snoozedTabs) ? snapshot.snoozedTabs.length : 0;
  if (restoreBtn) {
    if (snoozedCount > 0) {
      restoreBtn.style.display = 'block';
      restoreBtn.textContent = `Restore ${snoozedCount} Snoozed Distraction Tab${snoozedCount === 1 ? '' : 's'}`;
    } else {
      restoreBtn.style.display = 'none';
    }
  }

  if (syncStatus) {
    if (snapshot.lastCloudSyncError) {
      syncStatus.textContent = `Cloud sync: ${snapshot.lastCloudSyncError}`;
    } else if (acct && acct.directCloudSync) {
      syncStatus.textContent = snapshot.shieldEnabled ? 'Cloud Sync + Shield Armed' : 'Cloud Sync Active';
    } else {
      syncStatus.textContent = snapshot.shieldEnabled ? 'Shield Armed · Local-first' : 'Shield Off · Local-first';
    }
  }
  if (syncTime) {
    const ts = snapshot.lastCloudSyncAt || snapshot.lastAppSyncAt;
    syncTime.textContent = ts
      ? `Synced ${new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : 'Not synced';
  }

  let studySecs = 0;
  let prodSecs = 0;
  let wasteSecs = 0;
  const domains = Array.isArray(snapshot.domains) ? snapshot.domains : [];
  for (const d of domains) {
    if (d.category === 'study') studySecs += d.seconds || 0;
    else if (d.category === 'productivity') prodSecs += d.seconds || 0;
    else if (d.category === 'social' || d.category === 'entertainment' || d.category === 'waste') {
      wasteSecs += d.seconds || 0;
    }
  }

  if (studyEl) studyEl.textContent = formatDuration(studySecs);
  if (prodEl) prodEl.textContent = formatDuration(prodSecs);
  if (wasteEl) wasteEl.textContent = formatDuration(wasteSecs);
  if (sitesCount) sitesCount.textContent = `${domains.length} site${domains.length === 1 ? '' : 's'}`;

  if (listEl) {
    listEl.textContent = '';
    if (domains.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'No sites tracked yet today.';
      listEl.appendChild(empty);
    } else {
      for (const d of domains.slice(0, 8)) {
        const row = document.createElement('div');
        row.className = 'domain-row';

        const left = document.createElement('div');
        left.style.cssText = 'display:flex;align-items:center;min-width:0;';

        const name = document.createElement('span');
        name.className = 'domain-name';
        name.textContent = d.domain;

        const tag = document.createElement('span');
        tag.className = `tag ${d.category || 'neutral'}`;
        tag.textContent = d.category || 'neutral';

        const time = document.createElement('span');
        time.className = 'time';
        time.textContent = formatDuration(d.seconds);

        left.appendChild(name);
        left.appendChild(tag);
        row.appendChild(left);
        row.appendChild(time);
        listEl.appendChild(row);
      }
    }
  }
}

function refresh() {
  const targetDateStr = getLocalPopupDateStr(selectedPopupDayOffset);
  const todayBtn = document.getElementById('popup-day-today');
  const yestBtn = document.getElementById('popup-day-yesterday');
  if (todayBtn && yestBtn) {
    todayBtn.style.background = selectedPopupDayOffset === 0 ? '#4f46e5' : '#1e293b';
    todayBtn.style.color = selectedPopupDayOffset === 0 ? '#fff' : '#cbd5e1';
    yestBtn.style.background = selectedPopupDayOffset === -1 ? '#4f46e5' : '#1e293b';
    yestBtn.style.color = selectedPopupDayOffset === -1 ? '#fff' : '#cbd5e1';
  }
  safeSend({ type: 'GET_TODAY_SNAPSHOT', dateStr: targetDateStr }, render);
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('popup-day-today')?.addEventListener('click', () => {
    selectedPopupDayOffset = 0;
    refresh();
  });
  document.getElementById('popup-day-yesterday')?.addEventListener('click', () => {
    selectedPopupDayOffset = -1;
    refresh();
  });
  refresh();
  setInterval(updatePomodoroCountdownUI, 1000);
  setInterval(refresh, 5000);

  let activeDomain = '';
  if (chrome.tabs && chrome.tabs.query) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !tab.url) return;
      try {
        const u = new URL(tab.url);
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          activeDomain = u.hostname.replace(/^www\./, '');
          const bar = document.getElementById('quick-site-bar');
          const domEl = document.getElementById('quick-site-domain');
          if (bar && domEl && activeDomain) {
            domEl.textContent = activeDomain;
            bar.style.display = 'flex';
          }
        }
      } catch {
        // ignore non-http tabs
      }
    });
  }

  const syncNowBtn = document.getElementById('sync-now-btn');
  syncNowBtn?.addEventListener('click', () => {
    syncNowBtn.disabled = true;
    syncNowBtn.textContent = 'Syncing...';
    safeSend({ type: 'SYNC_CLOUD_NOW' }, () => {
      syncNowBtn.disabled = false;
      syncNowBtn.textContent = 'Sync Now';
      refresh();
    });
  });

  document.getElementById('mark-study-btn')?.addEventListener('click', () => {
    if (!activeDomain) return;
    safeSend({ type: 'QUICK_CLASSIFY_DOMAIN', domain: activeDomain, mode: 'study' }, refresh);
  });

  document.getElementById('block-site-btn')?.addEventListener('click', () => {
    if (!activeDomain) return;
    safeSend({ type: 'QUICK_CLASSIFY_DOMAIN', domain: activeDomain, mode: 'block' }, refresh);
  });

  document.getElementById('connect-account-btn')?.addEventListener('click', () => {
    safeSend({ type: 'OPEN_FOCUSFLOW_PAIRING', switchAccount: false });
  });

  document.getElementById('unlink-account-btn')?.addEventListener('click', () => {
    safeSend({ type: 'UNLINK_PAIRED_ACCOUNT' }, refresh);
  });

  const codeInput = document.getElementById('connect-code-input');
  const codeBtn = document.getElementById('connect-code-btn');
  const codeMsg = document.getElementById('connect-code-msg');
  const submitConnectCode = () => {
    const raw = (codeInput?.value || '').trim().toUpperCase();
    if (raw.length < 6) {
      if (codeMsg) {
        codeMsg.className = 'code-connect-msg err';
        codeMsg.textContent = 'Enter a valid 6-20 character connection code.';
      }
      return;
    }
    if (codeBtn) {
      codeBtn.disabled = true;
      codeBtn.textContent = 'Linking...';
    }
    if (codeMsg) {
      codeMsg.className = 'code-connect-msg';
      codeMsg.textContent = 'Connecting to FocusFlow account...';
    }
    safeSend({ type: 'REDEEM_CONNECT_CODE', code: raw }, (res) => {
      if (codeBtn) {
        codeBtn.disabled = false;
        codeBtn.textContent = 'Connect';
      }
      if (res && res.ok) {
        if (codeInput) codeInput.value = '';
        if (codeMsg) {
          codeMsg.className = 'code-connect-msg ok';
          codeMsg.textContent = `Connected to ${res.ownerEmail || res.ownerName || 'FocusFlow'}!`;
        }
        refresh();
      } else if (codeMsg) {
        codeMsg.className = 'code-connect-msg err';
        codeMsg.textContent = (res && res.error) || 'Could not connect. Check the code and try again.';
      }
    });
  };
  codeBtn?.addEventListener('click', submitConnectCode);
  codeInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitConnectCode();
    }
  });

  document.getElementById('shield-toggle')?.addEventListener('change', (e) => {
    safeSend({ type: 'TOGGLE_SHIELD', enabled: Boolean(e.target.checked) }, refresh);
  });

  document.getElementById('tracking-toggle')?.addEventListener('change', (e) => {
    safeSend(
      { type: 'UPDATE_PRIVACY_SETTINGS', privacySettings: { trackingEnabled: Boolean(e.target.checked) } },
      refresh
    );
  });

  document.getElementById('winddown-toggle')?.addEventListener('change', (e) => {
    safeSend({ type: 'TOGGLE_WIND_DOWN', enabled: Boolean(e.target.checked) }, refresh);
  });

  document.getElementById('restore-snoozed-btn')?.addEventListener('click', () => {
    safeSend({ type: 'RESTORE_SNOOZED_TABS' }, refresh);
  });

  if (chrome.extension && chrome.extension.isAllowedIncognitoAccess) {
    chrome.extension.isAllowedIncognitoAccess((allowed) => {
      const warn = document.getElementById('incognito-warning');
      if (warn) warn.style.display = allowed ? 'none' : 'block';
    });
  }

  const resetBtn = document.getElementById('reset-btn');
  resetBtn?.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.textContent = 'Confirm Reset?';
      setTimeout(() => {
        resetArmed = false;
        resetBtn.textContent = 'Reset Today';
      }, 4000);
      return;
    }
    resetArmed = false;
    resetBtn.textContent = 'Reset Today';
    safeSend({ type: 'RESET_TODAY' }, refresh);
  });
});
