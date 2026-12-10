import express from 'express';

type Row = Record<string, unknown>;

/* ---------- 1. the interface ---------- */

interface MusicProvider {
  id: string;
  name: string;
  topMusic(): Promise<Row[]>;   // returns the provider's top tracks
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) }); // HTTP request
  if (!res.ok) throw new Error(`upstream answered ${res.status}`);        // 4xx/5xx
  return res.json();                                                       // parse the body
}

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
    const data = await getJson(this.url);   // download the provider's feed
    return data.feed.entry.map((e: any) => ({
      track: e['im:name'].label,
      artist: e['im:artist'].label,
      artwork: e['im:image'].at(-1).label,
      link: e.link[0].attributes.href,
    }));
  }
}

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
    const data = await getJson(this.url);   // download the provider's feed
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
  const results = await Promise.allSettled(      // run all providers in parallel
    providers.map(async (provider) => {
      const rows = await provider.topMusic();    // call the provider's method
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

  results.forEach((result, index) => {
    if (result.status === 'fulfilled') items.push(...result.value);  // success: add the rows
    else errors.push({ provider: providers[index].name, error: result.reason.message }); // failure: record it
  });

  res.json({                                     // send the merged result
    items,
    providers: providers.map(({ id, name }) => ({ id, name })),
    errors,
  });
});

app.listen(3000, () => console.log('http://localhost:3000/gallery.html'));
