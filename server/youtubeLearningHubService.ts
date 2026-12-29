/**
 * FocusFlow — Server-Side YouTube Data API v3 Metadata Enrichment Service
 *
 * Security & Quota Rules:
 * - Reads `process.env.YOUTUBE_DATA_API_KEY` strictly on the server (never VITE_*).
 * - Never logs, echoes, or returns the API key in responses or errors.
 * - Strictly validates videoId & playlistId regexes before upstream fetch.
 * - Uses minimal `part` + `fields` params and batches videos.list by 50 IDs.
 * - Caches responses in-memory for 12 hours to protect 10,000 units/day free quota.
 * - Never writes YouTube metadata or playback telemetry to Firestore.
 */

export interface YouTubeVideoMetadata {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  embeddable: boolean;
  privacyStatus: string;
}

export interface YouTubePlaylistMetadata {
  playlistId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
  videoCount: number;
  totalDurationSeconds: number;
  videos: YouTubeVideoMetadata[];
  fetchedAt: string;
}

export type YouTubeMetadataUnavailableReason =
  | 'missing_api_key'
  | 'invalid_id'
  | 'quota_exceeded'
  | 'not_found'
  | 'upstream_error'
  | 'auth_required';

export type YouTubePlaylistEnrichmentResult =
  | { available: true; cached: boolean; data: YouTubePlaylistMetadata }
  | { available: false; reason: YouTubeMetadataUnavailableReason; message: string };

export type YouTubeVideoEnrichmentResult =
  | { available: true; cached: boolean; data: YouTubeVideoMetadata; fetchedAt: string }
  | { available: false; reason: YouTubeMetadataUnavailableReason; message: string };

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^[A-Za-z0-9_-]{10,64}$/;
const MAX_PLAYLIST_ITEMS = 200;
const VIDEO_BATCH_SIZE = 50;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 250;

interface CacheEntry<T> {
  expiresAtMs: number;
  value: T;
}

const playlistCache = new Map<string, CacheEntry<YouTubePlaylistMetadata>>();
const videoCache = new Map<string, CacheEntry<{ data: YouTubeVideoMetadata; fetchedAt: string }>>();

export function clearYouTubeMetadataCacheForTests(): void {
  playlistCache.clear();
  videoCache.clear();
}

export function isValidYouTubeVideoId(id: unknown): id is string {
  return typeof id === 'string' && VIDEO_ID_REGEX.test(id.trim());
}

export function isValidYouTubePlaylistId(id: unknown): id is string {
  return typeof id === 'string' && PLAYLIST_ID_REGEX.test(id.trim());
}

/**
 * Parses ISO 8601 duration strings (e.g. `PT45S`, `PT12M5S`, `PT1H02M30S`, `P1DT2H`)
 * into whole seconds. Returns 0 for invalid or empty inputs.
 */
export function parseIso8601DurationSeconds(iso: unknown): number {
  if (typeof iso !== 'string') return 0;
  const trimmed = iso.trim();
  if (!trimmed) return 0;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(trimmed);
  if (!match) return 0;
  const days = match[1] ? Number(match[1]) : 0;
  const hours = match[2] ? Number(match[2]) : 0;
  const minutes = match[3] ? Number(match[3]) : 0;
  const seconds = match[4] ? Number(match[4]) : 0;
  if ([days, hours, minutes, seconds].some((n) => !Number.isFinite(n) || n < 0)) {
    return 0;
  }
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

export function chunkVideoIds(ids: readonly string[], size = VIDEO_BATCH_SIZE): string[][] {
  const safeSize = Math.max(1, Math.min(50, Math.floor(size)));
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += safeSize) {
    out.push(ids.slice(i, i + safeSize));
  }
  return out;
}

function setBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, nowMs: number): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAtMs: nowMs + CACHE_TTL_MS });
}

