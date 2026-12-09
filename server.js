import express from 'express';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const dataUrl = process.env.DATA_URL || '';
const dataShape = process.env.DATA_SHAPE || '';

const providersFile = path.join(here, 'providers.json');
const reposFile = path.join(here, 'repos.json');
const dataFile = path.join(here, 'site', 'data.json');

const MAX_REPO_PROVIDERS = 50;
const SHAPES = new Set(['itunes', 'none', 'custom']);

const app = express();
app.use(express.json());
app.use(express.static(path.join(here, 'site')));

/* ---------- shaping ---------- */

/* Find the first array in a nested payload: { feed: { entry: [...] } }. */
function findArray(value, depth = 0) {
  if (Array.isArray(value)) return value;
  if (depth >= 4 || !value || typeof value !== 'object') return null;
  for (const child of Object.values(value)) {
    const found = findArray(child, depth + 1);
    if (found) return found;
  }
  return null;
}

/* Apple's entries -> flat rows the pages can render. */
function shapeItunes(entries) {
  return entries.map((entry) => ({
    track: entry['im:name']?.label ?? '',
    artist: entry['im:artist']?.label ?? '',
    album: entry['im:collection']?.['im:name']?.label ?? '',
    genre: entry.category?.attributes?.label ?? '',
    price: entry['im:price']?.label ?? '',
    released: entry['im:releaseDate']?.label?.slice(0, 10) ?? '',
    artwork: entry['im:image']?.at(-1)?.label ?? '',
    link: entry.link?.[0]?.attributes?.href ?? '',
  }));
}

/* Dotted path: "artist.name" -> row.artist.name */
function readPath(value, fieldPath) {
  return fieldPath.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), value);
}

/* Declarative mapping from a repository: { track: "title", artist: "artist.name" }
   A value can be a template: "https://audius.co{permalink}". */
function mapRow(row, map) {
  const out = {};
  for (const [field, fieldPath] of Object.entries(map)) {
    let value;
    if (fieldPath.includes('{')) {
      value = fieldPath.replace(/\{([^}]+)\}/g, (_, key) => String(readPath(row, key.trim()) ?? ''));
    } else {
      value = readPath(row, fieldPath);
    }
    if (value && typeof value === 'object') value = value.label ?? value.name ?? value.url ?? '';
    out[field] = value ?? '';
  }
  return out;
}

/* spec is a shape name or a provider ({ shape, map }). */
function shape(payload, spec) {
  const name = typeof spec === 'string' ? spec : spec?.shape;
  const map = spec && typeof spec === 'object' ? spec.map : null;
  const rows = Array.isArray(payload) ? payload : (findArray(payload) ?? []);

  if (map && typeof map === 'object') return rows.map((row) => mapRow(row, map));
  if (name === 'itunes') return shapeItunes(rows);
  return payload;
}

/* ---------- storage ---------- */

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  return writeFile(file, JSON.stringify(value, null, 2) + '\n');
}

const readProviders = () => readJson(providersFile, []);
const writeProviders = (list) => writeJson(providersFile, list);
const readRepos = () => readJson(reposFile, []);
const writeRepos = (list) => writeJson(reposFile, list);

