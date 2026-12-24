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

// L'ultimo assistente usato resta quello in evidenza anche alla visita successiva.
const ASSISTANT_KEY = 'changelogger.assistant';
function savedAssistant() {
  let id = null;
  try { id = localStorage.getItem(ASSISTANT_KEY); } catch { /* archivio non disponibile */ }
  return PROMPTS.some((p) => p.id === id) ? id : PROMPTS[0].id;
}
function setAssistant(id) {
  state.promptId = id;
  try { localStorage.setItem(ASSISTANT_KEY, id); } catch { /* archivio non disponibile */ }
}

const state = {
  versions: [],          // [{ version, date, raw, entries: [{ text, type, area }] }]
  byVersion: new Map(),
  selected: [],          // versioni aperte, nell'ordine del changelog (più di una = gruppo)
  current: null,         // ciò che si mostra: la versione aperta o il gruppo unito da mergeReleases
  picking: false,        // scelta di più versioni dall'elenco (pulsante "Group")
  query: '',
  hiddenTypes: new Set(),
  hiddenAreas: new Set(),  // componenti nascosti (GENERAL = voci senza componente)
  promptId: savedAssistant(),
  promptEdited: false,   // testo del prompt modificato a mano
  view: 'version',       // 'version' | 'stats'
  period: 'month',       // 'week' | 'month' | 'year'
  statsBy: 'type',       // 'type' | 'area'
};

const STATS_HASH = 'stats';
// Vecchio hash in italiano, ancora accettato per i link salvati.
const OLD_STATS_HASH = 'statistiche';

