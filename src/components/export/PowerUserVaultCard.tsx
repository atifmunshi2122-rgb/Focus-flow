import React, { useState } from 'react';
import { Check, Copy, Download, FileText, Lock, ShieldCheck, Upload } from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import { api } from '../../lib/api.ts';
import { encryptWorkspaceVault, decryptWorkspaceVault, type EncryptedVaultEnvelope } from '../../lib/encryptedVault.ts';
import { buildObsidianDailyNoteMarkdown } from '../../lib/markdownDailyExport.ts';
import { getTodayDateString } from '../../lib/dateTime.ts';
import { haptics } from '../../lib/haptics.ts';

export const PowerUserVaultCard: React.FC<{
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ showToast }) => {
  const [passphrase, setPassphrase] = useState('');
  const [encrypting, setEncrypting] = useState(false);
  const [verifiedSummary, setVerifiedSummary] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);

  const handleExportEncryptedVault = async () => {
    if (passphrase.trim().length < 4) {
      showToast('Enter a passphrase (at least 4 characters)', 'error');
      return;
    }
    setEncrypting(true);
    try {
      const backup = await api.exportBackup();
      const envelope = await encryptWorkspaceVault(backup, passphrase.trim());
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `focusflow-encrypted-${getTodayDateString()}.ffvault`;
      a.click();
      URL.revokeObjectURL(url);
      haptics.success();
      showToast('AES-256 encrypted .ffvault backup exported', 'success');
    } catch (err) {
      console.error(err);
      showToast('Could not encrypt backup', 'error');
    } finally {
      setEncrypting(false);
    }
  };

  const handleVerifyVaultFile = async (file: File | null) => {
    if (!file) return;
    if (passphrase.trim().length < 4) {
      showToast('Enter the passphrase first to verify/decrypt the .ffvault file', 'error');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as EncryptedVaultEnvelope;
      const decrypted = await decryptWorkspaceVault<Record<string, unknown>>(parsed, passphrase.trim());
      const keys = Object.keys(decrypted || {});
      haptics.success();
      setVerifiedSummary(`Verified AES-256 vault (${keys.length} top-level collections decrypted cleanly)`);
      showToast('Encrypted vault verified successfully', 'success');
    } catch {
      setVerifiedSummary(null);
      showToast('Wrong passphrase or corrupted .ffvault file', 'error');
    }
  };

  const generateTodayMarkdown = async (): Promise<string> => {
    const todayStr = getTodayDateString();
    const [tasks, sessions, habits, expenses] = await Promise.all([
      api.getTasks().catch(() => []),
      api.getFocusSessions().catch(() => []),
      api.getHabits().catch(() => []),
      api.getExpenses().catch(() => []),
    ]);
    return buildObsidianDailyNoteMarkdown({
      dateStr: todayStr,
      tasks,
      sessions,
      habits,
      expenses,
    });
  };

  const handleDownloadObsidianMd = async () => {
    try {
      const md = await generateTodayMarkdown();
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${getTodayDateString()}.md`;
      a.click();
      URL.revokeObjectURL(url);
      haptics.success();
      showToast('Obsidian Daily Note (.md) downloaded', 'success');
    } catch {
      showToast('Failed to export Markdown note', 'error');
    }
  };

  const handleCopyObsidianMd = async () => {
    try {
      const md = await generateTodayMarkdown();
      await navigator.clipboard.writeText(md);
      haptics.tap();
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 2000);
      showToast('Markdown Daily Note copied to clipboard', 'success');
    } catch {
      showToast('Clipboard copy failed', 'error');
    }
  };

  return (
    <ThemeCard className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--ff-border-color)]">
        <div className="flex items-center gap-2">
          <span className="p-2 rounded-xl bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]">
            <ShieldCheck className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Power-User Data Ownership
            </h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              AES-256 encrypted local `.ffvault` backups &amp; Obsidian Markdown daily notes
            </p>
          </div>
        </div>
        <ThemeBadge tone="success">100% Local Web Crypto</ThemeBadge>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* AES-GCM Encrypted Vault */}
        <div className="ff-surface-subtle p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--ff-text-primary)]">
            <Lock className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
            <span>AES-256 Encrypted Backup (.ffvault)</span>
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Encrypts your entire workspace with PBKDF2-SHA256 + AES-GCM before saving to disk.
          </p>
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Vault passphrase (min 4 chars)"
            className="ff-input px-3 py-2 text-xs"
            aria-label="Vault passphrase"
          />
          <div className="flex flex-wrap items-center gap-2">
            <ThemeButton
              variant="primary"
              size="sm"
              loading={encrypting}
              onClick={() => void handleExportEncryptedVault()}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .ffvault</span>
            </ThemeButton>
            <label className="ff-btn ff-btn-secondary px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              <span>Verify .ffvault</span>
              <input
                type="file"
                accept=".ffvault,application/json"
                className="hidden"
                onChange={(e) => void handleVerifyVaultFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>
          {verifiedSummary && (
            <p className="text-[11px] font-semibold text-emerald-400">{verifiedSummary}</p>
          )}
        </div>

        {/* Obsidian / Markdown Daily Note */}
        <div className="ff-surface-subtle p-4 flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--ff-text-primary)]">
              <FileText className="w-3.5 h-3.5 text-emerald-400" />
              <span>Obsidian / Markdown Daily Note</span>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)] leading-relaxed">
              Exports today&apos;s Focus minutes, shipped tasks, habits, and daily spend with clean YAML frontmatter (`YYYY-MM-DD.md`).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeButton variant="primary" size="sm" onClick={() => void handleDownloadObsidianMd()}>
              <Download className="w-3.5 h-3.5" />
              <span>Download {getTodayDateString()}.md</span>
            </ThemeButton>
            <ThemeButton variant="secondary" size="sm" onClick={() => void handleCopyObsidianMd()}>
              {copiedMd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedMd ? 'Copied' : 'Copy Markdown'}</span>
            </ThemeButton>
          </div>
        </div>
      </div>
    </ThemeCard>
  );
};
