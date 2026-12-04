'use strict';

const CHANGELOG_URL = 'https://raw.githubusercontent.com/anthropics/claude-code/refs/heads/main/CHANGELOG.md';
const NPM_URL = 'https://registry.npmjs.org/@anthropic-ai/claude-code';

// Ordine e nomi delle categorie mostrate.
const TYPES = [
  { id: 'added',    label: 'Added' },
  { id: 'improved', label: 'Improved' },
  { id: 'changed',  label: 'Changed' },
  { id: 'fixed',    label: 'Fixed' },
  { id: 'removed',  label: 'Removed' },
  { id: 'other',    label: 'Other' },
];

// Prima parola della voce -> categoria.
const TYPE_BY_VERB = {
  added: 'added', add: 'added', introduced: 'added', new: 'added',
  fixed: 'fixed', fix: 'fixed', fixes: 'fixed',
  improved: 'improved', improve: 'improved', reduced: 'improved', faster: 'improved',
  optimized: 'improved', sped: 'improved', better: 'improved',
  changed: 'changed', updated: 'changed', renamed: 'changed', moved: 'changed',
  switched: 'changed', replaced: 'changed', reverted: 'changed', restored: 'changed',
  hardened: 'improved', enhanced: 'improved', support: 'added', introducing: 'added',
  removed: 'removed', deprecated: 'removed', dropped: 'removed',
};

// Nomi diversi per lo stesso componente nel changelog -> nome unico.
const AREA_ALIASES = {
  'VS Code': 'VSCode', 'VSCode Extension': 'VSCode',
  'Claude Code Web': 'Claude Code on the web',
  'Self-hosted runners': 'Self-hosted runner',
  'Vertex': 'Vertex AI', 'OTEL': 'OpenTelemetry', 'WSL2': 'WSL', 'Bash tool': 'Bash',
};
// Chiave e nome del gruppo per le voci senza componente.
const GENERAL = '';
const GENERAL_LABEL = 'General';
const areaKey = (e) => e.area ?? GENERAL;
const areaLabel = (key) => key || GENERAL_LABEL;
// Nelle statistiche per componente, un grafico solo per chi ha almeno tante voci.
const MIN_AREA_ENTRIES = 10;
const OTHER_AREAS_LABEL = 'Other components';

const state = {
  versions: [],          // [{ version, date, raw, entries: [{ text, type, area }] }]
  byVersion: new Map(),
  current: null,
  query: '',
  hiddenTypes: new Set(),
  hiddenAreas: new Set(),  // componenti nascosti (GENERAL = voci senza componente)
  promptId: PROMPTS[0].id,
  view: 'version',       // 'version' | 'stats'
  period: 'month',       // 'week' | 'month' | 'year'
  statsBy: 'type',       // 'type' | 'area'
};

const STATS_HASH = 'stats';
// Vecchio hash in italiano, ancora accettato per i link salvati.
const OLD_STATS_HASH = 'statistiche';

const $ = (id) => document.getElementById(id);
const els = {
  list: $('version-list'), railCount: $('rail-count'), main: $('main'),
  search: $('search'), refresh: $('refresh'),
  panel: $('prompt-panel'), tabs: $('prompt-tabs'), text: $('prompt-text'),
  copy: $('prompt-copy'), open: $('prompt-open'), hint: $('prompt-hint'),
  toast: $('toast'), statsLink: $('stats-link'), tip: $('chart-tip'),
};

// ---------- Parsing ----------

function classify(line) {
  let text = line;
  let area = null;

  // Prefisso di piattaforma/area: "[VSCode] ...", "Windows: ...", "Remote Control: ..."
  const bracket = text.match(/^\[([^\]]{1,40})\]\s*(.+)$/);
  const colon = text.match(/^([A-Z][\w .+/-]{1,24}):\s+(.+)$/);
  if (bracket) {
    [, area, text] = bracket;
  } else if (colon && !TYPE_BY_VERB[colon[1].split(' ')[0].toLowerCase()]) {
    [, area, text] = colon;
  }

  if (area) area = AREA_ALIASES[area] || area;
  const verb = text.match(/^[A-Za-z]+/)?.[0].toLowerCase();
  return { text: line, body: text, area, type: TYPE_BY_VERB[verb] || 'other' };
}

