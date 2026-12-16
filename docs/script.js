'use strict';

// internet_list.sh is the single source of truth (online_mode.sh reads the same URL).
const RAW_URL =
  'https://raw.githubusercontent.com/advantech-EdgeAI/MIC-AI-camera-driver/main/internet_list.sh';
const IS_LOCAL = ['localhost', '127.0.0.1', ''].includes(location.hostname);
// Local preview reads the working-tree copy first, so unpushed list changes show up.
const SOURCES = IS_LOCAL ? ['../internet_list.sh', RAW_URL] : [RAW_URL];

// Display names for vendor keys; unknown vendors fall back to the raw key.
const VENDOR_LABEL = {
  advantech: 'Advantech',
  basler: 'Basler',
  econ: 'e-con Systems',
  leopard: 'Leopard Imaging',
  maxim: 'Maxim',
  orbbec: 'Orbbec',
  otobrite: 'oToBrite',
  realsense: 'Intel RealSense',
  sensing: 'SENSING',
  stereolabs: 'Stereolabs',
};

const FILTERS = [
  { key: 'vendor', label: 'All vendors' },
  { key: 'platform', label: 'All platforms' },
  { key: 'board', label: 'All boards' },
  { key: 'jetpack', label: 'All JetPack' },
  { key: 'kernel', label: 'All kernels' },
];

const $ = (id) => document.getElementById(id);
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

let rows = [];
const state = { q: '', vendor: '', platform: '', board: '', jetpack: '', kernel: '', view: 'list', sort: '', dir: 'asc' };

// ---------- parsing ----------

