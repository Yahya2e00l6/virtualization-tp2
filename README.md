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
docker compose up --build
```

Open <http://localhost:8080/gallery.html>.

The `frontend` container (Nginx) serves `site/` and proxies `/api/` to the
`backend` container (Express). The backend caches `/api/music` responses in
Redis for 60 seconds.

## Endpoint

| Method | Path | Response |
|---|---|---|
| GET | `/api/music` | `{ items, providers, errors }` |

`items` are rows tagged with `provider`, `providerName` and `rank`.
The gallery filters them by **All / Top 10 / provider**.

## Files

- `server.ts` — composition root, provider wiring, Express app
- `src/music/music.cache.ts` — Redis cache for `/api/music` (60s TTL)
- `src/music/music.controller.ts` — `MusicController` (`/api/music` routes)
- `src/music/music.service.ts` — `MusicService` (aggregates providers)
- `src/music/music.types.ts` — `MusicProvider` interface and response types
- `src/music/providers/*` — `ItunesProvider`, `DeezerProvider`, HTTP helper
- `frontend/Dockerfile`, `frontend/nginx.conf` — Nginx static frontend + API proxy
- `docker-compose.yml` — frontend, backend and Redis services
- `site/gallery.html`, `site/gallery.js` — grid and filters
- `docs/classes.svg` — class diagram
- `docs/sequence.svg` — sequence diagram
- `docs/components.svg` — component diagram
