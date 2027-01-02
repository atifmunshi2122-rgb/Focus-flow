import type { StudyFlashcard, StudyNote, StudySubject, StudyTopic } from '../types/study.ts';

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface ExamCheatSheetInput {
  topics: StudyTopic[];
  notes: StudyNote[];
  flashcards: StudyFlashcard[];
  subjects: StudySubject[];
  subjectCode?: string;
}

/**
 * Builds a clean, print-ready HTML Exam-Night Cheat Sheet containing only
 * starred/important (isBookmarked) high-yield topics, notes, and flashcards.
 */
export function buildExamCheatSheetHtml(input: ExamCheatSheetInput): {
  html: string;
  itemCount: number;
} {
  const { topics, notes, flashcards, subjects, subjectCode } = input;
  const filterBySubject = (code?: string | null) =>
    !subjectCode || subjectCode === 'all' || code === subjectCode;

  const starredTopics = topics.filter(
    (t) => t.isBookmarked && filterBySubject(t.subjectCode)
  );
  const starredNotes = notes.filter(
    (n) => !n.deletedAt && n.isBookmarked && filterBySubject(n.subjectId)
  );
  const starredCards = flashcards.filter(
    (f) => !f.deletedAt && f.isBookmarked && filterBySubject(f.subjectId)
  );

  const itemCount = starredTopics.length + starredNotes.length + starredCards.length;
  const subjectLabel =
    subjectCode && subjectCode !== 'all'
      ? subjects.find((s) => s.code === subjectCode)?.name || subjectCode
      : 'All Starred Subjects';

  const topicsHtml = starredTopics
    .map(
      (t) => `
      <div class="item">
        <div class="item-head">
          <span class="badge">${escapeHtml(t.subjectCode)}</span>
          <strong>${escapeHtml(t.topic)}</strong>
          ${t.subtopic ? `<span class="sub">· ${escapeHtml(t.subtopic)}</span>` : ''}
          <span class="prio">${escapeHtml(t.priority)}</span>
        </div>
        ${t.unit ? `<div class="meta">Unit: ${escapeHtml(t.unit)}</div>` : ''}
        ${t.notes ? `<div class="body">${escapeHtml(t.notes)}</div>` : ''}
      </div>`
    )
    .join('');

  const notesHtml = starredNotes
    .map(
      (n) => `
      <div class="item">
        <div class="item-head">
          ${n.subjectId ? `<span class="badge">${escapeHtml(n.subjectId)}</span>` : ''}
          <strong>${escapeHtml(n.title)}</strong>
        </div>
        <div class="body">${escapeHtml(n.content)}</div>
      </div>`
    )
    .join('');

  const cardsHtml = starredCards
    .map(
      (c) => `
      <div class="card">
        <div class="q"><strong>Q:</strong> ${escapeHtml(c.question)}</div>
        <div class="a"><strong>A:</strong> ${escapeHtml(c.answer)}</div>
      </div>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Exam-Night Cheat Sheet — ${escapeHtml(subjectLabel)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; margin: 24px; line-height: 1.45; }
  header { border-bottom: 2px solid #111827; padding-bottom: 10px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: baseline; }
  h1 { font-size: 20px; margin: 0; }
  .meta-top { font-size: 12px; color: #4b5563; }
  h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.06em; border-bottom: 1px solid #d1d5db; padding-bottom: 4px; margin: 18px 0 10px; color: #1f2937; }
  .item, .card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 12px; margin-bottom: 8px; break-inside: avoid; }
  .item-head { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 13px; }
  .badge { background: #eef2ff; color: #3730a3; font-weight: 700; font-size: 11px; padding: 1px 6px; border-radius: 4px; }
  .prio { margin-left: auto; font-size: 11px; color: #b45309; font-weight: 600; }
  .sub, .meta { font-size: 12px; color: #4b5563; }
  .body { font-size: 12.5px; margin-top: 5px; white-space: pre-wrap; }
  .q { font-size: 12.5px; margin-bottom: 4px; }
  .a { font-size: 12.5px; color: #065f46; }
  @media print { body { margin: 12mm; } .no-print { display: none; } }
</style>
</head>
<body>
  <header>
    <div>
      <h1>⭐ Exam-Night Cheat Sheet: ${escapeHtml(subjectLabel)}</h1>
      <div class="meta-top">High-yield starred topics (${starredTopics.length}), notes (${starredNotes.length}), flashcards (${starredCards.length})</div>
    </div>
    <button class="no-print" onclick="window.print()" style="padding:6px 12px;border-radius:6px;border:1px solid #111827;background:#111827;color:#fff;cursor:pointer;">Print / Save PDF</button>
  </header>
  ${starredTopics.length ? `<h2>High-Yield Topics</h2>${topicsHtml}` : ''}
  ${starredNotes.length ? `<h2>Starred Notes &amp; Formulas</h2>${notesHtml}` : ''}
  ${starredCards.length ? `<h2>Starred Flashcards</h2>${cardsHtml}` : ''}
</body>
</html>`;

  return { html, itemCount };
}

export function exportExamCheatSheet(input: ExamCheatSheetInput): {
  exported: boolean;
  itemCount: number;
  method: 'print_window' | 'download' | 'empty';
} {
  const { html, itemCount } = buildExamCheatSheetHtml(input);
  if (itemCount === 0) {
    return { exported: false, itemCount: 0, method: 'empty' };
  }

  if (typeof window !== 'undefined') {
    const safeHtml = html.replace(
      '<head>',
      `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">`
    );
    const blob = new Blob([safeHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const popup = window.open(url, '_blank', 'noopener,noreferrer,width=900,height=720');
    if (popup) {
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return { exported: true, itemCount, method: 'print_window' };
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = `exam-cheat-sheet-${(input.subjectCode || 'all').replace(/[^a-zA-Z0-9_-]/g, '')}.html`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { exported: true, itemCount, method: 'download' };
  }

  return { exported: false, itemCount, method: 'empty' };
}