function parseAssoc(text, name) {
  const block = text.match(new RegExp(`declare\\s+-gA\\s+${name}=\\(([\\s\\S]*?)\\n\\)`));
  const map = {};
  if (!block) return map;
  for (const m of block[1].matchAll(/^\s*\["([^"]+)"\]="([^"]*)"/gm)) map[m[1]] = m[2];
  return map;
}

function jetpackLabel(jp) {
  const m = jp.match(/^([a-z]+)([\d.]+)$/i);
  if (!m) return jp;
  return (m[1].toLowerCase() === 'jp' ? 'JP' : m[1].toUpperCase()) + ' ' + m[2];
}

function parseList(text) {
  const ghRelease = (text.match(/^GH_RELEASE="([^"]*)"/m) || [])[1] || '';
  const boardLabel = parseAssoc(text, 'BOARD_LABEL');
  const platformLabel = parseAssoc(text, 'PLATFORM_LABEL');
  const list = parseAssoc(text, 'INTERNET_LIST');

  return Object.entries(list).map(([key, val]) => {
    const [vendor, sensor, platform, board, jetpack] = key.split('/');
    const url = val.replace('${GH_RELEASE}', ghRelease);
    const realtime = /_rt$/i.test(sensor);
    return {
      key,
      url,
      file: decodeURIComponent(url.split('/').pop()),
      vendor,
      vendorLabel: VENDOR_LABEL[vendor] || vendor,
      camera: realtime ? sensor.replace(/_rt$/i, '') : sensor,
      sensor,
      kernel: realtime ? 'realtime' : 'standard',
      kernelLabel: realtime ? 'Realtime' : 'Standard',
      kernelRank: realtime ? '1' : '0',
      platform,
      platformLabel: platformLabel[platform] || platform,
      board,
      boardLabel: boardLabel[board] || board,
      jetpack,
      jetpackLabel: jetpackLabel(jetpack),
    };
  });
}

// ---------- filtering & sorting ----------

const labelOf = (r, key) => r[key + 'Label'] ?? r[key];

function filtered() {
  const terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    for (const { key } of FILTERS) if (state[key] && r[key] !== state[key]) return false;
    if (!terms.length) return true;
    const hay = [r.vendorLabel, r.camera, r.kernelLabel, r.platformLabel, r.boardLabel, r.jetpackLabel, r.file, r.key]
      .join(' ')
      .toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

function sortRows(list) {
  const order = state.sort ? [state.sort] : [];
  // default order: each camera's standard kernel before its realtime variant
  order.push('vendor', 'camera', 'kernelRank', 'platform', 'board', 'jetpack');
  const sign = state.dir === 'desc' ? -1 : 1;
  return [...list].sort((a, b) => {
    for (const [i, k] of order.entries()) {
      const c = collator.compare(labelOf(a, k), labelOf(b, k));
      if (c) return i === 0 && state.sort ? c * sign : c;
    }
    return 0;
  });
}

// ---------- rendering ----------

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fillFilters() {
  for (const { key, label } of FILTERS) {
    const sel = $('f-' + key);
    const opts = new Map();
    rows.forEach((r) => opts.set(r[key], labelOf(r, key)));
    const sorted = [...opts].sort((a, b) => collator.compare(a[1], b[1]));
    sel.innerHTML =
      `<option value="">${esc(label)}</option>` +
      sorted.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  }
}

function renderList(list) {
  $('list-body').innerHTML = sortRows(list)
    .map(
      (r) => `<tr>
        <td data-label="Vendor" class="nowrap">${esc(r.vendorLabel)}</td>
        <td data-label="Camera">${esc(r.camera)}</td>
        <td data-label="Kernel">${r.kernel === 'realtime' ? '<span class="badge rt">Realtime</span>' : 'Standard'}</td>
        <td data-label="Platform" class="nowrap">${esc(r.platformLabel)}</td>
        <td data-label="Board" class="nowrap">${esc(r.boardLabel)}</td>
        <td data-label="JetPack" class="nowrap">${esc(r.jetpackLabel)}</td>
        <td data-label="Package" class="file"><a href="${esc(r.url)}">${esc(r.file)}</a></td>
      </tr>`
    )
    .join('');

  document.querySelectorAll('#list-table th[data-sort]').forEach((th) => {
    th.classList.toggle('asc', th.dataset.sort === state.sort && state.dir === 'asc');
    th.classList.toggle('desc', th.dataset.sort === state.sort && state.dir === 'desc');
  });
}

function renderMatrix(list) {
  const table = $('matrix-table');
  if (!list.length) {
    table.innerHTML = '';
    return;
  }

  // columns: boards grouped by platform
  const platforms = new Map();
  list.forEach((r) => {
    if (!platforms.has(r.platform)) platforms.set(r.platform, { label: r.platformLabel, boards: new Map() });
    platforms.get(r.platform).boards.set(r.board, r.boardLabel);
  });
  const cols = [];
  const platformList = [...platforms].sort((a, b) => collator.compare(a[1].label, b[1].label));
  platformList.forEach(([p, info]) => {
    [...info.boards].sort((a, b) => collator.compare(a[1], b[1])).forEach(([b, label]) => cols.push({ p, b, label }));
  });

  // rows: one per camera variant (vendor/sensor)
  const camRows = new Map();
  sortRows(list).forEach((r) => {
    const id = r.vendor + '/' + r.sensor;
    if (!camRows.has(id)) camRows.set(id, { r, cells: new Map() });
    const cellKey = r.platform + '/' + r.board;
    const cell = camRows.get(id).cells.get(cellKey) || [];
    cell.push(r);
    camRows.get(id).cells.set(cellKey, cell);
  });

  let html = '<thead><tr><th class="row-head" rowspan="2">Camera</th>';
  html += platformList.map(([, info]) => `<th colspan="${info.boards.size}">${esc(info.label)}</th>`).join('');
  html += '</tr><tr>' + cols.map((c) => `<th>${esc(c.label)}</th>`).join('') + '</tr></thead><tbody>';

  let lastVendor = null;
  for (const { r, cells } of camRows.values()) {
    const sep = lastVendor !== null && r.vendor !== lastVendor ? ' class="vendor-sep"' : '';
    lastVendor = r.vendor;
    const rt = r.kernel === 'realtime' ? ' <span class="badge rt">RT</span>' : '';
    html += `<tr${sep}><th class="row-head">${esc(r.vendorLabel)} · ${esc(r.camera)}${rt}</th>`;
    html += cols
      .map((c) => {
        const hits = cells.get(c.p + '/' + c.b);
        if (!hits) return '<td class="empty">–</td>';
        hits.sort((a, b) => collator.compare(a.jetpack, b.jetpack));
        return (
          '<td>' +
          hits
            .map((h) => `<a class="badge" href="${esc(h.url)}" title="${esc(h.file)}">${esc(h.jetpackLabel)}</a>`)
            .join(' ') +
          '</td>'
        );
      })
      .join('');
    html += '</tr>';
  }
  table.innerHTML = html + '</tbody>';
}

function render() {
  const list = filtered();
  $('count').textContent = `${list.length} of ${rows.length} driver packages`;

  for (const { key } of FILTERS) {
    const sel = $('f-' + key);
    sel.value = state[key];
    sel.classList.toggle('active', !!state[key]);
  }
  $('search').value = state.q;
  document.querySelectorAll('.view-switch button').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));

  $('list-view').hidden = state.view !== 'list';
  $('matrix-view').hidden = state.view !== 'matrix';
  $('status').hidden = list.length > 0;
  if (!list.length) $('status').textContent = 'No driver matches these filters.';

  if (state.view === 'list') renderList(list);
  else renderMatrix(list);
  writeUrl();
}