function parseChangelog(md, times) {
  return md.split(/^## /m).slice(1).map((block) => {
    const lines = block.split('\n');
    const version = lines[0].trim();
    const entries = [];
    for (const l of lines.slice(1)) {
      if (l.startsWith('- ')) entries.push(classify(l.slice(2).trim()));
      else if (/^\s+\S/.test(l) && entries.length) {
        // riga di continuazione di una voce
        const last = entries[entries.length - 1];
        Object.assign(last, classify(`${last.text} ${l.trim()}`));
      }
    }
    const iso = times?.[version];
    return {
      version,
      date: iso ? new Date(iso) : null,
      raw: `## ${block.trimEnd()}`,
      entries,
    };
  });
}

async function loadData() {
  const [cl, npm] = await Promise.allSettled([
    fetch(CHANGELOG_URL, { cache: 'no-cache' }).then(okText),
    fetch(NPM_URL).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))),
  ]);
  if (cl.status === 'rejected') throw cl.reason;
  const times = npm.status === 'fulfilled' ? npm.value.time : null;
  return { versions: parseChangelog(cl.value, times), datesOk: !!times };
}

function okText(r) {
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

// ---------- Formattazione ----------

// Lingua dell'interfaccia per date e mesi.
const LOCALE = 'en-US';
const dateFmt = new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' });
const dateLong = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const monthFmt = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' });

const isToday = (d) => d && d.toDateString() === new Date().toDateString();

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Markdown inline minimale: `code` e **grassetto**, più evidenziazione ricerca.
function inline(text, query = '') {
  const parts = text.split(/(`[^`]+`)/);
  const hl = query ? new RegExp(`(${escapeRegExp(escapeHtml(query))})`, 'gi') : null;
  return parts.map((p) => {
    const isCode = p.startsWith('`') && p.endsWith('`') && p.length > 1;
    let h = escapeHtml(isCode ? p.slice(1, -1) : p);
    if (!isCode) h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    if (hl) h = h.replace(hl, '<mark>$1</mark>');
    return isCode ? `<code>${h}</code>` : h;
  }).join('');
}

// `i` è la posizione nell'elenco: ritarda l'animazione di entrata (fino a 15 voci).
function entryHtml(e, query, i = 0) {
  const area = e.area ? `<span class="area">${escapeHtml(e.area)}</span>` : '';
  return `<li class="entry t-${e.type}" style="--i:${Math.min(i, 15)}">${area}${inline(e.body, query)}</li>`;
}

// Fa ripartire un'animazione CSS legata a una classe.
function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

// ---------- Render: elenco versioni ----------

function renderList() {
  const q = state.query.toLowerCase();
  const visible = q
    ? state.versions.filter((v) => v.entries.some((e) => e.text.toLowerCase().includes(q)))
    : state.versions;

  els.railCount.textContent = q
    ? `${visible.length} ${visible.length === 1 ? 'version' : 'versions'} with results`
    : `${state.versions.length} versions`;

  let html = '';
  let lastMonth = null;
  let n = 0;
  for (const v of visible) {
    const month = v.date ? monthFmt.format(v.date) : 'Unknown date';
    if (month !== lastMonth) {
      html += `<div class="month" style="--i:${n++}">${month}</div>`;
      lastMonth = month;
    }
    const meta = isToday(v.date)
      ? '<span class="v-new">today</span>'
      : v.date ? v.date.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit' }) : '';
    html += `<button class="v-item" type="button" data-v="${escapeHtml(v.version)}" style="--i:${n++}"
      aria-current="${state.view === 'version' && v === state.current}"><span class="v-num">${escapeHtml(v.version)}</span>
      <span class="v-meta">${meta}</span></button>`;
  }
  els.list.innerHTML = html || '<p class="status">No versions.</p>';

  // L'elenco entra animato solo quando cambia (caricamento o ricerca),
  // non a ogni selezione di versione.
  const key = `${q}|${visible.length}`;
  if (key !== lastListKey) {
    lastListKey = key;
    replay(els.list, 'enter');
  }
}
let lastListKey = null;

// ---------- Render: dettaglio versione ----------

function renderVersion(v) {
  const counts = Object.fromEntries(TYPES.map((t) => [t.id, 0]));
  const areaCounts = new Map();
  for (const e of v.entries) {
    counts[e.type]++;
    areaCounts.set(areaKey(e), (areaCounts.get(areaKey(e)) || 0) + 1);
  }
  // Una voce si vede se sono attivi sia la sua tipologia sia il suo componente.
  const visible = v.entries.filter((e) => !state.hiddenTypes.has(e.type) && !state.hiddenAreas.has(areaKey(e)));

  const kicker = [
    v.date ? `Released ${dateLong.format(v.date)}` : 'Release date not available',
    `${v.entries.length} ${v.entries.length === 1 ? 'entry' : 'entries'}`,
  ].map((s) => `<span>${s}</span>`).join('');

  const chips = TYPES.filter((t) => counts[t.id]).map((t, i) =>
    `<button class="chip t-${t.id}" type="button" data-type="${t.id}" style="--i:${i}"
      aria-pressed="${!state.hiddenTypes.has(t.id)}">${t.label} <b>${counts[t.id]}</b></button>`
  ).join('');

  // Componenti per numero di voci; "General" (senza componente) in fondo.
  // Mostrati solo se la versione ha almeno una voce con componente.
  const areas = [...areaCounts.keys()]
    .sort((a, b) => (a === GENERAL) - (b === GENERAL) || areaCounts.get(b) - areaCounts.get(a) || a.localeCompare(b));
  const areaChips = areas.length > 1 || !areaCounts.has(GENERAL)
    ? areas.map((a, i) =>
      `<button class="chip chip-area" type="button" data-area="${escapeHtml(a)}" style="--i:${chips.length ? i + TYPES.length : i}"
        aria-pressed="${!state.hiddenAreas.has(a)}">${escapeHtml(areaLabel(a))} <b>${areaCounts.get(a)}</b></button>`).join('')
    : '';

  const sections = TYPES
    .map((t) => ({ t, list: visible.filter((e) => e.type === t.id) }))
    .filter(({ list }) => list.length)
    .map(({ t, list }, i) => `
      <section class="section t-${t.id}" style="--d:${i * 60}ms">
        <h3>${t.label} <span>${list.length}</span></h3>
        <ul class="entries">${list.map((e, j) => entryHtml(e, '', j)).join('')}</ul>
      </section>`).join('');

  // L'intestazione si anima solo cambiando versione, non attivando i filtri.
  const enter = v !== lastHeadVersion ? ' enter' : '';
  lastHeadVersion = v;
  els.main.innerHTML = `
    <header class="release-head${enter}">
      <div class="release-kicker">
        ${isToday(v.date) ? '<span class="badge-today">Out today</span>' : ''}${kicker}
      </div>
      <h2 class="release-title">${escapeHtml(v.version)}${v === state.versions[0] ? '<small>latest</small>' : ''}</h2>
      <div class="filters">${chips}</div>
      ${areaChips ? `<div class="filters filters-area" aria-label="Components">${areaChips}</div>` : ''}
    </header>
    ${sections || '<p class="status">No entries match the active filters.</p>'}`;
}
let lastHeadVersion = null;

// ---------- Render: risultati di ricerca ----------

function renderSearch() {
  const q = state.query.toLowerCase();
  let total = 0;
  let shown = 0;
  const groups = state.versions.map((v) => {
    const hits = v.entries.filter((e) => e.text.toLowerCase().includes(q));
    total += hits.length;
    if (!hits.length) return '';
    const d = Math.min(shown++, 8) * 50;
    const date = v.date ? `<span class="v-meta">${dateFmt.format(v.date)}</span>` : '';
    return `<div class="result-group" style="--d:${d}ms">
      <button type="button" data-v="${escapeHtml(v.version)}">${escapeHtml(v.version)}</button>${date}
      <ul class="entries">${hits.map((e, j) => entryHtml(e, state.query, j)).join('')}</ul>
    </div>`;
  }).join('');

  els.main.innerHTML = `
    <h2 class="results-head">«${escapeHtml(state.query)}»</h2>
    <p class="results-sub">${total} ${total === 1 ? 'entry' : 'entries'} found</p>
    ${groups || '<p class="status">No results.</p>'}`;
}

// ---------- Render: statistiche ----------

const PERIODS = {
  // span: quanti periodi mostrare; compact: su schermi stretti, per barre leggibili
  week:  { label: 'Week',  current: 'this week',  span: 52, compact: 26, unit: 'weeks' },
  month: { label: 'Month', current: 'this month', span: 24, compact: 12, unit: 'months' },
  year:  { label: 'Year',  current: 'this year',  span: Infinity, compact: Infinity },
};

const pad2 = (n) => String(n).padStart(2, '0');

// Inizio del periodo che contiene la data (settimana da lunedì, ora locale).
function periodStart(d, period) {
  if (period === 'year') return new Date(d.getFullYear(), 0, 1);
  if (period === 'month') return new Date(d.getFullYear(), d.getMonth(), 1);
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return s;
}

function nextPeriod(d, period) {
  if (period === 'year') return new Date(d.getFullYear() + 1, 0, 1);
  if (period === 'month') return new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7);
}

const periodKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const shortMonth = new Intl.DateTimeFormat(LOCALE, { month: 'short' });
function periodLabel(d, period, long = false) {
  if (period === 'year') return String(d.getFullYear());
  if (period === 'month') {
    return long ? monthFmt.format(d) : `${shortMonth.format(d)} ${String(d.getFullYear()).slice(2)}`;
  }
  const label = d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
  return long ? `week of ${label}, ${d.getFullYear()}` : label;
}

// Gruppi dei grafici: le tipologie, oppure i componenti con abbastanza voci
// (per volume, "General" compreso), più uno per tutti gli altri componenti.
function statGroups(by, dated) {
  if (by === 'type') return TYPES.map((t) => ({ label: t.label, cls: `t-${t.id}`, unit: t.label.toLowerCase(), of: (e) => e.type === t.id }));
  const totals = new Map();
  for (const v of dated) for (const e of v.entries) totals.set(areaKey(e), (totals.get(areaKey(e)) || 0) + 1);
  const big = [...totals].filter(([, n]) => n >= MIN_AREA_ENTRIES).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const bigSet = new Set(big);
  const groups = big.map((k) => ({ label: areaLabel(k), unit: `${areaLabel(k)} entries`, cls: 'g-area', of: (e) => areaKey(e) === k }));
  if (totals.size > big.length) {
    groups.push({ label: OTHER_AREAS_LABEL, unit: 'entries in other components', cls: 'g-area', of: (e) => !bigSet.has(areaKey(e)) });
  }
  return groups;
}

// Conteggio voci per gruppo e per periodo, dalla prima uscita datata a oggi.
function computeStats(period, span, by) {
  const dated = state.versions.filter((v) => v.date);
  if (!dated.length) return null;

  const first = periodStart(new Date(Math.min(...dated.map((v) => v.date))), period);
  let starts = [];
  for (let d = first; d <= new Date(); d = nextPeriod(d, period)) starts.push(d);
  starts = starts.slice(-span);

  const index = new Map(starts.map((d, i) => [periodKey(d), i]));
  const groups = statGroups(by, dated);
  for (const g of groups) g.values = new Array(starts.length).fill(0);
  for (const v of dated) {
    const i = index.get(periodKey(periodStart(v.date, period)));
    if (i === undefined) continue;
    for (const e of v.entries) for (const g of groups) if (g.of(e)) g.values[i]++;
  }
  return { starts, groups, undated: state.versions.length - dated.length };
}

// Arrotonda il massimo dell'asse a un valore leggibile.
function niceMax(n) {
  if (n <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= n);
}

// `unit` è ciò che si conta, nel tooltip (es. "fixed", "VSCode entries").
function barChart(values, starts, period, typeLabel, unit, width) {
  const H = width < 400 ? 150 : 180, padL = 34, padB = 22, padT = 8;
  const plotW = Math.max(width - padL, 50), plotH = H - padB - padT;
  const max = niceMax(Math.max(...values));
  const step = plotW / values.length;
  const barW = Math.max(step - 2, 1);              // 2px di spazio tra le barre
  const y = (v) => padT + plotH - (v / max) * plotH;

  const grid = [0, max / 2, max].map((t) =>
    `<line x1="${padL}" x2="${width}" y1="${y(t)}" y2="${y(t)}"/>
     <text x="${padL - 6}" y="${y(t) + 3.5}" text-anchor="end">${t}</text>`).join('');

  const every = Math.ceil(values.length / Math.max(1, Math.floor(plotW / 58)));
  const xLabels = starts.map((d, i) => (i % every === 0
    ? `<text x="${padL + i * step + step / 2}" y="${H - 6}" text-anchor="middle">${escapeHtml(periodLabel(d, period))}</text>`
    : '')).join('');

  const bars = values.map((v, i) => {
    const x = padL + i * step + 1;
    const top = y(v), h = padT + plotH - top;
    const r = Math.min(4, barW / 2, h);
    const shape = v
      ? `<path style="--i:${i}" d="M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z"/>`
      : '';
    const tip = `${periodLabel(starts[i], period, true)}: <strong>${v}</strong> ${escapeHtml(unit)}`;
    return `<g class="bar" data-tip="${escapeHtml(tip)}">
      <rect x="${padL + i * step}" y="${padT}" width="${step}" height="${plotH}"/>${shape}</g>`;
  }).join('');

  return `<svg class="chart-svg" viewBox="0 0 ${width} ${H}" width="${width}" height="${H}" role="img"
    aria-label="${escapeHtml(`${typeLabel} by ${PERIODS[period].label.toLowerCase()}: ${values.join(', ')}`)}">
    <g class="grid">${grid}</g>${bars}${xLabels}</svg>`;
}

// `animate: false` ridisegna senza animazioni (es. al ridimensionamento della finestra).
function renderStats({ animate = true } = {}) {
  const period = state.period;
  const compact = els.main.clientWidth < 560;
  const span = PERIODS[period][compact ? 'compact' : 'span'];
  const stats = computeStats(period, span, state.statsBy);
  const toggle = Object.entries(PERIODS).map(([id, p]) =>
    `<button type="button" data-period="${id}" aria-pressed="${id === period}">${p.label}</button>`).join('');
  const byToggle = [['type', 'By type'], ['area', 'By component']].map(([id, label]) =>
    `<button type="button" data-stats-by="${id}" aria-pressed="${id === state.statsBy}">${label}</button>`).join('');

  let body;
  if (!stats) {
    body = '<p class="status">Release dates not available: charts cannot be built.</p>';
  } else {
    const n = stats.starts.length;
    body = `<div class="chart-grid${animate ? '' : ' still'}">${stats.groups.map((g, i) => {
      const values = g.values;
      const total = values.reduce((a, b) => a + b, 0);
      return `<section class="chart-card ${g.cls}" style="--d:${Math.min(i, 8) * 60}ms">
        <h3>${escapeHtml(g.label)}</h3>
        <p class="chart-kpi"><strong>${values[n - 1]}</strong> ${PERIODS[period].current}
          · ${values[n - 2] ?? 0} in the previous period · ${total} across the chart</p>
        <div class="chart-plot" data-chart="${i}"></div>
      </section>`;
    }).join('')}</div>
    <p class="stats-note">Entries are counted by the date each version was published on npm.
      ${stats.undated ? `${stats.undated} undated versions are not included.` : ''}
      ${span !== Infinity ? `Last ${span} ${PERIODS[period].unit}.` : ''}
      ${state.statsBy === 'area' ? `Components with fewer than ${MIN_AREA_ENTRIES} entries are grouped in ${OTHER_AREAS_LABEL}; ${GENERAL_LABEL} counts entries without a component.` : ''}</p>`;
  }

  els.main.innerHTML = `
    <header class="stats-head">
      <div><h2>Stats</h2><p>How many entries of each ${state.statsBy === 'area' ? 'component' : 'type'} ship over time.</p></div>
      <div class="stats-controls">
        <div class="segmented" role="group" aria-label="Chart by">${byToggle}</div>
        <div class="segmented" role="group" aria-label="Group by">${toggle}</div>
      </div>
    </header>${body}`;

  // Disegna ogni SVG alla larghezza reale della sua card, così il testo non si deforma.
  for (const plot of els.main.querySelectorAll('.chart-plot')) {
    const g = stats.groups[plot.dataset.chart];
    plot.innerHTML = barChart(g.values, stats.starts, period, g.label, g.unit, plot.clientWidth);
  }
}

function renderMain() {
  els.tip.hidden = true;
  els.statsLink.textContent = state.view === 'stats' ? 'Changelog' : 'Stats';
  if (state.query) {
    renderSearch();
    els.panel.hidden = true;
  } else if (state.view === 'stats') {
    renderStats();
    els.panel.hidden = true;
  } else if (state.current) {
    renderVersion(state.current);
    els.panel.hidden = false;
    renderPrompt();
  }
}

// ---------- Prompt ----------

function buildPrompt(def, v) {
  const values = {
    version: v.version,
    date: v.date ? dateFmt.format(v.date) : 'unknown date',
    count: String(v.entries.length),
    changelog: v.raw,
  };
  return def.template.replace(/\{\{(\w+)\}\}/g, (m, k) => values[k] ?? m);
}

function renderPrompt() {
  const def = PROMPTS.find((p) => p.id === state.promptId);
  els.tabs.innerHTML = PROMPTS.map((p) =>
    `<button type="button" role="tab" data-prompt="${p.id}" aria-selected="${p.id === def.id}">${p.name}</button>`
  ).join('');
  els.text.value = buildPrompt(def, state.current);
  replay(els.text, 'swap');
  els.open.textContent = `Copy and open ${def.name}`;
  els.hint.textContent = '';
  updateOpenLink();
}

// Il pulsante "Copia e apri" è un vero link: su mobile un tocco su un <a>
// apre l'app installata (universal/app link) in modo più affidabile di
// window.open, e non viene bloccato come popup.
function updateOpenLink() {
  const def = PROMPTS.find((p) => p.id === state.promptId);
  els.open.href = def.openUrl(els.text.value);
}

function copyPrompt() {
  return navigator.clipboard.writeText(els.text.value)
    .then(() => {
      toast('Prompt copied to clipboard');
      replay(els.copy, 'done');
      setTimeout(() => els.copy.classList.remove('done'), 900);
    });
}

let toastTimer;
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 1800);
}

// ---------- Navigazione ----------

function select(version, { push = true } = {}) {
  const v = state.byVersion.get(version) || state.versions[0];
  if (!v) return;
  state.current = v;
  state.view = 'version';
  state.query = '';
  els.search.value = '';
  if (push && location.hash.slice(1) !== v.version) history.pushState(null, '', `#${v.version}`);
  renderList();
  renderMain();
  els.main.scrollTop = 0;
  els.list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
}

function showStats({ push = true } = {}) {
  state.view = 'stats';
  state.query = '';
  els.search.value = '';
  if (push && location.hash.slice(1) !== STATS_HASH) history.pushState(null, '', `#${STATS_HASH}`);
  renderList();
  renderMain();
  els.main.scrollTop = 0;
}

// Mostra la vista indicata dall'hash dell'URL.
function route() {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash === STATS_HASH || hash === OLD_STATS_HASH) showStats({ push: false });
  else select(hash, { push: false });
}

// ---------- Eventi ----------

els.list.addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (b) select(b.dataset.v);
});

