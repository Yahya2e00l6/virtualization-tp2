import type { MusicProvider, Row } from '../music.types.ts';
import { getJson } from './http.ts';

// Fetches and normalizes tracks from the Deezer API
export class DeezerProvider implements MusicProvider {
  id: string;
  name: string;
  private url: string;

  constructor(id: string, name: string, url: string) {
    this.id = id;
    this.name = name;
    this.url = url;
  }

  async topMusic(): Promise<Row[]> {
    // Call shared getJson helper to fetch upstream JSON with timeout and error checking
    const data = await getJson(this.url);
    // Map Deezer track objects into the shared Row shape
    return data.data.map((t: any) => ({
      track: t.title,
      artist: t.artist.name,
      artwork: t.album.cover_big,
      link: t.link,
    }));
  }
}
