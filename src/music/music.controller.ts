import { Router } from 'express';
import type { Request, Response } from 'express';
import { MusicService } from './music.service.ts';

// Handles HTTP routes mounted at /api/music
export class MusicController {
  readonly router: Router;
  private readonly musicService: MusicService;

  // Receive MusicService via constructor injection and register HTTP routes
  constructor(musicService: MusicService) {
    this.musicService = musicService;
    this.router = Router();
    // Wire up Express routes as soon as the controller is instantiated
    this.registerRoutes();
  }

  // Bind GET / on the controller router to getMusic
  private registerRoutes(): void {
    this.router.get('/', this.getMusic);
  }

  // Delegate to MusicService and send the aggregated JSON response
  private readonly getMusic = async (_req: Request, res: Response): Promise<void> => {
    // Call MusicService instead of providers directly to keep business logic out of HTTP handlers
    const data = await this.musicService.getTopMusic();
    res.json(data);
  };
}
