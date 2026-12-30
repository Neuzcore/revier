# Revier – Verhaltensbeobachtung bei zwei Hauskatzen

Einzeldatei-PWA nach Projektstandard: alles in `revier.html`, Service Worker
daneben, Cloud-Sync über den gemeinsamen Cloudflare-Workers-KV.

## Dateien

| Datei | Zweck |
|---|---|
| `revier.html` | die ganze App (HTML, CSS, JS) |
| `sw.js` | Service Worker, Cache `revier-v1` |
| `manifest.json` | PWA-Manifest |
| `icon-192.png`, `icon-512.png`, `icon-512-maskable.png`, `icon-180.png` | Symbole |
| `.nojekyll` | muss im Wurzelverzeichnis des Pages-Repos liegen |

Alle Dateien in **denselben Ordner** legen. Aufruf über `…/revier.html`.

## Vor dem ersten Start: Worker-Allowlist

Im Worker muss das neue Pfadpräfix freigeschaltet werden, sonst antwortet er mit
403. Schlüssel: **`revier/data`**.

```bash
# im Worker-Projekt die Allowlist um "revier" ergänzen, dann
wrangler deploy
```

Danach in der App: ☰ → Cloud-Synchronisation → Bearer-Token eintragen →
„Speichern & synchronisieren“. Das Geheimnis liegt nur im localStorage des
jeweiligen Geräts und steht in keinem Export.

## Zwei erfassende Personen

Jedes Gerät merkt sich, wer darauf erfasst: Knopf **A** / **B** oben rechts
schaltet um, dieselbe Einstellung steht auch im Cloud-Dialog. Jedes Ereignis
speichert diese Angabe mit; in den Listen steht sie rechts unter der Uhrzeit.
Die Zuordnung ist geräteweit und wird **nicht** synchronisiert.

## Erfassung

- **Konflikt jetzt** sichert sofort einen Zeitstempel und speichert lokal, bevor
  das Formular aufgeht. Formular einfach zumachen, wenn gerade keine Zeit ist –
  das Ereignis bleibt erhalten und taucht unter „Details nachtragen“ auf.
  Beim Nachtragen bleibt der ursprüngliche Zeitstempel sekundengenau stehen,
  solange das Zeitfeld nicht angefasst wird.
- Schnellknöpfe für Fütterung, Spiel und Toilettengang, darunter die selteneren
  Typen.
- Jedes Formular hat ein eigenes Zeitstempelfeld für Nachträge.
- Raum, Spielzeug, Futterart und Trennungsbereiche werden aus dem zuletzt
  benutzten Wert vorbelegt.
- Alles funktioniert offline. Änderungen gehen hoch, sobald wieder Netz da ist.

## Eskalationsstufen

| Stufe | Bedeutung |
|---|---|
| 1 | Meiden / Ausweichen |
| 2 | Fauchen |
| 3 | tiefes Knurren |
| 4 | Verfolgung durch die Wohnung |
| 5 | Körperkontakt / Beißen |

Das gleitende 7-Tage-Mittel dieser Stufe ist die Leitzahl oben in der
Auswertung und im Bericht.

## Auswertung

Zeitraum oben wählen (30/90/180 Tage, gesamt oder eigener Zeitraum). Enthalten
sind Eskalationsverlauf mit 7-Tage-Mittel, Konflikte nach Tageszeit, Raum und
Lage, Zeit seit dem letzten Spiel zum Konfliktzeitpunkt, Vorzeichen der Katze,
Verhalten des Katers, wer zuerst da war und wer sich genähert hat, menschliche
Aktivität, Unsauberkeitsquote pro Woche sowie zwei Streudiagramme Spiel gegen
Konflikte mit Korrelationswert.

Unter jedem Diagramm steht „Werte als Tabelle“ – damit sind alle Zahlen auch
ohne Farbsehen und im Ausdruck lesbar. Marker im Zeitstrahl tragen zusätzlich
zur Farbe einen Buchstaben (K, F, S, T, R, G, P, E, B).

## Bericht

Reiter **Bericht**, Zeitraum setzen, „Aufbauen“, dann „Drucken“. Im Druckdialog
„Als PDF sichern“ wählen. Gedruckt werden nur Kennzahlen, Diagramme, die
Konfliktliste und die Skala – Kopfzeile, Navigation und die aufklappbaren
Tabellen bleiben draußen.

## Export und Sicherung

- **CSV**: alle Ereignisse, Semikolon getrennt, mit BOM (öffnet direkt in Excel).
  Enthält Basisfelder, alle typspezifischen Felder und die abgeleiteten Werte
  (`abg_…`), Mehrfachauswahl mit `|` verbunden.
- **JSON-Backup**: vollständiger Stand zum Sichern.
- **JSON einlesen**: *Zusammenführen* ergänzt nur hier unbekannte Ereignisse
  (gelöschte kommen nicht zurück), *Ersetzen* überschreibt alles auf dem Gerät.

## Synchronisation

Übernommen ist das Muster aus v1.8.0 des Backlogs:

- `PUT /revier/data?expect=<rev>`; bei abweichender `rev` antwortet der Worker
  mit 409, die App holt neu, führt zusammen und versucht es erneut (max. 4×).
- `revier.sync_v1` = `{rev, dirty}`, `revier.syncBase_v1` = zuletzt
  synchronisierter Stand als Merge-Basis.
- Sync läuft beim Start, bei `visibilitychange: visible`, bei `online` und
  800 ms nach jedem Speichern. Reines Umschalten der Ansicht löst nichts aus.
- Zusammengeführt wird **pro Ereignis-ID und Feld** gegen die Basis: nur eine
  Seite geändert → diese gewinnt; beide anders → lokal gewinnt (wird am Chip
  gemeldet); Änderung schlägt Löschung; beidseitig neu angelegte Ereignisse mit
  gleicher ID bleiben beide erhalten, das lokale bekommt eine neue ID.
- Beim Verlassen der Seite geht der Stand mit `keepalive` raus, solange er unter
  60 KB bleibt. Darüber bleibt `dirty` stehen und der nächste Start holt es nach.
- Ein Cloud-Stand mit kleinerer `rev` und nicht neuerem `updatedAt` gilt als
  veraltete KV-Antwort und wird ignoriert.
- Solange ein Formular offen ist, wird der Stand nicht ausgetauscht; der
  Chip zeigt „wartet“ und die Übernahme passiert nach dem Schließen.

## Beim Ausliefern einer neuen Version

`APP_VERSION` in `revier.html` und `CACHE` in `sw.js` **gemeinsam** hochzählen.
In Firefox danach Strg+F5.

## Tests

`tests/tests.js` (Erfassung, abgeleitete Felder, Auswertung, Export) und
`tests/tests-sync.js` (Sync und Merge gegen einen nachgebauten Worker),
jeweils Node + jsdom:

```bash
npm install jsdom
node tests/tests.js
node tests/tests-sync.js
```
