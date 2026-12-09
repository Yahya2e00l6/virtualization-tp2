import express from 'express';
import type { Request, Response } from 'express';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* ================= contracts ================= */

interface Provider {
  id: string;
  name: string;
  url: string;
  shape: string;
  map?: Record<string, string>;
}

/* Every shape implements this interface. */
interface Shape {
  parse(payload: unknown, provider: Partial<Provider>): unknown;
}

type Row = Record<string, unknown>;
type Loose = Record<string, any>;

/* ================= config ================= */

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const providersFile = path.join(root, 'providers.json');
const dataFile = path.join(root, 'site', 'data.json');

const app = express();
app.use(express.json());
app.use(express.static(path.join(root, 'site')));

/* ================= storage ================= */

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

const readProviders = (): Promise<Provider[]> => readJson(providersFile, []);

/* ================= shaping ================= */

/* First array inside a nested object: { feed: { entry: [...] } }. */
function findArray(value: unknown, depth = 0): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (depth > 3 || !value || typeof value !== 'object') return null;
  for (const child of Object.values(value)) {
    const found = findArray(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function rowsOf(payload: unknown): unknown[] {
  return Array.isArray(payload) ? payload : (findArray(payload) ?? []);
}

/* Apple's entries -> flat rows. */
function shapeItunes(rows: unknown[]): Row[] {
  return rows.map((entry) => {
    const e = entry as Loose;
    return {
      track: e['im:name']?.label ?? '',
      artist: e['im:artist']?.label ?? '',
      album: e['im:collection']?.['im:name']?.label ?? '',
      genre: e.category?.attributes?.label ?? '',
      price: e['im:price']?.label ?? '',
      released: e['im:releaseDate']?.label?.slice(0, 10) ?? '',
      artwork: e['im:image']?.at(-1)?.label ?? '',
      link: e.link?.[0]?.attributes?.href ?? '',
    };
  });
}

/* "artist.name" -> row.artist.name */
function readPath(value: unknown, dotted: string): unknown {
  return dotted.split('.').reduce<unknown>((acc, key) => {
    if (acc == null || typeof acc !== 'object') return undefined;
    return (acc as Record<string, unknown>)[key];
  }, value);
}

/* Provider map: { track: "title", link: "https://audius.co{permalink}" } */
function mapRow(row: unknown, map: Record<string, string>): Row {
  const out: Row = {};
  for (const [field, dotted] of Object.entries(map)) {
    let value: unknown = dotted.includes('{')
      ? dotted.replace(/\{([^}]+)\}/g, (_, key: string) => String(readPath(row, key.trim()) ?? ''))
      : readPath(row, dotted);
    if (value && typeof value === 'object') {
      const wrapped = value as Loose;
      value = wrapped.label ?? wrapped.name ?? wrapped.url ?? '';
    }
    out[field] = value ?? '';
  }
  return out;
}

/* Every shape implements Shape; providers only carry the name. */
const SHAPES: Record<string, Shape> = {
  itunes: {
    parse: (payload) => shapeItunes(rowsOf(payload)),
  },

  custom: {
    parse: (payload, provider) =>
      rowsOf(payload).map((row) => mapRow(row, provider.map ?? {})),
  },

  none: {
    parse: (payload) => payload,
  },
};

function shape(payload: unknown, provider: Partial<Provider> = {}): unknown {
  const impl = SHAPES[provider.shape ?? 'none'] ?? SHAPES.none;
  return impl.parse(payload, provider);
}

/* ================= network ================= */

const fail = (status: number, message: string): Error & { status: number } =>
  Object.assign(new Error(message), { status });

function publicUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const blocked = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i;
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    return !blocked.test(url.hostname) && !/\.local$/i.test(url.hostname);
  } catch {
    return false;
  }
}

async function fetchJson(url: string): Promise<unknown> {
  if (!publicUrl(url)) throw fail(400, 'URL must be a public http(s) address');

  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw fail(502, `upstream answered ${res.status}`);
      return await res.json();
    } catch (err) {
      const retryable = !(err as { status?: number }).status && attempt < 2;
      if (!retryable) throw err;
      await new Promise<void>((resolve) => setTimeout(resolve, 300));
    }
  }
}

async function loadProvider(provider: Provider): Promise<unknown> {
  return shape(await fetchJson(provider.url), provider);
}

/* One try/catch for every route; JSON errors for the pages. */
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response): Promise<void> => {
    try {
      await fn(req, res);
    } catch (err) {
      const error = err as { status?: number; message: string };
      res.status(error.status ?? 500).json({ error: error.message });
    }
  };

/* ================= routes ================= */

app.get('/api/providers', handle(async (_req, res) => {
  res.json(await readProviders());
}));

app.get('/api/music', handle(async (_req, res) => {
  const providers = await readProviders();

  const results = await Promise.allSettled(providers.map(async (provider) => {
    const data = await loadProvider(provider);
    return rowsOf(data).map((row, index) => ({
      ...(row && typeof row === 'object' ? (row as Row) : { value: row }),
      provider: provider.id,
      providerName: provider.name,
      rank: index + 1,
    }));
  }));

  const items: Row[] = [];
  const errors: Array<{ provider: string; error: string }> = [];

  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      items.push(...result.value);
    } else {
      errors.push({ provider: providers[index].name, error: result.reason.message });
    }
  });

  res.json({
    items,
    providers: providers.map(({ id, name, shape: s }) => ({ id, name, shape: s })),
    errors,
  });
}));

app.get('/api/data', handle(async (req, res) => {
  const id = typeof req.query.provider === 'string' ? req.query.provider : '';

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
