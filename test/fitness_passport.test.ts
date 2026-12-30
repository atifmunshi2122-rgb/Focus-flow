import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  STAMP_CATALOG,
  buildPrivacySafePassportExport,
  createEmptyPassport,
  evaluateActivityStampUnlocks,
  getPassportCompletionPercentage,
  toggleFavouriteStamp,
} from '../src/lib/fitnessPassportEngine.ts';
import {
  CATEGORY_ORDER,
  CATEGORY_VISUAL_SYSTEM,
  RARITY_VISUAL_SYSTEM,
  getPassportCollectorTier,
} from '../src/components/fitness/passport/passportTheme.ts';
import {
  STAMP_ARTWORK_REGISTRY,
  resolveStampArtwork,
} from '../src/components/fitness/passport/stampArtworks.tsx';
import type { PassportActivityEntry, StampCategory, StampRarity } from '../src/types/fitnessPassport.ts';

describe('Fitness Passport Collectible Artwork & Visual System', () => {
  it('provides 24 unique stamp artworks matching every stampId in STAMP_CATALOG', () => {
    assert.equal(STAMP_CATALOG.length, 24);
    assert.equal(Object.keys(STAMP_ARTWORK_REGISTRY).length, 24);

    const seenCodes = new Set<string>();
    const seenAria = new Set<string>();

    for (const def of STAMP_CATALOG) {
      const art = STAMP_ARTWORK_REGISTRY[def.stampId];
      assert.ok(art, `Missing bespoke artwork for stampId: ${def.stampId}`);
      assert.equal(art.stampId, def.stampId);
      assert.ok(art.code.trim().length >= 5, `Invalid code for ${def.stampId}`);
      assert.ok(!seenCodes.has(art.code), `Duplicate stamp code: ${art.code}`);
      seenCodes.add(art.code);

      assert.ok(art.ariaLabel.trim().length >= 15, `Missing descriptive ariaLabel for ${def.stampId}`);
      assert.ok(!seenAria.has(art.ariaLabel), `Duplicate ariaLabel for ${def.stampId}`);
      seenAria.add(art.ariaLabel);

      assert.equal(typeof art.renderArt, 'function');
      const resolved = resolveStampArtwork(def.stampId, def.iconKey);
      assert.equal(resolved.stampId, def.stampId);
    }
  });

  it('defines distinct visual identities for all 9 categories and all 6 rarities', () => {
    const catalogCategories = Array.from(new Set(STAMP_CATALOG.map((s) => s.category)));
    assert.equal(catalogCategories.length, 9);
    assert.equal(CATEGORY_ORDER.length, 9);

    for (const cat of catalogCategories) {
      assert.ok(CATEGORY_ORDER.includes(cat), `Category missing from CATEGORY_ORDER: ${cat}`);
      const theme = CATEGORY_VISUAL_SYSTEM[cat as StampCategory];
      assert.ok(theme, `Category missing from CATEGORY_VISUAL_SYSTEM: ${cat}`);
      assert.ok(theme.label.length > 0);
      assert.ok(theme.tagline.length > 0);
      assert.ok(theme.accent.startsWith('#'));
    }

    const rarities: StampRarity[] = [
      'common',
      'uncommon',
      'rare',
      'epic',
      'legendary',
      'special_edition',
    ];
    rarities.forEach((rarity, idx) => {
      const rTheme = RARITY_VISUAL_SYSTEM[rarity];
      assert.ok(rTheme, `Missing rarity visual theme: ${rarity}`);
      assert.equal(rTheme.ornamentLevel, idx + 1);
    });
  });

  it('contains zero emoji artwork in PassportStampSvg.tsx and stampArtworks.tsx', () => {
    const root = process.cwd();
    const filesToCheck = [
      path.join(root, 'src/components/fitness/passport/PassportStampSvg.tsx'),
      path.join(root, 'src/components/fitness/passport/stampArtworks.tsx'),
    ];
    const emojiPattern = /\p{Extended_Pictographic}/u;

    for (const filePath of filesToCheck) {
      const src = fs.readFileSync(filePath, 'utf8');
      assert.equal(
        emojiPattern.test(src),
        false,
        `Found unexpected emoji character in ${path.basename(filePath)}`
      );
    }
  });

  it('derives cosmetic collector tiers cleanly from unlocked stamp counts', () => {
    assert.equal(getPassportCollectorTier(0).title, 'New Initiate');
    assert.equal(getPassportCollectorTier(1).title, 'Active Bearer');
    assert.equal(getPassportCollectorTier(6).title, 'Field Explorer');
    assert.equal(getPassportCollectorTier(12).title, 'Senior Voyager');
    assert.equal(getPassportCollectorTier(20).title, 'Grand Ambassador');
  });
});

