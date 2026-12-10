import express from 'express';

/* TP2 — one interface, several providers.
   /api/music asks every provider for its top music and merges the results. */

type Row = Record<string, unknown>;

/* ---------- 1. the interface ---------- */

/* Every music provider can return its top music. That's the whole contract. */
interface MusicProvider {
  id: string;
  name: string;
  topMusic(): Promise<Row[]>;
}

/* Small helper used by every provider: download a URL, return parsed JSON. */
async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`upstream answered ${res.status}`);
  return res.json();
}

/* Apple RSS provider (reused for each country URL). */
class ItunesProvider implements MusicProvider {
  id: string;
  name: string;
  private url: string;

  constructor(id: string, name: string, url: string) {
    this.id = id;
    this.name = name;
    this.url = url;
  }

  async topMusic(): Promise<Row[]> {
    const data = await getJson(this.url);
    return data.feed.entry.map((e: any) => ({
      track: e['im:name'].label,
      artist: e['im:artist'].label,
      artwork: e['im:image'].at(-1).label,
      link: e.link[0].attributes.href,
    }));
  }
}

/* Deezer provider. */
class DeezerProvider implements MusicProvider {
  id: string;
  name: string;
  private url: string;

  constructor(id: string, name: string, url: string) {
    this.id = id;
    this.name = name;
    this.url = url;
  }

  async topMusic(): Promise<Row[]> {
    const data = await getJson(this.url);
    return data.data.map((t: any) => ({
      track: t.title,
      artist: t.artist.name,
      artwork: t.album.cover_big,
      link: t.link,
    }));
  }
}

/* ---------- 3. the providers we use ---------- */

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

/* ---------- 4. the server: loop, call topMusic() ---------- */

const app = express();
app.use(express.static('site'));

app.get('/api/music', async (_req, res) => {
  // 1. call every provider at the same time; one failure does not stop the others
  const results = await Promise.allSettled(
    providers.map(async (provider) => {
      const rows = await provider.topMusic();
      return rows.map((row, index) => ({
        ...row,
        provider: provider.id,
        providerName: provider.name,
        rank: index + 1,
      }));
    })
  );

  const items: Row[] = [];
  const errors: Array<{ provider: string; error: string }> = [];

  // 2. keep the rows of successful providers, record the failed ones
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') items.push(...result.value);
    else errors.push({ provider: providers[index].name, error: result.reason.message });
  });

  // 3. one JSON response for the page: rows + providers + errors
  res.json({
    items,
    providers: providers.map(({ id, name }) => ({ id, name })),
    errors,
  });
});

app.listen(3000, () => console.log('http://localhost:3000/gallery.html'));
