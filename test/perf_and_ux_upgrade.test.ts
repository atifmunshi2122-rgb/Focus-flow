import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getRouteSwitchMetrics,
  markRouteSwitchComplete,
  markRouteSwitchStart,
  prefetchCoreRoutesOnIdle,
  shouldSkipIdlePrefetch,
} from '../src/lib/routePrefetcher.ts';
import { resolveAdaptive3DConfig } from '../src/lib/threePerf.ts';

test('Route Prefetcher: records route-switch timing metrics', () => {
  markRouteSwitchStart('planner');
  markRouteSwitchComplete('planner');
  const metrics = getRouteSwitchMetrics();
  assert.ok(metrics.length >= 1);
  const last = metrics[metrics.length - 1];
  assert.equal(last.tab, 'planner');
  assert.equal(typeof last.durationMs, 'number');
  assert.ok((last.durationMs ?? 0) >= 0);
});

test('Route Prefetcher: respects saveData and 2g connections', () => {
  const origNav = globalThis.navigator;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { connection: { saveData: true, effectiveType: '4g' } },
    });
    assert.equal(shouldSkipIdlePrefetch(), true);

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { connection: { saveData: false, effectiveType: '2g' } },
    });
    assert.equal(shouldSkipIdlePrefetch(), true);

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { connection: { saveData: false, effectiveType: '4g' } },
    });
    assert.equal(shouldSkipIdlePrefetch(), false);
  } finally {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: origNav,
    });
  }
});

test('Route Prefetcher: prefetchCoreRoutesOnIdle returns cleanup safely without window', () => {
  const cancel = prefetchCoreRoutesOnIdle(['planner'], 'all');
  assert.equal(typeof cancel, 'function');
  cancel();
});

test('Adaptive 3D Config: scales dpr, shadows, and antialias by viewport and hardware', () => {
  const mobile = resolveAdaptive3DConfig(390, 4, 4);
  assert.equal(mobile.tier, 'low');
  assert.equal(mobile.shadows, false);
  assert.equal(mobile.antialias, false);
  assert.deepEqual(mobile.dpr, [1, 1.15]);

  const tablet = resolveAdaptive3DConfig(768, 8, 8);
  assert.equal(tablet.tier, 'medium');
  assert.equal(tablet.shadows, true);
  assert.equal(tablet.antialias, true);
  assert.deepEqual(tablet.dpr, [1, 1.35]);

  const desktop = resolveAdaptive3DConfig(1440, 8, 8);
  assert.equal(desktop.tier, 'high');
  assert.equal(desktop.shadows, true);
  assert.equal(desktop.antialias, true);
  assert.deepEqual(desktop.dpr, [1, 1.5]);
});