function getServerApiKey(): string | null {
  const raw = process.env.YOUTUBE_DATA_API_KEY;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function classifyUpstreamFailure(res: Response): Promise<{
  reason: YouTubeMetadataUnavailableReason;
  message: string;
}> {
  if (res.status === 429) {
    return { reason: 'quota_exceeded', message: 'YouTube API rate/quota limit reached.' };
  }
  if (res.status === 404) {
    return { reason: 'not_found', message: 'Playlist or video not found or private.' };
  }
  if (res.status === 403) {
    try {
      const body = (await res.json()) as {
        error?: { errors?: Array<{ reason?: string }> };
      };
      const firstReason = body?.error?.errors?.[0]?.reason || '';
      if (firstReason.toLowerCase().includes('quota') || firstReason.toLowerCase().includes('ratelimit')) {
        return { reason: 'quota_exceeded', message: 'YouTube Data API daily quota exceeded.' };
      }
    } catch {
      // ignore parse errors
    }
    return { reason: 'upstream_error', message: 'YouTube Data API access denied.' };
  }
  return { reason: 'upstream_error', message: `YouTube Data API returned HTTP ${res.status}.` };
}

function pickThumbnail(thumbnails?: {
  medium?: { url?: string };
  default?: { url?: string };
}): string | null {
  const url = thumbnails?.medium?.url || thumbnails?.default?.url;
  return typeof url === 'string' && url.startsWith('https://') ? url : null;
}

export async function fetchYouTubeVideosBatch(params: {
  videoIds: readonly string[];
  apiKey: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; videosById: Map<string, YouTubeVideoMetadata> }
  | { ok: false; reason: YouTubeMetadataUnavailableReason; message: string }
> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const videosById = new Map<string, YouTubeVideoMetadata>();
  const validIds = Array.from(new Set(params.videoIds.filter(isValidYouTubeVideoId)));
  const chunks = chunkVideoIds(validIds, VIDEO_BATCH_SIZE);

  for (const chunk of chunks) {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.searchParams.set('part', 'snippet,contentDetails,status');
    url.searchParams.set('id', chunk.join(','));
    url.searchParams.set(
      'fields',
      'items(id,snippet(title,channelTitle,thumbnails/medium/url,thumbnails/default/url),contentDetails/duration,status(embeddable,privacyStatus))'
    );
    url.searchParams.set('key', params.apiKey);

    const res = await fetchImpl(url.toString(), { method: 'GET' });
    if (!res.ok) {
      const fail = await classifyUpstreamFailure(res);
      return { ok: false, ...fail };
    }
    const json = (await res.json()) as {
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          channelTitle?: string;
          thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
        };
        contentDetails?: { duration?: string };
        status?: { embeddable?: boolean; privacyStatus?: string };
      }>;
    };
    for (const item of json.items ?? []) {
      if (!isValidYouTubeVideoId(item.id)) continue;
      videosById.set(item.id, {
        videoId: item.id,
        title: item.snippet?.title?.trim() || `Video ${item.id}`,
        channelTitle: item.snippet?.channelTitle?.trim() || '',
        thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
        durationSeconds: parseIso8601DurationSeconds(item.contentDetails?.duration),
        embeddable: item.status?.embeddable !== false,
        privacyStatus: item.status?.privacyStatus || 'public',
      });
    }
  }

  return { ok: true, videosById };
}