els.main.addEventListener('click', (e) => {
  // "Retry" dopo un errore di caricamento (niente onclick inline: nel build
  // offuscato init non è una funzione globale).
  if (e.target.closest('[data-retry]')) { init(); return; }
  const period = e.target.closest('[data-period]');
  if (period) {
    state.period = period.dataset.period;
    renderStats();
    return;
  }
  const by = e.target.closest('[data-stats-by]');
  if (by) {
    state.statsBy = by.dataset.statsBy;
    renderStats();
    return;
  }
  const areaChip = e.target.closest('[data-area]');
  if (areaChip) {
    const a = areaChip.dataset.area;
    state.hiddenAreas.has(a) ? state.hiddenAreas.delete(a) : state.hiddenAreas.add(a);
    renderVersion(state.current);
    return;
  }
  const chip = e.target.closest('[data-type]');
  if (chip) {
    const t = chip.dataset.type;
    state.hiddenTypes.has(t) ? state.hiddenTypes.delete(t) : state.hiddenTypes.add(t);
    renderVersion(state.current);
    return;
  }
  const v = e.target.closest('[data-v]');
  if (v) select(v.dataset.v);
});

let searchTimer;
els.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.query = els.search.value.trim();
    renderList();
    renderMain();
  }, 150);
});

els.tabs.addEventListener('click', (e) => {
  const b = e.target.closest('[data-prompt]');
  if (!b) return;
  state.promptId = b.dataset.prompt;
  renderPrompt();
});

