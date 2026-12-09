import express from 'express';

/* ---------- 1. the interface ---------- */

type Row = Record<string, unknown>;

/* Every provider knows how to turn its raw JSON into rows. That's the contract. */
interface Shape {
  parse(payload: unknown): Row[];
}

/* ---------- 2. one implementation per format ---------- */

const itunes: Shape = {
  parse: (payload) => {
    const feed = payload as any;
    return feed.feed.entry.map((e: any) => ({
      track: e['im:name'].label,
      artist: e['im:artist'].label,
      artwork: e['im:image'].at(-1).label,
      link: e.link[0].attributes.href,
    }));
  },
};

const deezer: Shape = {
  parse: (payload) => {
    const data = payload as any;
    return data.data.map((t: any) => ({
      track: t.title,
      artist: t.artist.name,
      artwork: t.album.cover_big,
      link: t.link,
    }));
  },
};

/* ---------- 3. providers = data + the implementation they use ---------- */

interface Provider {
  id: string;
  name: string;
  url: string;
  shape: Shape;
}

const providers: Provider[] = [
  {
    id: 'itunes-us',
    name: 'iTunes US — Top songs',
    url: 'http://ax.itunes.apple.com/WebObjects/MZStoreServices.woa/ws/RSS/topsongs/limit=10/json',
    shape: itunes,
  },
  {
    id: 'itunes-fr',
    name: 'iTunes France — Top songs',
    url: 'http://ax.itunes.apple.com/WebObjects/MZStoreServices.woa/ws/RSS/topsongs/limit=10/json?cc=fr',
    shape: itunes,
  },
  {
    id: 'deezer',
    name: 'Deezer — Top tracks',
    url: 'https://api.deezer.com/artist/27/top?limit=10',
    shape: deezer,
  },
];

/* ---------- 4. the server: loop, fetch, call parse() ---------- */

const app = express();
app.use(express.static('site'));

app.get('/api/music', async (_req, res) => {
  const results = await Promise.allSettled(
    providers.map(async (provider) => {
      const response = await fetch(provider.url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`upstream answered ${response.status}`);

      const rows = provider.shape.parse(await response.json());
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
    if (result.status === 'fulfilled') items.push(...result.value);
    else errors.push({ provider: providers[index].name, error: result.reason.message });
  });

  res.json({
    items,
    providers: providers.map(({ id, name }) => ({ id, name })),
    errors,
  });
});

app.listen(3100, () => console.log('http://localhost:3100/gallery.html'));
