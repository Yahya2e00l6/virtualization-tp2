const grid = document.getElementById('grid');
const status = document.getElementById('status');
const reload = document.getElementById('reload');
const filters = document.getElementById('filters');

let items = [];
let providers = [];
let errors = [];
let active = 'all';

function setStatus(text, isError = false) {
  status.textContent = text;
  status.classList.toggle('bad', isError);
}

function findArray(value, depth = 0) {
  if (Array.isArray(value)) return value;
  if (depth >= 4 || !value || typeof value !== 'object') return null;
  for (const child of Object.values(value)) {
    const found = findArray(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function toItems(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.items)) return data.items;
  throw new Error('expected a list of items');
}

/* Works with shaped rows (shape=itunes) and raw iTunes entries alike. */
function pick(row) {
  const images = row['im:image'];
  const link = row.link;
  return {
    track: row.track ?? row['im:name']?.label ?? '',
    artist: row.artist ?? row['im:artist']?.label ?? '',
    album: row.album ?? row['im:collection']?.['im:name']?.label ?? '',
    price: row.price ?? row['im:price']?.label ?? '',
    genre: row.genre ?? row.category?.attributes?.label ?? '',
    artwork: row.artwork ?? (Array.isArray(images) ? images.at(-1)?.label : '') ?? '',
    link: typeof link === 'string' ? link : (link?.[0]?.attributes?.href ?? ''),
  };
}

function card(item, index, row) {
  const a = document.createElement('a');
  a.className = 'card';
  a.href = item.link || '#';
  if (item.link) {
    a.target = '_blank';
    a.rel = 'noopener';
  }

  const art = document.createElement('div');
  art.className = 'art';
  if (item.artwork) {
    const img = document.createElement('img');
    img.src = item.artwork;
    img.alt = item.album || item.track || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
      img.remove();
      art.classList.add('missing');
      art.textContent = 'no image';
    });
    art.append(img);
  } else {
    art.classList.add('missing');
    art.textContent = 'no image';
  }

  const rank = document.createElement('span');
  rank.className = 'rank';
  rank.textContent = String(row?.rank ?? index + 1);
  art.append(rank);

  const body = document.createElement('div');
  body.className = 'body';

  const track = document.createElement('h2');
  track.className = 'track';
  track.textContent = item.track || 'Untitled';
  track.title = item.track || '';

  const artist = document.createElement('p');
  artist.className = 'artist';
  artist.textContent = item.artist || '—';

  const meta = document.createElement('p');
  meta.className = 'meta';

  if (item.price) {
    const price = document.createElement('span');
    price.className = 'price';
    price.textContent = item.price;
    meta.append(price);
  }
  if (item.genre) {
    const genre = document.createElement('span');
    genre.className = 'genre';
    genre.textContent = item.genre;
    meta.append(genre);
  }
  if (row?.providerName) {
    const chip = document.createElement('span');
    chip.className = 'provider-chip';
    chip.textContent = row.providerName;
    meta.append(chip);
  }

  body.append(track, artist, meta);
  a.append(art, body);
  return a;
}

function renderFilters() {
  filters.replaceChildren();

  const options = [
    { id: 'all', label: `All (${items.length})` },
    { id: 'top', label: 'Top 10' },
    ...providers.map((provider) => ({ id: provider.id, label: provider.name })),
  ];

  for (const option of options) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = option.id === active ? 'chip active' : 'chip';
    button.dataset.filter = option.id;
    button.textContent = option.label;
    filters.append(button);
  }
}

function visibleItems() {
  if (active === 'top') {
    return [...items]
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || String(a.providerName).localeCompare(String(b.providerName)))
      .slice(0, 10);
  }
  if (active === 'all') return items;
  return items.filter((item) => item.provider === active);
}

function apply() {
  grid.replaceChildren();

  if (items.length === 0) {
    setStatus('No music yet — add a provider first.');
    return;
  }

  const list = visibleItems();
  list.forEach((row, index) => grid.append(card(pick(row), index, row)));

  const failed = errors.length ? ` · failed: ${errors.map((e) => e.provider).join(', ')}` : '';
  setStatus(`${list.length} of ${items.length} items · ${providers.length} providers${failed}`);
}

async function load() {
  setStatus('Loading…');
  try {
    const res = await fetch('/api/music');                         // ask the server
    if (!res.ok) throw new Error(`server answered ${res.status}`); // check the status
    const data = await res.json();                                 // parse the body
    items = toItems(data);
    providers = data.providers ?? [];
    errors = data.errors ?? [];

    if (active !== 'all' && active !== 'top' && !providers.some((p) => p.id === active)) {
      active = 'all';
    }

    renderFilters();
    apply();
  } catch (err) {
    items = [];
    providers = [];
    errors = [];
    filters.replaceChildren();
    grid.replaceChildren();
    setStatus(`Could not load music: ${err.message}`, true);
  }
}

filters.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-filter]');
  if (!button) return;
  active = button.dataset.filter;
  for (const chip of filters.querySelectorAll('.chip')) {
    chip.classList.toggle('active', chip === button);
  }
  apply();
});

reload.addEventListener('click', load);
load();
