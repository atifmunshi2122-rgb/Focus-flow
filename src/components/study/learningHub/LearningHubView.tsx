import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  ListVideo,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { api } from '../../../lib/api.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { parseYouTubeUrl } from '../../../features/learningHub/youtubeUrlParser.ts';
import {
  formatDurationCompact,
  hydrateLearningHubSnapshotFromIdb,
  loadLearningHubSnapshot,
  mergeYouTubePlaylistMetadata,
  mergeYouTubeVideoMetadata,
  saveLearningHubSnapshot,
} from '../../../features/learningHub/learningHubStore.ts';
import type {
  LearningHubStoreSnapshot,
  LearningLectureItem,
  LearningPlaylistItem,
} from '../../../features/learningHub/types.ts';
import { YouTubeEmbedPlayer } from './YouTubeEmbedPlayer.tsx';

const REFRESH_COOLDOWN_MS = 15_000;

export const LearningHubView: React.FC = () => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';

  const [snapshot, setSnapshot] = useState<LearningHubStoreSnapshot>(() =>
    loadLearningHubSnapshot(uid)
  );
  const [urlInput, setUrlInput] = useState('');
  const [customNameInput, setCustomNameInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const lastRefreshAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    let active = true;
    const local = loadLearningHubSnapshot(uid);
    setSnapshot(local);
    setSelectedPlaylistId(local.playlists[0]?.id ?? null);
    setSelectedVideoId(local.playlists[0]?.lectures[0]?.videoId ?? null);

    void hydrateLearningHubSnapshotFromIdb(uid).then((hydrated) => {
      if (!active) return;
      setSnapshot(hydrated);
      if (hydrated.playlists.length > 0) {
        setSelectedPlaylistId((prev) =>
          prev && hydrated.playlists.some((p) => p.id === prev) ? prev : hydrated.playlists[0].id
        );
      }
    });
    const handlePlaybackProgress = (info: {
    currentTimeSeconds: number;
    durationSeconds: number;
    isPlaying: boolean;
  }) => {
    if (!selectedPlaylist || !selectedLecture || !info.isPlaying) return;
    const pos = Math.floor(info.currentTimeSeconds);
    if (pos <= 0 || Math.abs(pos - selectedLecture.lastPositionSeconds) < 3) return;
    const delta = Math.min(10, Math.max(0, pos - selectedLecture.lastPositionSeconds));
    const effectiveDuration = selectedLecture.durationSeconds || Math.floor(info.durationSeconds) || 0;
    const nextActual = selectedLecture.actualPlaybackSeconds + delta;
    const nextStatus: LearningLectureItem['completionStatus'] =
      selectedLecture.completionStatus === 'completed' ||
      (effectiveDuration > 0 && nextActual / effectiveDuration >= 0.9)
        ? 'completed'
        : 'in_progress';

    const updatedLectures = selectedPlaylist.lectures.map((l) =>
      l.videoId === selectedLecture.videoId
        ? {
            ...l,
            durationSeconds: effectiveDuration,
            lastPositionSeconds: pos,
            actualPlaybackSeconds: nextActual,
            contentCoveredSeconds: Math.max(l.contentCoveredSeconds, pos),
            completionStatus: nextStatus,
          }
        : l
    );
    const updated: LearningPlaylistItem = {
      ...selectedPlaylist,
      lectures: updatedLectures,
      updatedAt: new Date().toISOString(),
    };
    commitSnapshot({
      ...snapshot,
      playlists: snapshot.playlists.map((p) => (p.id === selectedPlaylist.id ? updated : p)),
    });
  };

  return () => {
      active = false;
    };
  }, [uid]);

  const selectedPlaylist = useMemo(
    () => snapshot.playlists.find((p) => p.id === selectedPlaylistId) ?? snapshot.playlists[0] ?? null,
    [snapshot.playlists, selectedPlaylistId]
  );

  const selectedLecture = useMemo(() => {
    if (!selectedPlaylist) return null;
    const handlePlaybackProgress = (info: {
    currentTimeSeconds: number;
    durationSeconds: number;
    isPlaying: boolean;
  }) => {
    if (!selectedPlaylist || !selectedLecture || !info.isPlaying) return;
    const pos = Math.floor(info.currentTimeSeconds);
    if (pos <= 0 || Math.abs(pos - selectedLecture.lastPositionSeconds) < 3) return;
    const delta = Math.min(10, Math.max(0, pos - selectedLecture.lastPositionSeconds));
    const effectiveDuration = selectedLecture.durationSeconds || Math.floor(info.durationSeconds) || 0;
    const nextActual = selectedLecture.actualPlaybackSeconds + delta;
    const nextStatus: LearningLectureItem['completionStatus'] =
      selectedLecture.completionStatus === 'completed' ||
      (effectiveDuration > 0 && nextActual / effectiveDuration >= 0.9)
        ? 'completed'
        : 'in_progress';

    const updatedLectures = selectedPlaylist.lectures.map((l) =>
      l.videoId === selectedLecture.videoId
        ? {
            ...l,
            durationSeconds: effectiveDuration,
            lastPositionSeconds: pos,
            actualPlaybackSeconds: nextActual,
            contentCoveredSeconds: Math.max(l.contentCoveredSeconds, pos),
            completionStatus: nextStatus,
          }
        : l
    );
    const updated: LearningPlaylistItem = {
      ...selectedPlaylist,
      lectures: updatedLectures,
      updatedAt: new Date().toISOString(),
    };
    commitSnapshot({
      ...snapshot,
      playlists: snapshot.playlists.map((p) => (p.id === selectedPlaylist.id ? updated : p)),
    });
  };

  return (
      selectedPlaylist.lectures.find((l) => l.videoId === selectedVideoId) ??
      selectedPlaylist.lectures[0] ??
      null
    );
  }, [selectedPlaylist, selectedVideoId]);

  const commitSnapshot = (next: LearningHubStoreSnapshot) => {
    const saved = saveLearningHubSnapshot(next);
    setSnapshot(saved);
  };

  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseYouTubeUrl(urlInput);
    if (!parsed.kind || !parsed.normalizedUrl) {
      showToast('Enter a valid YouTube playlist or video URL.', 'error');
      return;
    }

    setAdding(true);
    setFallbackNotice(null);
    const nowIso = new Date().toISOString();
    const customTitle = customNameInput.trim();

    let item: LearningPlaylistItem = {
      id: `lh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      kind: parsed.kind,
      playlistId: parsed.playlistId ?? undefined,
      videoId: parsed.videoId ?? undefined,
      sourceUrl: parsed.normalizedUrl,
      title:
        customTitle ||
        (parsed.kind === 'playlist'
          ? `YouTube Playlist (${parsed.playlistId})`
          : `YouTube Video (${parsed.videoId})`),
      isCustomTitle: Boolean(customTitle),
      channelTitle: '',
      thumbnailUrl: null,
      videoCount: parsed.videoId ? 1 : 0,
      totalDurationSeconds: 0,
      discoveredVideoIds: parsed.videoId ? [parsed.videoId] : [],
      lectures: parsed.videoId
        ? [
            {
              videoId: parsed.videoId,
              title: customTitle || `Lecture (${parsed.videoId})`,
              position: 0,
              thumbnailUrl: null,
              durationSeconds: 0,
              embedRestricted: false,
              actualPlaybackSeconds: 0,
              contentCoveredSeconds: 0,
              watchedSegments: [],
              lastPositionSeconds: 0,
              completionStatus: 'not_started',
            },
          ]
        : [],
      metadataFetchedAt: null,
      metadataSource: 'iframe_v1',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      if (parsed.kind === 'playlist' && parsed.playlistId) {
        const res = await api.fetchYouTubePlaylistMetadata(parsed.playlistId);
        if (res.available) {
          item = mergeYouTubePlaylistMetadata(item, res.data);
        } else {
          setFallbackNotice(res.message || 'Using V1 IFrame-only mode.');
        }
      } else if (parsed.kind === 'single_video' && parsed.videoId) {
        const res = await api.fetchYouTubeVideoMetadata(parsed.videoId);
        if (res.available) {
          item = mergeYouTubeVideoMetadata(item, res.data, res.fetchedAt);
        } else {
          setFallbackNotice(res.message || 'Using V1 IFrame-only mode.');
        }
      }
    } finally {
      const next: LearningHubStoreSnapshot = {
        ...snapshot,
        playlists: [item, ...snapshot.playlists],
      };
      commitSnapshot(next);
      setSelectedPlaylistId(item.id);
      setSelectedVideoId(item.lectures[0]?.videoId ?? parsed.videoId ?? null);
      setUrlInput('');
      setCustomNameInput('');
      setAdding(false);
    }
  };

  const handleRefreshMetadata = async (playlist: LearningPlaylistItem) => {
    const now = Date.now();
    const last = lastRefreshAtRef.current[playlist.id] ?? 0;
    if (now - last < REFRESH_COOLDOWN_MS) {
      showToast('Please wait a few seconds before refreshing metadata again.', 'info');
      return;
    }
    lastRefreshAtRef.current[playlist.id] = now;
    setRefreshingId(playlist.id);
    setFallbackNotice(null);

    try {
      let updated: LearningPlaylistItem | null = null;
      if (playlist.kind === 'playlist' && playlist.playlistId) {
        const res = await api.fetchYouTubePlaylistMetadata(playlist.playlistId, true);
        if (res.available) {
          updated = mergeYouTubePlaylistMetadata(playlist, res.data);
        } else {
          setFallbackNotice(res.message);
          showToast(res.message, 'info');
        }
      } else if (playlist.kind === 'single_video' && playlist.videoId) {
        const res = await api.fetchYouTubeVideoMetadata(playlist.videoId, true);
        if (res.available) {
          updated = mergeYouTubeVideoMetadata(playlist, res.data, res.fetchedAt);
        } else {
          setFallbackNotice(res.message);
          showToast(res.message, 'info');
        }
      }

      if (updated) {
        commitSnapshot({
          ...snapshot,
          playlists: snapshot.playlists.map((p) => (p.id === updated!.id ? updated! : p)),
        });
        showToast('Playlist metadata refreshed.', 'success');
      }
    } finally {
      setRefreshingId(null);
    }
  };

  const handleRenamePlaylist = (playlist: LearningPlaylistItem) => {
    const nextName = typeof window !== 'undefined' ? window.prompt('Rename playlist:', playlist.title) : null;
    if (!nextName || !nextName.trim()) return;
    const updated: LearningPlaylistItem = {
      ...playlist,
      title: nextName.trim(),
      isCustomTitle: true,
      updatedAt: new Date().toISOString(),
    };
    commitSnapshot({
      ...snapshot,
      playlists: snapshot.playlists.map((p) => (p.id === playlist.id ? updated : p)),
    });
  };

  const handleToggleLectureComplete = (playlist: LearningPlaylistItem, lecture: LearningLectureItem) => {
    const nextStatus: LearningLectureItem['completionStatus'] =
      lecture.completionStatus === 'completed' ? 'not_started' : 'completed';
    const updatedLectures = playlist.lectures.map((l) =>
      l.videoId === lecture.videoId ? { ...l, completionStatus: nextStatus } : l
    );
    const updated: LearningPlaylistItem = {
      ...playlist,
      lectures: updatedLectures,
      updatedAt: new Date().toISOString(),
    };
    commitSnapshot({
      ...snapshot,
      playlists: snapshot.playlists.map((p) => (p.id === playlist.id ? updated : p)),
    });
  };

  const handleDeletePlaylist = (id: string) => {
    const remaining = snapshot.playlists.filter((p) => p.id !== id);
    commitSnapshot({ ...snapshot, playlists: remaining });
    if (selectedPlaylistId === id) {
      setSelectedPlaylistId(remaining[0]?.id ?? null);
      setSelectedVideoId(remaining[0]?.lectures[0]?.videoId ?? null);
    }
  };

  const handlePlaybackProgress = (info: {
    currentTimeSeconds: number;
    durationSeconds: number;
    isPlaying: boolean;
  }) => {
    if (!selectedPlaylist || !selectedLecture || !info.isPlaying) return;
    const pos = Math.floor(info.currentTimeSeconds);
    if (pos <= 0 || Math.abs(pos - selectedLecture.lastPositionSeconds) < 3) return;
    const delta = Math.min(10, Math.max(0, pos - selectedLecture.lastPositionSeconds));
    const effectiveDuration = selectedLecture.durationSeconds || Math.floor(info.durationSeconds) || 0;
    const nextActual = selectedLecture.actualPlaybackSeconds + delta;
    const nextStatus: LearningLectureItem['completionStatus'] =
      selectedLecture.completionStatus === 'completed' ||
      (effectiveDuration > 0 && nextActual / effectiveDuration >= 0.9)
        ? 'completed'
        : 'in_progress';

    const updatedLectures = selectedPlaylist.lectures.map((l) =>
      l.videoId === selectedLecture.videoId
        ? {
            ...l,
            durationSeconds: effectiveDuration,
            lastPositionSeconds: pos,
            actualPlaybackSeconds: nextActual,
            contentCoveredSeconds: Math.max(l.contentCoveredSeconds, pos),
            completionStatus: nextStatus,
          }
        : l
    );
    const updated: LearningPlaylistItem = {
      ...selectedPlaylist,
      lectures: updatedLectures,
      updatedAt: new Date().toISOString(),
    };
    commitSnapshot({
      ...snapshot,
      playlists: snapshot.playlists.map((p) => (p.id === selectedPlaylist.id ? updated : p)),
    });
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
              <ListVideo className="w-4 h-4 text-rose-400" />
              YouTube Learning Hub
            </h2>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Local-first course player with optional server-side YouTube Data API v3 metadata enrichment.
            </p>
          </div>
          <ThemeBadge tone="info">Local-First · Zero Firestore Writes</ThemeBadge>
        </div>

        <form onSubmit={(e) => void handleAddSource(e)} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-6">
            <ThemeInput
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Paste YouTube playlist or video URL..."
              aria-label="YouTube URL"
            />
          </div>
          <div className="md:col-span-4">
            <ThemeInput
              value={customNameInput}
              onChange={(e) => setCustomNameInput(e.target.value)}
              placeholder="Optional custom title..."
              aria-label="Custom title"
            />
          </div>
          <div className="md:col-span-2">
            <ThemeButton type="submit" variant="primary" className="w-full" disabled={adding}>
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              {adding ? 'Adding…' : 'Add Course'}
            </ThemeButton>
          </div>
        </form>

        {fallbackNotice && (
          <div
            role="status"
            className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
          >
            {fallbackNotice}
          </div>
        )}
      </ThemeCard>

      {snapshot.playlists.length === 0 ? (
        <ThemeCard className="p-8 text-center text-xs text-[var(--ff-text-muted)]">
          No YouTube playlists or lectures added yet. Paste a public YouTube URL above to begin.
        </ThemeCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Playlist list */}
          <div className="lg:col-span-4 space-y-2.5">
            {snapshot.playlists.map((pl) => {
              const active = selectedPlaylist?.id === pl.id;
              const completedCount = pl.lectures.filter((l) => l.completionStatus === 'completed').length;
              const handlePlaybackProgress = (info: {
    currentTimeSeconds: number;
    durationSeconds: number;
    isPlaying: boolean;
  }) => {
    if (!selectedPlaylist || !selectedLecture || !info.isPlaying) return;
    const pos = Math.floor(info.currentTimeSeconds);
    if (pos <= 0 || Math.abs(pos - selectedLecture.lastPositionSeconds) < 3) return;
    const delta = Math.min(10, Math.max(0, pos - selectedLecture.lastPositionSeconds));
    const effectiveDuration = selectedLecture.durationSeconds || Math.floor(info.durationSeconds) || 0;
    const nextActual = selectedLecture.actualPlaybackSeconds + delta;
    const nextStatus: LearningLectureItem['completionStatus'] =
      selectedLecture.completionStatus === 'completed' ||
      (effectiveDuration > 0 && nextActual / effectiveDuration >= 0.9)
        ? 'completed'
        : 'in_progress';

    const updatedLectures = selectedPlaylist.lectures.map((l) =>
      l.videoId === selectedLecture.videoId
        ? {
            ...l,
            durationSeconds: effectiveDuration,
            lastPositionSeconds: pos,
            actualPlaybackSeconds: nextActual,
            contentCoveredSeconds: Math.max(l.contentCoveredSeconds, pos),
            completionStatus: nextStatus,
          }
        : l
    );
    const updated: LearningPlaylistItem = {
      ...selectedPlaylist,
      lectures: updatedLectures,
      updatedAt: new Date().toISOString(),
    };
    commitSnapshot({
      ...snapshot,
      playlists: snapshot.playlists.map((p) => (p.id === selectedPlaylist.id ? updated : p)),
    });
  };

  return (
                <div
                  key={pl.id}
                  onClick={() => {
                    setSelectedPlaylistId(pl.id);
                    setSelectedVideoId(pl.lectures[0]?.videoId ?? pl.videoId ?? null);
                  }}
                  className={`cursor-pointer rounded-xl border p-3.5 space-y-2 transition-colors ${
                    active
                      ? 'border-violet-400/50 bg-violet-500/10'
                      : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--ff-text-primary)] truncate">
                        {pl.title}
                      </div>
                      {pl.channelTitle && (
                        <div className="text-[11px] text-[var(--ff-text-muted)] truncate">
                          {pl.channelTitle}
                        </div>
                      )}
                    </div>
                    <ThemeBadge tone={pl.metadataSource === 'youtube_api_v3' ? 'success' : 'neutral'}>
                      {pl.metadataSource === 'youtube_api_v3' ? 'API v3' : 'V1 IFrame'}
                    </ThemeBadge>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ff-text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="w-3 h-3" />
                      {completedCount}/{pl.lectures.length || pl.videoCount} lectures
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Clock className="w-3 h-3" />
                      {formatDurationCompact(pl.totalDurationSeconds)}
                    </span>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-1.5 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <ThemeButton
                      size="xs"
                      variant="secondary"
                      disabled={refreshingId === pl.id}
                      onClick={() => void handleRefreshMetadata(pl)}
                    >
                      <RefreshCw
                        className={`w-3 h-3 mr-1 ${refreshingId === pl.id ? 'animate-spin' : ''}`}
                      />
                      Refresh Metadata
                    </ThemeButton>
                    <ThemeButton size="xs" variant="ghost" onClick={() => handleRenamePlaylist(pl)}>
                      Rename
                    </ThemeButton>
                    <ThemeButton
                      size="xs"
                      variant="ghost"
                      aria-label={`Delete ${pl.title}`}
                      onClick={() => handleDeletePlaylist(pl.id)}
                    >
                      <Trash2 className="w-3 h-3 text-rose-400" />
                    </ThemeButton>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Player & ordered lecture list */}
          <div className="lg:col-span-8 space-y-4">
            {selectedPlaylist && (
              <ThemeCard className="p-4 space-y-4">
                <YouTubeEmbedPlayer
                  videoId={selectedLecture?.videoId ?? selectedPlaylist.videoId}
                  playlistId={selectedPlaylist.playlistId}
                  title={selectedLecture?.title ?? selectedPlaylist.title}
                  embedRestricted={selectedLecture?.embedRestricted}
                  onPlaybackProgress={handlePlaybackProgress}
                />

                {selectedPlaylist.lectures.length > 0 && (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {selectedPlaylist.lectures.map((lec, idx) => {
                      const isSel = selectedLecture?.videoId === lec.videoId;
                      const handlePlaybackProgress = (info: {
    currentTimeSeconds: number;
    durationSeconds: number;
    isPlaying: boolean;
  }) => {
    if (!selectedPlaylist || !selectedLecture || !info.isPlaying) return;
    const pos = Math.floor(info.currentTimeSeconds);
    if (pos <= 0 || Math.abs(pos - selectedLecture.lastPositionSeconds) < 3) return;
    const delta = Math.min(10, Math.max(0, pos - selectedLecture.lastPositionSeconds));
    const effectiveDuration = selectedLecture.durationSeconds || Math.floor(info.durationSeconds) || 0;
    const nextActual = selectedLecture.actualPlaybackSeconds + delta;
    const nextStatus: LearningLectureItem['completionStatus'] =
      selectedLecture.completionStatus === 'completed' ||
      (effectiveDuration > 0 && nextActual / effectiveDuration >= 0.9)
        ? 'completed'
        : 'in_progress';

    const updatedLectures = selectedPlaylist.lectures.map((l) =>
      l.videoId === selectedLecture.videoId
        ? {
            ...l,
            durationSeconds: effectiveDuration,
            lastPositionSeconds: pos,
            actualPlaybackSeconds: nextActual,
            contentCoveredSeconds: Math.max(l.contentCoveredSeconds, pos),
            completionStatus: nextStatus,
          }
        : l
    );
    const updated: LearningPlaylistItem = {
      ...selectedPlaylist,
      lectures: updatedLectures,
      updatedAt: new Date().toISOString(),
    };
    commitSnapshot({
      ...snapshot,
      playlists: snapshot.playlists.map((p) => (p.id === selectedPlaylist.id ? updated : p)),
    });
  };

  return (
                        <div
                          key={lec.videoId}
                          onClick={() => setSelectedVideoId(lec.videoId)}
                          className={`cursor-pointer rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                            isSel
                              ? 'border-violet-400/50 bg-violet-500/10'
                              : 'border-[var(--ff-border-color)] hover:bg-white/5'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <button
                              type="button"
                              aria-label={`Toggle complete ${lec.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleLectureComplete(selectedPlaylist, lec);
                              }}
                              className={`shrink-0 ${
                                lec.completionStatus === 'completed'
                                  ? 'text-emerald-400'
                                  : 'text-[var(--ff-text-muted)]'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                            <span className="font-mono text-[10px] text-[var(--ff-text-muted)] w-5 shrink-0">
                              #{idx + 1}
                            </span>
                            <span className="truncate font-medium text-[var(--ff-text-primary)]">
                              {lec.title}
                            </span>
                            {lec.embedRestricted && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300 shrink-0">
                                <ShieldAlert className="w-3 h-3" /> Embed Restricted
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[11px] text-[var(--ff-text-muted)]">
                              {formatDurationCompact(lec.durationSeconds)}
                            </span>
                            {lec.embedRestricted && (
                              <a
                                href={`https://www.youtube.com/watch?v=${encodeURIComponent(lec.videoId)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-amber-300 hover:underline inline-flex items-center gap-0.5"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </ThemeCard>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
