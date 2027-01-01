import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadSnippets, saveSnippets, STARTER_SNIPPETS } from '../src/lib/snippetVaultEngine.ts';
import { copyTextToClipboard } from '../src/lib/clipboard.ts';

test('#14: loadSnippets preserves intentional empty [] while falling back to STARTER_SNIPPETS when unset or invalid', () => {
  const store = new Map<string, string>();
  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };

  try {
    const uid = 'uid_empty_test';
    // Uninitialized -> returns starter snippets
    assert.equal(loadSnippets(uid).length, STARTER_SNIPPETS.length);

    // User deletes all snippets -> saves [] -> reload returns []
    saveSnippets([], uid);
    assert.deepEqual(loadSnippets(uid), []);

    // Corrupted JSON -> falls back to starter snippets
    store.set(`ff_snippet_vault_v1_${uid}`, '{not-json');
    assert.equal(loadSnippets(uid).length, STARTER_SNIPPETS.length);
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  }
});

test('#16: copyTextToClipboard returns false when clipboard is unavailable or rejects, and true when it resolves', async () => {
  const origNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setNavigator = (val: unknown) => {
    Object.defineProperty(globalThis, 'navigator', {
      value: val,
      configurable: true,
      writable: true,
    });
  };

  try {
    setNavigator(undefined);
    assert.equal(await copyTextToClipboard('abc'), false);

    setNavigator({
      clipboard: {
        writeText: async () => {
          throw new Error('Permission denied');
        },
      },
    });
    assert.equal(await copyTextToClipboard('abc'), false);

    let copied = '';
    setNavigator({
      clipboard: {
        writeText: async (text: string) => {
          copied = text;
        },
      },
    });
    assert.equal(await copyTextToClipboard('hello'), true);
    assert.equal(copied, 'hello');
  } finally {
    if (origNavigator) {
      Object.defineProperty(globalThis, 'navigator', origNavigator);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
  }
});

test('#13, #15, #17: account-scoped snippet save, cancelled quest hydration guard, and arcade timer stop', () => {
  const snippetCard = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/study/SnippetVaultCard.tsx'),
    'utf8'
  );
  assert.match(snippetCard, /if\s*\(snippetsState\.uid\s*!==\s*uid\)\s*return;/);

  const questsSection = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/SystemQuestsSection.tsx'),
    'utf8'
  );
  assert.match(
    questsSection,
    /hydrateSystemPopupFromIndexedDb\(uid\)\.then\(\(hydrated\)\s*=>\s*\{[\s\S]*?if\s*\(cancelled\)\s*return;/
  );

  const arcadeModal = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/home/MyHomeArcadeModal.tsx'),
    'utf8'
  );
  assert.match(arcadeModal, /if\s*\(breakSecLeft\s*<=\s*0\)\s*return;/);
  assert.match(arcadeModal, /2-Minute Break Complete!/);
});
