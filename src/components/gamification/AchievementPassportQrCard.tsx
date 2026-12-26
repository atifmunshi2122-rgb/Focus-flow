import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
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
  Sparkles,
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
import type { GameThemeId } from '../../features/gamification/gameMode/gameModeStore.ts';
import { resolveWorldPresentation } from '../../features/gamification/worlds/worldRegistry.ts';
import { usePassportMotion } from './passport/passportMotion.ts';
import { QRHologramFrame } from './passport/QRHologramFrame.tsx';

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
  themeId?: GameThemeId;
  onNotify?: (msg: string, tone?: 'success' | 'info' | 'error') => void;
  onVisibilityChange?: (visibility: PassportVisibility) => void;
}

const OWNER_SHARE_STORAGE_PREFIX = 'ff_passport_owner_share_v1_';

const VISIBILITY_FIELDS: Array<{
  key: keyof PassportVisibility;
  label: string;
  hint: string;
}> = [
  { key: 'displayName', label: 'Display Name', hint: 'Public Hunter name' },
  { key: 'avatar', label: 'Avatar', hint: 'Approved profile emblem/photo' },
  { key: 'theme', label: 'Hunter World', hint: 'Selected world styling & palette' },
  { key: 'rank', label: 'Hunter Rank', hint: 'Unified 21-stage emblem, code & title' },
  { key: 'levelAndXp', label: 'Overall Level & XP', hint: 'Unified level & progression bar' },
  { key: 'focusTotals', label: 'Focus Totals', hint: 'Verified sessions & focus minutes' },
  { key: 'questTotals', label: 'Quests & Gates', hint: 'Cleared gates & daily directives' },
  { key: 'studyAggregate', label: 'Study Aggregate', hint: 'Topics mastered & milestones' },
  { key: 'habitAggregate', label: 'Habit Aggregate', hint: '30d consistency % & best streak' },
  { key: 'achievements', label: 'Achievements', hint: 'Unlocked trophies & rarities' },
  { key: 'timeline', label: 'Milestone Timeline', hint: 'Chronological gate clears' },
  { key: 'rankShowcase', label: 'Rank Showcase', hint: 'Next rank target & progress bar (OFF by default)' },
  { key: 'rankHistory', label: 'Rank History', hint: 'Recorded rank transitions only (OFF by default)' },
  { key: 'personalRecords', label: 'Personal Bests', hint: 'Verified record chamber (OFF by default)' },
  { key: 'academicArchive', label: 'Academic Archive', hint: 'Aggregated study counts & stats (OFF by default)' },
  { key: 'expandedStats', label: 'Expanded Telemetry', hint: 'Longest & best daily focus (OFF by default)' },
  { key: 'titles', label: 'Title Collection', hint: 'Unlocked Hunter Titles separate from trophies (OFF by default)' },
  { key: 'loadoutShowcase', label: 'Skills & Cosmetics', hint: 'Unlocked skill nodes & cosmetics (OFF by default)' },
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
        publishedAt:
          typeof parsed.publishedAt === 'string'
            ? parsed.publishedAt
            : new Date().toISOString(),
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
  themeId,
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

  const { reducedMotion } = usePassportMotion();
  const activeWorldId: GameThemeId =
    themeId || (typeof source.themeId === 'string' ? (source.themeId as GameThemeId) : 'solo_leveling');
  const world = useMemo(() => resolveWorldPresentation(activeWorldId), [activeWorldId]);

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
      return buildPublicPassportProjection(
        source,
        visibility,
        new Date().toISOString(),
        'owner-published'
      );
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
      onNotify?.(
        'Achievement Passport published! Anyone with the QR link can view your Identity Portal.',
        'success'
      );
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
    if (!storedShare || isBusy) return;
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
      onNotify?.('Public Passport snapshot refreshed (same QR link preserved).', 'success');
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

  const enabledCount = Object.values(visibility).filter(Boolean).length;
  const enabledSectionLabels = VISIBILITY_FIELDS.filter((f) => Boolean(visibility[f.key])).map(
    (f) => f.label
  );

  return (
    <section
      aria-labelledby="passport-owner-card-title"
      className="relative overflow-hidden rounded-[1.75rem] border p-5 text-white shadow-2xl backdrop-blur-2xl sm:p-6 space-y-6"
      style={{
        background: `linear-gradient(155deg, ${world.palette.surfaceElevated}, ${world.palette.surfaceGlass})`,
        borderColor: world.palette.borderActive,
        boxShadow: `0 22px 58px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.1)`,
      }}
    >
      {/* Chamber Top Energy Line */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] opacity-80"
        style={{
          background: `linear-gradient(90deg, transparent, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent}, transparent)`,
        }}
      />

      {/* Forge Module Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="grid h-10 w-10 place-items-center rounded-2xl border"
            style={{
              borderColor: world.palette.borderActive,
              backgroundColor: `${world.palette.primaryAccent}1c`,
              color: world.palette.primaryAccent,
            }}
          >
            <QrCode className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p
              className="font-mono text-[10px] font-bold uppercase tracking-[0.24em]"
              style={{ color: world.palette.primaryAccent }}
            >
              HOLOGRAM CORE // CONTROL MATRIX
            </p>
            <h2 id="passport-owner-card-title" className="text-base sm:text-lg font-extrabold text-white">
              QR Chamber &amp; Signal Controls
            </h2>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-bold ${
            storedShare
              ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
              : serverStatus?.active
                ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                : 'border-white/15 bg-white/5 text-slate-300'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              storedShare ? 'bg-emerald-400' : serverStatus?.active ? 'bg-amber-400' : 'bg-slate-400'
            }`}
          />
          {storedShare
            ? 'Published (Public)'
            : serverStatus?.active
              ? 'Active (On Server)'
              : 'Sharing Off'}
        </span>
      </div>

      {!isAuthenticated ? (
        <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-100">
          Sign in with your Google account to publish a read-only Achievement Passport QR. Guest
          sessions stay local and cannot publish public portals.
        </div>
      ) : (
        <>
          {/* Central QR Energy Chamber + Telemetry Actions */}
          <div
            className="grid grid-cols-1 gap-6 rounded-2xl border p-4 sm:p-5 2xl:grid-cols-[auto_minmax(0,1fr)] items-center"
            style={{
              borderColor: world.palette.borderSubtle,
              backgroundColor: 'rgba(5, 8, 20, 0.52)',
            }}
          >
            <QRHologramFrame
              qrDataUrl={qrDataUrl}
              qrError={qrError}
              isPublished={Boolean(storedShare)}
              world={world}
              reducedMotion={reducedMotion}
              statusLabel={storedShare ? 'LIVE SIGNAL' : 'STANDBY'}
            />

            <div className="w-full min-w-0 space-y-4">
              {storedShare ? (
                <>
                  <div className="w-full min-w-0">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400">
                      Public Read-Only Portal URL
                    </p>
                    <div className="mt-1.5 flex w-full min-w-0 items-center gap-2 rounded-xl border border-white/12 bg-black/45 px-3 py-2">
                      <p
                        title={storedShare.shareUrl}
                        className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-sky-200 select-all no-scrollbar"
                      >
                        {storedShare.shareUrl}
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleCopyLink()}
                        aria-label="Copy public Passport URL"
                        className="cursor-pointer shrink-0 rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-200 hover:bg-white/15 transition-colors"
                      >
                        {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <motion.button
                      type="button"
                      whileHover={reducedMotion ? undefined : { scale: 1.02 }}
                      whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                      onClick={() => void handleCopyLink()}
                      className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg transition-opacity"
                      style={{
                        background: `linear-gradient(135deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
                      }}
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Copied URL' : 'Copy link'}
                    </motion.button>

                    {qrDataUrl && (
                      <a
                        href={qrDataUrl}
                        download="focusflow-achievement-passport.png"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/12 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download QR
                      </a>
                    )}

                    <a
                      href={storedShare.shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/12 transition-colors"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Public Passport
                    </a>

                    <motion.button
                      type="button"
                      disabled={isBusy}
                      whileHover={reducedMotion ? undefined : { scale: 1.02 }}
                      whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                      onClick={() => void handleUpdate()}
                      className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold text-sky-100 transition-colors disabled:opacity-50"
                      style={{
                        borderColor: world.palette.borderActive,
                        backgroundColor: `${world.palette.primaryAccent}1a`,
                      }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Update Snapshot
                    </motion.button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setConfirmRevokeOpen(false);
                        setConfirmRotateOpen((v) => !v);
                      }}
                      className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-amber-300/35 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/20 disabled:opacity-50 transition-colors"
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
                      className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Revoke
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs sm:text-sm leading-relaxed text-slate-300">
                    Configure your allowlisted public identity below, verify how it looks in the
                    live portal preview, and mint your scannable QR beacon when ready. Sharing starts{' '}
                    <strong>OFF</strong> until you confirm.
                  </p>

                  {confirmPublishOpen ? (
                    <div className="rounded-2xl border border-sky-400/35 bg-sky-500/10 p-4 text-xs">
                      <div className="flex items-start gap-2 text-sky-100">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
                        <p>
                          <strong>Public Portal Warning:</strong> Anyone who scans this QR or
                          opens its URL can inspect the selected fields below in read-only mode
                          without logging in. Private notes, tasks, diary, and finances remain strictly
                          excluded, and you can revoke access anytime.
                        </p>
                      </div>
                      <p className="mt-2 rounded-lg border border-sky-400/20 bg-black/30 px-2.5 py-1.5 text-[11px] text-sky-200">
                        <strong>Publishing ({enabledSectionLabels.length}):</strong>{' '}
                        {enabledSectionLabels.length > 0
                          ? enabledSectionLabels.join(' · ')
                          : 'Minimal timestamp-only shell'}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handlePublish()}
                          className="cursor-pointer rounded-xl px-4 py-2 text-xs font-extrabold text-slate-950 disabled:opacity-50"
                          style={{
                            background: `linear-gradient(135deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
                          }}
                        >
                          {isBusy ? 'Forging QR…' : 'Confirm & Create Public QR'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmPublishOpen(false)}
                          className="cursor-pointer rounded-xl border border-white/20 px-3.5 py-2 text-xs text-slate-200 hover:bg-white/10"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : serverStatus?.active ? (
                    <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-xs space-y-3">
                      <p className="text-amber-100 leading-relaxed">
                        <strong>Active Passport detected on server</strong>
                        {serverStatus.updatedAt
                          ? ` (last updated ${new Date(serverStatus.updatedAt).toLocaleDateString()})`
                          : ''}
                        , but this browser does not hold the local QR token. Because only a one-way
                        SHA-256 hash is stored server-side, rotate to mint a fresh QR or revoke the
                        existing portal.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRotate()}
                          className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {isBusy ? 'Recovering…' : 'Rotate & Recover QR'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmRevokeOpen((v) => !v)}
                          className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Revoke Public Passport
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <motion.button
                        type="button"
                        disabled={isBusy}
                        whileHover={reducedMotion ? undefined : { scale: 1.02 }}
                        whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                        onClick={() => setConfirmPublishOpen(true)}
                        className="cursor-pointer inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg disabled:opacity-50"
                        style={{
                          background: `linear-gradient(135deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
                        }}
                      >
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        Publish Public Passport
                      </motion.button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleCheckStatus()}
                        className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-white/18 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/12 disabled:opacity-50 transition-colors"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Check Passport Status
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Confirmations */}
              {confirmRevokeOpen && (
                <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 p-3.5 text-xs text-rose-100">
                  <p className="font-semibold">
                    Confirm revoking your public Passport? Anyone scanning your QR will immediately
                    lose access.
                  </p>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRevoke()}
                      className="cursor-pointer rounded-lg bg-rose-500 px-3.5 py-1.5 font-bold text-white hover:bg-rose-400 disabled:opacity-50"
                    >
                      Confirm Revoke
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRevokeOpen(false)}
                      className="cursor-pointer rounded-lg border border-white/20 px-3 py-1.5 text-slate-200 hover:bg-white/10"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {confirmRotateOpen && (
                <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 p-3.5 text-xs text-amber-100">
                  <p className="font-semibold">
                    Rotating generates a fresh random QR token and atomically invalidates your old QR.
                  </p>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRotate()}
                      className="cursor-pointer rounded-lg bg-amber-400 px-3.5 py-1.5 font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                    >
                      Confirm Rotate
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRotateOpen(false)}
                      className="cursor-pointer rounded-lg border border-white/20 px-3 py-1.5 text-slate-200 hover:bg-white/10"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          {/* Holographic Visibility Selection Panels */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-slate-300">
                  Allowlist Field Matrix ({enabledCount}/{VISIBILITY_FIELDS.length} Enabled)
                </p>
                <p className="text-[11px] text-slate-400">
                  Toggle individual identity signals. Changes reflect in the preview immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-white/10"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                {showPreview ? 'Hide raw JSON summary' : 'Inspect projection summary'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {VISIBILITY_FIELDS.map((field) => {
                const enabled = visibility[field.key];
                return (
                  <label
                    key={field.key}
                    className="group relative flex cursor-pointer items-start justify-between gap-3 rounded-2xl border p-3 text-xs transition-all select-none"
                    style={{
                      borderColor: enabled ? world.palette.borderActive : 'rgba(255,255,255,0.1)',
                      backgroundColor: enabled
                        ? `${world.palette.primaryAccent}14`
                        : 'rgba(255,255,255,0.025)',
                      boxShadow: enabled ? `0 0 18px ${world.palette.primaryAccent}18` : 'none',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={() => toggleField(field.key)}
                      className="sr-only"
                    />
                    <div className="min-w-0">
                      <span
                        className={`block font-bold ${
                          enabled ? 'text-white' : 'text-slate-400'
                        }`}
                      >
                        {field.label}
                      </span>
                      <span className="mt-0.5 block text-[10px] leading-snug text-slate-400">
                        {field.hint}
                      </span>
                    </div>

                    <span
                      aria-hidden="true"
                      className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors"
                      style={{
                        borderColor: enabled
                          ? world.palette.primaryAccent
                          : 'rgba(255,255,255,0.2)',
                        backgroundColor: enabled
                          ? world.palette.primaryAccent
                          : 'rgba(0,0,0,0.35)',
                        color: '#060917',
                      }}
                    >
                      {enabled && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Compact Raw Summary Drawer */}
          {showPreview && previewSnapshot && (
            <div className="rounded-2xl border border-sky-400/25 bg-black/45 p-4 text-xs">
              <p className="font-semibold text-sky-300">
                Allowlisted Snapshot Payload Summary (zero private data)
              </p>
              <div className="mt-2 grid gap-1.5 text-slate-200 sm:grid-cols-2">
                {previewSnapshot.displayName && <p>Name: {previewSnapshot.displayName}</p>}
                {previewSnapshot.rankTitle && (
                  <p>
                    Rank: {previewSnapshot.rankCode} ({previewSnapshot.rankTitle})
                  </p>
                )}
                {previewSnapshot.level !== undefined && (
                  <p>
                    Overall Lv.{previewSnapshot.level}
                    {previewSnapshot.overallXp !== undefined
                      ? ` · ${previewSnapshot.overallXp.toLocaleString()} lifetime XP`
                      : ''}
                    {previewSnapshot.xp !== undefined && previewSnapshot.xpToNextLevel !== undefined
                      ? ` (${previewSnapshot.xp.toLocaleString()} / ${previewSnapshot.xpToNextLevel.toLocaleString()} level XP)`
                      : ` (${(previewSnapshot.xp ?? 0).toLocaleString()} XP)`}
                  </p>
                )}
                {previewSnapshot.totalFocusSessions !== undefined && (
                  <p>
                    Focus: {previewSnapshot.totalFocusSessions} sessions (
                    {previewSnapshot.totalFocusMinutes ?? 0}m)
                  </p>
                )}
                {previewSnapshot.completedStudyTopicsCount !== undefined && (
                  <p>
                    Study Topics: {previewSnapshot.completedStudyTopicsCount}
                    {previewSnapshot.academicLevel !== undefined
                      ? ` (Acad. Archive Lv.${previewSnapshot.academicLevel})`
                      : previewSnapshot.studyRpgLevel !== undefined
                        ? ` (Study RPG Lv.${previewSnapshot.studyRpgLevel})`
                        : ''}
                  </p>
                )}
                {previewSnapshot.achievements && (
                  <p>Achievements: {previewSnapshot.achievements.length} items</p>
                )}
                {previewSnapshot.titles && (
                  <p>Titles: {previewSnapshot.titles.length} unlocked</p>
                )}
                {(previewSnapshot.unlockedSkills || previewSnapshot.ownedCosmetics) && (
                  <p>
                    Loadout: {previewSnapshot.unlockedSkills?.length ?? 0} skills ·{' '}
                    {previewSnapshot.ownedCosmetics?.length ?? 0} cosmetics
                  </p>
                )}
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Never included: email, UID, finance, tasks text, journals, memory, or raw sessions.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
