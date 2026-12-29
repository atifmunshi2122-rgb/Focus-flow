import { Router, asyncHandler, rateLimiter, requireAuthUser } from './shared.js';
import type { Request, Response } from './shared.js';
import {
  getYouTubePlaylistMetadata,
  getYouTubeVideoMetadata,
  isValidYouTubePlaylistId,
  isValidYouTubeVideoId,
} from '../youtubeLearningHubService.js';

export const learningHubRouter = Router();

const ytLimiter = rateLimiter({
  keyPrefix: 'learning_hub_youtube',
  windowMs: 60_000,
  maxRequests: 30,
});

learningHubRouter.get(
  '/learning-hub/youtube/playlist',
  ytLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;

    const playlistId = typeof req.query.playlistId === 'string' ? req.query.playlistId.trim() : '';
    if (!isValidYouTubePlaylistId(playlistId)) {
      res.status(400).json({
        available: false,
        reason: 'invalid_id',
        message: 'Invalid playlistId parameter.',
      });
      return;
    }

    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const result = await getYouTubePlaylistMetadata({ playlistId, forceRefresh });
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json(result);
  })
);

learningHubRouter.get(
  '/learning-hub/youtube/video',
  ytLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;

    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    if (!isValidYouTubeVideoId(videoId)) {
      res.status(400).json({
        available: false,
        reason: 'invalid_id',
        message: 'Invalid videoId parameter.',
      });
      return;
    }

    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const result = await getYouTubeVideoMetadata({ videoId, forceRefresh });
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json(result);
  })
);