export async function getYouTubePlaylistMetadata(params: {
  playlistId: string;
  forceRefresh?: boolean;
  apiKeyOverride?: string | null;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<YouTubePlaylistEnrichmentResult> {
  const cleanId = typeof params.playlistId === 'string' ? params.playlistId.trim() : '';
  if (!isValidYouTubePlaylistId(cleanId)) {
    return { available: false, reason: 'invalid_id', message: 'Invalid YouTube playlist ID.' };
  }

  const nowMs = params.nowMs ?? Date.now();
  if (!params.forceRefresh) {
    const cached = playlistCache.get(cleanId);
    if (cached && cached.expiresAtMs > nowMs) {
      return { available: true, cached: true, data: cached.value };
    }
  }

  const apiKey =
    params.apiKeyOverride !== undefined ? params.apiKeyOverride : getServerApiKey();
  if (!apiKey) {
    return {
      available: false,
      reason: 'missing_api_key',
      message: 'YouTube Data API v3 is not configured on the server; using V1 IFrame mode.',
    };
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  try {
    const plUrl = new URL('https://www.googleapis.com/youtube/v3/playlists');
    plUrl.searchParams.set('part', 'snippet,contentDetails');
    plUrl.searchParams.set('id', cleanId);
    plUrl.searchParams.set(
      'fields',
      'items(id,snippet(title,channelTitle,thumbnails/medium/url,thumbnails/default/url),contentDetails/itemCount)'
    );
    plUrl.searchParams.set('key', apiKey);

    const plRes = await fetchImpl(plUrl.toString(), { method: 'GET' });
    if (!plRes.ok) {
      const fail = await classifyUpstreamFailure(plRes);
      return { available: false, ...fail };
    }
    const plJson = (await plRes.json()) as {
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          channelTitle?: string;
          thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
        };
        contentDetails?: { itemCount?: number };
      }>;
    };
    const plItem = plJson.items?.[0];
    if (!plItem) {
      return {
        available: false,
        reason: 'not_found',
        message: 'Playlist not found or is private.',
      };
    }

    // Fetch up to MAX_PLAYLIST_ITEMS ordered items
    const orderedEntries: Array<{
      videoId: string;
      title: string;
      thumbnailUrl: string | null;
    }> = [];
    let pageToken: string | undefined;

    while (orderedEntries.length < MAX_PLAYLIST_ITEMS) {
      const itemsUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
      itemsUrl.searchParams.set('part', 'snippet,contentDetails');
      itemsUrl.searchParams.set('playlistId', cleanId);
      itemsUrl.searchParams.set('maxResults', '50');
      itemsUrl.searchParams.set(
        'fields',
        'nextPageToken,items(snippet(title,thumbnails/medium/url,thumbnails/default/url,resourceId/videoId),contentDetails/videoId)'
      );
      if (pageToken) itemsUrl.searchParams.set('pageToken', pageToken);
      itemsUrl.searchParams.set('key', apiKey);

      const itemsRes = await fetchImpl(itemsUrl.toString(), { method: 'GET' });
      if (!itemsRes.ok) {
        const fail = await classifyUpstreamFailure(itemsRes);
        return { available: false, ...fail };
      }
      const itemsJson = (await itemsRes.json()) as {
        nextPageToken?: string;
        items?: Array<{
          snippet?: {
            title?: string;
            thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
            resourceId?: { videoId?: string };
          };
          contentDetails?: { videoId?: string };
        }>;
      };

      for (const item of itemsJson.items ?? []) {
        const vid = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
        if (!isValidYouTubeVideoId(vid)) continue;
        orderedEntries.push({
          videoId: vid,
          title: item.snippet?.title?.trim() || `Lecture ${orderedEntries.length + 1}`,
          thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
        });
        if (orderedEntries.length >= MAX_PLAYLIST_ITEMS) break;
      }

      if (!itemsJson.nextPageToken) break;
      pageToken = itemsJson.nextPageToken;
    }

    const videoBatch = await fetchYouTubeVideosBatch({
      videoIds: orderedEntries.map((e) => e.videoId),
      apiKey,
      fetchImpl,
    });
    if (!videoBatch.ok) {
      return { available: false, reason: videoBatch.reason, message: videoBatch.message };
    }

    const videos: YouTubeVideoMetadata[] = orderedEntries.map((entry) => {
      const details = videoBatch.videosById.get(entry.videoId);
      if (details) return details;
      return {
        videoId: entry.videoId,
        title: entry.title,
        channelTitle: plItem.snippet?.channelTitle?.trim() || '',
        thumbnailUrl: entry.thumbnailUrl,
        durationSeconds: 0,
        embeddable: true,
        privacyStatus: 'unknown',
      };
    });

    const totalDurationSeconds = videos.reduce((sum, v) => sum + v.durationSeconds, 0);
    const metadata: YouTubePlaylistMetadata = {
      playlistId: cleanId,
      title: plItem.snippet?.title?.trim() || `Playlist ${cleanId}`,
      channelTitle: plItem.snippet?.channelTitle?.trim() || '',
      thumbnailUrl: pickThumbnail(plItem.snippet?.thumbnails),
      videoCount:
        typeof plItem.contentDetails?.itemCount === 'number'
          ? Math.max(plItem.contentDetails.itemCount, videos.length)
          : videos.length,
      totalDurationSeconds,
      videos,
      fetchedAt: new Date(nowMs).toISOString(),
    };

    setBoundedCache(playlistCache, cleanId, metadata, nowMs);
    return { available: true, cached: false, data: metadata };
  } catch {
    return {
      available: false,
      reason: 'upstream_error',
      message: 'Failed to reach YouTube Data API v3.',
    };
  }
}

export async function getYouTubeVideoMetadata(params: {
  videoId: string;
  forceRefresh?: boolean;
  apiKeyOverride?: string | null;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<YouTubeVideoEnrichmentResult> {
  const cleanId = typeof params.videoId === 'string' ? params.videoId.trim() : '';
  if (!isValidYouTubeVideoId(cleanId)) {
    return { available: false, reason: 'invalid_id', message: 'Invalid YouTube video ID.' };
  }

  const nowMs = params.nowMs ?? Date.now();
  if (!params.forceRefresh) {
    const cached = videoCache.get(cleanId);
    if (cached && cached.expiresAtMs > nowMs) {
      return {
        available: true,
        cached: true,
        data: cached.value.data,
        fetchedAt: cached.value.fetchedAt,
      };
    }
  }

  const apiKey =
    params.apiKeyOverride !== undefined ? params.apiKeyOverride : getServerApiKey();
  if (!apiKey) {
    return {
      available: false,
      reason: 'missing_api_key',
      message: 'YouTube Data API v3 is not configured on the server; using V1 IFrame mode.',
    };
  }

  try {
    const batch = await fetchYouTubeVideosBatch({
      videoIds: [cleanId],
      apiKey,
      fetchImpl: params.fetchImpl,
    });
    if (!batch.ok) {
      return { available: false, reason: batch.reason, message: batch.message };
    }
    const video = batch.videosById.get(cleanId);
    if (!video) {
      return {
        available: false,
        reason: 'not_found',
        message: 'Video not found or is private.',
      };
    }
    const fetchedAt = new Date(nowMs).toISOString();
    setBoundedCache(videoCache, cleanId, { data: video, fetchedAt }, nowMs);
    return { available: true, cached: false, data: video, fetchedAt };
  } catch {
    return {
      available: false,
      reason: 'upstream_error',
      message: 'Failed to reach YouTube Data API v3.',
    };
  }
}
