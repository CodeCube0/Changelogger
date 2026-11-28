#!/bin/bash
# Scarica il CHANGELOG di Claude Code, estrae l'ultima versione,
# controlla se è uscita oggi e la copia nella clipboard.

CHANGELOG_URL="https://raw.githubusercontent.com/anthropics/claude-code/refs/heads/main/CHANGELOG.md"
NPM_URL="https://registry.npmjs.org/@anthropic-ai/claude-code"

# --- Finestra: più grande, titolo pulito, schermo vuoto ---
printf '\e[8;30;130t'                       # 30 righe x 130 colonne
printf '\e]0;Claude Code Changelog\a'       # titolo finestra
clear; printf '\e[3J'                       # pulisce schermo e scrollback

# Id della finestra, per chiuderla alla fine
WIN_ID=$(osascript -e 'tell application "Terminal" to id of front window' 2>/dev/null)

fail() {
  echo
  echo "  ❌ $1"
  osascript -e "display notification \"$1\" with title \"Claude Code Changelog\"" 2>/dev/null
  echo
  read -n 1 -s -r -p "  Premi un tasto per chiudere..."
  exit 1
}

echo
echo "  Claude Code · ultimo changelog"
echo "  ──────────────────────────────"
echo

# --- 1. Download changelog ---
echo "  → Scarico il changelog da GitHub..."
CONTENT=$(curl -fsSL "$CHANGELOG_URL") || fail "Download del changelog fallito."

# --- 2. Estrazione ultima versione ---
echo "  → Estraggo l'ultima versione..."
LATEST=$(printf '%s\n' "$CONTENT" | awk '
  /^## / { if (found) exit; found=1 }
  found { print }
' | sed -e :a -e '/^\n*$/{$d;N;ba' -e '}')
[ -z "$LATEST" ] && fail "Nessuna versione trovata nel changelog."

VERSION=$(printf '%s\n' "$LATEST" | head -n 1 | sed 's/^## *//')
ENTRIES=$(printf '%s\n' "$LATEST" | grep -c '^- ')
echo "    Versione $VERSION ($ENTRIES voci)"

# --- 3. Data di rilascio (da npm) ---
echo "  → Controllo la data di rilascio..."
RELEASE_ISO=$(curl -fsSL "$NPM_URL" 2>/dev/null \
  | grep -o "\"$VERSION\":\"[0-9T:.Z-]*\"" | head -n 1 | cut -d'"' -f4)

if [ -n "$RELEASE_ISO" ]; then
  EPOCH=$(TZ=UTC date -j -f "%Y-%m-%dT%H:%M:%S" "${RELEASE_ISO%%.*}" +%s 2>/dev/null)
fi

if [ -n "$EPOCH" ]; then
  RELEASE_DAY=$(date -r "$EPOCH" +%Y-%m-%d)
  RELEASE_FMT=$(date -r "$EPOCH" "+%d/%m/%Y alle %H:%M")
  if [ "$RELEASE_DAY" = "$(date +%Y-%m-%d)" ]; then
    STATUS="🆕 Aggiornamento di oggi! Uscito il $RELEASE_FMT"
    NOTIFY="Nuova versione $VERSION uscita oggi, copiata"
  else
    STATUS="Nessun aggiornamento oggi. Ultima versione uscita il $RELEASE_FMT"
    NOTIFY="Nessun aggiornamento oggi, copiata la $VERSION"
  fi
else
  STATUS="Data di rilascio non disponibile"
  NOTIFY="Versione $VERSION copiata"
fi
echo "    $STATUS"

# --- 4. Copia nella clipboard ---
echo "  → Copio nella clipboard..."
printf '%s' "$LATEST" | pbcopy

echo
echo "  ✅ Changelog $VERSION copiato, pronto da incollare."
osascript -e "display notification \"$NOTIFY\" with title \"Claude Code Changelog\"" 2>/dev/null

# --- Chiusura dopo 10 secondi ---
echo
for i in 10 9 8 7 6 5 4 3 2 1; do
  printf '\r  Chiusura tra %2d secondi...' "$i"
  sleep 1
done

# Chiude questa finestra e, se non restano altre finestre del Terminale, chiude l'app
if [ -n "$WIN_ID" ]; then
  nohup osascript \
    -e 'on run argv' \
    -e 'delay 0.5' \
    -e 'set winId to (item 1 of argv) as integer' \
    -e 'tell application "Terminal"' \
    -e '  close (every window whose id is winId)' \
    -e '  delay 0.3' \
    -e '  if (count of windows) is 0 then quit' \
    -e 'end tell' \
    -e 'end run' \
    "$WIN_ID" >/dev/null 2>&1 &
fi
exit 0
