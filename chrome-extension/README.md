# FocusFlow Digital Wellbeing Companion (Chrome / Brave / Edge)

100% local, zero-AI Manifest V3 extension that tracks active browser domains, classifies YouTube Lectures vs YouTube Shorts deterministically, syncs live with your FocusFlow & Finance app, and enables an optional **Focus Shield** on distraction sites while your Pomodoro timer is running.

## Install in 30 Seconds (Free)
1. Open `chrome://extensions` in Chrome, Brave, or Edge.
2. Enable **Developer mode** (top-right switch).
3. Click **Load unpacked** and select this `chrome-extension/` folder.
4. Open FocusFlow & Finance (`localhost` or your deployed Vercel/Firebase URL) — stats sync automatically every 20 seconds into **Focus → Analytics & Score → Digital Wellbeing**.

## Privacy & Permissions Disclosure

### Host Permissions & Content Scripts
- **FocusFlow App Origins** (`focus-flow-by-atif.vercel.app`, `.web.app`, `.firebaseapp.com`, `localhost`/`127.0.0.1`): Used by `content.js` to bridge Pomodoro timer state and sync domain summaries into your signed-in workspace.
- **Broad HTTP/HTTPS Match (`https://*/*`, `http://*/*`, excluding FocusFlow origins)**: Required by `shield.js` so **Focus Shield** can display the distraction-block overlay on any site you choose to block during a focus session.
- **Extension Permissions:** `tabs` (active domain accounting), `storage` (local `chrome.storage.local` persistence), `idle` (pause tracking when AFK), `alarms` (periodic aggregation/cleanup), `nativeMessaging` (optional desktop bridge), `contextMenus` (manual save-to-FocusFlow capture action).

### Local vs Cloud Data Boundaries
- **Stored locally (`chrome.storage.local`):** Active domain counters, privacy settings, `excludedDomains`, and user-initiated `pendingCaptures` (which may include URL, title, and selected text locally).
- **Page Titles (`captureTitles`):** **Opt-in, default `false`.** `lastTitle` is omitted from cloud sync unless you explicitly enable title capture.
- **Optional Cloud Sync (when paired/linked):** Sends domain-level time aggregates, category, visit counts, hourly buckets, idle seconds, and shield/device metadata — raw browsing URLs are **not** transmitted in automatic domain aggregates.
- **Retention & Manual Deletion:** Local retention defaults to **30 days** (`localRetentionDays`, configurable 1–365). You can pause tracking, add `excludedDomains`, and clear local history and cloud snapshots separately from the extension/wellbeing settings.
