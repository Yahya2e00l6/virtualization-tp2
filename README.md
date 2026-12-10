# TP2 — multi-provider music gallery

One Express server, one interface, several music sources. Each provider implements
`MusicProvider` and returns its own top music; `/api/music` merges them into one grid.

## The idea

```ts
interface MusicProvider {
  id: string;
  name: string;
  topMusic(): Promise<Row[]>;
}
```

- `ItunesProvider` — Apple RSS feeds (US, France)
- `DeezerProvider` — Deezer chart
- `GET /api/music` loops over `providers[]` and calls `topMusic()`
- a failing source is skipped and reported in `errors`

```ts
const rows = await provider.topMusic();
```

The server knows nothing about Apple or Deezer JSON: the provider does.

## Run

```bash
npm install
npm start        # http://localhost:3000/gallery.html
```

Node 26 runs `server.ts` directly (type stripping), so there is no build step.
`npm run typecheck` checks the contracts with `tsc --noEmit`.

## Docker

```bash
docker build -t mysite .
docker run -d --name mysite -p 8080:3000 mysite
```

Open <http://localhost:8080/gallery.html>.

## Endpoint

| Method | Path | Response |
|---|---|---|
| GET | `/api/music` | `{ items, providers, errors }` |

`items` are rows tagged with `provider`, `providerName` and `rank`.
The gallery filters them by **All / Top 10 / provider**.

## Files

- `server.ts` — `MusicProvider` interface, implementations, `/api/music`
- `site/gallery.html`, `site/gallery.js` — grid and filters
- `docs/classes.*` — class diagram (Mermaid, PlantUML, SVG)
- `docs/sequence.*` — sequence diagram (WSD, Mermaid, SVG)