const $ = (id) => document.getElementById(id);
const els = {
  list: $('version-list'), rail: document.querySelector('.rail'), railCount: $('rail-count'), pick: $('pick'), main: $('main'),
  search: $('search'), refresh: $('refresh'),
  panel: $('prompt-panel'), tabs: $('prompt-tabs'), text: $('prompt-text'),
  copy: $('prompt-copy'), open: $('prompt-open'), hint: $('prompt-hint'),
  promptToggle: $('prompt-toggle'),
  sheetTitle: $('sheet-title'), sheetTotal: $('sheet-total'), sheetHandle: $('sheet-handle'), backdrop: $('sheet-backdrop'),
  dock: $('dock'), dockPresets: $('dock-presets'), dockRead: $('dock-read'), dockCopy: $('dock-copy'),
  dockStatus: $('dock-status'), dockPick: $('dock-pick'), dockTargets: $('dock-targets'),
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

// Unisce più versioni in un oggetto con la stessa forma di una versione, così
// dettaglio, filtri e prompt funzionano allo stesso modo. Ogni voce ricorda la sua versione.
function mergeReleases(releases) {
  const dates = releases.filter((v) => v.date).map((v) => v.date);
  return {
    releases,
    version: releases.map((v) => v.version).join(', '),
    date: dates.length ? new Date(Math.max(...dates)) : null,
    firstDate: dates.length ? new Date(Math.min(...dates)) : null,
    raw: releases.map((v) => v.raw).join('\n\n'),
    entries: releases.flatMap((v) => v.entries.map((e) => ({ ...e, version: v.version }))),
  };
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
  const area = (e.version ? `<span class="area area-version">${escapeHtml(e.version)}</span>` : '')
    + (e.area ? `<span class="area">${escapeHtml(e.area)}</span>` : '');
  return `<li class="entry t-${e.type}" style="--i:${Math.min(i, 15)}">${area}${inline(e.body, query)}</li>`;
}

// Fa ripartire un'animazione CSS legata a una classe.
function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

// ---------- Render: elenco versioni ----------

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const monthOf = (v) => (v.date ? monthFmt.format(v.date) : 'Unknown date');

// Versioni nell'elenco: tutte, o solo quelle con risultati durante una ricerca.
function listedVersions() {
  const q = state.query.toLowerCase();
  return q
    ? state.versions.filter((v) => v.entries.some((e) => e.text.toLowerCase().includes(q)))
    : state.versions;
}

function renderList() {
  const q = state.query.toLowerCase();
  const visible = listedVersions();
  const selected = new Set(state.selected);

  els.rail.classList.toggle('picking', state.picking);
  els.pick.textContent = state.picking ? 'Done' : 'Group';
  els.pick.setAttribute('aria-pressed', state.picking);
  els.sheetTitle.textContent = selected.size ? plural(selected.size, 'release', 'releases') : 'Pick releases';
  els.sheetTotal.textContent = plural(state.current?.entries.length ?? 0, 'entry', 'entries');
  els.railCount.textContent = state.picking ? `${selected.size} selected` : q
    ? `${visible.length} ${visible.length === 1 ? 'version' : 'versions'} with results`
    : `${state.versions.length} versions`;

  let html = '';
  let lastMonth = null;
  let n = 0;
  for (const v of visible) {
    const month = monthOf(v);
    if (month !== lastMonth) {
      // Durante la scelta il mese seleziona tutte le sue versioni. Senza date no:
      // "Unknown date" può contenere l'intero changelog.
      if (state.picking && v.date) {
        const all = visible.every((o) => monthOf(o) !== month || selected.has(o));
        html += `<button class="month" type="button" data-month="${month}" style="--i:${n++}"
          aria-pressed="${all}">${month}<span class="v-meta">${all ? 'Clear' : 'Select all'}</span></button>`;
      } else {
        html += `<div class="month" style="--i:${n++}">${month}</div>`;
      }
      lastMonth = month;
    }
    const meta = isToday(v.date)
      ? '<span class="v-new">today</span>'
      : v.date ? v.date.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit' }) : '';
    html += `<button class="v-item" type="button" data-v="${escapeHtml(v.version)}" style="--i:${n++}"
      ${state.picking ? 'aria-pressed' : 'aria-current'}="${state.view === 'version' && selected.has(v)}"><span class="v-num">${escapeHtml(v.version)}</span>
      <span class="v-count">${plural(v.entries.length, 'entry', 'entries')}</span>
      <span class="v-meta">${meta}</span></button>`;
  }
  els.list.innerHTML = html || '<p class="status">No versions.</p>';

  // L'elenco entra animato solo quando cambia (caricamento o ricerca),
  // non a ogni selezione di versione.
  // La classe va tolta: le righe ricostruite ripartirebbero da invisibili.
  const key = `${q}|${visible.length}`;
  if (key !== lastListKey) {
    lastListKey = key;
    replay(els.list, 'enter');
  } else {
    els.list.classList.remove('enter');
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
    v.date ? `Released ${v.releases ? dateFmt.formatRange(v.firstDate, v.date) : dateLong.format(v.date)}` : 'Release date not available',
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
  const enter = v !== lastHeadVersion && !state.picking ? ' enter' : '';
  lastHeadVersion = v;
  els.main.innerHTML = `
    <header class="release-head${enter}${v.releases ? ' release-group' : ''}">
      <div class="release-kicker">
        ${isToday(v.date) && !v.releases ? '<span class="badge-today">Out today</span>' : ''}${kicker}
      </div>
      ${v.releases
        ? `<h2 class="release-title">${v.releases.length} releases</h2><p class="release-versions">${escapeHtml(v.version)}</p>`
        : `<h2 class="release-title">${escapeHtml(v.version)}${v === state.versions[0] ? '<small>latest</small>' : ''}</h2>`}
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
  // Durante la scelta multipla il contenuto cambia a ogni tocco: niente entrate.
  els.main.classList.toggle('still', state.picking);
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
  } else if (state.picking) {
    els.main.innerHTML = '<p class="status">Pick one or more releases from the list.</p>';
    els.panel.hidden = true;
  }
  renderDock();
}

// ---------- Render: barra in basso (telefono) ----------

// Scelte rapide sulle versioni elencate. "Short ones" guarda solo le uscite recenti:
// in tutto il changelog le versioni corte sono centinaia.
const SHORT_ENTRIES = 3;
const SHORT_DAYS = 30;
const PRESETS = [
  { label: 'Last 3', pick: (list) => list.slice(0, 3) },
  { label: 'This week', pick: (list) => list.filter((v) => v.date && v.date >= periodStart(new Date(), 'week')) },
  { label: 'Last 10', pick: (list) => list.slice(0, 10) },
  { label: 'Short ones', pick: (list) => list.filter((v) => v.entries.length <= SHORT_ENTRIES
    && v.date && Date.now() - v.date < SHORT_DAYS * 864e5) },
];
const presetNames = (i) => PRESETS[i].pick(listedVersions()).map((v) => v.version);
const isPicked = (names) => names.length === state.selected.length
  && state.selected.every((v) => names.includes(v.version));

const DOCK_STATUS = 'Copy and open in';

// Il CSS la mostra solo su schermi stretti. Durante la scelta multipla si
// allarga e fa da piede al pannello delle versioni.
function renderDock() {
  const searching = !!state.query && !state.picking;
  els.dock.hidden = state.view === 'stats' && !state.query;
  els.dock.classList.toggle('picking', state.picking);
  els.backdrop.hidden = !state.picking;
  els.dockPick.textContent = state.selected.length > 1 ? `Group · ${state.selected.length}` : 'Group';
  els.dockTargets.hidden = searching;
  els.dockCopy.disabled = !state.current;
  els.dockPresets.innerHTML = state.picking ? PRESETS.map((p, i) => {
    const names = presetNames(i);
    return `<button type="button" data-preset="${i}" aria-pressed="${names.length > 0 && isPicked(names)}"
      ${names.length ? '' : 'disabled'}>${p.label}</button>`;
  }).join('') : '';
  updateLinks();
}

// ---------- Prompt ----------

function buildPrompt(def, v) {
  const values = {
    version: v.version,
    releases: String(v.releases?.length ?? 1),
    date: v.date ? dateFmt.formatRange(v.firstDate ?? v.date, v.date) : 'unknown date',
    count: String(v.entries.length),
    changelog: v.raw,
  };
  return (v.releases ? def.groupTemplate : def.template).replace(/\{\{(\w+)\}\}/g, (m, k) => values[k] ?? m);
}

function renderPrompt() {
  els.text.value = buildPrompt(currentAssistant(), state.current);
  state.promptEdited = false;
  if (!state.picking) replay(els.text, 'swap');
  els.hint.textContent = '';
  showAssistant();
}

const currentAssistant = () => PROMPTS.find((p) => p.id === state.promptId);

// Mette in evidenza l'assistente corrente, senza toccare il testo del prompt.
function showAssistant() {
  const def = currentAssistant();
  els.tabs.innerHTML = PROMPTS.map((p) =>
    `<button type="button" role="tab" data-prompt="${p.id}" aria-selected="${p.id === def.id}">${p.name}</button>`
  ).join('');
  els.open.textContent = `Copy and open ${def.name}`;
  updateLinks();
}

// Testo per un assistente: quello a schermo se è il suo o se è stato modificato a mano.
function promptFor(def) {
  return state.promptEdited || def.id === state.promptId ? els.text.value : buildPrompt(def, state.current);
}

// Il pulsante "Copia e apri" è un vero link: su mobile un tocco su un <a>
// apre l'app installata (universal/app link) in modo più affidabile di
// window.open, e non viene bloccato come popup.
// Lo stesso vale per gli assistenti della barra in basso: senza versioni
// scelte restano senza href, quindi non attivi.
function updateLinks() {
  els.open.href = currentAssistant().openUrl(els.text.value);
  for (const a of els.dockTargets.children) {
    const def = PROMPTS.find((p) => p.id === a.dataset.target);
    if (state.current) a.href = def.openUrl(promptFor(def));
    else a.removeAttribute('href');
    a.classList.toggle('current', def.id === state.promptId);
  }
}

function copyPrompt(msg = 'Prompt copied to clipboard', ms) {
  return navigator.clipboard.writeText(els.text.value)
    .then(() => {
      toast(msg, ms);
      replay(els.copy, 'done');
      setTimeout(() => els.copy.classList.remove('done'), 900);
    });
}

let toastTimer;
// Nel pannello su telefono il messaggio appare nella barra, al posto dell'etichetta.
function toast(msg, ms = 1800) {
  els.toast.textContent = msg;
  els.dockStatus.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('show');
    els.dockStatus.textContent = DOCK_STATUS;
  }, ms);
}

// ---------- Navigazione ----------

// Più versioni nell'hash sono separate da "+": #2.1.332+2.1.331
const HASH_SEP = '+';
const selectionHash = () => `#${state.selected.map((v) => v.version).join(HASH_SEP)}`;

function setSelected(names) {
  const wanted = new Set(names);
  state.selected = state.versions.filter((v) => wanted.has(v.version));
  state.current = state.selected.length > 1 ? mergeReleases(state.selected) : state.selected[0] ?? null;
  state.view = 'version';
}

// Apre una o più versioni; se nessuna esiste, l'ultima uscita.
function select(names, { push = true } = {}) {
  if (!state.versions.length) return;
  setSelected(names);
  if (!state.current) setSelected([state.versions[0].version]);
  state.picking = false;
  state.query = '';
  els.search.value = '';
  if (push && location.hash !== selectionHash()) history.pushState(null, '', selectionHash());
  renderList();
  renderMain();
  els.main.scrollTop = 0;
  els.list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
}

// Inizia la scelta di più versioni, a partire da quelle aperte. Tutta la scelta
// occupa un solo passo della cronologia: "indietro" torna a com'era prima.
function startPicking() {
  if (!state.versions.length) return;
  setSelected(state.selected.map((v) => v.version));
  state.picking = true;
  history.pushState(null, '', selectionHash());
  renderList();
  renderMain();
}

// Aggiunge le versioni alla scelta, o le toglie se ci sono già tutte.
function togglePicked(names) {
  const picked = new Set(state.selected.map((v) => v.version));
  const remove = names.every((n) => picked.has(n));
  for (const n of names) remove ? picked.delete(n) : picked.add(n);
  setPicked(picked);
}

function setPicked(names) {
  setSelected(names);
  history.replaceState(null, '', selectionHash());
  renderList();
  renderMain();
}

function showStats({ push = true } = {}) {
  state.picking = false;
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
  else select(hash.split(HASH_SEP), { push: false });
}

// ---------- Eventi ----------

els.list.addEventListener('click', (e) => {
  const b = e.target.closest('[data-v], [data-month]');
  if (!b) return;
  const { v, month } = b.dataset;
  if (!state.picking) { select([v]); return; }
  togglePicked(month ? listedVersions().filter((o) => monthOf(o) === month).map((o) => o.version) : [v]);
  // L'elenco è stato ricostruito: rimetti il focus sulla stessa riga.
  [...els.list.querySelectorAll('button')]
    .find((o) => o.dataset.v === v && o.dataset.month === month)?.focus({ preventScroll: true });
});

function stopPicking() {
  if (state.current && !state.query) {
    // Il gruppo è già a schermo: basta chiudere la scelta.
    state.picking = false;
    renderList();
    renderDock();
  } else select(state.selected.map((v) => v.version));
}

els.pick.addEventListener('click', () => (state.picking ? stopPicking() : startPicking()));

// Barra in basso e pannello delle versioni su telefono.
els.dockPick.addEventListener('click', startPicking);
for (const b of [els.dockRead, els.sheetHandle, els.backdrop]) b.addEventListener('click', stopPicking);
els.dockPresets.addEventListener('click', (e) => {
  const i = e.target.closest('[data-preset]')?.dataset.preset;
  if (i === undefined) return;
  const names = presetNames(i);
  setPicked(isPicked(names) ? [] : names);
  els.dockPresets.querySelector(`[data-preset="${i}"]`).focus({ preventScroll: true });
});
els.dockCopy.addEventListener('click', () => copyPrompt().catch(() => toast('Copy failed')));
els.dockTargets.innerHTML = PROMPTS.map((p) =>
  `<a data-target="${p.id}" target="_blank" rel="noopener" aria-label="Copy and open ${p.name}">${p.name}</a>`).join('');
els.dockStatus.textContent = DOCK_STATUS;
els.dockTargets.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a) return;
  const def = PROMPTS.find((p) => p.id === a.dataset.target);
  els.text.value = promptFor(def);
  setAssistant(def.id);
  showAssistant();
  const sent = a.href.includes('?q=');
  copyPrompt(sent ? `Copied for ${def.name}` : `Copied. Paste it into ${def.name}`, sent ? 1800 : 5000)
    .catch(() => toast('Copy failed'));
});

