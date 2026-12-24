// Modelli di prompt per ogni assistente.
// `template` vale per una sola versione, `groupTemplate` per più versioni insieme.
// Segnaposto disponibili in entrambi:
//   {{version}}   numero di versione (es. 2.1.332); in un gruppo, l'elenco separato da virgole
//   {{releases}}  quante versioni ci sono nel prompt
//   {{date}}      data di rilascio (es. 11/24/2026) o "unknown date"; in un gruppo, l'intervallo
//   {{count}}     numero di voci del changelog (in un gruppo, il totale)
//   {{changelog}} testo completo del changelog (markdown); in un gruppo, dalla versione più recente
//
// `openUrl` riceve il prompt e restituisce l'URL da aprire.
// Se il servizio non accetta il testo nell'URL, si apre la pagina e il prompt
// resta negli appunti da incollare.

// Chiede all'assistente di raccontare le novità in modo discorsivo, in inglese.
const DEFAULT_TEMPLATE = `Below is the changelog for Claude Code version {{version}}, released on {{date}} ({{count}} entries).

Explain what changed in this release in a conversational, flowing style, as if you were telling a colleague about it. Write in prose paragraphs, not bullet lists. Start with the most important or most interesting changes, group related changes together, and say briefly why they matter to someone who uses Claude Code day to day. Mention the minor fixes only in summary. Do not invent anything that is not in the changelog.

Always answer in English.

{{changelog}}`;

// Come sopra, per più versioni: un racconto unico, non una versione alla volta.
const GROUP_TEMPLATE = `Below are the changelogs for {{releases}} Claude Code releases, newest first: {{version}}. Release dates: {{date}}. They contain {{count}} entries in total.

Explain what changed across these releases in a conversational, flowing style, as if you were telling a colleague about it. Write in prose paragraphs, not bullet lists. Tell it as one story rather than release by release: start with the most important or most interesting changes, group related changes together even when they shipped in different versions, and say briefly why they matter to someone who uses Claude Code day to day. If something changed more than once, describe where it ended up. Mention the version number of the main changes, and cover the minor fixes only in summary. Do not invent anything that is not in the changelogs.

Always answer in English.

{{changelog}}`;

// Oltre questa lunghezza il testo non viene messo nell'URL (troppo lungo).
const MAX_URL_PROMPT = 6000;

const PROMPTS = [
  {
    id: 'claude',
    name: 'Claude',
    template: DEFAULT_TEMPLATE,
    groupTemplate: GROUP_TEMPLATE,
    openUrl: (p) => p.length <= MAX_URL_PROMPT
      ? `https://claude.ai/new?q=${encodeURIComponent(p)}`
      : 'https://claude.ai/new',
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    template: DEFAULT_TEMPLATE,
    groupTemplate: GROUP_TEMPLATE,
    openUrl: (p) => p.length <= MAX_URL_PROMPT
      ? `https://chatgpt.com/?q=${encodeURIComponent(p)}`
      // Su iOS la home apre l'app solo con `#native` (vedi apple-app-site-association).
      : 'https://chatgpt.com/#native',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    template: DEFAULT_TEMPLATE,
    groupTemplate: GROUP_TEMPLATE,
    openUrl: () => 'https://gemini.google.com/app',
  },
];
