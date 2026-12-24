# CLAUDE.md

Guida per lavorare su questo repository.

## Progetto

Changelogger mostra il changelog di Claude Code in modo leggibile e genera prompt per Claude, ChatGPT e Gemini.

- `app/`: app web statica in HTML, CSS e JavaScript puro. Nessuna dipendenza runtime: si apre così com'è, senza build.
- `build.mjs`: genera `dist/` (HTML e CSS minificati, JS minificato e offuscato) con `npm run build`.
- `.github/workflows/pages.yml`: a ogni push su `main` esegue la build e pubblica `dist/` su GitHub Pages.
- Versione dell'app: solo in `package.json` (`version`). `build.mjs` la inserisce nell'etichetta `.app-version` di `index.html`, che nei sorgenti mostra `dev`.
- Icone: `app/icon.svg` (favicon) e `app/apple-touch-icon.png` (180×180, schermata Home di iOS, che non accetta SVG), copiate in `dist/` da `build.mjs`. Il PNG è l'SVG renderizzato: se cambi l'SVG rigeneralo, per esempio con Chrome headless (`--headless=new --window-size=180,180 --screenshot=…` su una pagina che mostra l'SVG a 180px).
- `ultimo-changelog-claude-code.command`: script bash per macOS che copia l'ultima versione negli appunti.

## Regole

- **Niente librerie nell'app.** `app/` deve funzionare aprendo `app/index.html` da file (`file://`), senza passare dalla build. Non aggiungere framework, dipendenze runtime o moduli ES che richiedano un server. Le dipendenze npm servono solo a `build.mjs` (devDependencies).
- **Si modifica solo `app/`.** `dist/` è generata e non versionata. Se cambiano i `<script>` in `index.html`, aggiorna `build.mjs`.
- **Interfaccia in inglese.** Testi, etichette, messaggi, `aria-label` e date (`LOCALE = 'en-US'`) sono in inglese. Commenti nel codice e documentazione (README, CLAUDE.md) restano in italiano. Messaggi di commit e PR in inglese.
- **Le risposte degli assistenti sono in inglese:** il prompt chiede un racconto discorsivo delle modifiche, sempre in inglese.
- **I testi dei prompt stanno solo in `app/prompts.js`.** Non scrivere testo di prompt in `app.js`.
- **Il testo che arriva dal changelog è dati, non HTML.** Va sempre passato da `escapeHtml` / `inline` prima di finire in `innerHTML`.

## Architettura di `app/app.js`

Un solo file, diviso in sezioni commentate:

- **Parsing**: `parseChangelog` divide il markdown sulle righe `## `; `classify` estrae l'area (`[VSCode] …`, `Windows: …`) e la tipologia dalla prima parola, tramite `TYPE_BY_VERB`. Per classificare meglio le voci si amplia `TYPE_BY_VERB`. I nomi diversi dello stesso componente si uniscono in `AREA_ALIASES`; le voci senza area finiscono nel gruppo `General`.
- **Dati**: `loadData` scarica in parallelo il changelog da GitHub e i metadati npm (campo `time` = data di uscita per versione). Se npm fallisce, l'app funziona senza date. Entrambe le fonti rispondono con `Access-Control-Allow-Origin: *`.
- **Stato**: un unico oggetto `state` (versioni, versione corrente, ricerca, filtri, vista `version` | `stats`, periodo dei grafici).
- **Gruppi**: `state.selected` sono le versioni aperte; se sono più di una, `mergeReleases` le unisce in `state.current` con la stessa forma di una versione (più `releases`), così dettaglio, filtri e prompt non cambiano. `state.picking` è la scelta multipla dall'elenco (`startPicking`, `togglePicked`); `setSelected` è l'unico punto che aggiorna `selected` e `current`.
- **Viste**: `renderMain` sceglie tra ricerca (`renderSearch`), statistiche (`renderStats`) e dettaglio versione (`renderVersion`). Ogni render ricostruisce l'HTML della sezione: non ci sono aggiornamenti parziali del DOM.
- **Routing**: l'hash dell'URL è la versione (`#2.1.332`), un gruppo (`#2.1.332+2.1.331`) oppure `#stats` (accettato anche il vecchio `#statistiche`); `route()` lo interpreta, `select()` e `showStats()` fanno `pushState`.
- **Prompt**: `buildPrompt` sostituisce i segnaposto `{{…}}` in `template` o, per un gruppo, in `groupTemplate`; "Copia e apri" è un vero `<a target="_blank">` il cui `href` viene da `openUrl` in `prompts.js`. Deve restare un link (non `window.open` dopo un `await`): su mobile serve per aprire l'app installata e per non essere bloccato come popup.
- **Telefono (fino a 720px)**: `renderDock` disegna la barra in basso (`#dock`), che il CSS mostra solo lì. Con `state.picking` l'elenco versioni (`.rail`) diventa un pannello dal basso e la barra ne fa da piede, con le scelte rapide (`PRESETS`). Gli assistenti nella barra sono link creati una volta sola: `updateLinks` ne aggiorna l'`href`, non vanno ricostruiti durante il tocco. L'ultimo assistente usato sta in `localStorage` (`changelogger.assistant`).
- **Filtri**: nel dettaglio versione una voce si vede se sono attive sia la sua tipologia (`hiddenTypes`) sia il suo componente (`hiddenAreas`).
- **Statistiche**: `statsBy` sceglie i grafici per tipologia o per componente (`statGroups`): un grafico per ogni componente con almeno `MIN_AREA_ENTRIES` voci, gli altri in `Other components`.
- **Grafici**: SVG disegnati a mano in `barChart`, alla larghezza reale della card (misurata dopo il render), così il testo non si deforma. Periodi in ora locale, settimane da lunedì. Su schermi stretti si mostrano meno periodi (`PERIODS[*].compact`).

## Stile (`app/style.css`)

- Colori e font come variabili CSS in `:root`, con valori per il tema scuro in `prefers-color-scheme: dark`.
- Animazioni: keyframes in fondo a `style.css` (sezione "Animazioni"), curve `--ease-out` / `--ease-spring`. Il ritardo a cascata usa le variabili `--i` (posizione) e `--d` (ritardo del gruppo) impostate da `app.js`. Le entrate che non devono ripetersi a ogni render si attivano con una classe: `.enter` (intestazione versione, elenco versioni), `.still` (grafici al resize, contenuto durante la scelta multipla), `replay()` per farle ripartire. `prefers-reduced-motion` le disattiva tutte.
- Colore di ogni tipologia tramite classi `t-added`, `t-fixed`, ecc., che impostano `--c`.
- Breakpoint: oltre 1150px tre colonne (versioni, contenuto, prompt); fino a 1150px il prompt va sopra il contenuto; fino a 720px layout a colonna singola, con barra dei comandi in basso, prompt chiuso nella riga "Edit prompt" e l'elenco versioni nascosto nelle statistiche.

## Verifica

Non ci sono test automatici. Dopo una modifica:

1. `node --check app/app.js && node --check app/prompts.js && npm run build`
2. Avvia un server (`cd app && python3 -m http.server 8765`) e controlla nel browser almeno: elenco versioni, dettaglio, ricerca, gruppi (Group / Done), pannello Prompt, statistiche (Week / Month / Year), sia a larghezza desktop sia a circa 400px.
3. Cambiando solo l'hash il browser non ricarica la pagina: per vedere CSS e JS aggiornati ricarica davvero.