/* Keep the server from fetching its own machine or the local network. */
function isAllowedUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i.test(url.hostname)) return false;
    if (/\.local$/i.test(url.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchJson(url, attempts = 2) {
  if (!isAllowedUrl(url)) throw new Error('URL must be a public http(s) address');

  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`upstream answered ${res.status}`);
      return await res.json();
    } catch (err) {
      lastError = err;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  throw lastError;
}

/* ---------- validation ---------- */

function validateProvider(input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const url = typeof input?.url === 'string' ? input.url.trim() : '';

  if (!name || name.length > 60) return { error: 'Name is required (max 60 characters).' };
  if (!isAllowedUrl(url)) return { error: 'URL must be a public http(s) address.' };

  const shapeName = SHAPES.has(input?.shape) ? input.shape : 'none';
  let map;

  if (shapeName === 'custom') {
    const entries = Object.entries(input?.map ?? {});
    if (entries.length === 0) return { error: 'Custom shape requires a map.' };

    map = {};
    for (const [field, fieldPath] of entries) {
      if (typeof fieldPath !== 'string' || !fieldPath.trim()) {
        return { error: `Invalid map path for "${field}".` };
      }
      map[field] = fieldPath.trim();
    }
  }

  return { provider: { name, url, shape: shapeName, ...(map ? { map } : {}) } };
}

/* Validate every provider in a repository manifest. */
function repoProviders(manifest, repoId) {
  const entries = Array.isArray(manifest) ? manifest : manifest?.providers;
  if (!Array.isArray(entries)) throw new Error('Repository must contain a "providers" array.');
  if (entries.length > MAX_REPO_PROVIDERS) {
    throw new Error(`Repository has more than ${MAX_REPO_PROVIDERS} providers.`);
  }

  return entries.map((entry) => {
    const { provider, error } = validateProvider(entry ?? {});
    if (error) throw new Error(`${entry?.name ?? 'provider'}: ${error}`);
    return { id: crypto.randomUUID(), ...provider, repo: repoId };
  });
}

/* ---------- data loading ---------- */

async function dataFor(providerId) {
  if (providerId) {
    const provider = (await readProviders()).find((p) => p.id === providerId);
    if (!provider) throw Object.assign(new Error('Provider not found'), { status: 404 });
    return shape(await fetchJson(provider.url), provider);
  }
  if (dataUrl) return shape(await fetchJson(dataUrl), dataShape);
  return shape(JSON.parse(await readFile(dataFile, 'utf8')), dataShape);
}

/* ---------- providers ---------- */

app.get('/api/providers', async (req, res) => {
  res.json(await readProviders());
});

app.post('/api/providers', async (req, res) => {
  const { provider, error } = validateProvider(req.body ?? {});
  if (error) return res.status(400).json({ error });

  const list = await readProviders();
  if (list.some((p) => p.url === provider.url)) {
    return res.status(409).json({ error: 'That URL is already a provider.' });
  }

  const created = { id: crypto.randomUUID(), ...provider };
  list.push(created);
  await writeProviders(list);
  res.status(201).json(created);
});

app.delete('/api/providers/:id', async (req, res) => {
  const list = await readProviders();
  const next = list.filter((p) => p.id !== req.params.id);
  if (next.length === list.length) return res.status(404).json({ error: 'Provider not found.' });
  await writeProviders(next);
  res.status(204).end();
});

/* ---------- repositories ---------- */

app.get('/api/repos', async (req, res) => {
  const [repos, providers] = await Promise.all([readRepos(), readProviders()]);
  res.json(
    repos.map((repo) => ({
      ...repo,
      providerCount: providers.filter((p) => p.repo === repo.id).length,
    }))
  );
});

app.post('/api/repos', async (req, res) => {
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!isAllowedUrl(url)) {
    return res.status(400).json({ error: 'Repository URL must be a public http(s) address.' });
  }

  const repos = await readRepos();
  if (repos.some((r) => r.url === url)) {
    return res.status(409).json({ error: 'That repository is already added.' });
  }

  try {
    const manifest = await fetchJson(url);
    const repo = {
      id: crypto.randomUUID(),
      name: typeof manifest?.name === 'string' && manifest.name.trim()
        ? manifest.name.trim().slice(0, 60)
        : new URL(url).hostname,
      url,
    };

    const imported = repoProviders(manifest, repo.id);
    const providers = await readProviders();
    const added = imported.filter((p) => !providers.some((existing) => existing.url === p.url));

    await writeProviders([...providers, ...added]);
    await writeRepos([...repos, repo]);

    res.status(201).json({ ...repo, providerCount: added.length, skipped: imported.length - added.length });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/repos/:id/refresh', async (req, res) => {
  const repos = await readRepos();
  const repo = repos.find((r) => r.id === req.params.id);
  if (!repo) return res.status(404).json({ error: 'Repository not found.' });

  try {
    const manifest = await fetchJson(repo.url);
    const imported = repoProviders(manifest, repo.id);
    const providers = await readProviders();
    const others = providers.filter((p) => p.repo !== repo.id);
    const added = imported.filter((p) => !others.some((existing) => existing.url === p.url));

    const name = typeof manifest?.name === 'string' && manifest.name.trim()
      ? manifest.name.trim().slice(0, 60)
      : repo.name;

    await writeProviders([...others, ...added]);
    await writeRepos(repos.map((r) => (r.id === repo.id ? { ...r, name } : r)));

    res.json({ ...repo, name, providerCount: added.length, skipped: imported.length - added.length });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/repos/:id', async (req, res) => {
  const repos = await readRepos();
  if (!repos.some((r) => r.id === req.params.id)) {
    return res.status(404).json({ error: 'Repository not found.' });
  }

  const providers = await readProviders();
  await writeProviders(providers.filter((p) => p.repo !== req.params.id));
  await writeRepos(repos.filter((r) => r.id !== req.params.id));

  res.status(204).end();
});

/* ---------- music ---------- */

app.get('/api/music', async (req, res) => {
  const list = await readProviders();

  const results = await Promise.allSettled(
    list.map(async (provider) => {
      const shaped = shape(await fetchJson(provider.url), provider);
      const rows = Array.isArray(shaped) ? shaped : (findArray(shaped) ?? []);
      return rows.map((row, index) => ({
        ...(row && typeof row === 'object' ? row : { value: row }),
        provider: provider.id,
        providerName: provider.name,
        rank: index + 1,
      }));
    })
  );

  const items = [];
  const errors = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      items.push(...result.value);
    } else {
      errors.push({ provider: list[index].name, error: result.reason.message });
    }
  });

  res.json({
    items,
    providers: list.map((p) => ({ id: p.id, name: p.name, shape: p.shape })),
    errors,
  });
});

app.get('/api/data', async (req, res) => {
  try {
    res.json(await dataFor(req.query.provider));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.listen(port, () => {
  console.log(`http://localhost:${port}  (gallery: /gallery.html, providers: /providers.html)`);
});