els.promptToggle.addEventListener('click', () => {
  const open = els.panel.classList.toggle('open');
  els.promptToggle.setAttribute('aria-expanded', open);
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
  if (v) select([v.dataset.v]);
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
  setAssistant(b.dataset.prompt);
  renderPrompt();
});

els.copy.addEventListener('click', () => copyPrompt().catch(() => toast('Copy failed')));
els.text.addEventListener('input', () => { state.promptEdited = true; updateLinks(); });
// La copia parte subito, nello stesso tocco; la navigazione del link procede da sola.
els.open.addEventListener('click', () => {
  const { name } = currentAssistant();
  copyPrompt().catch(() => toast('Copy failed'));
  els.hint.textContent = els.open.href.includes('?q=')
    ? `Prompt sent to ${name}. If it doesn't show up, paste it.`
    : `Paste the prompt into ${name}.`;
});
els.refresh.addEventListener('click', init);

window.addEventListener('popstate', route);

// Il pulsante alterna statistiche e changelog.
els.statsLink.addEventListener('click', () => {
  if (state.view === 'stats') select(state.selected.map((v) => v.version));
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
  } else if (e.key === 'Escape' && state.picking && document.activeElement !== els.text) {
    stopPicking();
  }
});

// ---------- Avvio ----------

async function init() {
  els.main.innerHTML = '<div class="status loading">Loading changelogs</div>';
  els.panel.hidden = true;
  els.dock.hidden = true;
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
