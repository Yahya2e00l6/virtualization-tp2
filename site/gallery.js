const grid = document.getElementById('grid');
const status = document.getElementById('status');
const reload = document.getElementById('reload');
const providerName = document.getElementById('provider-name');

/* Provider comes from ?provider=... or the last one chosen in this browser. */
const params = new URLSearchParams(location.search);
const providerId = params.get('provider') || localStorage.getItem('selectedProvider') || '';
if (params.get('provider')) localStorage.setItem('selectedProvider', params.get('provider'));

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

function toRows(data) {
  if (Array.isArray(data)) return data;
  const found = data && typeof data === 'object' ? findArray(data) : null;
  if (found) return found;
  throw new Error('expected an array of rows');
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

/* Apple's feed only offers 55/60/170px covers; the 170px one is the largest. */
function card(item, index) {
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
  rank.textContent = String(index + 1);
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

  body.append(track, artist);

  if (item.price || item.genre) {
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
    body.append(meta);
  }

  a.append(art, body);
  return a;
}

function render(rows) {
  grid.replaceChildren();

  if (rows.length === 0) {
    setStatus('The response contained an empty array.');
    return;
  }

  rows.forEach((row, index) => grid.append(card(pick(row), index)));
  setStatus(`${rows.length} items`);
}

async function load() {
  const query = providerId ? `?provider=${encodeURIComponent(providerId)}` : '';
  try {
    const res = await fetch('/api/data' + query);
    if (!res.ok) throw new Error(`server answered ${res.status}`);
    render(toRows(await res.json()));
  } catch (err) {
    grid.replaceChildren();
    setStatus(`Could not load data: ${err.message}`, true);
  }
}

async function showProviderName() {
  try {
    const res = await fetch('/api/providers');
    if (!res.ok) return;
    const providers = await res.json();
    const current = providerId ? providers.find((p) => p.id === providerId) : null;
    providerName.textContent = current ? `Source: ${current.name}` : 'Source: default feed';
  } catch {
    /* the label is cosmetic */
  }
}

reload.addEventListener('click', load);
showProviderName();
load();