describe('Fitness Passport Engine Integrity (Preserved Logic)', () => {
  it('evaluates deterministic unlocks, preserves earliest timestamp, gates favorites, and exports safely', () => {
    const base = createEmptyPassport('usr_test_passport_01');
    const activities: PassportActivityEntry[] = [
      {
        id: 'act_1',
        title: 'Morning Park Walk',
        category: 'walking',
        sportId: 'walking',
        dateKey: '2026-12-20',
        durationMinutes: 30,
        source: 'sports_session',
        notes: 'Private personal note',
        recordedAt: '2026-12-20T07:00:00.000Z',
      },
      {
        id: 'act_2',
        title: '5K Evening Run',
        category: 'running',
        sportId: 'running',
        dateKey: '2026-12-21',
        durationMinutes: 28,
        source: 'sports_session',
        recordedAt: '2026-12-21T18:00:00.000Z',
      },
      {
        id: 'act_3',
        title: 'Badminton Rally',
        category: 'sports',
        sportId: 'badminton',
        dateKey: '2026-12-22',
        durationMinutes: 45,
        source: 'sports_session',
        recordedAt: '2026-12-22T17:30:00.000Z',
      },
    ];

    const res1 = evaluateActivityStampUnlocks(base, activities, 0);
    // Walk 1 + Run 1 + Badminton + Multi-Sport 3 + Founding Explorer (3+ other stamps)
    assert.ok(res1.collection.unlockedStamps.st_walk_1);
    assert.ok(res1.collection.unlockedStamps.st_run_1);
    assert.ok(res1.collection.unlockedStamps.st_badminton);
    assert.ok(res1.collection.unlockedStamps.st_multi_sport_3);
    assert.ok(res1.collection.unlockedStamps.st_founding_explorer);
    assert.equal(res1.collection.unlockedStamps.st_walk_1.unlockedAt, '2026-12-20T07:00:00.000Z');
    assert.ok(getPassportCompletionPercentage(res1.collection) > 0);

    // Idempotency: re-evaluating same activities yields 0 newlyUnlocked
    const res2 = evaluateActivityStampUnlocks(res1.collection, activities, 0);
    assert.equal(res2.newlyUnlocked.length, 0);

    // Favourite gating: locked stamp cannot be favourited; unlocked stamp can
    const lockedFav = toggleFavouriteStamp(res1.collection, 'st_swim_1');
    assert.equal(lockedFav.favouriteStampIds.length, 0);

    const unlockedFav = toggleFavouriteStamp(res1.collection, 'st_badminton');
    assert.deepEqual(unlockedFav.favouriteStampIds, ['st_badminton']);

    // Privacy-safe export strips userId and notes
    const exported = buildPrivacySafePassportExport(unlockedFav, 'Atif');
    const serialized = JSON.stringify(exported);
    assert.equal(serialized.includes('usr_test_passport_01'), false);
    assert.equal(serialized.includes('Private personal note'), false);
    assert.equal(exported.totalAvailable, 24);
  });
});
