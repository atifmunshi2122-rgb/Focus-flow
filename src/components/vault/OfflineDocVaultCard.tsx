import React, { useEffect, useRef, useState } from 'react';
import { Eye, FileText, FolderLock, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  deleteVaultDoc,
  listVaultDocs,
  saveVaultDoc,
  type OfflineDocTag,
  type OfflineVaultDoc,
} from '../../lib/offlineDocVaultIdb.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput, ThemeSelect } from '../ui/ThemePrimitives.tsx';

export const OfflineDocVaultCard: React.FC = () => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE);

  const [docs, setDocs] = useState<OfflineVaultDoc[]>([]);
  const [title, setTitle] = useState('');
  const [tag, setTag] = useState<OfflineDocTag>('Admit Card');
  const [expiryDate, setExpiryDate] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewDoc, setPreviewDoc] = useState<OfflineVaultDoc | null>(null);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    listVaultDocs(uid)
      .then((list) => {
        if (!cancelled) setDocs(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      })
      .catch(() => {
        if (!cancelled) setDocs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || saving) {
      showToast('Select a PDF or image file first', 'info');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showToast('Keep offline vault files under 8 MB', 'error');
      return;
    }
    setSaving(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const newDoc: OfflineVaultDoc = {
        id: `doc_${Date.now()}`,
        uid,
        title: title.trim() || file.name,
        tag,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        dataUrl,
        expiryDate: expiryDate || undefined,
        createdAt: todayStr,
      };
      await saveVaultDoc(newDoc);
      setDocs((prev) => [newDoc, ...prev]);
      setTitle('');
      setExpiryDate('');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      showToast(`Saved "${newDoc.title}" offline in IndexedDB`, 'success');
    } catch {
      showToast('Could not save document offline', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await deleteVaultDoc(id);
    setDocs((prev) => prev.filter((d) => d.id !== id));
    if (previewDoc?.id === id) setPreviewDoc(null);
  };

  return (
    <ThemeCard className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <FolderLock className="w-4 h-4 text-sky-400" />
            Offline Receipt, Admit Card &amp; Syllabus Vault
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Stored locally in IndexedDB for 100% offline 1-click preview &amp; expiry reminders
          </p>
        </div>
        <ThemeBadge tone="neutral">{docs.length} Offline Files</ThemeBadge>
      </div>

      <form onSubmit={(e) => void handleUpload(e)} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center">
        <ThemeInput
          placeholder="Document title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="text-xs"
        />
        <ThemeSelect value={tag} onChange={(e) => setTag(e.target.value as OfflineDocTag)} className="text-xs">
          <option value="Admit Card">Admit Card</option>
          <option value="Syllabus">Syllabus PDF</option>
          <option value="Receipt">Rent / Fee Receipt</option>
          <option value="Warranty">Warranty Card</option>
          <option value="Other">Other</option>
        </ThemeSelect>
        <ThemeInput
          type="date"
          value={expiryDate}
          onChange={(e) => setExpiryDate(e.target.value)}
          className="text-xs"
          title="Optional expiry / exam date"
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,image/*"
          onChange={(e) => setFile(e.target.files?.[0] || null)}
          className="text-[11px] text-[var(--ff-text-secondary)] file:mr-2 file:py-1 file:px-2 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[var(--ff-surface-subtle)] file:text-[var(--ff-text-primary)]"
        />
        <ThemeButton type="submit" variant="primary" size="sm" disabled={saving} className="justify-center">
          <Plus className="w-3.5 h-3.5" /> Save Offline
        </ThemeButton>
      </form>

      {docs.length === 0 ? (
        <p className="text-xs text-[var(--ff-text-muted)] text-center py-3">
          No offline documents yet. Store your admit card, syllabus PDF, or rent receipt for instant offline access.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {docs.map((doc) => {
            const isExpiredOrSoon = Boolean(doc.expiryDate && doc.expiryDate <= todayStr);
            return (
              <div
                key={doc.id}
                className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-sky-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--ff-text-primary)] truncate">{doc.title}</div>
                    <div className="flex items-center gap-1.5 text-[10px] text-[var(--ff-text-muted)]">
                      <span>{doc.tag}</span>
                      <span>· {Math.max(1, Math.round(doc.sizeBytes / 1024))} KB</span>
                      {doc.expiryDate && (
                        <span className={isExpiredOrSoon ? 'text-rose-400 font-bold' : ''}>
                          · Exp {doc.expiryDate}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ThemeButton variant="secondary" size="xs" onClick={() => setPreviewDoc(doc)}>
                    <Eye className="w-3 h-3" /> Preview
                  </ThemeButton>
                  <button
                    type="button"
                    onClick={() => void handleDelete(doc.id)}
                    className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                    aria-label={`Delete ${doc.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {previewDoc && (
        <div className="p-3 rounded-xl bg-[var(--ff-surface-elevated)] border border-[var(--ff-accent)]/40 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--ff-text-primary)]">{previewDoc.title}</span>
            <button
              type="button"
              onClick={() => setPreviewDoc(null)}
              className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
              aria-label="Close document preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {previewDoc.mimeType.startsWith('image/') ? (
            <img src={previewDoc.dataUrl} alt={previewDoc.title} className="max-h-72 rounded-lg mx-auto" />
          ) : (
            <iframe
              src={previewDoc.dataUrl}
              title={previewDoc.title}
              className="w-full h-72 rounded-lg border border-[var(--ff-border-color)] bg-white"
            />
          )}
        </div>
      )}
    </ThemeCard>
  );
};

