export type LearningCompletionStatus = 'not_started' | 'in_progress' | 'completed';

export interface WatchedSegment {
  startSecond: number;
  endSecond: number;
}

export interface LearningLectureItem {
  videoId: string;
  title: string;
  position: number;
  thumbnailUrl: string | null;
  durationSeconds: number;
  embedRestricted: boolean;
  privacyStatus?: string;
  // Preserved user progress & Study OS links
  actualPlaybackSeconds: number;
  contentCoveredSeconds: number;
  watchedSegments: WatchedSegment[];
  lastPositionSeconds: number;
  completionStatus: LearningCompletionStatus;
  completionSource?: 'manual' | 'verified_playback' | 'none';
  linkedTopicId?: string;
  linkedTaskId?: string;
}

export interface LearningPlaylistItem {
  id: string;
  kind: 'playlist' | 'single_video';
  playlistId?: string;
  videoId?: string;
  sourceUrl: string;
  title: string;
  isCustomTitle: boolean;
  channelTitle: string;
  thumbnailUrl: string | null;
  videoCount: number;
  totalDurationSeconds: number;
  discoveredVideoIds: string[];
  lectures: LearningLectureItem[];
  metadataFetchedAt: string | null;
  metadataSource: 'youtube_api_v3' | 'iframe_v1';
  linkedTopicId?: string;
  linkedTaskId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LearningHubStoreSnapshot {
  schemaVersion: 1;
  uid: string;
  playlists: LearningPlaylistItem[];
  updatedAt: string;
}

export interface YouTubeApiVideoMetadataDto {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  embeddable: boolean;
  privacyStatus: string;
}

export interface YouTubeApiPlaylistMetadataDto {
  playlistId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
  videoCount: number;
  totalDurationSeconds: number;
  videos: YouTubeApiVideoMetadataDto[];
  fetchedAt: string;
}

export type YouTubeMetadataUnavailableReason =
  | 'missing_api_key'
  | 'invalid_id'
  | 'quota_exceeded'
  | 'not_found'
  | 'upstream_error'
  | 'auth_required';

export type YouTubePlaylistEnrichmentClientResult =
  | { available: true; cached: boolean; data: YouTubeApiPlaylistMetadataDto }
  | { available: false; reason: YouTubeMetadataUnavailableReason; message: string };

export type YouTubeVideoEnrichmentClientResult =
  | { available: true; cached: boolean; data: YouTubeApiVideoMetadataDto; fetchedAt: string }
  | { available: false; reason: YouTubeMetadataUnavailableReason; message: string };
