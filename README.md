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
  -v "$PWD/repos.json:/app/repos.json" \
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

Providers are JSON sources stored server-side in `providers.json` (seeded with
four Apple feeds). Use `/providers.html` to add, choose and remove them.

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/api/providers` | – | list of providers |
| POST | `/api/providers` | `{ "name", "url", "shape" }` | `201` created, `400` invalid, `409` duplicate |
| DELETE | `/api/providers/:id` | – | `204` |

`shape` is `itunes` for Apple RSS feeds (`im:*` fields), `none` for plain JSON, or
`custom` with a `map` of dotted paths. Each shape is an implementation of the same
interface — `validate(provider)` and `parse(payload, provider)` — registered in
`SHAPES`; a provider only stores the shape name.

Example:

```json
{ "name": "Deezer", "url": "https://api.deezer.com/chart/0/tracks",
  "shape": "custom",
  "map": { "track": "title", "artist": "artist.name", "artwork": "album.cover_big" } }
```

Map values are dotted paths (`artist.name`, `artwork.480x480`) and may use a
template when the source returns relative URLs:

```json
"link": "https://audius.co{permalink}"
```

Only public `http(s)` URLs are accepted; `localhost` and private ranges are rejected.

## Repositories

A repository is a JSON manifest listing providers. It is imported as **data** —
nothing from it is executed.

```json
{ "name": "My repo",
  "providers": [ { "name": "…", "url": "…", "shape": "itunes" } ] }
```

Example: <https://raw.githubusercontent.com/Yahya2e00l6/virtualization-tp1/main/examples/repo.json>

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/api/repos` | – | list with `providerCount` |
| POST | `/api/repos` | `{ "url" }` | `201` imported, `400` bad manifest, `409` duplicate |
| POST | `/api/repos/:id/refresh` | – | re-imports and replaces that repo's providers |
| DELETE | `/api/repos/:id` | – | removes the repo and the providers it imported |

In Docker, the JSON files live inside the image. Mount them to keep changes:

```bash
-v "$PWD/providers.json:/app/providers.json" \
-v "$PWD/repos.json:/app/repos.json"
```


