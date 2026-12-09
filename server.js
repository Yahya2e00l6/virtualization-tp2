import express from 'express';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const providersFile = path.join(root, 'providers.json');
const reposFile = path.join(root, 'repos.json');
const dataFile = path.join(root, 'site', 'data.json');

const app = express();
app.use(express.json());
app.use(express.static(path.join(root, 'site')));

/* ---------- storage ---------- */

async function readJson(file, fallback = []) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  return writeFile(file, JSON.stringify(value, null, 2) + '\n');
}

const readProviders = () => readJson(providersFile);
const readRepos = () => readJson(reposFile);

/* ---------- shaping ---------- */

/* First array inside a nested object: { feed: { entry: [...] } }. */
function findArray(value, depth = 0) {
  if (Array.isArray(value)) return value;
  if (depth > 3 || !value || typeof value !== 'object') return null;
  for (const child of Object.values(value)) {
    const found = findArray(child, depth + 1);
    if (found) return found;
  }
  return null;
}

/* Apple's entries -> flat rows. */
function shapeItunes(rows) {
  return rows.map((e) => ({
    track: e['im:name']?.label ?? '',
    artist: e['im:artist']?.label ?? '',
    album: e['im:collection']?.['im:name']?.label ?? '',
    genre: e.category?.attributes?.label ?? '',
    price: e['im:price']?.label ?? '',
    released: e['im:releaseDate']?.label?.slice(0, 10) ?? '',
    artwork: e['im:image']?.at(-1)?.label ?? '',
    link: e.link?.[0]?.attributes?.href ?? '',
  }));
}

/* "artist.name" -> row.artist.name */
function readPath(value, dotted) {
  return dotted.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), value);
}

/* Repo map: { track: "title", link: "https://audius.co{permalink}" } */
function mapRow(row, map) {
  const out = {};
  for (const [field, dotted] of Object.entries(map)) {
    let value = dotted.includes('{')
      ? dotted.replace(/\{([^}]+)\}/g, (_, key) => String(readPath(row, key.trim()) ?? ''))
      : readPath(row, dotted);
    if (value && typeof value === 'object') value = value.label ?? value.name ?? value.url ?? '';
    out[field] = value ?? '';
  }
  return out;
}

/* Rows from an array, or from a nested payload. */
function rowsOf(payload) {
  return Array.isArray(payload) ? payload : (findArray(payload) ?? []);
}

/* The shape interface: every implementation provides validate() and parse().
   Implementations are chosen by name; providers only carry a string. */
const SHAPES = {
  itunes: {
    validate: () => null,
    parse: (payload) => shapeItunes(rowsOf(payload)),
  },

  custom: {
    validate: (provider) => {
      const entries = Object.entries(provider.map ?? {});
      if (entries.length === 0) return 'Custom shape requires a map.';
      for (const [field, dotted] of entries) {
        if (typeof dotted !== 'string' || !dotted.trim()) return `Invalid map path for "${field}".`;
      }
      return null;
    },
    parse: (payload, provider) => rowsOf(payload).map((row) => mapRow(row, provider.map)),
  },

  none: {
    validate: () => null,
    parse: (payload) => payload,
  },
};

function shape(payload, provider = {}) {
  const name = typeof provider === 'string' ? provider : provider.shape;
  const impl = SHAPES[name] ?? SHAPES.none;
  return impl.parse(payload, typeof provider === 'string' ? {} : provider);
}

/* ---------- network ---------- */

const fail = (status, message) => Object.assign(new Error(message), { status });

function publicUrl(value) {
  try {
    const url = new URL(value);
    const blocked = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i;
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    return !blocked.test(url.hostname) && !/\.local$/i.test(url.hostname);
  } catch {
    return false;
  }
}

