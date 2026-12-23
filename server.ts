import express from 'express';
import { MusicController } from './src/music/music.controller.ts';
import { MusicService } from './src/music/music.service.ts';
import type { MusicProvider } from './src/music/music.types.ts';
import { DeezerProvider } from './src/music/providers/deezer.provider.ts';
import { ItunesProvider } from './src/music/providers/itunes.provider.ts';

// Register active music sources implementing MusicProvider
const providers: MusicProvider[] = [
  new ItunesProvider(
    'itunes-us',
    'iTunes US — Top songs',
    'http://ax.itunes.apple.com/WebObjects/MZStoreServices.woa/ws/RSS/topsongs/limit=10/json'
  ),
  new ItunesProvider(
    'itunes-fr',
    'iTunes France — Top songs',
    'http://ax.itunes.apple.com/WebObjects/MZStoreServices.woa/ws/RSS/topsongs/limit=10/json?cc=fr'
  ),
  new DeezerProvider(
    'deezer',
    'Deezer — Top tracks',
    'https://api.deezer.com/artist/27/top?limit=10'
  ),
];

// Inject the providers array into MusicService so it stays decoupled from concrete APIs
const musicService = new MusicService(providers);
// Inject MusicService into MusicController so the controller only handles HTTP
const musicController = new MusicController(musicService);

// Serve static gallery files, mount /api/music, and start the HTTP server on port 3000
const app = express();
// Serve gallery.html and gallery.js from the site/ folder
app.use(express.static('site'));
// Mount the controller's router at /api/music so GET / becomes GET /api/music
app.use('/api/music', musicController.router);

app.listen(3000, () => console.log('http://localhost:3000/gallery.html'));
