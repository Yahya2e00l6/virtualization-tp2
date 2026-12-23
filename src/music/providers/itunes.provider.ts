import type { MusicProvider, Row } from '../music.types.ts';
import { getJson } from './http.ts';

// Fetches and normalizes tracks from an Apple iTunes RSS JSON feed
export class ItunesProvider implements MusicProvider {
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
    // Map Apple RSS entries into the shared Row shape
    return data.feed.entry.map((e: any) => ({
      track: e['im:name'].label,
      artist: e['im:artist'].label,
      artwork: e['im:image'].at(-1).label,
      link: e.link[0].attributes.href,
    }));
  }
}
