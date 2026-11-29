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

function render(snapshot) {
  if (!snapshot) return;

  const dateLabel = document.getElementById('date-label');
  const focusBadge = document.getElementById('focus-badge');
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
  if (focusBadge) {
    if (!snapshot.trackingEnabled) {
      focusBadge.textContent = 'Paused';
      focusBadge.className = 'pill paused';
    } else if (snapshot.focusRunning && !snapshot.isBreak) {
      focusBadge.textContent = snapshot.focusSubject ? `Focus · ${snapshot.focusSubject}` : 'Focus Active';
      focusBadge.className = 'pill active';
    } else if (snapshot.isBreak) {
      focusBadge.textContent = 'Break';
      focusBadge.className = 'pill active';
    } else {
      focusBadge.textContent = 'Standby';
      focusBadge.className = 'pill';
    }
  }

  if (shieldToggle) shieldToggle.checked = Boolean(snapshot.shieldEnabled);
  if (trackingToggle) trackingToggle.checked = snapshot.trackingEnabled !== false;

  if (syncStatus) {
    syncStatus.textContent = snapshot.shieldEnabled ? 'Shield Armed · Local-first' : 'Shield Off · Local-first';
  }
  if (syncTime) {
    syncTime.textContent = snapshot.lastAppSyncAt
      ? `Synced ${new Date(snapshot.lastAppSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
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
  try {
    chrome.runtime.sendMessage({ type: 'GET_TODAY_SNAPSHOT' }, (res) => {
      if (chrome.runtime.lastError) return;
      render(res);
    });
  } catch {
    // ignore invalidated context
  }
}

document.addEventListener('DOMContentLoaded', () => {
  refresh();

  document.getElementById('shield-toggle')?.addEventListener('change', (e) => {
    chrome.runtime.sendMessage({ type: 'TOGGLE_SHIELD', enabled: Boolean(e.target.checked) }, refresh);
  });

  document.getElementById('tracking-toggle')?.addEventListener('change', (e) => {
    chrome.runtime.sendMessage(
      { type: 'UPDATE_PRIVACY_SETTINGS', privacySettings: { trackingEnabled: Boolean(e.target.checked) } },
      refresh
    );
  });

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
    chrome.runtime.sendMessage({ type: 'RESET_TODAY' }, refresh);
  });
});