// ---------- URL state (shareable filtered links) ----------

function readUrl() {
  const p = new URLSearchParams(location.search);
  for (const k of Object.keys(state)) if (p.has(k)) state[k] = p.get(k);
  if (!['list', 'matrix'].includes(state.view)) state.view = 'list';
  if (!['asc', 'desc'].includes(state.dir)) state.dir = 'asc';
}

function writeUrl() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(state)) {
    if (!v || (k === 'view' && v === 'list') || (k === 'dir' && (v === 'asc' || !state.sort))) continue;
    p.set(k, v);
  }
  const qs = p.toString();
  history.replaceState(null, '', qs ? '?' + qs : location.pathname);
}

// ---------- theme ----------

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('theme-toggle').textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
}

function initTheme() {
  const saved = localStorage.getItem('theme');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));
  $('theme-toggle').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', next);
    applyTheme(next);
  });
}

// ---------- boot ----------

async function load() {
  for (const src of SOURCES) {
    try {
      const res = await fetch(src, { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      const parsed = parseList(await res.text());
      if (parsed.length) return parsed;
    } catch (err) {
      console.warn('Could not load', src, err);
    }
  }
  throw new Error('no source');
}

function bindEvents() {
  let timer;
  $('search').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = e.target.value.trim();
      render();
    }, 120);
  });
  for (const { key } of FILTERS) {
    $('f-' + key).addEventListener('change', (e) => {
      state[key] = e.target.value;
      render();
    });
  }
  $('reset').addEventListener('click', () => {
    Object.assign(state, { q: '', vendor: '', platform: '', board: '', jetpack: '', kernel: '', sort: '', dir: 'asc' });
    render();
  });
  document.querySelectorAll('.view-switch button').forEach((b) =>
    b.addEventListener('click', () => {
      state.view = b.dataset.view;
      render();
    })
  );
  document.querySelectorAll('#list-table th[data-sort]').forEach((th) =>
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.sort === key) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
      else Object.assign(state, { sort: key, dir: 'asc' });
      render();
    })
  );
}

async function init() {
  initTheme();
  readUrl();
  bindEvents();
  try {
    rows = await load();
  } catch {
    $('status').classList.add('error');
    $('status').innerHTML =
      'Could not load the driver list. See <a href="https://github.com/advantech-EdgeAI/MIC-AI-camera-driver/releases">Releases</a> instead.';
    return;
  }
  fillFilters();
  render();
}

init();
