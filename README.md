# Changelogger

🪓 Il taglialegna delle release: abbatte il changelog di Claude Code una versione alla volta, così non ti perdi nemmeno una novità.

Changelogger raccoglie il [changelog ufficiale di Claude Code](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md), lo rende leggibile e ti aiuta a portarlo in una chat con Claude, ChatGPT o Gemini con un clic.

**Prova l'app: [codecube0.github.io/Changelogger](https://codecube0.github.io/Changelogger/)**

Il progetto contiene due strumenti:

- **L'app web** (`app/`): sfogli tutte le versioni, cerchi tra le voci, vedi le statistiche e generi i prompt.
- **Lo script per macOS** (`ultimo-changelog-claude-code.command`): copia l'ultima versione negli appunti con un doppio clic.

## L'app web

### Cosa fa

- **Tutte le versioni, divise per mese.** A sinistra trovi l'elenco con la data di uscita; le versioni pubblicate oggi sono segnate.
- **Voci divise per tipologia.** Ogni versione mostra le voci raggruppate in Added, Improved, Changed, Fixed, Removed e Other. Puoi nascondere o mostrare ogni gruppo.
- **Area di ogni voce.** Prefissi come `Windows:`, `[VSCode]` o `[Claude Tag]` diventano un'etichetta accanto alla voce.
- **Ricerca in tutto il changelog.** Cerca in tutte le versioni ed evidenzia i risultati. Premi `/` per iniziare a cercare ed `Esc` per svuotare.
- **Prompt pronti per Claude, ChatGPT e Gemini.** Per ogni versione l'app compila un prompt che chiede all'assistente di raccontare le novità in modo discorsivo, sempre in inglese. Puoi modificarlo, copiarlo o aprirlo direttamente nell'assistente scelto.
- **Gruppi di versioni** (pulsante **Group**). Scegli più versioni dall'elenco, o un mese intero, e leggile insieme con un solo prompt che le riguarda tutte.
- **Statistiche** (pulsante **Stats**). Un grafico per tipologia mostra quante voci escono per settimana, mese o anno.
- **Link diretti.** Ogni versione ha il suo indirizzo (es. `#2.1.332`), ogni gruppo il suo (es. `#2.1.332+2.1.331`), e anche le statistiche (`#stats`; il vecchio `#statistiche` funziona ancora).
- **Interfaccia in inglese.**
- **Tema chiaro e scuro** automatico, e layout pensato anche per il telefono.

### Come si usa

