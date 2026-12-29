import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  chunkVideoIds,
  clearYouTubeMetadataCacheForTests,
  fetchYouTubeVideosBatch,
  getYouTubePlaylistMetadata,
  getYouTubeVideoMetadata,
  isValidYouTubePlaylistId,
  isValidYouTubeVideoId,
  parseIso8601DurationSeconds,
} from '../server/youtubeLearningHubService.ts';
import {
  mergeYouTubePlaylistMetadata,
  mergeYouTubeVideoMetadata,
} from '../src/features/learningHub/learningHubStore.ts';
import { parseYouTubeUrl } from '../src/features/learningHub/youtubeUrlParser.ts';
import type { LearningPlaylistItem } from '../src/features/learningHub/types.ts';

test('1. ISO 8601 duration parser handles seconds, minutes, hours, days, and invalid inputs', () => {
  assert.equal(parseIso8601DurationSeconds('PT45S'), 45);
  assert.equal(parseIso8601DurationSeconds('PT12M5S'), 725);
  assert.equal(parseIso8601DurationSeconds('PT1H02M30S'), 3750);
  assert.equal(parseIso8601DurationSeconds('P1DT2H'), 93600);
  assert.equal(parseIso8601DurationSeconds(''), 0);
  assert.equal(parseIso8601DurationSeconds('INVALID'), 0);
  assert.equal(parseIso8601DurationSeconds(null), 0);
});