async function fetchJson(url) {
  if (!publicUrl(url)) throw fail(400, 'URL must be a public http(s) address');

  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw fail(502, `upstream answered ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= 2 || err.status) throw err;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
}

async function loadProvider(provider) {
  return shape(await fetchJson(provider.url), provider);
}

/* ---------- validation ---------- */

function toProvider(input, repo) {
  const name = String(input?.name ?? '').trim();
  const url = String(input?.url ?? '').trim();

  if (!name || name.length > 60) throw fail(400, 'Name is required (max 60 characters).');
  if (!publicUrl(url)) throw fail(400, 'URL must be a public http(s) address.');

  const shapeName = Object.hasOwn(SHAPES, input?.shape) ? input.shape : 'none';
  const problem = SHAPES[shapeName].validate(input ?? {});
  if (problem) throw fail(400, problem);

  return {
    id: crypto.randomUUID(),
    name,
    url,
    shape: shapeName,
    ...(shapeName === 'custom' ? { map: input.map } : {}),
    ...(repo ? { repo } : {}),
  };
}

function importProviders(manifest, repoId) {
  const entries = Array.isArray(manifest) ? manifest : manifest?.providers;
  if (!Array.isArray(entries)) throw fail(400, 'Repository must contain a "providers" array.');
  if (entries.length > 50) throw fail(400, 'Repository has more than 50 providers.');
  return entries.map((entry) => toProvider(entry, repoId));
}

/* One try/catch for every route; JSON errors for the pages. */
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
};

/* ---------- providers ---------- */

app.get('/api/providers', handle(async (req, res) => {
  res.json(await readProviders());
}));

app.post('/api/providers', handle(async (req, res) => {
  const provider = toProvider(req.body);
  const providers = await readProviders();

  if (providers.some((p) => p.url === provider.url)) {
    throw fail(409, 'That URL is already a provider.');
  }

  await writeJson(providersFile, [...providers, provider]);
  res.status(201).json(provider);
}));

app.delete('/api/providers/:id', handle(async (req, res) => {
  const providers = await readProviders();
  const next = providers.filter((p) => p.id !== req.params.id);

  if (next.length === providers.length) throw fail(404, 'Provider not found.');
  await writeJson(providersFile, next);
  res.status(204).end();
}));

/* ---------- repositories ---------- */

app.get('/api/repos', handle(async (req, res) => {
  const [repos, providers] = await Promise.all([readRepos(), readProviders()]);
  res.json(repos.map((repo) => ({
    ...repo,
    providerCount: providers.filter((p) => p.repo === repo.id).length,
  })));
}));

app.post('/api/repos', handle(async (req, res) => {
  const url = String(req.body?.url ?? '').trim();
  const repos = await readRepos();

  if (!publicUrl(url)) throw fail(400, 'Repository URL must be a public http(s) address.');
  if (repos.some((r) => r.url === url)) throw fail(409, 'That repository is already added.');

  const manifest = await fetchJson(url);
  const repo = {
    id: crypto.randomUUID(),
    name: String(manifest?.name ?? '').trim().slice(0, 60) || new URL(url).hostname,
    url,
  };

  const imported = importProviders(manifest, repo.id);
  const providers = await readProviders();
  const added = imported.filter((p) => !providers.some((e) => e.url === p.url));

  await writeJson(providersFile, [...providers, ...added]);
  await writeJson(reposFile, [...repos, repo]);
  res.status(201).json({ ...repo, providerCount: added.length, skipped: imported.length - added.length });
}));

app.post('/api/repos/:id/refresh', handle(async (req, res) => {
  const repos = await readRepos();
  const repo = repos.find((r) => r.id === req.params.id);
  if (!repo) throw fail(404, 'Repository not found.');

  const manifest = await fetchJson(repo.url);
  const imported = importProviders(manifest, repo.id);

  const providers = await readProviders();
  const others = providers.filter((p) => p.repo !== repo.id);
  const added = imported.filter((p) => !others.some((e) => e.url === p.url));
  const name = String(manifest?.name ?? '').trim().slice(0, 60) || repo.name;

  await writeJson(providersFile, [...others, ...added]);
  await writeJson(reposFile, repos.map((r) => (r.id === repo.id ? { ...r, name } : r)));
  res.json({ ...repo, name, providerCount: added.length, skipped: imported.length - added.length });
}));

app.delete('/api/repos/:id', handle(async (req, res) => {
  const repos = await readRepos();
  if (!repos.some((r) => r.id === req.params.id)) throw fail(404, 'Repository not found.');

  const providers = await readProviders();
  await writeJson(providersFile, providers.filter((p) => p.repo !== req.params.id));
  await writeJson(reposFile, repos.filter((r) => r.id !== req.params.id));
  res.status(204).end();
}));

/* ---------- music ---------- */

app.get('/api/music', handle(async (req, res) => {
  const providers = await readProviders();

  const results = await Promise.allSettled(providers.map(async (provider) => {
    const data = await loadProvider(provider);
    const rows = Array.isArray(data) ? data : (findArray(data) ?? []);
    return rows.map((row, index) => ({
      ...(row && typeof row === 'object' ? row : { value: row }),
      provider: provider.id,
      providerName: provider.name,
      rank: index + 1,
    }));
  }));

  const items = [];
  const errors = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') items.push(...result.value);
    else errors.push({ provider: providers[index].name, error: result.reason.message });
  });

  res.json({
    items,
    providers: providers.map(({ id, name, shape: s }) => ({ id, name, shape: s })),
    errors,
  });
}));

app.get('/api/data', handle(async (req, res) => {
  const id = req.query.provider;

  if (id) {
    const provider = (await readProviders()).find((p) => p.id === id);
    if (!provider) throw fail(404, 'Provider not found.');
    return res.json(await loadProvider(provider));
  }

  return res.json(shape(JSON.parse(await readFile(dataFile, 'utf8'))));
}));

app.listen(port, () => {
  console.log(`http://localhost:${port}  (gallery: /gallery.html, providers: /providers.html)`);
});