els.copy.addEventListener('click', () => copyPrompt().catch(() => toast('Copy failed')));
els.text.addEventListener('input', updateOpenLink);
// La copia parte subito, nello stesso tocco; la navigazione del link procede da sola.
els.open.addEventListener('click', () => {
  const name = PROMPTS.find((p) => p.id === state.promptId).name;
  copyPrompt().catch(() => toast('Copy failed'));
  els.hint.textContent = els.open.href.includes('?q=')
    ? `Prompt sent to ${name}. If it doesn't show up, paste it.`
    : `Paste the prompt into ${name}.`;
});
els.refresh.addEventListener('click', init);

window.addEventListener('popstate', route);

// Il pulsante alterna statistiche e changelog.
els.statsLink.addEventListener('click', () => {
  if (state.view === 'stats') select(state.current?.version);
  else showStats();
});

// Tooltip dei grafici: una sola etichetta che segue il puntatore.
function showTip(e) {
  const bar = e.target.closest('.bar');
  if (!bar) { els.tip.hidden = true; return; }
  els.tip.innerHTML = bar.dataset.tip;
  els.tip.hidden = false;
  // Tieni l'etichetta dentro lo schermo (importante su mobile).
  const half = els.tip.offsetWidth / 2 + 8;
  els.tip.style.left = `${Math.min(Math.max(e.clientX, half), window.innerWidth - half)}px`;
  els.tip.style.top = `${Math.max(e.clientY, els.tip.offsetHeight + 18)}px`;
}
els.main.addEventListener('pointermove', showTip);
els.main.addEventListener('pointerdown', showTip);   // tocco su mobile
els.main.addEventListener('pointerleave', () => { els.tip.hidden = true; });

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state.view === 'stats' && !state.query) renderStats({ animate: false }); }, 150);
});

document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement !== els.search && document.activeElement !== els.text) {
    e.preventDefault();
    els.search.focus();
  } else if (e.key === 'Escape' && document.activeElement === els.search && els.search.value) {
    els.search.value = '';
    els.search.dispatchEvent(new Event('input'));
  }
});

// ---------- Avvio ----------

async function init() {
  els.main.innerHTML = '<div class="status loading">Loading changelogs</div>';
  els.panel.hidden = true;
  try {
    const { versions, datesOk } = await loadData();
    if (!versions.length) throw new Error('no versions found');
    state.versions = versions;
    state.byVersion = new Map(versions.map((v) => [v.version, v]));
    route();
    if (!datesOk) toast('Release dates not available (npm unreachable)');
  } catch (err) {
    els.main.innerHTML = `<div class="status error">Could not load the changelog: ${escapeHtml(err.message)}.
      <br><button class="btn" type="button" data-retry>Retry</button></div>`;
  }
}

init();
