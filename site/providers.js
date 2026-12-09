const listElement = document.getElementById('list');
const form = document.getElementById('form');
const status = document.getElementById('status');

const repoList = document.getElementById('repo-list');
const repoForm = document.getElementById('repo-form');
const repoStatus = document.getElementById('repo-status');

function setStatus(text, kind = '') {
  status.textContent = text;
  status.classList.toggle('ok', kind === 'ok');
  status.classList.toggle('bad', kind === 'bad');
}

function setRepoStatus(text, kind = '') {
  repoStatus.textContent = text;
  repoStatus.classList.toggle('ok', kind === 'ok');
  repoStatus.classList.toggle('bad', kind === 'bad');
}

function plural(count) {
  return `${count} provider${count === 1 ? '' : 's'}`;
}

/* ---------- providers ---------- */

function providerRow(provider) {
  const row = document.createElement('li');
  row.className = 'provider';

  const meta = document.createElement('div');
  meta.className = 'meta';

  const name = document.createElement('h3');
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

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'danger';
  remove.textContent = 'Remove';
  remove.dataset.provider = provider.id;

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
  } else {
    for (const provider of providers) listElement.append(providerRow(provider));
  }

  setStatus(plural(providers.length));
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
  const button = event.target.closest('button[data-provider]');
  if (!button) return;

  setStatus('Removing…');
  try {
    const res = await fetch(`/api/providers/${encodeURIComponent(button.dataset.provider)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || `server answered ${res.status}`);
    }
    await loadProviders();
    setStatus('Provider removed.', 'ok');
  } catch (err) {
    setStatus(err.message, 'bad');
  }
});

/* ---------- repositories ---------- */

function repoRow(repo) {
  const row = document.createElement('li');
  row.className = 'provider';

  const meta = document.createElement('div');
  meta.className = 'meta';

  const name = document.createElement('h3');
  name.textContent = repo.name;

  const url = document.createElement('p');
  url.className = 'url';
  url.textContent = repo.url;
  url.title = repo.url;

  meta.append(name, url);

  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = plural(repo.providerCount || 0);

  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.textContent = 'Refresh';
  refresh.dataset.refresh = repo.id;

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'danger';
  remove.textContent = 'Remove';
  remove.dataset.repo = repo.id;

  row.append(meta, badge, refresh, remove);
  return row;
}

async function loadRepos() {
  const res = await fetch('/api/repos');
  if (!res.ok) throw new Error(`server answered ${res.status}`);
  const repos = await res.json();

  repoList.replaceChildren();
  if (repos.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'provider';
    empty.textContent = 'No repositories yet — paste one below.';
    repoList.append(empty);
  } else {
    for (const repo of repos) repoList.append(repoRow(repo));
  }

  setRepoStatus(`${repos.length} repositor${repos.length === 1 ? 'y' : 'ies'}`);
}

repoForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const data = new FormData(repoForm);
  const url = String(data.get('url') || '').trim();

  setRepoStatus('Importing…');
  try {
    const res = await fetch('/api/repos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || `server answered ${res.status}`);

    repoForm.reset();

    await Promise.all([loadRepos(), loadProviders()]);
    setRepoStatus(`Imported “${payload.name}” — ${plural(payload.providerCount)}`, 'ok');
  } catch (err) {
    setRepoStatus(err.message, 'bad');
  }
});

repoList.addEventListener('click', async (event) => {
  const refresh = event.target.closest('button[data-refresh]');
  const remove = event.target.closest('button[data-repo]');

  if (refresh) {
    setRepoStatus('Refreshing…');
    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(refresh.dataset.refresh)}/refresh`, { method: 'POST' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `server answered ${res.status}`);
      await Promise.all([loadRepos(), loadProviders()]);
      setRepoStatus(`Refreshed “${payload.name}” — ${plural(payload.providerCount)}`, 'ok');
    } catch (err) {
      setRepoStatus(err.message, 'bad');
    }
    return;
  }

  if (remove) {
    setRepoStatus('Removing…');
    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(remove.dataset.repo)}`, { method: 'DELETE' });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || `server answered ${res.status}`);
      }
      await Promise.all([loadRepos(), loadProviders()]);
      setRepoStatus('Repository removed.', 'ok');
    } catch (err) {
      setRepoStatus(err.message, 'bad');
    }
  }
});

loadProviders().catch((err) => setStatus(`Could not load providers: ${err.message}`, 'bad'));
loadRepos().catch((err) => setRepoStatus(`Could not load repositories: ${err.message}`, 'bad'));
