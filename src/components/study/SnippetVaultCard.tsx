import React, { useEffect, useMemo, useState } from 'react';
import { Code2, Copy, Plus, Search, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { copyTextToClipboard } from '../../lib/clipboard.ts';
import { loadSnippets, saveSnippets, type CodeSnippet } from '../../lib/snippetVaultEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export const SnippetVaultCard: React.FC = () => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';

  const [snippetsState, setSnippetsState] = useState<{ uid: string; items: CodeSnippet[] }>(() => ({
    uid,
    items: loadSnippets(uid),
  }));
  const snippets = snippetsState.uid === uid ? snippetsState.items : loadSnippets(uid);
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('C++');
  const [tags, setTags] = useState('');
  const [code, setCode] = useState('');

  useEffect(() => {
    setSnippetsState({ uid, items: loadSnippets(uid) });
  }, [uid]);

  useEffect(() => {
    if (snippetsState.uid !== uid) return;
    saveSnippets(snippetsState.items, uid);
  }, [snippetsState, uid]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return snippets;
    return snippets.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.language.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [snippets, query]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !code.trim()) {
      showToast('Enter snippet title and code/formula', 'info');
      return;
    }
    const next: CodeSnippet = {
      id: `snip_${Date.now()}`,
      title: title.trim(),
      language: language.trim() || 'Text',
      tags: tags
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
      code: code.trim(),
    };
    setSnippetsState((prev) => ({
      uid,
      items: [next, ...(prev.uid === uid ? prev.items : loadSnippets(uid))],
    }));
    setTitle('');
    setTags('');
    setCode('');
    showToast(`Saved snippet "${next.title}" (searchable in ⌘K)`, 'success');
  };

  return (
    <ThemeCard className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Code2 className="w-4 h-4 text-indigo-400" />
            Code &amp; Formula Snippet Vault (⌘K Searchable)
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Store C++, Python, SQL, VHDL, COA/DBMS formulas &amp; Mac commands — 1-click copy anywhere
          </p>
        </div>
        <ThemeBadge tone="accent">{snippets.length} Snippets</ThemeBadge>
      </div>

      {/* Add Snippet */}
      <form onSubmit={handleAdd} className="space-y-2 p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <ThemeInput
            placeholder="Title (e.g., B+ Tree Order Formula)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="text-xs"
          />
          <ThemeInput
            placeholder="Lang / Category (C++, SQL, Formula)"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="text-xs"
          />
          <ThemeInput
            placeholder="Tags (comma-separated: dbms, coa)"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            className="text-xs"
          />
        </div>
        <textarea
          rows={3}
          placeholder="Paste code, formula, or terminal command..."
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="w-full p-2.5 rounded-xl bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)] font-mono text-xs text-[var(--ff-text-primary)] focus:outline-none focus:border-[var(--ff-accent)]"
        />
        <div className="flex justify-end">
          <ThemeButton type="submit" variant="primary" size="xs">
            <Plus className="w-3.5 h-3.5" /> Save Snippet
          </ThemeButton>
        </div>
      </form>

      {/* Search */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-[var(--ff-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
        <ThemeInput
          placeholder="Filter snippets by title, language, tag, or code..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="text-xs pl-8"
        />
      </div>

      {/* List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {filtered.map((s) => (
          <div
            key={s.id}
            className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2 flex flex-col justify-between"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--ff-text-primary)] truncate">{s.title}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <ThemeBadge tone="neutral">{s.language}</ThemeBadge>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyTextToClipboard(s.code);
                      if (ok) {
                        showToast(`Copied "${s.title}"`, 'success');
                      } else {
                        showToast('Could not copy snippet to clipboard', 'error');
                      }
                    }}
                    className="p-1 rounded-lg bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] hover:opacity-85 cursor-pointer"
                    title="Copy snippet"
                    aria-label={`Copy ${s.title}`}
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSnippetsState((prev) => ({
                        uid,
                        items: (prev.uid === uid ? prev.items : loadSnippets(uid)).filter((x) => x.id !== s.id),
                      }))
                    }
                    className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                    aria-label={`Delete ${s.title}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <pre className="p-2 rounded-lg bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)]/60 font-mono text-[11px] text-[var(--ff-text-secondary)] overflow-x-auto max-h-32">
                {s.code}
              </pre>
            </div>
            {s.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {s.tags.map((t) => (
                  <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--ff-surface-elevated)] text-[var(--ff-text-muted)]">
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </ThemeCard>
  );
};

