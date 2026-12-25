import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { api } from '../../lib/api.ts';
import {
  DEFAULT_PASSPORT_VISIBILITY,
  type AchievementPassportSnapshot,
  type PassportVisibility,
} from '../../features/achievement-passport/types.ts';
import {
  buildPublicPassportProjection,
  type PassportSourceInput,
} from '../../features/achievement-passport/publicProjection.ts';

interface StoredOwnerShare {
  shareUrl: string;
  token: string;
  publishedAt: string;
  visibility: PassportVisibility;
}

interface Props {
  uid: string | null;
  isAuthenticated: boolean;
  source: PassportSourceInput;
  onNotify?: (msg: string, tone?: 'success' | 'info' | 'error') => void;
  onVisibilityChange?: (visibility: PassportVisibility) => void;
}

const OWNER_SHARE_STORAGE_PREFIX = 'ff_passport_owner_share_v1_';

const VISIBILITY_FIELDS: Array<{
  key: keyof PassportVisibility;
  label: string;
  hint: string;
}> = [
  { key: 'displayName', label: 'Display Name', hint: 'Your public display name' },
  { key: 'avatar', label: 'Avatar', hint: 'Approved profile image URL' },
  { key: 'theme', label: 'World Theme', hint: 'Active Hunter System world' },
  { key: 'rank', label: 'Hunter Rank', hint: 'Rank code & title' },
  { key: 'levelAndXp', label: 'Level & XP', hint: 'Current level & XP progress' },
  { key: 'focusTotals', label: 'Focus Totals', hint: 'Total completed sessions & minutes' },
  { key: 'questTotals', label: 'Quests & Gates', hint: 'Cleared dungeons & daily directives' },
  { key: 'studyAggregate', label: 'Study Aggregate', hint: 'Completed topics count only' },
  { key: 'habitAggregate', label: 'Habit Aggregate', hint: 'Consistency % & best streak' },
  { key: 'achievements', label: 'Achievements', hint: 'Unlocked titles & milestones (month only)' },
  { key: 'timeline', label: 'Milestone Timeline', hint: 'Cleared gate milestones (month only)' },
];