Il modo più semplice è aprire la versione pubblicata: [codecube0.github.io/Changelogger](https://codecube0.github.io/Changelogger/).

In locale, apri `app/index.html` nel browser con un doppio clic. Non serve installare nulla né avviare un server.

L'app ha bisogno di internet: a ogni apertura scarica il changelog da GitHub e le date di uscita dal registro npm. Il pulsante **↻ Refresh** ricarica i dati senza ricaricare la pagina.

Se preferisci servirla da un server locale:

```bash
cd app
python3 -m http.server 8765
# poi apri http://localhost:8765
```

### Raggruppare più versioni

Premi **Group** sopra l'elenco: ogni versione diventa una casella da selezionare, e **Select all** accanto al mese le prende tutte. Voci e prompt si aggiornano a ogni scelta. Con **Done** torni all'elenco normale e il gruppo resta aperto; premi di nuovo **Group** per modificarlo. Durante una ricerca puoi scegliere tra le sole versioni con risultati: svuota la ricerca per vedere il gruppo.

Su telefono i comandi stanno in basso, a portata di pollice. **Group** apre un pannello con l'elenco e quattro scelte rapide: **Last 3**, **This week**, **Last 10** e **Short ones** (le versioni degli ultimi 30 giorni con al massimo 3 voci). **Read** chiude il pannello, **Copy** copia il prompt, e un tocco su Claude, ChatGPT o Gemini lo copia e apre l'assistente. Il testo del prompt si modifica dalla riga **Edit prompt**.

### I prompt

Il pannello **Prompt** ha una scheda per assistente:

| Assistente | Cosa succede con "Copy and open" |
|------------|---------------------------------|
| Claude     | Copia il prompt e apre `claude.ai/new` con il testo già inserito, se è sotto i 6000 caratteri |
| ChatGPT    | Copia il prompt e apre `chatgpt.com` con il testo già inserito, se è sotto i 6000 caratteri |
| Gemini     | Copia il prompt e apre `gemini.google.com`: il testo va incollato, perché Gemini non accetta prompt nel link |

Quando il prompt è troppo lungo per il link, viene comunque copiato: basta incollarlo nella chat. Su telefono i link possono aprire direttamente l'app dell'assistente, se è installata.

Il testo dei prompt si modifica in `app/prompts.js`. Ogni assistente ha un modello per una versione (`template`) e uno per i gruppi (`groupTemplate`), che possono usare questi segnaposto:

| Segnaposto      | Diventa                                   |
|-----------------|-------------------------------------------|
| `{{version}}`   | il numero di versione, es. `2.1.332`; in un gruppo, l'elenco |
| `{{releases}}`  | quante versioni ci sono nel prompt        |
| `{{date}}`      | la data di uscita, es. `11/24/2026`; in un gruppo, l'intervallo |
| `{{count}}`     | il numero di voci (in un gruppo, il totale) |
| `{{changelog}}` | il testo completo della versione o delle versioni, in markdown |

### Le statistiche

Il pulsante **Stats** mostra un grafico a barre per ogni tipologia. Sopra ogni grafico leggi il conteggio del periodo in corso, quello del periodo precedente e il totale. Passando sopra una barra (o toccandola su telefono) vedi il dettaglio.

Le voci sono contate in base alla data in cui la versione è stata pubblicata su npm. Le versioni senza data non vengono contate.

## Lo script per macOS

`ultimo-changelog-claude-code.command` scarica il changelog, prende l'ultima versione, controlla su npm se è uscita oggi e la copia negli appunti. Alla fine mostra una notifica e chiude da solo la finestra del Terminale dopo 10 secondi.

Per usarlo fai doppio clic sul file nel Finder. La prima volta potrebbe servire renderlo eseguibile:

```bash
chmod +x ultimo-changelog-claude-code.command
```

## Struttura

```
app/
  index.html    struttura della pagina
  style.css     stile, temi chiaro e scuro, layout per telefono
  app.js        caricamento dati, classificazione, viste, ricerca, prompt, grafici
  prompts.js    modelli dei prompt per Claude, ChatGPT e Gemini
build.mjs       genera dist/ (versione minificata e offuscata)
ultimo-changelog-claude-code.command   script macOS per l'ultima versione
```

L'app è scritta in HTML, CSS e JavaScript senza librerie: `app/` funziona così com'è, aprendo `index.html`.

### Versione da distribuire

```
npm install
npm run build
```

Crea `dist/` con tre file: `index.html` e `style.css` minificati, `app.js` (che unisce `prompts.js` e `app.js`) minificato e offuscato. Anche `dist/index.html` si apre da file. `dist/` non è versionata.

### Versione dell'app

Il numero di versione sta solo in `package.json` (campo `version`, si parte da `1.0.0`). La build lo scrive nell'etichetta accanto al titolo; aprendo `app/` senza build l'etichetta mostra `dev`. Per una nuova versione:

```
npm version patch --no-git-tag-version   # 1.0.0 -> 1.0.1 (oppure minor / major)
```

### Pubblicazione su GitHub Pages

Il workflow `.github/workflows/pages.yml` parte a ogni push su `main` (o a mano dalla scheda Actions): installa le dipendenze, esegue `npm run build` e pubblica `dist/` su GitHub Pages, all'indirizzo [codecube0.github.io/Changelogger](https://codecube0.github.io/Changelogger/). Gli altri branch non vengono pubblicati.

## Fonti dei dati

- Changelog: `https://raw.githubusercontent.com/anthropics/claude-code/refs/heads/main/CHANGELOG.md`
- Date di uscita: `https://registry.npmjs.org/@anthropic-ai/claude-code`

## Licenza

[MIT](LICENSE)
