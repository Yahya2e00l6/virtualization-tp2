# virtualization-tp1

Small static site served by Node/Express in a container. The pages read JSON from
the server and render it as a table and as a card grid.

## Data flow

```
browser → /api/data → server.js → (DATA_URL or site/data.json) → JSON
```

- `site/` — HTML/CSS/JS served by `express.static`
- `site/table.html` — JSON rendered as a table
- `site/gallery.html` — JSON rendered as a grid of covers
- `site/index.html` — small contact form (client-side only)
- `server.js` — Express app and the `/api/data` endpoint
- `docs/sequence.wsd` — sequence diagram (WebSequenceDiagrams format)

## Run locally

```bash
npm install
npm start        # http://localhost:3000
```

With the iTunes feed:

```bash
DATA_SHAPE=itunes \
DATA_URL='http://ax.itunes.apple.com/WebObjects/MZStoreServices.woa/ws/RSS/topsongs/limit=10/json' \
npm start
```

Without `DATA_URL`, the server reads `site/data.json`.

## Run in Docker

```bash
docker build -t mysite .
docker run -d --name mysite -p 8080:3000 \
  -e DATA_SHAPE=itunes \
  -e DATA_URL='http://ax.itunes.apple.com/WebObjects/MZStoreServices.woa/ws/RSS/topsongs/limit=10/json' \
  mysite
```

Open <http://localhost:8080/gallery.html>.

## Endpoint

| Method | Path | Response |
|---|---|---|
| GET | `/api/data` | JSON array of rows (flat objects) |
| GET | `/api/data` (error) | `{ "error": "..." }` with status 500 |
