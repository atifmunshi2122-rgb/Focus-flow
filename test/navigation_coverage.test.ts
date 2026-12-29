import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NAV_AREAS,
  NAVIGATION_ITEMS,
  PRIMARY_MOBILE_TABS,
  getMobileMoreSections,
  getNavigationAreasWithItems,
  getVisibleNavigationItems,
} from '../src/config/navigationConfig.ts';
import { WORKSPACE_MODES, isTabVisibleInWorkspaceMode } from '../src/lib/workspaceModes.ts';

function extractNavTabUnionFromAppContext(): string[] {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/AppContext.tsx'),
    'utf8'
  );
  const match = src.match(/export type NavTab =\s*([\s\S]*?);/);
  assert.ok(match, 'Could not find export type NavTab in AppContext.tsx');
  const literals = Array.from(match[1].matchAll(/'([a-z0-9_]+)'/g)).map((m) => m[1]);
  assert.ok(literals.length > 30, 'Expected at least 30 NavTab literals');
  return literals;
}

describe('Navigation & Information Architecture Parity', () => {
  it('defines all 8 top-level navigation areas in canonical order', () => {
    assert.deepEqual(
      NAV_AREAS.map((a) => a.label),
      [
        'Home',
        'Plan & Schedule',
        'Focus & Wellness',
        'Study & Career',
        'Personal & Memory',
        'RPG & Community',
        'Finance OS',
        'Insights & System',
      ]
    );
  });

  it('covers every single NavTab from AppContext.tsx without duplicates', () => {
    const allNavTabs = extractNavTabUnionFromAppContext();
    const configIds = NAVIGATION_ITEMS.map((item) => item.id);
    assert.equal(new Set(configIds).size, configIds.length, 'NAVIGATION_ITEMS must have unique IDs');

    for (const tab of allNavTabs) {
      assert.ok(
        configIds.includes(tab as (typeof configIds)[number]),
        `NavTab "${tab}" is missing from NAVIGATION_ITEMS`
      );
    }
  });

  it('makes every production NavTab reachable on desktop and on mobile (primary bar or More)', () => {
    const visibleDesktop = getVisibleNavigationItems({ includeAi: false, includeDev: false });
    const desktopIds = new Set(visibleDesktop.map((i) => i.id));

    const mobilePrimarySet = new Set(PRIMARY_MOBILE_TABS);
    const mobileMoreSections = getMobileMoreSections({ includeAi: false, includeDev: false });
    const mobileMoreSet = new Set(mobileMoreSections.flatMap((s) => s.items.map((i) => i.id)));

    const productionTabs = visibleDesktop.map((i) => i.id);
    assert.ok(productionTabs.includes('daily_missions'), 'daily_missions must be a production route');
    assert.ok(productionTabs.includes('hunter_system'), 'hunter_system must be a production route');

    for (const tab of productionTabs) {
      assert.ok(desktopIds.has(tab), `Production route "${tab}" must be reachable in desktop sidebar`);
      assert.ok(
        mobilePrimarySet.has(tab) || mobileMoreSet.has(tab),
        `Production route "${tab}" must be reachable in mobile primary bar or More directory`
      );
    }

    // Explicitly assert Daily Missions and Hunter System are reachable in mobile More
    assert.ok(mobileMoreSet.has('daily_missions'), 'daily_missions must be in mobile More directory');
    assert.ok(mobileMoreSet.has('hunter_system'), 'hunter_system must be in mobile More directory');

    // Locked AI and dev-only routes remain excluded by default
    assert.ok(!desktopIds.has('ai_command'));
    assert.ok(!desktopIds.has('son_gemini'));
    assert.ok(!desktopIds.has('avatar_qa'));
  });

  it('keeps mobile primary bar as HOME • PLAN • FOCUS • STUDY', () => {
    assert.deepEqual([...PRIMARY_MOBILE_TABS], ['dashboard', 'planner', 'focus', 'study']);
    const areas = getNavigationAreasWithItems({ includeAi: false, includeDev: false });
    assert.equal(areas.length, 8);
  });

  it('preserves all 5 Workspace Modes and keeps Dashboard/Settings accessible in every mode', () => {
    assert.deepEqual(
      WORKSPACE_MODES.map((m) => m.id),
      ['all', 'exam', 'career', 'finance', 'minimal']
    );
    for (const mode of WORKSPACE_MODES) {
      assert.equal(isTabVisibleInWorkspaceMode('dashboard', mode.id), true);
      assert.equal(isTabVisibleInWorkspaceMode('settings', mode.id), true);
    }
  });

  it('preserves every StudySubTab ID in StudyView.tsx and every MemoryTab ID in PersonalMemoryOSView.tsx', () => {
    const studySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/study/StudyView.tsx'),
      'utf8'
    );
    const studyMatch = studySrc.match(/type StudySubTab =\s*([\s\S]*?);/);
    assert.ok(studyMatch, 'Could not find type StudySubTab in StudyView.tsx');
    const studyTabs = Array.from(studyMatch[1].matchAll(/'([a-z0-9_]+)'/g)).map((m) => m[1]);
    assert.equal(studyTabs.length, 21);
    for (const subTab of studyTabs) {
      assert.ok(
        studySrc.includes(`id: '${subTab}'`),
        `StudySubTab "${subTab}" must remain in StudyView navigation`
      );
    }

    const memSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/personal-memory/components/PersonalMemoryOSView.tsx'),
      'utf8'
    );
    const memMatch = memSrc.match(/type MemoryTab =\s*([\s\S]*?);/);
    assert.ok(memMatch, 'Could not find type MemoryTab in PersonalMemoryOSView.tsx');
    const memTabs = Array.from(memMatch[1].matchAll(/'([a-z0-9_]+)'/g)).map((m) => m[1]);
    assert.equal(memTabs.length, 14);
    for (const mTab of memTabs) {
      assert.ok(
        memSrc.includes(`id: '${mTab}'`),
        `MemoryTab "${mTab}" must remain in PersonalMemoryOSView navigation`
      );
    }
  });
});
