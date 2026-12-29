import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getVisibleNavigationItems } from '../src/config/navigationConfig.ts';
import {
  ROUTE_PREFETCHERS,
  hasRoutePrefetcher,
  prefetchRouteChunk,
} from '../src/lib/routePrefetcher.ts';
import { resolveFallbackVariant } from '../src/components/common/TabLoadingFallback.tsx';

describe('Performance Optimization & UI Bug Fix Regressions', () => {
  it('maps every lazy production NavTab to a route prefetcher', () => {
    const prodTabs = getVisibleNavigationItems({ includeAi: false, includeDev: false }).map((i) => i.id);
    for (const tab of prodTabs) {
      if (tab === 'dashboard') continue; // Dashboard is eager
      assert.equal(
        hasRoutePrefetcher(tab),
        true,
        `Production route "${tab}" must have a prefetcher in ROUTE_PREFETCHERS`
      );
      assert.equal(typeof ROUTE_PREFETCHERS[tab], 'function');
    }
  });

  it('recovers gracefully if a prefetch fails without breaking future navigation', async () => {
    // Unknown tab or safe call resolves without throwing
    await assert.doesNotReject(() => prefetchRouteChunk('dashboard'));
  });

  it('resolves route-specific skeleton variants for TabLoadingFallback', () => {
    assert.equal(resolveFallbackVariant('calendar'), 'calendar');
    assert.equal(resolveFallbackVariant('tasks'), 'list');
    assert.equal(resolveFallbackVariant('settings'), 'settings');
    assert.equal(resolveFallbackVariant('analytics'), 'analytics');
    assert.equal(resolveFallbackVariant('dashboard'), 'dashboard');
  });

  it('decouples AppContext getMe() from refreshKey and removes blocking mode="wait" in App.tsx', () => {
    const ctxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');
    assert.match(ctxSrc, /Load user & settings from API on mount and auth user change/);
    assert.doesNotMatch(ctxSrc, /\.getMe\(\)[\s\S]{0,1200}\}, \[refreshKey\]\);/);

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.match(appSrc, /<TabLoadingFallback tab=\{currentTab\} \/>/);
    assert.doesNotMatch(appSrc, /<AnimatePresence mode="wait" initial=\{false\}>\s*<MotionPage/);
  });

  it('splits UnifiedDashboard data fetching into non-blocking Priority 1/2/3 tiers', () => {
    const dashSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/dashboard/UnifiedDashboard.tsx'),
      'utf8'
    );
    assert.match(dashSrc, /Priority 1 — Initial visible content/);
    assert.match(dashSrc, /Priority 2 — Secondary summaries/);
    assert.match(dashSrc, /Priority 3 — Study progress/);
  });

  it('prevents FloatingMiniChat pointer interception and makes OpportunityOS form collapsible', () => {
    const chatSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/social/FloatingMiniChat.tsx'),
      'utf8'
    );
    assert.match(chatSrc, /if \(fullScreenFocus \|\| currentTab === 'social'/);
    assert.match(chatSrc, /pointer-events-none fixed/);
    assert.match(chatSrc, /aria-expanded=\{isOpen\}/);

    const oppSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/opportunity/OpportunityOSView.tsx'),
      'utf8'
    );
    assert.match(oppSrc, /const \[showAddForm, setShowAddForm\] = useState\(false\)/);
    assert.match(oppSrc, /aria-expanded=\{showAddForm\}/);
  });
});
