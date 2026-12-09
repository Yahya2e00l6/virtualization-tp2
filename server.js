import express from 'express';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const dataUrl = process.env.DATA_URL || '';
const dataShape = process.env.DATA_SHAPE || '';

const providersFile = path.join(here, 'providers.json');
const dataFile = path.join(here, 'site', 'data.json');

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

function shape(payload, name = dataShape) {
  if (!name) return payload;
  const rows = Array.isArray(payload) ? payload : (findArray(payload) ?? []);
  return name === 'itunes' ? shapeItunes(rows) : rows;
}

/* ---------- providers storage ---------- */

async function readProviders() {
  try {
    return JSON.parse(await readFile(providersFile, 'utf8'));
  } catch {
    return [];
  }
}

function writeProviders(list) {
  return writeFile(providersFile, JSON.stringify(list, null, 2) + '\n');
}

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

/* ---------- data loading ---------- */

async function fetchJson(url) {
  if (!isAllowedUrl(url)) throw new Error('URL must be a public http(s) address');
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`upstream answered ${res.status}`);
  return res.json();
}

async function dataFor(providerId) {
  if (providerId) {
    const provider = (await readProviders()).find((p) => p.id === providerId);
    if (!provider) throw Object.assign(new Error('Provider not found'), { status: 404 });
    return shape(await fetchJson(provider.url), provider.shape);
  }
  if (dataUrl) return shape(await fetchJson(dataUrl));
  return shape(JSON.parse(await readFile(dataFile, 'utf8')));
}

/* ---------- routes ---------- */

app.get('/api/providers', async (req, res) => {
  res.json(await readProviders());
});

app.post('/api/providers', async (req, res) => {
  const { name, url, shape: form } = req.body ?? {};
  const providerName = typeof name === 'string' ? name.trim() : '';
  const providerUrl = typeof url === 'string' ? url.trim() : '';

  if (!providerName || providerName.length > 60) {
    return res.status(400).json({ error: 'Name is required (max 60 characters).' });
  }
  if (!isAllowedUrl(providerUrl)) {
    return res.status(400).json({ error: 'URL must be a public http(s) address.' });
  }

  const list = await readProviders();
  if (list.some((p) => p.url === providerUrl)) {
    return res.status(409).json({ error: 'That URL is already a provider.' });
  }

  const provider = {
    id: crypto.randomUUID(),
    name: providerName,
    url: providerUrl,
    shape: form === 'itunes' ? 'itunes' : 'none',
  };

  list.push(provider);
  await writeProviders(list);
  res.status(201).json(provider);
});

app.delete('/api/providers/:id', async (req, res) => {
  const list = await readProviders();
  const next = list.filter((p) => p.id !== req.params.id);
  if (next.length === list.length) {
    return res.status(404).json({ error: 'Provider not found.' });
  }
  await writeProviders(next);
  res.status(204).end();
});

app.get('/api/music', async (req, res) => {
  const list = await readProviders();

  const results = await Promise.allSettled(
    list.map(async (provider) => {
      const shaped = shape(await fetchJson(provider.url), provider.shape);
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
  console.log(`http://localhost:${port}  (table: /table.html, gallery: /gallery.html, providers: /providers.html)`);
});
