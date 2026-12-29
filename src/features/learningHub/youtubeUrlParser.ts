const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^[A-Za-z0-9_-]{10,64}$/;

export interface ParsedYouTubeSource {
  kind: 'playlist' | 'single_video' | null;
  playlistId: string | null;
  videoId: string | null;
  normalizedUrl: string | null;
}

export function parseYouTubeUrl(rawInput: string): ParsedYouTubeSource {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { kind: null, playlistId: null, videoId: null, normalizedUrl: null };
  }

  // Raw ID shortcut
  if (VIDEO_ID_REGEX.test(trimmed)) {
    return {
      kind: 'single_video',
      playlistId: null,
      videoId: trimmed,
      normalizedUrl: `https://www.youtube.com/watch?v=${trimmed}`,
    };
  }
  if (PLAYLIST_ID_REGEX.test(trimmed)) {
    return {
      kind: 'playlist',
      playlistId: trimmed,
      videoId: null,
      normalizedUrl: `https://www.youtube.com/playlist?list=${trimmed}`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return { kind: null, playlistId: null, videoId: null, normalizedUrl: null };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (
    host !== 'youtube.com' &&
    host !== 'm.youtube.com' &&
    host !== 'music.youtube.com' &&
    host !== 'youtu.be' &&
    host !== 'youtube-nocookie.com'
  ) {
    return { kind: null, playlistId: null, videoId: null, normalizedUrl: null };
  }

  const listParam = parsed.searchParams.get('list')?.trim() || null;
  const playlistId = listParam && PLAYLIST_ID_REGEX.test(listParam) ? listParam : null;

  let videoId: string | null = null;
  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (VIDEO_ID_REGEX.test(seg)) videoId = seg;
  } else {
    const vParam = parsed.searchParams.get('v')?.trim() || '';
    if (VIDEO_ID_REGEX.test(vParam)) {
      videoId = vParam;
    } else {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
        if (VIDEO_ID_REGEX.test(parts[1])) videoId = parts[1];
      }
    }
  }

  if (playlistId) {
    return {
      kind: 'playlist',
      playlistId,
      videoId,
      normalizedUrl: `https://www.youtube.com/playlist?list=${playlistId}`,
    };
  }

  if (videoId) {
    return {
      kind: 'single_video',
      playlistId: null,
      videoId,
      normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
    };
  }

  return { kind: null, playlistId: null, videoId: null, normalizedUrl: null };
}
