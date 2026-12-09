const listElement = document.getElementById('list');
const status = document.getElementById('status');

function setStatus(text, isError = false) {
  status.textContent = text;
  status.classList.toggle('bad', isError);
}

function providerRow(provider) {
  const row = document.createElement('li');
  row.className = 'provider';

  const meta = document.createElement('div');
  meta.className = 'meta';

  const name = document.createElement('h2');
  name.textContent = provider.name;

  const url = document.createElement('p');
  url.className = 'url';
  url.textContent = provider.url;
  url.title = provider.url;

  meta.append(name, url);

  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = provider.shape === 'itunes'
    ? 'Apple RSS'
    : provider.shape === 'custom' ? 'Custom map' : 'Plain JSON';

  const listen = document.createElement('a');
  listen.className = 'button';
  listen.textContent = 'Listen';
  listen.href = `gallery.html?provider=${encodeURIComponent(provider.id)}`;

  row.append(meta, badge, listen);
  return row;
}

async function load() {
  const res = await fetch('/api/providers');
  if (!res.ok) throw new Error(`server answered ${res.status}`);

  const providers = await res.json();
  listElement.replaceChildren();

  if (providers.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'provider';
    empty.textContent = 'No providers configured.';
    listElement.append(empty);
  } else {
    for (const provider of providers) listElement.append(providerRow(provider));
  }

  setStatus(`${providers.length} provider${providers.length === 1 ? '' : 's'}`);
}

load().catch((err) => setStatus(`Could not load providers: ${err.message}`, true));
