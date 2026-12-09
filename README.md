# virtualization-tp1

Small static site served by Node/Express in a container. The pages read JSON from
the server and render it as a table and as a card grid.

## Data flow

```
browser → /api/music or /api/data → server.ts → providers.json feeds → JSON
```

- `site/` — HTML/CSS/JS served by `express.static`
- `site/table.html` — JSON rendered as a table
- `site/gallery.html` — JSON rendered as a grid of covers
- `site/providers.html` — read-only list of the configured providers
- `site/index.html` — small contact form (client-side only)
- `server.ts` — Express app, the API, and the shape interfaces (TypeScript)
- `docs/sequence.wsd` — sequence diagram (WebSequenceDiagrams format)

## Run locally

```bash
npm install
npm start        # http://localhost:3000
```

Node runs `server.ts` directly (native type stripping), so there is no build
step. `npm run typecheck` checks the contracts with `tsc --noEmit`.

The gallery reads the feeds in `providers.json` (four seeded Apple feeds). Add
more from `/providers.html`, or import a repository there.

## Run in Docker

```bash
docker build -t mysite .
docker run -d --name mysite -p 8080:3000 \
  -v "$PWD/providers.json:/app/providers.json" \
  mysite
```

Open <http://localhost:8080/gallery.html>.

## Endpoint

| Method | Path | Response |
|---|---|---|
| GET | `/api/music` | `{ items, providers, errors }` — every provider merged, each item tagged with `provider`, `providerName`, `rank` |
| GET | `/api/data` | JSON array of rows (flat objects) |
| GET | `/api/data?provider=<id>` | rows from that provider |
| GET | `/api/data` (error) | `{ "error": "..." }` with a status code |

The gallery calls `/api/music`: it opens on all providers, with filter chips for
**All**, **Top 10** (rank 1..n interleaved across providers) and each provider.
A provider that fails is skipped and reported in `errors`.

## Providers

Providers are configured in `providers.json` on the server (nine feeds: Apple RSS,
Deezer, Radio Browser, Audius). `/providers.html` is a **read-only** list — edit
the file and restart to change providers.

| Method | Path | Response |
|---|---|---|
| GET | `/api/providers` | list of providers |

`shape` is `itunes` for Apple RSS feeds (`im:*` fields), `none` for plain JSON, or
`custom` with a `map` of dotted paths. Every shape implements the same `Shape`
interface — `parse(payload, provider)` — registered in `SHAPES`; a provider only
stores the shape name.

Example:

```json
{ "id": "deezer-top", "name": "Deezer — Top tracks",
  "url": "https://api.deezer.com/chart/0/tracks",
  "shape": "custom",
  "map": { "track": "title", "artist": "artist.name", "artwork": "album.cover_big" } }
```

Map values are dotted paths (`artist.name`, `artwork.480x480`) and may use a
template when the source returns relative URLs:

```json
"link": "https://audius.co{permalink}"
```

Fetching only allows public `http(s)` URLs; `localhost` and private ranges are rejected.

In Docker, `providers.json` lives inside the image. Mount it to edit providers
without rebuilding:

```bash
-v "$PWD/providers.json:/app/providers.json"
```



