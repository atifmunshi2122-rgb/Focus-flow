import React from 'react';
import { ExternalLink, ShieldAlert } from 'lucide-react';

interface YouTubeEmbedPlayerProps {
  videoId?: string | null;
  playlistId?: string | null;
  title?: string;
  embedRestricted?: boolean;
}

export const YouTubeEmbedPlayer: React.FC<YouTubeEmbedPlayerProps> = ({
  videoId,
  playlistId,
  title = 'YouTube Lecture Player',
  embedRestricted = false,
}) => {
  const watchUrl = videoId
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}${
        playlistId ? `&list=${encodeURIComponent(playlistId)}` : ''
      }`
    : playlistId
    ? `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`
    : null;

  if (!videoId && !playlistId) {
    return (
      <div className="aspect-video w-full rounded-xl border border-[var(--ff-border-color)] bg-black/40 flex items-center justify-center text-xs text-[var(--ff-text-muted)]">
        Select a lecture or add a YouTube URL to begin.
      </div>
    );
  }

  if (embedRestricted) {
    return (
      <div className="aspect-video w-full rounded-xl border border-amber-500/35 bg-amber-500/10 flex flex-col items-center justify-center gap-3 p-4 text-center">
        <ShieldAlert className="w-7 h-7 text-amber-400" />
        <div className="space-y-1">
          <div className="text-sm font-semibold text-[var(--ff-text-primary)]">
            Embedding Disabled by Video Owner
          </div>
          <p className="text-xs text-[var(--ff-text-muted)] max-w-md">
            This video cannot be embedded inside external apps. Open it directly on YouTube without marking it watched automatically.
          </p>
        </div>
        {watchUrl && (
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:opacity-90"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open in YouTube
          </a>
        )}
      </div>
    );
  }

  const embedSrc = videoId
    ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0`
    : `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(playlistId!)}`;

  return (
    <div className="space-y-2">
      <div className="aspect-video w-full overflow-hidden rounded-xl border border-[var(--ff-border-color)] bg-black">
        <iframe
          src={embedSrc}
          title={title}
          className="h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      {watchUrl && (
        <div className="flex justify-end">
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
          >
            <ExternalLink className="w-3 h-3" />
            Open in YouTube
          </a>
        </div>
      )}
    </div>
  );
};