function loadLocalOwnerShare(uid: string | null): StoredOwnerShare | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${OWNER_SHARE_STORAGE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredOwnerShare>;
    if (
      typeof parsed?.shareUrl === 'string' &&
      typeof parsed?.token === 'string' &&
      parsed.visibility &&
      typeof parsed.visibility === 'object'
    ) {
      return {
        shareUrl: parsed.shareUrl,
        token: parsed.token,
        publishedAt: typeof parsed.publishedAt === 'string' ? parsed.publishedAt : new Date().toISOString(),
        visibility: { ...DEFAULT_PASSPORT_VISIBILITY, ...parsed.visibility },
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveLocalOwnerShare(uid: string | null, share: StoredOwnerShare | null): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    const key = `${OWNER_SHARE_STORAGE_PREFIX}${uid}`;
    if (!share) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(share));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function AchievementPassportQrCard({
  uid,
  isAuthenticated,
  source,
  onNotify,
  onVisibilityChange,
}: Props) {
  const [storedShare, setStoredShare] = useState<StoredOwnerShare | null>(() =>
    loadLocalOwnerShare(uid)
  );
  const [visibility, setVisibility] = useState<PassportVisibility>(
    () => loadLocalOwnerShare(uid)?.visibility ?? DEFAULT_PASSPORT_VISIBILITY
  );
  const [showPreview, setShowPreview] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [confirmRevokeOpen, setConfirmRevokeOpen] = useState(false);
  const [serverStatus, setServerStatus] = useState<{
    checked: boolean;
    active: boolean;
    updatedAt?: string;
  } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadLocalOwnerShare(uid);
    const nextVis = loaded?.visibility ?? DEFAULT_PASSPORT_VISIBILITY;
    setStoredShare(loaded);
    setVisibility(nextVis);
    onVisibilityChange?.(nextVis);
    setServerStatus(null);
    setConfirmPublishOpen(false);
    setConfirmRotateOpen(false);
    setConfirmRevokeOpen(false);
    setErrorMsg(null);
  }, [uid, onVisibilityChange]);

  useEffect(() => {
    let cancelled = false;
    setQrDataUrl(null);
    setQrError(null);
    if (!storedShare?.shareUrl) return;

    QRCode.toDataURL(storedShare.shareUrl, {
      errorCorrectionLevel: 'H',
      margin: 2,
      width: 280,
      color: { dark: '#0B1020', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrError('QR code could not be rendered.');
      });

    return () => {
      cancelled = true;
    };
  }, [storedShare?.shareUrl]);

  const previewSnapshot: AchievementPassportSnapshot | null = useMemo(() => {
    try {
      return buildPublicPassportProjection(source, visibility, new Date().toISOString(), 'owner-published');
    } catch {
      return null;
    }
  }, [source, visibility]);

  const toggleField = (key: keyof PassportVisibility) => {
    setVisibility((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      onVisibilityChange?.(next);
      return next;
    });
  };

  const handlePublish = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.publishAchievementPassport({ visibility, source });
      const next: StoredOwnerShare = {
        shareUrl: res.shareUrl,
        token: res.token,
        publishedAt: res.snapshot.publishedAt,
        visibility,
      };
      setStoredShare(next);
      saveLocalOwnerShare(uid, next);
      setServerStatus({ checked: true, active: true, updatedAt: res.snapshot.publishedAt });
      setConfirmPublishOpen(false);
      onNotify?.('Achievement Passport published! Anyone with the QR link can view it.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not publish Achievement Passport.';
      setErrorMsg(msg);
      onNotify?.(msg, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCheckStatus = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const status = await api.getAchievementPassportStatus();
      setServerStatus({ checked: true, active: status.active, updatedAt: status.updatedAt });
      if (!status.active && storedShare) {
        setStoredShare(null);
        saveLocalOwnerShare(uid, null);
      }
      onNotify?.(
        status.active
          ? 'An active public Passport exists on the server.'
          : 'No active public Passport found on the server (Sharing Off).',
        'info'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not check Passport status.';
      setErrorMsg(msg);
      onNotify?.(msg, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleUpdate = async () => {
    if (!storedShare) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.updateAchievementPassport({ visibility, source });
      const next: StoredOwnerShare = {
        ...storedShare,
        publishedAt: res.publishedAt,
        visibility,
      };
      setStoredShare(next);
      saveLocalOwnerShare(uid, next);
      onNotify?.('Public Passport snapshot refreshed (same QR link kept).', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update Achievement Passport.';
      setErrorMsg(msg);
      onNotify?.(msg, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRotate = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.rotateAchievementPassport({ visibility, source });
      const next: StoredOwnerShare = {
        shareUrl: res.shareUrl,
        token: res.token,
        publishedAt: res.snapshot.publishedAt,
        visibility,
      };
      setStoredShare(next);
      saveLocalOwnerShare(uid, next);
      setServerStatus({ checked: true, active: true, updatedAt: res.snapshot.publishedAt });
      setConfirmRotateOpen(false);
      onNotify?.('New QR generated. Your previous QR link no longer works.', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not rotate QR link.';
      setErrorMsg(msg);
      onNotify?.(msg, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRevoke = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      await api.revokeAchievementPassport();
      setStoredShare(null);
      saveLocalOwnerShare(uid, null);
      setServerStatus({ checked: true, active: false });
      setConfirmRotateOpen(false);
      setConfirmRevokeOpen(false);
      onNotify?.('Achievement Passport revoked. Public link is now disabled.', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not revoke Achievement Passport.';
      setErrorMsg(msg);
      onNotify?.(msg, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCopyLink = async () => {
    if (!storedShare?.shareUrl || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(storedShare.shareUrl);
      setCopied(true);
      onNotify?.('Public Passport link copied.', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('Could not copy link to clipboard.', 'error');
    }
  };

  return (
    <section
      aria-labelledby="passport-owner-card-title"
      className="rounded-3xl border border-sky-400/25 bg-slate-950/85 p-5 text-white shadow-xl backdrop-blur-xl sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-2xl border border-sky-400/30 bg-sky-500/15 text-sky-300">
            <QrCode className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-sky-300">
              FocusFlow / Public Identity
            </p>
            <h3 id="passport-owner-card-title" className="text-lg font-bold text-white">
              Achievement Passport QR
            </h3>
          </div>
        </div>
        <span
          className={`rounded-full border px-3 py-1 text-xs font-semibold ${
            storedShare
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
              : 'border-white/15 bg-white/5 text-slate-300'
          }`}
        >
          {storedShare ? 'Published (Public)' : 'Sharing Off'}
        </span>
      </div>

      {!isAuthenticated ? (
        <div className="mt-4 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-xs text-amber-100">
          Sign in with your Google account to publish a read-only Achievement Passport QR. Guest
          sessions cannot publish public passports.
        </div>
      ) : (
        <>
          {/* Visibility Toggles */}
          <div className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Choose Public Fields (Allowlist Only)
              </p>
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-white/10"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                {showPreview ? 'Hide preview' : 'Preview public data'}
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {VISIBILITY_FIELDS.map((field) => {
                const enabled = visibility[field.key];
                return (
                  <label
                    key={field.key}
                    className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-xs transition ${
                      enabled
                        ? 'border-sky-400/40 bg-sky-500/10 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={() => toggleField(field.key)}
                      className="mt-0.5 accent-sky-400"
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold">{field.label}</span>
                      <span className="block text-[10px] text-slate-400">{field.hint}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Live Public Preview */}
          {showPreview && previewSnapshot && (
            <div className="mt-4 rounded-2xl border border-sky-400/25 bg-slate-900/90 p-4 text-xs">
              <p className="font-semibold text-sky-300">
                Public Snapshot Preview (owner-published, zero private data)
              </p>
              <div className="mt-2 grid gap-1.5 text-slate-200 sm:grid-cols-2">
                {previewSnapshot.displayName && <p>Name: {previewSnapshot.displayName}</p>}
                {previewSnapshot.rankTitle && (
                  <p>
                    Rank: {previewSnapshot.rankCode}-Rank ({previewSnapshot.rankTitle})
                  </p>
                )}
                {previewSnapshot.level !== undefined && (
                  <p>
                    Level {previewSnapshot.level} ({previewSnapshot.xp ?? 0} XP)
                  </p>
                )}
                {previewSnapshot.totalFocusSessions !== undefined && (
                  <p>
                    Focus: {previewSnapshot.totalFocusSessions} sessions (
                    {previewSnapshot.totalFocusMinutes ?? 0}m)
                  </p>
                )}
                {previewSnapshot.clearedDungeonsCount !== undefined && (
                  <p>Cleared Gates: {previewSnapshot.clearedDungeonsCount}</p>
                )}
                {previewSnapshot.achievements && (
                  <p>Achievements: {previewSnapshot.achievements.length} items</p>
                )}
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Never included: email, UID, finance, tasks text, journals, memory, or raw sessions.
              </p>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          {/* Published State vs Off State */}
          {storedShare ? (
            <div className="mt-5 grid gap-5 sm:grid-cols-[192px_1fr] sm:items-center">
              <div className="mx-auto rounded-2xl bg-white p-3 shadow-lg">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="QR code for your public Achievement Passport"
                    width={176}
                    height={176}
                  />
                ) : (
                  <div className="grid h-[176px] w-[176px] place-items-center text-center text-xs text-slate-700">
                    {qrError || 'Preparing QR…'}
                  </div>
                )}
              </div>

              <div className="min-w-0 space-y-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Public Read-Only URL
                  </p>
                  <p className="mt-1 break-all rounded-xl border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-sky-200">
                    {storedShare.shareUrl}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-300"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy link'}
                  </button>
                  {qrDataUrl && (
                    <a
                      href={qrDataUrl}
                      download="focusflow-achievement-passport.png"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/10"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download QR
                    </a>
                  )}
                  <a
                    href={storedShare.shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/10"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open
                  </a>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleUpdate()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300/30 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/20 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Update snapshot
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmRotateOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/20 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Rotate QR
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setConfirmRotateOpen(false);
                      setConfirmRevokeOpen((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                </div>

                {confirmRevokeOpen && (
                  <div className="rounded-xl border border-rose-400/35 bg-rose-500/10 p-3 text-xs text-rose-100">
                    <p className="font-semibold">
                      Revoking immediately disables your public Passport URL and QR code.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRevoke()}
                        className="rounded-lg bg-rose-500 px-3 py-1.5 font-bold text-white disabled:opacity-50"
                      >
                        Confirm Revoke
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRevokeOpen(false)}
                        className="rounded-lg border border-white/20 px-3 py-1.5 text-slate-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {confirmRotateOpen && (
                  <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-100">
                    <p className="font-semibold">
                      Rotating generates a new QR link and immediately invalidates your current QR.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRotate()}
                        className="rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-slate-950 disabled:opacity-50"
                      >
                        Confirm Rotate
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRotateOpen(false)}
                        className="rounded-lg border border-white/20 px-3 py-1.5 text-slate-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <p className="text-[11px] leading-relaxed text-slate-400">
                  Anyone with this link can view your selected public snapshot (read-only). The QR
                  URL is saved locally on this device; clearing browser storage hides it here, and
                  you can Rotate QR or Revoke anytime.
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              <p className="text-xs leading-relaxed text-slate-300">
                Publish a curated, read-only Achievement Passport with a scannable QR code. Sharing
                starts <strong>OFF</strong> and nothing is published until you confirm.
              </p>

              {confirmPublishOpen ? (
                <div className="rounded-2xl border border-sky-400/35 bg-sky-500/10 p-4 text-xs">
                  <div className="flex items-start gap-2 text-sky-100">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
                    <p>
                      <strong>Public link warning:</strong> Anyone who scans this QR or opens the
                      URL can view the selected fields above without logging in. They cannot edit
                      your FocusFlow data, and you can revoke access anytime.
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePublish()}
                      className="rounded-xl bg-sky-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-50"
                    >
                      {isBusy ? 'Publishing…' : 'Confirm & Create Public QR'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmPublishOpen(false)}
                      className="rounded-xl border border-white/20 px-3.5 py-2 text-xs text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : serverStatus?.active ? (
                <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-xs space-y-3">
                  <p className="text-amber-100">
                    <strong>Active Passport detected on server</strong>
                    {serverStatus.updatedAt
                      ? ` (last updated ${new Date(serverStatus.updatedAt).toLocaleDateString()})`
                      : ''}
                    , but this browser does not have the local QR link. For security, the server stores only a one-way hash and cannot reconstruct the old token.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRotate()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {isBusy ? 'Recovering…' : 'Rotate & Recover QR'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmRevokeOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Revoke Public Passport
                    </button>
                  </div>
                  {confirmRevokeOpen && (
                    <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 p-3 text-xs text-rose-100">
                      <p className="font-semibold">
                        Confirm revoking the active server Passport? Anyone with the old QR will lose access.
                      </p>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRevoke()}
                          className="rounded-lg bg-rose-500 px-3 py-1.5 font-bold text-white disabled:opacity-50"
                        >
                          Confirm Revoke
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeOpen(false)}
                          className="rounded-lg border border-white/20 px-3 py-1.5 text-slate-200"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmPublishOpen(true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-50"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    Create Public Achievement QR
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleCheckStatus()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Check Passport Status
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