test('2. Playlist & video ID validation rejects malformed IDs and injection attempts', () => {
  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ&foo=bar'), false);
  assert.equal(isValidYouTubeVideoId('../etc/passwd'), false);
  assert.equal(isValidYouTubeVideoId('short'), false);

  assert.equal(isValidYouTubePlaylistId('PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf'), true);
  assert.equal(isValidYouTubePlaylistId('PL1234567890?key=evil'), false);
  assert.equal(isValidYouTubePlaylistId('bad'), false);

  const parsedPl = parseYouTubeUrl(
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf'
  );
  assert.equal(parsedPl.kind, 'playlist');
  assert.equal(parsedPl.playlistId, 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
});

test('3. Batched videos.list chunking (>50 videos) & minimal fields query parameters', async () => {
  const ids = Array.from({ length: 65 }, (_, i) => `vid${String(i).padStart(8, '0')}`);
  const chunks = chunkVideoIds(ids, 50);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].length, 50);
  assert.equal(chunks[1].length, 15);

  const requestedUrls: string[] = [];
  const res = await fetchYouTubeVideosBatch({
    videoIds: ids,
    apiKey: 'test_server_key',
    fetchImpl: (async (url: string | URL | Request) => {
      const s = String(url);
      requestedUrls.push(s);
      const u = new URL(s);
      const batchIds = (u.searchParams.get('id') || '').split(',').filter(Boolean);
      return new Response(
        JSON.stringify({
          items: batchIds.map((id) => ({
            id,
            snippet: { title: `Title ${id}`, channelTitle: 'Test Channel' },
            contentDetails: { duration: 'PT10M' },
            status: { embeddable: true, privacyStatus: 'public' },
          })),
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });

  assert.equal(res.ok, true);
  assert.equal(requestedUrls.length, 2);
  assert.match(requestedUrls[0], /part=snippet%2CcontentDetails%2Cstatus/);
  assert.match(requestedUrls[0], /fields=/);
  if (res.ok) {
    assert.equal(res.videosById.size, 65);
    assert.equal(res.videosById.get(ids[64])?.durationSeconds, 600);
  }
});

test('4. Merging fetched metadata preserves user custom titles, watch progress, and Study OS links', () => {
  const existing: LearningPlaylistItem = {
    id: 'lh_1',
    kind: 'playlist',
    playlistId: 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
    title: 'My Custom DBMS Course',
    isCustomTitle: true,
    channelTitle: '',
    thumbnailUrl: null,
    videoCount: 1,
    totalDurationSeconds: 0,
    discoveredVideoIds: ['vid00000001'],
    lectures: [
      {
        videoId: 'vid00000001',
        title: 'Old Placeholder',
        position: 0,
        thumbnailUrl: null,
        durationSeconds: 0,
        embedRestricted: false,
        actualPlaybackSeconds: 420,
        contentCoveredSeconds: 400,
        watchedSegments: [{ startSecond: 0, endSecond: 400 }],
        lastPositionSeconds: 400,
        completionStatus: 'in_progress',
        linkedTopicId: 'topic_dbms_1',
        linkedTaskId: 'task_dbms_1',
      },
    ],
    metadataFetchedAt: null,
    metadataSource: 'iframe_v1',
    linkedTopicId: 'topic_dbms_1',
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
  };

  const merged = mergeYouTubePlaylistMetadata(existing, {
    playlistId: 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
    title: 'Official YouTube Playlist Title',
    channelTitle: 'CS Academy',
    thumbnailUrl: 'https://i.ytimg.com/vi/vid00000001/mqdefault.jpg',
    videoCount: 2,
    totalDurationSeconds: 1500,
    fetchedAt: '2026-12-29T00:00:00.000Z',
    videos: [
      {
        videoId: 'vid00000001',
        title: 'Lecture 1: B-Trees',
        channelTitle: 'CS Academy',
        thumbnailUrl: 'https://i.ytimg.com/vi/vid00000001/mqdefault.jpg',
        durationSeconds: 900,
        embeddable: true,
        privacyStatus: 'public',
      },
      {
        videoId: 'vid00000002',
        title: 'Lecture 2: Hashing',
        channelTitle: 'CS Academy',
        thumbnailUrl: 'https://i.ytimg.com/vi/vid00000002/mqdefault.jpg',
        durationSeconds: 600,
        embeddable: false,
        privacyStatus: 'public',
      },
    ],
  });

  // Custom title, watch progress, and Study OS links preserved
  assert.equal(merged.title, 'My Custom DBMS Course');
  assert.equal(merged.linkedTopicId, 'topic_dbms_1');
  assert.equal(merged.lectures[0].actualPlaybackSeconds, 420);
  assert.equal(merged.lectures[0].completionStatus, 'in_progress');
  assert.equal(merged.lectures[0].linkedTaskId, 'task_dbms_1');
  // New metadata hydrated
  assert.equal(merged.lectures[0].title, 'Lecture 1: B-Trees');
  assert.equal(merged.lectures[0].durationSeconds, 900);
  assert.equal(merged.lectures[1].embedRestricted, true);
  assert.equal(merged.totalDurationSeconds, 1500);

  // Single video merge also preserves custom title & progress
  const singleMerged = mergeYouTubeVideoMetadata(
    { ...existing, kind: 'single_video', videoId: 'vid00000001' },
    {
      videoId: 'vid00000001',
      title: 'Updated Video Title',
      channelTitle: 'CS Academy',
      thumbnailUrl: null,
      durationSeconds: 900,
      embeddable: true,
      privacyStatus: 'public',
    },
    '2026-12-29T00:00:00.000Z'
  );
  assert.equal(singleMerged.title, 'My Custom DBMS Course');
  assert.equal(singleMerged.lectures[0].actualPlaybackSeconds, 420);
});

test('5. Graceful fallback when YOUTUBE_DATA_API_KEY is missing, quota exceeded (403/429), or upstream fails', async () => {
  clearYouTubeMetadataCacheForTests();

  const missingKeyRes = await getYouTubePlaylistMetadata({
    playlistId: 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
    apiKeyOverride: null,
  });
  assert.equal(missingKeyRes.available, false);
  if (!missingKeyRes.available) assert.equal(missingKeyRes.reason, 'missing_api_key');

  const quota403 = await getYouTubePlaylistMetadata({
    playlistId: 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
    apiKeyOverride: 'test_key',
    fetchImpl: (async () =>
      new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), {
        status: 403,
      })) as typeof fetch,
  });
  assert.equal(quota403.available, false);
  if (!quota403.available) assert.equal(quota403.reason, 'quota_exceeded');

  const rate429 = await getYouTubeVideoMetadata({
    videoId: 'dQw4w9WgXcQ',
    apiKeyOverride: 'test_key',
    fetchImpl: (async () => new Response('', { status: 429 })) as typeof fetch,
  });
  assert.equal(rate429.available, false);
  if (!rate429.available) assert.equal(rate429.reason, 'quota_exceeded');

  const networkFail = await getYouTubeVideoMetadata({
    videoId: 'dQw4w9WgXcQ',
    apiKeyOverride: 'test_key',
    fetchImpl: (async () => {
      throw new Error('ECONNRESET');
    }) as typeof fetch,
  });
  assert.equal(networkFail.available, false);
  if (!networkFail.available) assert.equal(networkFail.reason, 'upstream_error');
});

test('6. Security check: YOUTUBE_DATA_API_KEY and VITE_YOUTUBE_API_KEY are never referenced in src/', () => {
  const srcRoot = path.join(process.cwd(), 'src');
  const stack = [srcRoot];
  const violations: string[] = [];

  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        if (
          content.includes('YOUTUBE_DATA_API_KEY') ||
          content.includes('VITE_YOUTUBE_API_KEY') ||
          content.includes('AIzaSyB1Rs5t')
        ) {
          violations.push(full);
        }
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('7. Playback tracker separates actualPlaybackSeconds from unique contentCoveredSeconds and rejects seeks/hidden/restricted', async () => {
  const { applyPlaybackSample, createPlaybackTrackerSession } = await import(
    '../src/features/learningHub/playbackTracker.ts'
  );
  const baseLecture = {
    videoId: 'vid00000001',
    title: 'Lecture 1',
    position: 0,
    thumbnailUrl: null,
    durationSeconds: 100,
    embedRestricted: false,
    actualPlaybackSeconds: 0,
    contentCoveredSeconds: 0,
    watchedSegments: [],
    lastPositionSeconds: 0,
    completionStatus: 'not_started' as const,
  };

  let lec: import('../src/features/learningHub/types.ts').LearningLectureItem = baseLecture;
  let session = createPlaybackTrackerSession(null);

  // Start playing at t=0, wall=1000
  let res = applyPlaybackSample(
    lec,
    { videoId: 'vid00000001', playerState: 1, currentTimeSeconds: 0, durationSeconds: 100, wallTimeMs: 1000, isDocumentVisible: true },
    session
  );
  lec = res.lecture;
  session = res.session;

  // Advance 3s continuously (0 -> 3s)
  res = applyPlaybackSample(
    lec,
    { videoId: 'vid00000001', playerState: 1, currentTimeSeconds: 3, durationSeconds: 100, wallTimeMs: 4000, isDocumentVisible: true },
    session
  );
  lec = res.lecture;
  session = res.session;
  assert.equal(lec.actualPlaybackSeconds, 3);
  assert.equal(lec.contentCoveredSeconds, 3);

  // Buffering / paused / hidden tab must NOT add playback or coverage
  res = applyPlaybackSample(
    lec,
    { videoId: 'vid00000001', playerState: 3, currentTimeSeconds: 10, durationSeconds: 100, wallTimeMs: 7000, isDocumentVisible: true },
    session
  );
  lec = res.lecture;
  session = res.session;
  assert.equal(lec.actualPlaybackSeconds, 3);
  assert.equal(lec.contentCoveredSeconds, 3);

  res = applyPlaybackSample(
    lec,
    { videoId: 'vid00000001', playerState: 1, currentTimeSeconds: 20, durationSeconds: 100, wallTimeMs: 9000, isDocumentVisible: false },
    session
  );
  lec = res.lecture;
  session = res.session;
  assert.equal(lec.actualPlaybackSeconds, 3);
  assert.equal(lec.contentCoveredSeconds, 3);

  // Forward seek 30s -> 95s while playing: re-anchors without marking [30..95] as watched!
  res = applyPlaybackSample(
    lec,
    { videoId: 'vid00000001', playerState: 1, currentTimeSeconds: 30, durationSeconds: 100, wallTimeMs: 10000, isDocumentVisible: true },
    session
  );
  lec = res.lecture;
  session = res.session;
  res = applyPlaybackSample(
    lec,
    { videoId: 'vid00000001', playerState: 1, currentTimeSeconds: 95, durationSeconds: 100, wallTimeMs: 11000, isDocumentVisible: true },
    session
  );
  lec = res.lecture;
  session = res.session;
  assert.equal(lec.contentCoveredSeconds, 3);
  assert.equal(lec.completionStatus, 'in_progress');

  // Backward seek / replay [0..3]: actualPlaybackSeconds increases, unique coverage stays 3!
  res = applyPlaybackSample(
    lec,
    { videoId: 'vid00000001', playerState: 1, currentTimeSeconds: 0, durationSeconds: 100, wallTimeMs: 12000, isDocumentVisible: true },
    session
  );
  lec = res.lecture;
  session = res.session;
  res = applyPlaybackSample(
    lec,
    { videoId: 'vid00000001', playerState: 1, currentTimeSeconds: 3, durationSeconds: 100, wallTimeMs: 15000, isDocumentVisible: true },
    session
  );
  lec = res.lecture;
  session = res.session;
  assert.equal(lec.contentCoveredSeconds, 3);
  assert.ok(lec.actualPlaybackSeconds >= 7);

  // Wrong videoId & restricted embedding never track
  const wrongVid = applyPlaybackSample(
    lec,
    { videoId: 'other_video', playerState: 1, currentTimeSeconds: 10, durationSeconds: 100, wallTimeMs: 16000, isDocumentVisible: true },
    session
  );
  assert.equal(wrongVid.changed, false);

  const restricted = applyPlaybackSample(
    { ...lec, embedRestricted: true },
    { videoId: 'vid00000001', playerState: 1, currentTimeSeconds: 10, durationSeconds: 100, wallTimeMs: 16000, isDocumentVisible: true },
    session
  );
  assert.equal(restricted.changed, false);
});

test('8. Verified completion triggers only at >=90% unique content coverage and removes duplicate handlers in LearningHubView', async () => {
  const { applyPlaybackSample, createPlaybackTrackerSession } = await import(
    '../src/features/learningHub/playbackTracker.ts'
  );
  let lec: import('../src/features/learningHub/types.ts').LearningLectureItem = {
    videoId: 'vid_comp',
    title: 'Complete Me',
    position: 0,
    thumbnailUrl: null,
    durationSeconds: 10,
    embedRestricted: false,
    actualPlaybackSeconds: 0,
    contentCoveredSeconds: 0,
    watchedSegments: [],
    lastPositionSeconds: 0,
    completionStatus: 'not_started',
  };
  let session = createPlaybackTrackerSession(null);
  for (let t = 0; t <= 9; t += 3) {
    const res = applyPlaybackSample(
      lec,
      {
        videoId: 'vid_comp',
        playerState: 1,
        currentTimeSeconds: t,
        durationSeconds: 10,
        wallTimeMs: 1000 + t * 1000,
        isDocumentVisible: true,
      },
      session
    );
    lec = res.lecture;
    session = res.session;
  }
  assert.equal(lec.contentCoveredSeconds, 9);
  assert.equal(lec.completionStatus, 'completed');
  assert.equal(lec.completionSource, 'verified_playback');

  const viewSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/study/learningHub/LearningHubView.tsx'),
    'utf8'
  );
  const matches = viewSrc.match(/const handlePlaybackProgress\s*=/g) ?? [];
  assert.equal(matches.length, 1, 'LearningHubView must have exactly one handlePlaybackProgress');
});

test('9. Tight seek tolerance rejects repeated small forward seeks (+2.5s in 1s) from inflating coverage', async () => {
  const { applyPlaybackSample, createPlaybackTrackerSession } = await import(
    '../src/features/learningHub/playbackTracker.ts'
  );
  let lec: import('../src/features/learningHub/types.ts').LearningLectureItem = {
    videoId: 'vid_seek',
    title: 'Seek Guard',
    position: 0,
    thumbnailUrl: null,
    durationSeconds: 100,
    embedRestricted: false,
    actualPlaybackSeconds: 0,
    contentCoveredSeconds: 0,
    watchedSegments: [],
    lastPositionSeconds: 0,
    completionStatus: 'not_started',
  };
  let session = createPlaybackTrackerSession(null);

  // Anchor at t=0, wall=1000
  let res = applyPlaybackSample(
    lec,
    { videoId: 'vid_seek', playerState: 1, currentTimeSeconds: 0, durationSeconds: 100, wallTimeMs: 1000, isDocumentVisible: true },
    session
  );
  lec = res.lecture;
  session = res.session;

  // Seek +2.5s in only 1s elapsed wall-clock -> exceeds 1s + 1.1s drift -> must NOT add coverage!
  res = applyPlaybackSample(
    lec,
    { videoId: 'vid_seek', playerState: 1, currentTimeSeconds: 2.5, durationSeconds: 100, wallTimeMs: 2000, isDocumentVisible: true },
    session
  );
  lec = res.lecture;
  assert.equal(lec.contentCoveredSeconds, 0);
});
