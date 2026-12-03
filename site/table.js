const table = document.getElementById('table');
const thead = table.querySelector('thead');
const tbody = table.querySelector('tbody');
const status = document.getElementById('status');
const reload = document.getElementById('reload');

function setStatus(text, isError = false) {
  status.textContent = text;
  status.classList.toggle('bad', isError);
}

/* Treat strings that point at an image file as pictures, not text. */
function isImageUrl(value) {
  return typeof value === 'string' && /^https?:\/\/.+\.png(\?.*)?$/i.test(value);
}

/* "im:contentType" -> "Content type" */
function label(key) {
  const bare = key.includes(':') ? key.split(':').pop() : key;
  const spaced = bare
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function formatCell(value) {
  if (value === null || value === undefined) return '';
  /* Apple-style feeds wrap values as { "label": "..." }. */
  if (typeof value === 'object' && typeof value.label === 'string') return value.label;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/* Walks nested objects to find the first array, e.g. { feed: { entry: [...] } }. */
function findArray(value, depth = 0) {
  if (Array.isArray(value)) return value;
  if (depth >= 4 || !value || typeof value !== 'object') return null;
  for (const child of Object.values(value)) {
    const found = findArray(child, depth + 1);
    if (found) return found;
  }
  return null;
}

/* Accepts [ ... ], { anything: [ ... ] } and nested variants. */
function toRows(data) {
  if (Array.isArray(data)) return data;
  const found = data && typeof data === 'object' ? findArray(data) : null;
  if (found) return found;
  throw new Error('expected an array of rows');
}

/* Union of keys, so a field missing from the first row still gets a column. */
function columnsOf(rows) {
  const keys = new Set();
  for (const row of rows) {
    if (row && typeof row === 'object' && !Array.isArray(row)) {
      for (const key of Object.keys(row)) keys.add(key);
    }
  }
  return [...keys];
}

function render(rows) {
  thead.replaceChildren();
  tbody.replaceChildren();

  if (rows.length === 0) {
    setStatus('The JSON file contains an empty array.');
    return;
  }

  const columns = columnsOf(rows);

  /* Array of plain values: no header, one cell per row. */
  if (columns.length === 0) {
    for (const value of rows) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.textContent = formatCell(value);
      tr.append(td);
      tbody.append(tr);
    }
    setStatus(`${rows.length} values`);
    return;
  }

  const headRow = document.createElement('tr');
  for (const key of columns) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label(key);
    headRow.append(th);
  }
  thead.append(headRow);

  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const key of columns) {
      const td = document.createElement('td');
      const value = row?.[key];
      if (isImageUrl(value)) {
        const img = document.createElement('img');
        img.className = 'thumb';
        img.src = value;
        img.alt = '';
        img.loading = 'lazy';
        td.append(img);
      } else {
        td.textContent = formatCell(value);
      }
      if (typeof value === 'number') td.classList.add('num');
      tr.append(td);
    }
    tbody.append(tr);
  }

  setStatus(`${rows.length} ${rows.length === 1 ? 'row' : 'rows'} · ${columns.length} columns`);
}

async function load() {
  setStatus('Loading…');
  try {
    const res = await fetch('/api/data');
    if (!res.ok) throw new Error(`server answered ${res.status}`);
    render(toRows(await res.json()));
  } catch (err) {
    setStatus(`Could not load data: ${err.message}`, true);
  }
}

reload.addEventListener('click', load);
load();
