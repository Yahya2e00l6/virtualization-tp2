const listElement = document.getElementById('list');
const form = document.getElementById('form');
const status = document.getElementById('status');

function setStatus(text, kind = '') {
  status.textContent = text;
  status.classList.toggle('ok', kind === 'ok');
  status.classList.toggle('bad', kind === 'bad');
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
  badge.textContent = provider.shape === 'itunes' ? 'Apple RSS' : 'Plain JSON';

  const listen = document.createElement('a');
  listen.className = 'button';
  listen.textContent = 'Listen';
  listen.href = `gallery.html?provider=${encodeURIComponent(provider.id)}`;

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'danger';
  remove.textContent = 'Remove';
  remove.dataset.id = provider.id;

  row.append(meta, badge, listen, remove);
  return row;
}

async function loadProviders() {
  const res = await fetch('/api/providers');
  if (!res.ok) throw new Error(`server answered ${res.status}`);
  const providers = await res.json();

  listElement.replaceChildren();
  if (providers.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'provider';
    empty.textContent = 'No providers yet — add one below.';
    listElement.append(empty);
    return;
  }

  for (const provider of providers) listElement.append(providerRow(provider));
  setStatus(`${providers.length} provider${providers.length === 1 ? '' : 's'}`);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const data = new FormData(form);
  const body = {
    name: String(data.get('name') || '').trim(),
    url: String(data.get('url') || '').trim(),
    shape: String(data.get('shape') || 'none'),
  };

  setStatus('Saving…');
  try {
    const res = await fetch('/api/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || `server answered ${res.status}`);

    form.reset();
    setStatus(`Added “${payload.name}”.`, 'ok');
    await loadProviders();
  } catch (err) {
    setStatus(err.message, 'bad');
  }
});

listElement.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-id]');
  if (!button) return;

  setStatus('Removing…');
  try {
    const res = await fetch(`/api/providers/${encodeURIComponent(button.dataset.id)}`, {
      method: 'DELETE',
    });
    if (!res.ok && res.status !== 204) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || `server answered ${res.status}`);
    }
    await loadProviders();
    setStatus('Provider removed.', 'ok');
  } catch (err) {
    setStatus(err.message, 'bad');
  }
});

loadProviders().catch((err) => setStatus(`Could not load providers: ${err.message}`, 'bad'));
