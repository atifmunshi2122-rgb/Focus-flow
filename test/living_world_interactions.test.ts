import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVING_WORLD_INTERACTIVE_OBJECTS,
  activateInteractiveObject,
} from '../src/features/experience-world/objects/interactiveObjects.ts';
import {
  detectWebGLSupport,
  resolveInitialQualityTier,
} from '../src/features/experience-world/quality/adaptiveRenderingManager.ts';

describe('Living World 3D — Interactive Objects & Adaptive Rendering', () => {
  it('routes every interactive room object to its authoritative FocusFlow destination without mutating data', () => {
    const visited: string[] = [];
    assert.ok(LIVING_WORLD_INTERACTIVE_OBJECTS.length >= 8);

    for (const obj of LIVING_WORLD_INTERACTIVE_OBJECTS) {
      const ok = activateInteractiveObject(obj.id, {
        onOpenRoute: (route) => visited.push(route),
      });
      assert.equal(ok, true);
    }

    assert.ok(visited.includes('study'));
    assert.ok(visited.includes('planner'));
    assert.ok(visited.includes('calendar'));
    assert.ok(visited.includes('achievement_passport'));
    assert.ok(visited.includes('hunter_system'));
    assert.ok(visited.includes('fitness'));
    assert.ok(visited.includes('tasks'));
    assert.ok(visited.includes('environment_studio'));

    assert.equal(
      activateInteractiveObject('non_existent_prop', { onOpenRoute: () => {} }),
      false
    );
  });

  it('resolves safe adaptive quality tiers and SSR-safe WebGL detection', () => {
    assert.equal(detectWebGLSupport(), false); // Node SSR environment
    assert.equal(resolveInitialQualityTier({ prefersReducedMotion: true }), 'low');
    assert.equal(resolveInitialQualityTier({ deviceMemoryGb: 2 }), 'low');
    assert.equal(resolveInitialQualityTier({ isMobile: true, deviceMemoryGb: 8 }), 'balanced');
    assert.equal(resolveInitialQualityTier({ isMobile: false, deviceMemoryGb: 16 }), 'ultra');
  });
});
