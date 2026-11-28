// Modelli di prompt per ogni assistente.
// Segnaposto disponibili nel template:
//   {{version}}   numero di versione (es. 2.1.332)
//   {{date}}      data di rilascio (es. 24/11/2026) o "data sconosciuta"
//   {{count}}     numero di voci del changelog
//   {{changelog}} testo completo del changelog della versione (markdown)
//
// `openUrl` riceve il prompt e restituisce l'URL da aprire.
// Se il servizio non accetta il testo nell'URL, si apre la pagina e il prompt
// resta negli appunti da incollare.

// TODO: testo definitivo dei prompt da decidere.
const DEFAULT_TEMPLATE = `Ecco il changelog di Claude Code versione {{version}}, uscita il {{date}} ({{count}} voci).

{{changelog}}`;

// Oltre questa lunghezza il testo non viene messo nell'URL (troppo lungo).
const MAX_URL_PROMPT = 6000;

const PROMPTS = [
  {
    id: 'claude',
    name: 'Claude',
    template: DEFAULT_TEMPLATE,
    openUrl: (p) => p.length <= MAX_URL_PROMPT
      ? `https://claude.ai/new?q=${encodeURIComponent(p)}`
      : 'https://claude.ai/new',
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    template: DEFAULT_TEMPLATE,
    openUrl: (p) => p.length <= MAX_URL_PROMPT
      ? `https://chatgpt.com/?q=${encodeURIComponent(p)}`
      : 'https://chatgpt.com/',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    template: DEFAULT_TEMPLATE,
    openUrl: () => 'https://gemini.google.com/app',
  },
];
