import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('HunterIdentityHeroFrame: preserves authoritative testids, reduced-motion, visibility pausing, and SVG fallback', () => {
  const heroSrc = readRepoFile('src/components/gamification/HunterIdentityHeroFrame.tsx');

  // Authoritative readouts & accessibility
  assert.match(heroSrc, /data-testid="unified-level-rank"/);
  assert.match(heroSrc, /data-testid="unified-xp-readout"/);
  assert.match(heroSrc, /data-testid="unified-coin-wallet"/);
  assert.match(heroSrc, /role="progressbar"/);

  // Performance & reduced-motion guards
  assert.match(heroSrc, /useReducedMotion/);
  assert.match(heroSrc, /useMotionPreferences/);
  assert.match(heroSrc, /IntersectionObserver/);
  assert.match(heroSrc, /animateAmbient/);

  // Original SVG/CSS fallback (never broken image or hardcoded mock XP)
  assert.match(heroSrc, /HunterSilhouetteFallback/);
  assert.match(heroSrc, /onError=\{\(\) => setAvatarFailed\(true\)\}/);
  assert.doesNotMatch(heroSrc, /13,943|13,978|Math\.random/);
});

test('UnifiedRpgOverviewPanel & GamificationHubView: Hero-first hierarchy and sync mismatch preservation', () => {
  const overviewSrc = readRepoFile('src/components/gamification/UnifiedRpgOverviewPanel.tsx');
  const hubSrc = readRepoFile('src/components/gamification/GamificationHubView.tsx');

  // Sync mismatch & diagnostic tools remain intact
  assert.match(overviewSrc, /HunterIdentityHeroFrame/);
  assert.match(overviewSrc, /data-testid="unified-xp-mismatch-banner"/);
  assert.match(overviewSrc, /data-testid="reconcile-sync-mismatch-btn"/);
  assert.match(overviewSrc, /data-testid="inspect-server-state-btn"/);
  assert.match(overviewSrc, /data-testid="server-sync-diagnostic-card"/);
  assert.match(overviewSrc, /data-testid="legacy-coin-review-panel"/);

  // UnifiedRpgOverviewPanel is placed as primary hero above Sub-Navigation & GamificationHUD
  const heroIdx = hubSrc.indexOf('<UnifiedRpgOverviewPanel');
  const tablistIdx = hubSrc.indexOf('role="tablist"');
  const hudIdx = hubSrc.indexOf('<GamificationHUD');
  assert.ok(heroIdx > 0, 'UnifiedRpgOverviewPanel should be rendered');
  assert.ok(tablistIdx > heroIdx, 'UnifiedRpgOverviewPanel should precede Sub-Navigation');
  assert.ok(hudIdx > tablistIdx, 'GamificationHUD should follow Sub-Navigation');
});

test('SystemQuestsSection, RankEvolutionSection, DailyMissionsPanel: Main/Daily/Side categories & motion safety', () => {
  const questsSrc = readRepoFile('src/components/gamification/SystemQuestsSection.tsx');
  const ranksSrc = readRepoFile('src/components/gamification/RankEvolutionSection.tsx');
  const missionsSrc = readRepoFile('src/components/gamification/DailyMissionsPanel.tsx');

  // Quest categories & server-verified completion wording
  assert.match(questsSrc, /'Main Quest'/);
  assert.match(questsSrc, /'Daily Quest'/);
  assert.match(questsSrc, /'Side Quest'/);
  assert.match(questsSrc, /useReducedMotion/);
  assert.match(questsSrc, /animationsDisabled/);
  assert.doesNotMatch(questsSrc, /onAnimationComplete.*award/i);

  // Rank & Daily Missions motion safety
  assert.match(ranksSrc, /useMotionPreferences/);
  assert.match(missionsSrc, /useMotionPreferences/);
});
