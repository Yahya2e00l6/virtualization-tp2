import express from 'express';
import type { Request, Response } from 'express';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* ================= contracts ================= */

interface Repository {
  id: string;
  name: string;
  url: string;
}

interface Provider {
  id: string;
  name: string;
  url: string;
  shape: string;
  map?: Record<string, string>;
  repo?: string;
}

/* What a form or a repository entry may contain (untrusted). */
interface ProviderInput {
  name?: unknown;
  url?: unknown;
  shape?: unknown;
  map?: unknown;
}

/* Every shape implements this interface. */
interface Shape {
  validate(provider: ProviderInput): string | null;
  parse(payload: unknown, provider: Partial<Provider>): unknown;
}

type Row = Record<string, unknown>;
type Loose = Record<string, any>;

/* ================= config ================= */

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const providersFile = path.join(root, 'providers.json');
const reposFile = path.join(root, 'repos.json');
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

function writeJson(file: string, value: unknown): Promise<void> {
  return writeFile(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

const readProviders = (): Promise<Provider[]> => readJson(providersFile, []);
const readRepos = (): Promise<Repository[]> => readJson(reposFile, []);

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

/* Repository map: { track: "title", link: "https://audius.co{permalink}" } */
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
    validate: () => null,
    parse: (payload) => shapeItunes(rowsOf(payload)),
  },

  custom: {
    validate: (provider) => {
      const map = provider.map;
      if (!map || typeof map !== 'object') return 'Custom shape requires a map.';

      const entries = Object.entries(map as Record<string, unknown>);
      if (entries.length === 0) return 'Custom shape requires a map.';

      for (const [field, dotted] of entries) {
        if (typeof dotted !== 'string' || !dotted.trim()) return `Invalid map path for "${field}".`;
      }
      return null;
    },
    parse: (payload, provider) =>
      rowsOf(payload).map((row) => mapRow(row, (provider.map ?? {}) as Record<string, string>)),
  },

  none: {
    validate: () => null,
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

/* ================= validation ================= */

function toProvider(input: ProviderInput, repo?: string): Provider {
  const name = String(input.name ?? '').trim();
  const url = String(input.url ?? '').trim();

  if (!name || name.length > 60) throw fail(400, 'Name is required (max 60 characters).');
  if (!publicUrl(url)) throw fail(400, 'URL must be a public http(s) address.');

  const shapeName = typeof input.shape === 'string' && Object.hasOwn(SHAPES, input.shape)
    ? input.shape
    : 'none';

  const problem = SHAPES[shapeName].validate(input);
  if (problem) throw fail(400, problem);

  const provider: Provider = { id: crypto.randomUUID(), name, url, shape: shapeName };
  if (shapeName === 'custom') provider.map = input.map as Record<string, string>;
  if (repo) provider.repo = repo;
  return provider;
}

function importProviders(manifest: unknown, repoId: string): Provider[] {
  const wrapped = manifest as { providers?: unknown } | null;
  const entries = Array.isArray(manifest) ? manifest : wrapped?.providers;

  if (!Array.isArray(entries)) throw fail(400, 'Repository must contain a "providers" array.');
  if (entries.length > 50) throw fail(400, 'Repository has more than 50 providers.');

  return entries.map((entry) => toProvider((entry ?? {}) as ProviderInput, repoId));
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

/* ================= providers ================= */

app.get('/api/providers', handle(async (_req, res) => {
  res.json(await readProviders());
}));

app.post('/api/providers', handle(async (req, res) => {
  const provider = toProvider(req.body as ProviderInput);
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

/* ================= repositories ================= */

app.get('/api/repos', handle(async (_req, res) => {
  const [repos, providers] = await Promise.all([readRepos(), readProviders()]);
  res.json(repos.map((repo) => ({
    ...repo,
    providerCount: providers.filter((p) => p.repo === repo.id).length,
  })));
}));

app.post('/api/repos', handle(async (req, res) => {
  const url = String((req.body as { url?: unknown })?.url ?? '').trim();
  const repos = await readRepos();

  if (!publicUrl(url)) throw fail(400, 'Repository URL must be a public http(s) address.');
  if (repos.some((r) => r.url === url)) throw fail(409, 'That repository is already added.');

  const manifest = await fetchJson(url);
  const manifestName = (manifest as { name?: unknown } | null)?.name;

  const repo: Repository = {
    id: crypto.randomUUID(),
    name: String(manifestName ?? '').trim().slice(0, 60) || new URL(url).hostname,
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

  const manifestName = (manifest as { name?: unknown } | null)?.name;
  const name = String(manifestName ?? '').trim().slice(0, 60) || repo.name;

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

/* ================= music ================= */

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
