# Schach-Trainings-App – Plan

Stand: 13. November 2026 · Status: Blöcke 0–2, 4–10 (9 = Statistik, 10 = Lichess-Puzzles), 12 (Brettpartien eintragen) und 13 (Konten + Synchronisierung) fertig, App fürs iPhone installierbar (PWA), Design „Klubhaus“ mit shadcn/ui, Übersicht neu im Stil „Klubraum“ (Brett des ersten Puzzles, Coach-Satz aus den eigenen Daten); als Nächstes: Block 3 (Uhr & Partieende)

## 1. Idee in einem Satz

Meine Partien (vor allem von Chess.com, aber auch in der App gegen Stockfish gespielte) werden gespeichert und automatisch analysiert, und aus meinen eigenen Fehlern entstehen Puzzles, die ich mit Wiederholung trainiere – ein persönlicher Schachberater.

```
Spielen  →  Speichern  →  Analysieren  →  Puzzles aus Fehlern  →  Wiederholen
   ↑                                                                    │
   └──────────────────── besser spielen ←───────────────────────────────┘
```

---

## 2. Technik (Entscheidungen)

| Baustein | Wahl | Warum / Erklärung |
|---|---|---|
| Grundgerüst | **Vite + React + TypeScript** | Vite = Werkzeug, das den Code bündelt und lokal einen Vorschau-Server startet. React = Bibliothek für Oberflächen aus Bausteinen („Komponenten“). TypeScript = JavaScript mit Typprüfung, fängt viele Fehler schon beim Schreiben ab. Sehr verbreitet, viel Hilfe im Netz. |
| Schachregeln | **chess.js** (v1.4) | Prüft legale Züge, Matt, Patt, Remis-Regeln, liest/schreibt PGN und FEN. |
| Brett | **chessground** (`@lichess-org/chessground`, v10) | Das Brett von Lichess: flüssig, Drag & Drop und Tippen, sehr gut auf dem Handy, Pfeile für „bester Zug“. GPL-Lizenz – passt, weil das Repo wegen Stockfish ohnehin GPL ist. |
| Engine | **Stockfish 19 „lite single-threaded“** (npm-Paket `stockfish` v19.0.1, ca. 1,7 MB) | Läuft als WebAssembly (= schneller, kompilierter Code im Browser) in einem Web Worker (= Hintergrund-Prozess, damit die Oberfläche nicht ruckelt). |
| Datenspeicher | **IndexedDB über Dexie.js** | IndexedDB = Datenbank im Browser, Daten bleiben auf dem Gerät. Dexie macht die Bedienung einfach. |
| Homescreen-App | **vite-plugin-pwa** | PWA = „Progressive Web App“: Webseite, die man aufs Handy installieren kann und die auch offline startet. |
| Hosting | **GitHub Pages** (kostenlos, öffentliches Repo) | Automatische Veröffentlichung bei jedem Hochladen über GitHub Actions (= automatisierte Abläufe bei GitHub). |
| Konten & Sync | Supabase (Gratis-Plan, Frankfurt) | Konten nur mit Einladung, Synchronisierung zwischen Geräten (Abschnitt 5b). Später: Rangliste für die Freundesgruppe. |

### Geprüft: Welche Stockfish-Version läuft ohne Server-Header? Brauchen wir Vercel?

Quelle: README des npm-Pakets `stockfish` v19.0.1 (Stockfish.js von Nathan Rugg, wird auch von Chess.com eingesetzt), abgerufen am 9.11.2026.

| Variante | Größe | Mehrere Kerne | Braucht Spezial-Header |
|---|---|---|---|
| Full | ≈ 94 MB | ja | ja |
| Full, single-threaded | ≈ 94 MB | nein | nein |
| Lite | ≈ 1,6 MB | ja | ja |
| **Lite, single-threaded** | **≈ 1,7 MB** | nein | **nein** |

- Die Mehrkern-Varianten brauchen die Header `Cross-Origin-Opener-Policy` und `Cross-Origin-Embedder-Policy` (Sicherheits-Einstellungen, die der Server mitschicken muss). GitHub Pages kann das nicht, Vercel schon.
- **Ergebnis:** Wir nehmen **Lite, single-threaded**. Läuft auf jedem statischen Hosting, auch iPhone (ab iOS 16) und Mac. Laut README ist sie schwächer als die Vollversion, aber „weit stärker als jeder Mensch“ – für Gegner und Fehleranalyse reicht das klar.
- **Vercel ist also nicht nötig.** Falls die Analyse später zu langsam ist, können wir auf Vercel + Mehrkern-Lite wechseln, ohne die App umzubauen (nur Engine-Datei + Header-Konfiguration).

### Spielstärke einstellen (Block B, Stand 9.12.2026)

- **Immer eine Elo** auf der **Chess.com-Rapid-Skala**, Regler durchgehend 200 … 3150, 3190 in 50er-Schritten (`src/engine/strength.ts`). Empfehlung = eigene Chess.com-Rapid-Wertung (auf 50 gerundet), ohne Wertung 600. Alte gespeicherte Stufen (Index) werden auf Elo übertragen.
- **Eigene Abschwächung** (`src/engine/bot.ts`) unterhalb von `ownMax`: Stockfish sucht 8 Kandidatenzüge (MultiPV) mit geringer, stufenloser Tiefe (Bruchteil = Wahrscheinlichkeit der nächsthöheren Tiefe); gewählt wird zufällig mit Gewicht e^(−Verlust an Gewinnchance / Temperatur), mit einer Wahrscheinlichkeit ein beliebiger legaler Zug (Anfänger-Patzer). Alles an einem Regler q (0 … 1): Tiefe 1 + 11q, Temperatur 1 + 40(1−q)², Patzer 0,3(1−q)^2,5.
- **Darüber Stockfish** mit UCI_Elo (0,5 s pro Zug), Zuordnung Elo → UCI_Elo ebenfalls gemessen.
- **Ergebnis der Messung:** Stockfish mit UCI_Elo 1320 (schwächste Stufe) spielt so genau wie Menschen mit Chess.com ≈ 1550 – für 1320 also zu stark. Die eigene Abschwächung reicht deshalb bis **1550** (Entscheidung: bei Bedarf bis ca. 2000), darüber Stockfish ab UCI_Elo ≈ 1325.

**Kalibrierung** (`scripts/calibrate/`, Ablauf im Kopf von `run.mjs`; Ergebnis `src/engine/calibration.json`):
1. **Menschen:** 1280 gewertete Lichess-Rapid-Partien (Oktober 2026, offene Datenbank, CC0), 80 je 100er-Stufe 800–2300, beide Spieler in derselben Stufe. Lichess → Chess.com-Rapid nach ChessGoals (Stand Juli 2026, ±90/±115); unter Chess.com 815 geradlinig fortgesetzt (`src/engine/ratingScale.ts`).
2. **Messung** für Menschen und Bots gleich: Stockfish Tiefe 12, Lichess-Genauigkeit und Fehlerklassen je Seite, gezählt bis zur Entscheidung (|Bewertung| ≥ 10 Bauern oder Matt), weil Menschen dann meist aufgeben.
3. **Bots gegen sich selbst:** eigene Abschwächung bei 23 Werten von q (40 Partien je Wert, fein 0,3–0,7), Stockfish UCI_Elo 1320–2200 (24 Partien je Wert).
4. **Zuordnung:** Kurven lokal linear geglättet und steigend gemacht; je Elo die Einstellung, die so genau spielt wie Menschen dieser Wertung.
5. **Gegenprobe:** jede Stufe 40 Partien gegen die 200 Elo höhere.

**Wie genau ist das?**
- Die Reihenfolge stimmt: In der Gegenprobe gewinnt die höhere Stufe in allen 10 Paaren mehr Punkte (55–71 %).
- Die Abstände sind im Bot-gegen-Bot-Vergleich gestaucht: gemessen etwa +90 statt +200 Elo pro 200er-Schritt (je Paar ±100). Entweder unterschätzt der Maßstab „gleiche Genauigkeit wie Menschen“ die Stärkeunterschiede, oder Partien zwischen zufällig patzenden Bots sind ein schlechter Maßstab für Spiele gegen Menschen. Das lässt sich nur mit echten Partien gegen Menschen klären (Vorschlag: eigene Ergebnisse gegen den Bot bei der eigenen Wertung auswerten, Erwartung ≈ 50 %).
- Absolut gegenüber Chess.com: grob ±150–250 Elo; unter Chess.com ~800 ungenauer (Umrechnung dort fortgesetzt, Menschen unter Lichess 800 nicht gemessen). Bots patzen anders als Menschen (keine Zeitnot, zufällige statt typischer Fehler).
- Zum Nachmessen: `node scripts/calibrate/humans.mjs`, dann `run.mjs humans|own|stockfish`, `fit.mjs`, `run.mjs matches`, `fit.mjs` (rund 1 Stunde auf einem Mac mit 10 Kernen).

<details><summary>Messbericht vom 9.12.2026</summary>

#### Menschen (Lichess-Rapid, Oktober 2026; beide Spieler in derselben Stufe)

| Lichess | ≈ Chess.com | Partien | Genauigkeit | Patzer/100 | Fehler/100 | Ungenauigk./100 |
|---|---|---|---|---|---|---|
| 800 | 159 | 80 | 63.8 ± 1.3 | 13.9 | 5.8 | 12.7 |
| 900 | 293 | 80 | 65.6 ± 1.3 | 10.7 | 5.3 | 12.7 |
| 1000 | 427 | 80 | 68.4 ± 1.2 | 10.4 | 5.8 | 11.9 |
| 1100 | 560 | 80 | 71.8 ± 1.1 | 8.7 | 5.3 | 11.7 |
| 1200 | 694 | 80 | 68.4 ± 1.2 | 10.9 | 6.1 | 12.3 |
| 1300 | 828 | 80 | 72.6 ± 1.1 | 8.9 | 4.6 | 10.7 |
| 1400 | 960 | 80 | 74.9 ± 0.9 | 8.2 | 4.8 | 12.0 |
| 1500 | 1098 | 80 | 74.3 ± 1.0 | 7.5 | 4.7 | 10.7 |
| 1600 | 1234 | 80 | 75.2 ± 1.0 | 7.3 | 4.8 | 12.0 |
| 1700 | 1367 | 80 | 78.0 ± 0.9 | 6.1 | 4.0 | 9.8 |
| 1800 | 1507 | 80 | 79.7 ± 0.9 | 5.6 | 4.1 | 9.4 |
| 1900 | 1648 | 80 | 78.4 ± 0.9 | 6.4 | 4.2 | 10.5 |
| 2000 | 1781 | 80 | 81.2 ± 0.8 | 4.9 | 3.9 | 10.0 |
| 2100 | 1916 | 80 | 82.4 ± 0.8 | 4.4 | 3.3 | 8.7 |
| 2200 | 2037 | 80 | 84.7 ± 0.7 | 3.3 | 3.2 | 8.6 |
| 2300 | 2159 | 80 | 85.3 ± 0.7 | 3.2 | 2.7 | 8.2 |

#### Eigene Abschwächung gegen sich selbst

| q | Partien | Genauigkeit | Patzer/100 | Fehler/100 |
|---|---|---|---|---|
| 0 | 40 | 47.6 ± 1.8 | 24.7 | 8.2 |
| 0.1 | 40 | 48.6 ± 1.4 | 25.5 | 9.2 |
| 0.2 | 40 | 60.0 ± 1.5 | 17.4 | 7.2 |
| 0.3 | 40 | 64.1 ± 1.5 | 13.9 | 7.6 |
| 0.325 | 40 | 62.0 ± 1.7 | 12.7 | 6.5 |
| 0.35 | 40 | 67.4 ± 1.4 | 11.2 | 6.8 |
| 0.375 | 40 | 66.5 ± 1.7 | 10.9 | 7.6 |
| 0.4 | 40 | 68.0 ± 1.5 | 12.1 | 6.6 |
| 0.425 | 40 | 69.6 ± 1.3 | 10.3 | 6.8 |
| 0.45 | 40 | 70.6 ± 1.4 | 9.6 | 6.9 |
| 0.475 | 40 | 69.3 ± 1.4 | 9.4 | 7.1 |
| 0.5 | 40 | 74.9 ± 1.1 | 7.1 | 6.5 |
| 0.525 | 40 | 74.3 ± 1.1 | 8.2 | 6.2 |
| 0.55 | 40 | 75.7 ± 1.2 | 6.4 | 6.4 |
| 0.575 | 40 | 77.1 ± 1.1 | 6.0 | 4.1 |
| 0.6 | 40 | 80.4 ± 0.8 | 4.5 | 5.4 |
| 0.625 | 40 | 81.1 ± 0.9 | 4.0 | 4.5 |
| 0.65 | 40 | 81.0 ± 1.1 | 3.7 | 4.9 |
| 0.675 | 40 | 83.4 ± 0.9 | 2.6 | 3.6 |
| 0.7 | 40 | 86.5 ± 0.6 | 1.7 | 2.8 |
| 0.8 | 40 | 91.4 ± 0.5 | 0.7 | 1.2 |
| 0.9 | 40 | 95.2 ± 0.3 | 0.2 | 0.4 |
| 1 | 40 | 96.1 ± 0.2 | 0.1 | 0.2 |

#### Stockfish mit Elo-Begrenzung (0,5 s pro Zug) gegen sich selbst

| UCI_Elo | Partien | Genauigkeit | Patzer/100 | Fehler/100 |
|---|---|---|---|---|
| 1320 | 24 | 79.3 ± 1.3 | 6.8 | 5.6 |
| 1400 | 24 | 78.9 ± 1.2 | 7.3 | 4.9 |
| 1500 | 24 | 80.6 ± 1.2 | 5.7 | 5.2 |
| 1600 | 24 | 84.2 ± 1.1 | 3.5 | 3.1 |
| 1700 | 24 | 85.2 ± 1.0 | 3.4 | 3.4 |
| 1800 | 24 | 86.4 ± 0.8 | 2.6 | 3.1 |
| 2000 | 24 | 87.5 ± 0.8 | 2.5 | 3.1 |
| 2200 | 24 | 88.3 ± 0.6 | 1.8 | 2.9 |

Stockfish UCI_Elo 1320 spielt so genau wie Menschen mit Chess.com ≈ 1544. Eigene Abschwächung bis 1550, darüber Stockfish.

#### Ergebnis (src/engine/calibration.json)

- eigene Abschwächung: 200 → q 0.32, 300 → q 0.362, 400 → q 0.383, 500 → q 0.408, 600 → q 0.441, 700 → q 0.466, 800 → q 0.483, 900 → q 0.495, 1000 → q 0.512, 1100 → q 0.534, 1200 → q 0.545, 1300 → q 0.556, 1400 → q 0.569, 1500 → q 0.588, 1550 → q 0.598
- Stockfish: 1550 → UCI_Elo 1325, 1650 → UCI_Elo 1414, 1750 → UCI_Elo 1470, 1850 → UCI_Elo 1525, 1950 → UCI_Elo 1594, 2050 → UCI_Elo 1684, 2150 → UCI_Elo 1769, 3190 → UCI_Elo 3190
- über 2150 (Ende der Menschendaten) geradlinig bis 3190 → UCI_Elo 3190

#### Gegenprobe: jede Stufe gegen die 200 Elo höhere (40 Partien, Farben gewechselt)

| Paar | Punkte der höheren Stufe | gemessener Abstand | 95-%-Bereich |
|---|---|---|---|
| 200 – 400 | 26 / 40 (65 %) | 108 | 2 … 238 |
| 400 – 600 | 25 / 40 (63 %) | 89 | -17 … 215 |
| 600 – 800 | 24.5 / 40 (61 %) | 80 | -27 … 204 |
| 800 – 1000 | 22.5 / 40 (56 %) | 44 | -64 … 161 |
| 1000 – 1200 | 24.5 / 40 (61 %) | 80 | -27 … 204 |
| 1200 – 1400 | 24.5 / 40 (61 %) | 80 | -27 … 204 |
| 1400 – 1600 | 26 / 40 (65 %) | 108 | 2 … 238 |
| 1600 – 1800 | 22 / 40 (55 %) | 35 | -73 … 151 |
| 1800 – 2000 | 26 / 40 (65 %) | 108 | 2 … 238 |
| 2000 – 2200 | 28.5 / 40 (71 %) | 158 | 51 … 305 |

Erwartet bei +200 Elo: 76 % der Punkte.

</details>

---

## 3. Analyse – wie die App Fehler erkennt

Nach der Partie läuft Stockfish im Hintergrund über jede Stellung (Ziel: Tiefe ca. 14–16, mit Fortschrittsbalken). Die Analyse wird gespeichert, also nur einmal gerechnet.

| Merkmal | Regel |
|---|---|
| **Bewertung pro Zug** | Engine-Bewertung vor und nach meinem Zug, umgerechnet in **Gewinnchance** (Formel wie bei Lichess). Vorteil: ein Fehler bei +8 zählt weniger als bei ±0. |
| **Ungenauigkeit / Fehler / Patzer** | Exakt wie Lichess (siehe Kasten unten): Verlust ≥ 0,1 / 0,2 / 0,3 auf der Skala −1 bis +1, also **≥ 5 / 10 / 15 Prozentpunkte** Gewinnchance. |
| **Spielphase** | Eröffnung: bis Zug 10–12 bzw. solange wenig getauscht ist. Endspiel: wenig Material übrig (z. B. Damen weg und ≤ 2 Leichtfiguren/Türme je Seite). Genaue Schwellen justieren wir an echten Partien. |
| **Figur eingestellt** | Nach meinem Zug gewinnt der Gegner mit der besten Antwort (kurze Engine-Variante) mindestens 2 Bauerneinheiten Material, und es war ein Fehler/Patzer. |
| **Matt übersehen** | Vor meinem Zug hatte ich ein erzwungenes Matt, danach nicht mehr. |
| **Matt zugelassen** | Nach meinem Zug hat der Gegner ein erzwungenes Matt. |
| **Zeitnot** | Restzeit < 10 % der Grundzeit (bei 15+10: unter 1:30). Auswertung: Fehlerquote in Zeitnot vs. sonst. |

**Geprüft: Lichess-Werte** (Quelle: Lichess-Quellcode `lichess-org/lila`, Dateien `modules/tree/src/main/Advice.scala` und `ui/lib/src/ceval/winningChances.ts`, Stand master am 9.11.2026)

- Gewinnchance = `2 / (1 + e^(−0,00368208 × cp)) − 1`, Wertebereich **−1 bis +1** (cp = Bewertung in Hundertstel-Bauern, vorher auf ±1000 begrenzt).
- Schwellen auf dieser Skala: **0,3 Patzer, 0,2 Fehler, 0,1 Ungenauigkeit**. Umgerechnet auf 0–100 % sind das **15 / 10 / 5 Prozentpunkte** (deine Vermutung stimmt).
- Matt-Sonderregeln:
  - **„Matt zugelassen“**: Patzer. Wenn ich vorher schon bei −7 bis −10 stand, ist es ein Fehler, darunter nur eine Ungenauigkeit.
  - **„Eigenes Matt verloren“**: Patzer. Wenn ich danach noch über +7 stehe, ist es ein Fehler, über +10 nur eine Ungenauigkeit.
- Diese Regeln übernehmen wir 1:1.

### Umsetzung Block 5 (Stand 12.11.2026)

- **Engine-Einstellung: feste Tiefe 16.** Gemessen an 5 echten Rapid-Partien (je ~60 Stellungen) im Browser am Mac:

  | Einstellung | Chrome | Safari-Engine | erreichte Tiefe |
  |---|---|---|---|
  | Tiefe 14 | 2,1 s/Partie | 1,9 s | 14 |
  | **Tiefe 16** | **8,8 s/Partie** | **7,8 s** | 16 |
  | 0,3 s pro Stellung | 17,4 s/Partie | 17,4 s | ~26 |

  Echtbetrieb: 10 Partien in 90 s → ~100 Partien in ~15 min (Mac). Feste Tiefe statt fester Zeit, weil dann Mac und Handy **dieselben** Ergebnisse liefern. Handy-Größe im Test mit CPU-Drosselung ergab Mac-Werte (Drosselung wirkt nicht auf den Engine-Worker) → echte iPhone-Zeit zeigt die App selbst an („Bisher x s pro Partie auf diesem Gerät“). Erwartung: 1,5–3× langsamer.
- Gewinnchance, Klassen und Matt-Sonderregeln 1:1 wie oben (`src/analysis/rules.ts`, mit Tests). Mattsetzen selbst zählt nicht als „Matt übersehen“.
- **Figur eingestellt:** Fehler/Patzer **und** nach der Engine-Variante (bis 4 Halbzüge: Gegner – ich – Gegner – ich) habe ich ≥ 2 Bauerneinheiten weniger als vor meinem Zug. Erfasst auch Gabeln; ein Abtausch zählt nicht. Beispiel: 6. g4?? ist Patzer, aber Stockfishs beste Antwort Lxc2 gewinnt nur einen Bauern → kein „Figur eingestellt“.
- **Phase:** Endspiel = keine Damen und je Seite ≤ 2 Leichtfiguren/Türme, oder insgesamt ≤ 4 Figuren (ohne Könige/Bauern). Eröffnung = bis Zug 12, solange höchstens 2 Figuren vom Brett sind. Sonst Mittelspiel.
- **Zeitnot:** Restzeit **vor** dem Zug < 10 % der Grundzeit aus dem TimeControl-Header. Daily/Fernschach und App-Partien (noch ohne Uhr) → „nicht bestimmbar“. Zeitklasse wird mitgespeichert.
- Gespeichert pro Partie: Bewertung jeder Stellung (für die Kurve in Block 6), meine Züge und die des Gegners getrennt nach Farbe, Zusammenfassung je Seite, Rechenzeit. Zwischenstand alle 4 Stellungen → nach Neuladen geht es weiter.
- Warteschlange: eine Partie gleichzeitig, angefangene zuerst fertig, danach **abwechselnd die neueste Partie und die am längsten wartende** (seit 9.12.2026: vorher nur neueste zuerst – bei laufend neuen Partien und kurz geöffneter App blieben ältere liegen), neue Partien automatisch, Pause/Weiter (bleibt nach Neuladen), pausiert automatisch während einer Partie gegen den Computer. Läuft nur bei geöffneter App. Zwischenstand und Ergebnis werden nur gespeichert, wenn die Partie noch unverändert existiert (sonst blieben verwaiste Teil-Analysen liegen).
- Gegen Freund: beide Seiten werden markiert, da keine eigene Farbe bekannt ist.

### Umsetzung Block 6 (Stand 12.11.2026)

Ziel: Fehler am Brett verständlich machen, nicht nur als Text. Anlass: 7. Df1?? (besser 7. Lxc6+ – Zwischenzug mit Schach, danach 8. Dxc6+; ohne Folgezüge nicht zu verstehen).

- **Pfeile:** In der Stellung **vor** einem markierten Zug: rot = gespielt, grün = besser (kräftige Pinsel, auch am Handy gut sichtbar). Die Stellung nach dem Zug verweist darauf zurück.
- **Beste Fortsetzung:** Engine-Hauptvariante (bis 6 Halbzüge) am Brett, Schritt für Schritt (‹ ›, Pfeiltasten, Esc), der nächste Zug als Pfeil; gestrichelter Rahmen, Hinweis „Variante (Engine) – nicht gespielt“, Knopf „Zurück zur Partie“. Die Variante war seit Block 5 gespeichert; ist sie kürzer als 4 Halbzüge, werden nur die Fehlerstellungen nachgerechnet und gespeichert.
- **Erklärungen** (`src/analysis/explain.ts`, regelbasiert, nur nachprüfbare Aussagen): Schach; Zwischenzug (eigene bedrohte Figur ist nach meinem nächsten Variantenzug nicht mehr angegriffen – per chess.js geprüft); Schlagen; Materialbilanz der Variante („gewonnen“/„zurück“); beste Antwort des Gegners schlägt eine Figur (+ „ungedeckt“, wenn wirklich ungedeckt); Gabel (nur echte Bedrohungen: König, ungedeckt oder wertvoller als der Angreifer); hängende Figuren; Matt zugelassen/übersehen mit Zuganzahl. Passt keine Regel: nur Variante und Gewinnchance.
- **Sprache der Erklärungen (Überarbeitung 12.11.):** einfache Sätze, Kernaussage zuerst; Figuren ausgeschrieben, Notation nur in Klammern, keine Zugfolgen im Text (dafür „Beste Fortsetzung zeigen“). Höchstens 2 Punkte je Abschnitt, keine Doppelungen (Gabel + Schlagen = ein Satz; steht ein Matt im Raum, entfallen Material-Sätze). Fachbegriffe fett, beim ersten Vorkommen kurz erklärt, antippbar (Erklärung erscheint darunter – auch am Handy). Wörterbuch: ungedeckt, Zwischenzug, Gabel, hängende Figur, erzwungenes Matt, Mattdrohung, Fesselung, Spieß, Abzugsangriff (die letzten drei bisher nur im Wörterbuch, noch ohne Erkennungsregel). „Einen **weiteren** Bauern“ nur, wenn vor dem Zug schon Material fehlte. Fester **Merke-Satz** je Regel (`MERKE` in `explain.ts`), Vorrang: Matt > Zwischenzug > Gabel > ungedeckt > hängend > Schlagen > Schach > Material.
- **Gewinnchance in Worten** (aus Sicht des Ziehenden, 0–100 %): ≥ 92 gewonnen · ≥ 80 deutlich besser · ≥ 65 klar besser · ≥ 55 leicht besser · 45–55 ausgeglichen · ≥ 35 leicht schlechter · ≥ 20 klar schlechter · ≥ 8 deutlich schlechter · darunter verloren. Ungefähr: ±0,5 Bauern = ausgeglichen, ±1,5 = leicht, ±4 = klar, ±7 = deutlich.
- **Weitere Regeln (12.11., nach Durchsicht echter Partien):**
  - **Drohung übersehen** (erster Punkt nach Matt): Der letzte gegnerische Zug greift eine meiner Figuren an (ungedeckt oder von einer billigeren Figur) und mein Zug löst das nicht – mit Hinweis, wenn mein Zug sogar die Deckung wegnimmt. Merke: „Schau nach jedem Zug des Gegners zuerst: Was greift er an?“
  - **Schach/Schlagzug bringt nichts:** Mein Zug gibt Schach oder schlägt, aber die beste Antwort greift eine meiner Figuren an oder eine alte Drohung bleibt. „Geht verloren“ nur, wenn die Engine-Variante die Figur wirklich schlägt, sonst „bleibt angegriffen“.
  - **Hängende Figur** = angegriffen und ungedeckt **oder** von einer weniger wertvollen Figur angegriffen; der Text nennt den Fall.
  - **Besserer Zug rettet / deckt:** zieht die bedrohte Figur auf ein sicheres Feld und/oder deckt etwas, das sonst (oder nach meinem Zug) ungedeckt war – beides in einem Satz.
  - Allgemeiner Material-Satz nur, wenn keine konkrete Regel passt und die Fortsetzung wirklich mehr Material bringt als mein Zug.
  - **Merke-Satz widerspricht nie dem gespielten Zug** (z. B. kein „gib Schach“, wenn ich gerade Schach gegeben habe).
- **Automatischer Import:** Mit gespeichertem Namen holt die App beim Öffnen und beim Zurückkehren in den Tab (höchstens alle 10 Minuten) leise den aktuellen und letzten Monat; Meldung nur bei neuen Partien, Schalter auf der Import-Seite (Standard: an). Chess.com speichert die Monatsliste laut Server-Angabe nur 5 s zwischen; eine beendete Partie erscheint in der Regel nach wenigen Minuten (genaue Verzögerung nicht gemessen).
- **Chess.com-Konto (9.12.2026):** Einstellungen → „Chess.com-Konto“ (Name wird geprüft; ein unbekannter Name wird nicht übernommen, beim Übernehmen kommen gleich die letzten zwei Monate). Von diesem Konto holt der Import neue Partien; **Wertungskurve** (aktuelle Wertung, Bestwert, Veränderung) und **Spielstärke-Empfehlung** nutzen nur seine Partien. Partien früherer Konten bleiben gespeichert und zählen weiter für Analyse, Puzzles und Statistik. Ohne gespeichertes Konto zählen alle Chess.com-Partien (`src/chesscom/account.ts`).
- **Bewertungsbalken** links am Brett, **Bewertungskurve** unter der Zugliste (Gewinnchance Weiß, Fehler als Punkte, Tooltip, Klick springt zum Zug), Bewertungszahl darüber.
- **Zum ersten Fehler / Nächster Fehler** (Fehler und Patzer, ohne Ungenauigkeiten).
- Markierungsfarben mit dem Paletten-Prüfer abgestimmt: Patzer rot, Fehler orange, Ungenauigkeit **blau** (gelb/orange waren bei Rot-Grün-Schwäche kaum zu unterscheiden); zusätzlich immer ??/?/?!.

Ansicht: Brett + Zugliste zum Durchklicken (auch per Pfeiltasten / Wischen), Bewertungskurve, farbige Markierung der Fehler, Pfeil für den besten Zug, kurze Zusammenfassung oben („2 Patzer, 1 Figur eingestellt, 3 von 4 Fehlern in Zeitnot“).

## 4. Puzzles aus eigenen Fehlern

### Umsetzung Block 7 (Stand 12.11.2026)

- Ein Puzzle entsteht aus der Stellung **vor** jedem meiner Fehler und Patzer – automatisch, sobald eine Partie analysiert ist (auch nachträglich für schon analysierte Partien). Übersprungen: Stellungen mit Gewinnchance unter 10 % (war schon verloren) und doppelte Stellungen (gleiche FEN ohne Zugzähler).
- **Richtig:** der beste Zug und jeder Zug mit höchstens **3 Prozentpunkten** weniger Gewinnchance (geprüft mit Stockfish in derselben Tiefe). Begründung: deutlich unter der Grenze für eine Ungenauigkeit (5 Punkte), lässt aber Spielraum für das Rauschen der Engine. Matt setzen ist immer richtig.
- **Taktik über mehrere Züge:** Ist der beste Zug forcierend (Schach, Schlagen) oder führt er zu Matt, geht die Lösung weiter, solange meine Züge forcierend sind (höchstens 3 eigene Züge, bei Matt bis zum Matt); der Computer antwortet jeweils mit dem Zug der Engine-Variante. Ruhige beste Züge: nur ein Zug.
- Kein Hinweis-Knopf. Nach einem Fehlversuch darf ich noch einmal; danach kommt die Lösung. Am Ende: dieselbe Erklärung, Pfeile und „Beste Fortsetzung“ wie in der Analyse, Link zur Originalpartie.
- **Leitner:** neu = Kasten 0; richtig beim ersten Versuch → nächster Kasten (1/3/7/14/30 Tage), sonst Kasten 1 (morgen). Jeder Versuch steht in `attempts` (Zug, richtig/falsch, Versuch 1/2, Dauer).
- **Reihenfolge, ohne Tageslimit (seit 9.12.2026):** zuerst alle fälligen Wiederholungen (nur schon geübte Puzzles, älteste zuerst), dann **alle** neuen Puzzles – neueste Partie zuerst, innerhalb einer Partie in Zugreihenfolge (`trainingQueue`, `practiceQueue`). Vorher: 10 neue pro Tag, Patzer vor Fehlern; das Startbrett zeigte die älteste fällige Wiederholung und blieb so wochenlang gleich.
- **Startbrett** (Übersicht und Training): das neueste noch nie gesehene Puzzle, sonst die nächste Wiederholung; antippen startet genau diese Stellung (`#/training/fehler/<Puzzle-ID>`).
- **Entscheidung „Gegen Freund“:** Beim Start fragt die App „Wer bist du?“ (Spieler 1 / Spieler 2 / Keiner). Markierungen und Puzzles nur für die eigenen Züge; bei „Keiner“ keine Puzzles.

### Ursprünglicher Plan

- Jede Stellung **vor** einem Fehler oder Patzer wird ein Puzzle. Aufgabe: „Finde den besseren Zug.“
- **Richtig** ist der beste Engine-Zug **und** jeder Zug, der fast gleich gut ist (kleiner Verlust an Gewinnchance) – damit man nicht für gleichwertige Züge bestraft wird.
- Bei Taktiken (Matt, Figurengewinn) folgt die Lösung über mehrere Züge, der Computer antwortet jeweils.
- **Wiederholungssystem: Leitner-Kästen** (leicht nachvollziehbar):
  - 5 Kästen mit Abständen 1 / 3 / 7 / 14 / 30 Tage.
  - Richtig → einen Kasten weiter. Falsch → zurück in Kasten 1 (kommt morgen wieder).
  - Startseite zeigt „Heute fällig: 7 Puzzles“.
- Jeder Versuch wird protokolliert (für die spätere Statistik).


## 4b. Allgemeines Training: Lichess-Puzzles (Stand 12.11.2026)

- **Quelle:** Lichess-Puzzle-Datenbank (`database.lichess.org`, **CC0**), Stand 1.11.2026, ca. 6,2 Mio. Puzzles, 310 MB gepackt. Das Skript `scripts/lichess-puzzles.mjs` lädt die Datei einmalig nach `scripts/.cache/` (nicht im Repo), entpackt sie als Datenstrom (Node-eigenes zstd) und schreibt pro Thema eine Datei nach `src/data/lichess/` plus `meta.json` (Filter, Anzahl, Datum). Neu erzeugen: `node scripts/lichess-puzzles.mjs`.
- **Auswahl:** Puzzle-Rating 400–1800, Beliebtheit ≥ 85, mindestens 1000-mal gespielt, Rating-Abweichung ≤ 90 (verlässliches Rating). Pro Thema **300 Puzzles**, gleichmäßig über 100er-Stufen verteilt, innerhalb einer Stufe die meistgespielten. Jede Zugfolge mit chess.js geprüft. Einige Themen (z. B. Gefangene Figur, Hinlenkung, Ruhiger Zug) haben unter 700 kaum beliebte Puzzles – dort beginnt die Auswahl entsprechend höher.
- **Größe:** 14 Themen × 300 = 4200 Puzzles, zusammen **397 kB** (gepackt **185 kB**). Jedes Thema ist eine eigene Datei (ca. 28 kB, gepackt ca. 13 kB) und wird erst geladen, wenn es gebraucht wird.
- **Themen:** Hängende Figur, Gabel, Fesselung, Spieß, Abzugsangriff, Matt in 1, Matt in 2, Grundreihenmatt, Verteidigen, Gefangene Figur, Ruhiger Zug, Ablenkung, Hinlenkung, Umwandlung – jeweils mit kurzer Erklärung in einfacher Sprache (`src/training/themes.ts`).
- **Lichess-Format (geprüft an Puzzle 00008 und per Test für alle 4200):** Die FEN ist die Stellung **vor** dem Zug des Gegners; der erste Zug in „Moves“ ist der Zug des Gegners. Die App zeigt erst die FEN, spielt nach 0,7 s den Gegnerzug animiert vor (markiert als letzter Zug), danach beginnt meine Lösung; meine Züge stehen an Stelle 2, 4, 6 … von „Moves“, die Antworten des Gegners werden automatisch gespielt.
- **Bedienung wie bei „Meine Fehler“:** zwei Versuche, Pfeile (rot: mein erster falscher Zug, grün: Lösung), „Lösung zeigen“ zum Durchklicken. Richtig ist nur der Lösungszug – oder jeder Zug, der matt setzt (wie bei Lichess); keine Engine-Prüfung. Statt Partie-Link: Thema mit Erklärung. Link „Puzzles: Lichess, CC0“ unter dem Puzzle und auf der Trainingsseite.
- **Puzzle-Rating (vereinfachtes Elo):** erwartete Lösungschance E = 1 / (1 + 10^((Puzzle − ich)/400)); neues Rating = alt + K · (Ergebnis − E). Ergebnis: im ersten Versuch gelöst 1, im zweiten 0,5, nicht gelöst 0. K = 40 für die ersten 15 Puzzles, danach 20. Untergrenze 100. **Startwert:** letzte Chess.com-Wertung (Rapid, sonst Blitz, Bullet, Täglich) **+ 400**, begrenzt auf 600–1800; ohne Chess.com-Partien 1000. Begründung: Puzzle-Ratings liegen im Anfängerbereich deutlich über Partie-Ratings; das Rating findet in den ersten Puzzles schnell zum eigenen Niveau. Gespeichert in `settings` (Schlüssel `puzzleRating`), Versuche in `attempts` mit `lichess:<ID>` – beides im Backup, kein neues Datenbankschema.
- **Auswahl passend zum Rating:** zufällig unter den noch nie gespielten Puzzles im Fenster ±100 um mein Rating; ist dort nichts, wird das Fenster verdoppelt. Sind alle gespielt, darf eines wiederkommen.
- **„Passend zu meinen Schwächen“:** Pro Puzzle wird ein Thema nach Gewicht gezogen. 80 % der Gewichte kommen aus meinen Fehlerarten (aus der Analyse), 20 % gleichmäßig auf alle 14 Themen (je ca. 1,4 %), damit keines ganz verschwindet. Ohne passende Fehler: alle gleich.
- **Zuordnung mit Anteilen (überarbeitet 12.11.2026):** Jede Fehlerart verteilt ihre Anzahl nach festen Anteilen auf passende Themen. So folgt das Training ungefähr dem Anteil meiner Fehlerarten. Themen ohne klaren Bezug zu einer erkannten Fehlerart (Fesselung, Spieß, Gefangene Figur, Ablenkung, Hinlenkung, Umwandlung) bekommen nur den Grundanteil.

| Fehlerart (Analyse) | Themen (Anteil) | Warum |
|---|---|---|
| Material eingestellt | Hängende Figur 50 %, Gabel 25 %, Abzugsangriff 25 % | Material geht meist durch eine hängende Figur verloren, sonst durch einen Doppelangriff |
| Figur oder Bauer ungedeckt gelassen | Hängende Figur 50 %, Verteidigen 50 % | Ungedecktes sehen und rechtzeitig decken |
| Drohung übersehen | Verteidigen 50 %, Gabel 25 %, Abzugsangriff 25 % | Drohungen abwehren; die häufigsten Drohungen sind Doppelangriffe |
| Matt zugelassen | Matt in 1, Matt in 2, Grundreihenmatt, Verteidigen je 25 % | Mattmuster kennen, um sie beim Gegner zu sehen, und rechtzeitig abwehren |
| Matt übersehen | Matt in 1 40 %, Matt in 2 40 %, Grundreihenmatt 20 % | eigene Matts finden |
| Gabel übersehen | Gabel 100 % | gleiches Muster |
| Schach oder Schlagzug ohne Wirkung | Ruhiger Zug 100 % | der stärkste Zug ist oft kein Schach/Schlagzug |
| Stellungsfehler (ohne klare Taktik) | – | kein Taktik-Thema |

**Beispiel – mein Fehlerprofil** (Material eingestellt 95, ungedeckt 70, Drohung übersehen 51, Matt zugelassen 42; zusammen 258 = 37 % / 27 % / 20 % / 16 %): Hängende Figur **27 %**, Verteidigen **23 %**, Gabel **13 %**, Abzugsangriff **13 %**, Matt-Themen zusammen **14 %** (je ca. 4,7 %), die übrigen 7 Themen zusammen **10 %** (je 1,4 %). Geprüft in `tests/unit/lichess.test.ts`.

- **Adressen:** `#/training` (Übersicht beider Arten), `#/training/fehler` (Tagesziel), `#/training/mehr` (Weiter üben), `#/training/allgemein/schwaechen` bzw. `#/training/allgemein/<Thema>`.

## 4c. Brettpartien schnell eintragen (Schritt 12, Stand 13.11.2026)

Ziel: Partien am echten Brett (Schülerliga, Freunde, Turnier), die nicht mitgeschrieben werden, direkt danach am iPhone in ca. 30 Sekunden festhalten.

- **Knopf „Brettpartie eintragen“** auf der Übersicht (unter „Letzte Partien“, bei leerer App im Willkommens-Bereich) und auf der Partien-Seite. Adresse `#/brett` (neu) bzw. `#/brett/<id>` (bearbeiten).
- **Felder als Antipp-Knöpfe:** Ergebnis (Sieg/Remis/Niederlage) und meine Farbe sind Pflicht, alles andere optional. Datum: „Heute“ (Standard), „Gestern“ oder Kalender. Gegner: Name mit Vorschlägen aus früheren Brett-Einträgen (zuletzt gespielte zuerst). Anlass: Schülerliga / Mit Freunden / Turnier / Sonstiges (Standard = Anlass des letzten Eintrags). Wo entschieden: Eröffnung / Mittelspiel / Endspiel. Hauptgründe (Mehrfachauswahl). Notiz. Speichern-Knopf bleibt am Handy über der Navigationsleiste sichtbar. Schnellster Weg: Ergebnis + Farbe + Speichern = 3 Antipper.
- **Optional „Züge einfügen (PGN)“:** deutsche (K D T L S), englische (K Q R B N) **oder gemischte** Schreibweise (`src/chess/pgnInput.ts`). Jeder Zug wird einzeln erkannt und umgewandelt – eindeutig, weil D/T/L/S nur deutsch und Q/R/N/B nur englisch vorkommen und Linien klein geschrieben sind. Umgewandelt werden Figurenzüge (`Sf3`, `Lxc6+`, `S1d2`, Schlagen auch mit „:“) und Umwandlungen (`e8=D`, `e8D` → `e8=Q`); Bauernzüge bleiben, Rochade mit Null oder O (`0-0`, `O-O-O`) wird zu `O-O`/`O-O-O`. Kopfzeilen, Kommentare (z. B. `%clk`), Varianten, Bewertungszeichen und Ergebnis stören nicht. Gespeichert wird englisch (wie Chess.com-Partien), angezeigt wie überall deutsch. Ist ein Zug nicht möglich, nennt die Meldung Zugnummer, Farbe und den Zug wie eingegeben („Zug 2 … Sf5 (Schwarz) ist in dieser Stellung nicht möglich.“). Mit Zügen läuft die Partie durch die normale Analyse, es entstehen Puzzles, und nach dem Speichern öffnet sich die Analyse-Ansicht.
- **Speicherung:** in der Tabelle `games` mit `source: 'brett'`, `mode: 'board'` und dem Zusatzfeld `board` (`occasion`, `decidedIn`, `reasons`, `note`). Ohne Züge: `pgn` leer, `plies` 0 – die Analyse-Warteschlange überspringt solche Einträge und zählt sie nicht mit. Kein neues Datenbankschema; wird wie jede Partie mit dem Konto synchronisiert und ist im Backup.
- **Partienliste:** Abzeichen „Brett“, Anlass statt Zeitklasse, Filter Quelle „Brett“. Ein Eintrag ohne Züge öffnet direkt das Formular; mit Zügen die Analyse (dort „…“ → „Brett-Eintrag bearbeiten“, Anlass und Gründe unter der Überschrift).
- **Bearbeiten und Löschen:** gleiches Formular. Ändern sich Züge oder Farbe, werden Analyse und Puzzles der Partie verworfen und neu berechnet. Löschen (mit Rückfrage) entfernt Eintrag, Analyse und Puzzles; die Löschung wird abgeglichen.
- **Code:** `src/db/boardGames.ts` (Aufbau, Speichern, Löschen, Gegner-Vorschläge, Zuordnung), `src/pages/BoardEntryPage.tsx`. Tests: `tests/unit/boardGames.test.ts`, `tests/unit/pgnInput.test.ts` (Schreibweisen), Sync zweier Geräte in `tests/unit/sync.test.ts`, `tests/e2e/brett.spec.ts` (Mac und Handy).

**Zuordnung der Gründe zu den Fehlerarten** (für Block 9; `REASON_MAPPING` und `boardFindings()` in `src/db/boardGames.ts`). `boardFindings()` liefert je Grund einen eigenen Fehler mit denselben Feldern wie ein Fehler aus der Analyse (Fehlerart, Phase, Zeitnot), damit die Statistik beide Quellen zusammenzählen kann:

| Grund (Brett) | Fehlerart (Analyse, `errorType`) | Phase | Bemerkung |
|---|---|---|---|
| Figur eingestellt | Material eingestellt (`pieceTaken`) | „Wo entschieden“ | |
| Drohung übersehen | Drohung übersehen (`threatMissed`) | „Wo entschieden“ | |
| Matt übersehen | Matt übersehen (`mateMissed`) | „Wo entschieden“ | |
| Matt zugelassen | Matt zugelassen (`mateAllowed`) | „Wo entschieden“ | |
| Eröffnung schlecht | Stellungsfehler (`other`) | immer Eröffnung | |
| Endspiel nicht gewusst | Stellungsfehler (`other`) | immer Endspiel | |
| Zeitnot | – (keine eigene Fehlerart) | – | markiert alle Fehler dieses Eintrags als „in Zeitnot“; allein gewählt = ein Fehler `other` in Zeitnot |
| Gegner hat Fehler gemacht | – | – | kein eigener Fehler |
| Gut gespielt | – | – | kein eigener Fehler |

Regeln für die Statistik: Brett-Einträge zählen **Partien** mit Gründen, nicht einzelne Züge – in Block 9 getrennt ausweisen („aus Brettpartien“) oder je Partie gewichten. Hat ein Brett-Eintrag Züge **und** eine fertige Analyse, zählen die Fehler aus der Analyse; die Gründe bleiben als eigene Einschätzung erhalten (nicht doppelt zählen). „Gabel übersehen“, „ungedeckt gelassen“ und „Schach/Schlagzug ohne Wirkung“ gibt es nur aus der Analyse.

## 4d. Statistik (Block 9, Stand 13.11.2026)

Ziel: ein ehrlicher Schachberater, der meine Selbsteinschätzung mit meinen echten Daten vergleicht. Seite **„Statistik“** in der Navigation (am iPhone als fünfte von sechs Kacheln in der unteren Leiste), Adresse `#/statistik`.

**Grundregeln (Ehrlichkeit):** Jede Zahl steht mit der Anzahl Partien (bzw. Züge) da. Unter **10 Partien** in einer Gruppe gibt es **kein Urteil**, sondern „noch zu wenig Daten“ mit dem Hinweis, wie viele fehlen. In Tabellen sind Gruppen unter 10 Partien grau („Einzelfälle, noch keine Aussage“). Zahlen kommen nur aus der Engine-Analyse; Brettpartien ohne Züge fließen nur als **eigene Angabe** und getrennt gekennzeichnet ein.

**Filter oben:** Zeitraum „Letzte 4 Wochen“ (Standard) oder „Alles“ (wird pro Gerät gemerkt), Zeitklasse (nur vorhandene).

**Oben: „Deine Einschätzung gegen die Daten“** – jede Vermutung als Zitat mit Urteil (Spielstein-Symbol: voll = stimmt, halb = teilweise, Ring = stimmt nicht, gestrichelt = noch zu wenig Daten), einem Satz mit Zahlen, den geprüften Teilaussagen (ja/nein), Balken mit Anzahl Partien und einer Übung.

| Vermutung (Vorlage) | Was geprüft wird | Mindestdaten |
|---|---|---|
| Farbe („Mit Weiß spiele ich besser“) | (1) Punkte-Quote mit dieser Farbe ≥ 10 Prozentpunkte höher; (2) Patzer pro Partie klar niedriger | je Farbe 10 analysierte Partien |
| Wo ich verliere („… eher im Endspiel, manchmal früher durch Übersehen“) | (1) Die Phase ist die häufigste Phase des **entscheidenden Fehlers** in Niederlagen und hat ≥ 40 %; (2) optional: ≥ 50 % der entscheidenden Fehler in früheren Phasen sind „Übersehen“ (Drohung übersehen, ungedeckt gelassen, Gabel, Material eingestellt, Matt zugelassen/übersehen) | 10 analysierte Niederlagen |
| Zeitnot („In Zeitnot mache ich mehr Fehler“) | Fehler + Patzer pro Zug (1) bzw. Patzer pro Zug (2) unter 10 % Restzeit mindestens 1,5-mal so hoch **und** 3 Prozentpunkte über sonst; nur Partien mit Uhr | 10 Partien mit Zügen in Zeitnot |
| Eröffnung („Französisch liegt mir, aber als Schwarz verliere ich dort oft Material“) | Eröffnung mit dieser Farbe gegen meine **anderen** Partien mit dieser Farbe: (1) Punkte-Quote ≥ 10 Prozentpunkte höher (bzw. niedriger bei „liegt mir nicht“); (2) optional: Fehler mit Materialverlust (Figur eingestellt/ungedeckt/Gabel) pro Partie klar höher | je Gruppe 10 analysierte Partien |
| Fortschritt („Seit ca. 2 Wochen werde ich besser“) | Letzte N Tage gegen davor: (1) Patzer pro Partie klar niedriger; (2) Genauigkeit ≥ 3 Punkte höher | je 10 analysierte Partien; fehlt ein „Davor“, Hinweis auf „Alles“ |

**Urteils-Regel:** alle Teilaussagen gestützt → „stimmt“, manche → „teilweise“, keine → „stimmt nicht“ (auch wenn es einfach keinen klaren Unterschied gibt). „Klar niedriger“ bei Pro-Partie-Werten = mindestens 0,25 und 20 % weniger. Die Schwellen sind bewusst grob: Bei wenigen Dutzend Partien sind kleinere Unterschiede Zufall. Code: `src/stats/hypotheses.ts` (`THRESHOLDS`, `verdictOf`, `evaluate`).

**Entscheidender Fehler** (nur Niederlagen): mein **erster** Fehler oder Patzer, nach dem meine Gewinnchance bis zum Ende **nie wieder über 50 %** stieg (Kurve aus allen Halbzügen, Gegnerzüge umgerechnet). Keiner gefunden = „ohne einzelnen entscheidenden Fehler“ (z. B. Zeit überschritten in guter Stellung, viele kleine Ungenauigkeiten). Phase und Fehlerart kommen aus der Analyse (`src/stats/accuracy.ts`, `decisiveError`).

**Genauigkeit, ursprünglich nach der Lichess-Formel** (seit Block E2 an Chess.com angeglichen, s. 4e; Quelle: Lichess-Quellcode, Stand master am 13.11.2026: `lichess-org/lila` → `modules/analyse/src/main/AccuracyPercent.scala`; `lichess-org/scalachess` → `core/src/main/scala/eval.scala` (WinPercent); `lichess-org/scalalib` → `lila/src/main/scala/Maths.scala` (Mittelwerte)):
- Gewinnchance jeder Stellung: `50 + 50 · (2 / (1 + e^(−0,00368208 · cp)) − 1)`, cp auf ±1000 begrenzt, Matt = ±1000.
- Genauigkeit eines Zugs: `103,1668 · e^(−0,04354 · Verlust) − 3,1669 + 1` („+1 Unsicherheitsbonus“), begrenzt auf 0–100; kein Verlust = 100.
- Gewicht eines Zugs: Standardabweichung der Gewinnchancen im gleitenden Fenster (Größe (Stellungen − 1) / 10, zwischen 2 und 8), begrenzt auf 0,5–12.
- Partie: Mittel aus gewichtetem Mittel und harmonischem Mittel (Werte unter 1 zählen als 1). Umsetzung `gameAccuracy()` in `src/stats/accuracy.ts`. Da wir mit Tiefe 16 rechnen (Lichess-Server tiefer), weichen die Werte von Lichess/Chess.com etwas ab.

**Eröffnungen:** freie Liste **`lichess-org/chess-openings`** (Lizenz geprüft: **CC0-1.0**, gemeinfrei; 3 865 Einträge). `node scripts/openings.mjs` erzeugt `src/data/openings.json` (≈ 260 kB, gzip ≈ 37 kB, wird erst mit Statistik/Training/Einstellungen geladen): Stellung (FEN ohne Zugzähler) → Familie und ECO-Code → Familie. Familie = Name vor dem Doppelpunkt, ohne „Accepted/Declined“ (außer beim Damengambit). Chess.com: aus dem **ECO-Header**; bei Sammelcodes mit mehr als drei Familien (A00, A04, A40, A41, A45, A46, A48, A50, B00, B07, C20, C40, C44, E60 – z. B. A00 = alle ungewöhnlichen ersten Züge) und ohne Header entscheiden die Züge. App- und Brettpartien mit Zügen: tiefste Stellung der ersten 40 Halbzüge, die in der Liste steht (erkennt Zugumstellungen). Häufige Familien mit deutschem Namen (`GERMAN` in `src/stats/openings.ts`), sonst englisch.

**Darunter Einzelheiten:** Farbe (Partien, Punkte, S/R/N, Patzer und Fehler pro Partie, Genauigkeit, häufigste Fehlerart) · Spielphase (Fehlerquote je Phase, entscheidende Fehler; Brettpartien mit „Wo entschieden“ als eigene Zeile) · Zeitnot (Fehlerquote nach Restzeit: unter 10 %, 10–25 %, 25–50 %, über 50 %) · Eröffnungen (je Farbe: Partien, Punkte-Quote, Patzer pro Partie, häufigste Fehlerart, „Üben“) · Fortschritt (Patzer pro Partie und Genauigkeit je Kalenderwoche ab Montag als Linie, Partien je Woche darunter) · Zeitklassen im Vergleich und **Chess.com gegen Brett** (Anteil Partien mit Material eingestellt / Drohung übersehen / Matt übersehen / Matt zugelassen / Fehler in Zeitnot; Brett nur aus den eingetragenen Gründen, klar als eigene Einschätzung gekennzeichnet). Am Handy werden Nebenspalten ausgeblendet.

**Jede Erkenntnis führt zu einer Übung:** z. B. „Übe Puzzles aus dem Mittelspiel“, „Übe Puzzles aus deinen Französisch-Partien“, „Übe Puzzles aus deinen Schwarz-Partien“, „Übe Puzzles aus Zeitnot-Stellungen“. Ziel ist das neue gefilterte Training `#/training/auswahl?phase=…&eroeffnung=…&farbe=…&zeitnot=1`: fällige Wiederholungen zuerst, dann neue, dann schon geübte (niedrigster Kasten zuerst); Leitner-Planung wie sonst. Auf der Trainingsseite steht dafür der Bereich **„Meine Fehler gezielt üben“** (Phase, Farbe, Eröffnung mit Anzahl, Zeitnot). Code: `src/training/filter.ts`, `src/components/PuzzleFilter.tsx`.

**Vermutungen bearbeiten:** Einstellungen → „Deine Vermutungen“ (Bearbeiten, Löschen, eigene aus fünf Vorlagen mit Einstellungen und eigenem Text anlegen, Vorschläge übernehmen). Gespeichert in `settings` unter `hypotheses` (synchronisiert, im Backup). Ohne gespeicherte Liste startet der Chess.com-Name `niklasehren` mit den fünf eigenen Vermutungen, **Freunde starten leer mit den fünf als Vorschlägen**.

**Erste Ergebnisse mit meinen echten Daten** (105 Chess.com-Partien, alle mit Tiefe 16 analysiert, 13.11.2026; „letzte 4 Wochen“ = 77 Partien ab 6.11.):
- Weiß: 45 % Punkte (41 Partien), Schwarz 46 % (36); Patzer 3,8 gegen 3,2 → **stimmt nicht** (über „Alles“: 52 % gegen 42 %, aber mehr Patzer mit Weiß → ebenfalls stimmt nicht).
- Entscheidender Fehler in 37 Niederlagen: Eröffnung 21, Mittelspiel 11, Endspiel 3; vor dem Endspiel 27 von 32 Übersehen → **teilweise** (das „Übersehen“ stimmt, das Endspiel nicht).
- Zeitnot: 18 % Fehler pro Zug (102 Züge, 10 Partien) gegen 15 % sonst → **stimmt nicht**.
- Französisch mit Schwarz: 1 Partie → **noch zu wenig Daten**.
- Seit 2 Wochen besser: im 4-Wochen-Zeitraum kein „Davor“ → **noch zu wenig Daten**; über „Alles“ (gegen Februar/März) 3,5 gegen 3,5 Patzer, 66 % gegen 65 % → stimmt nicht.

Tests: `tests/unit/stats.test.ts` (entscheidender Fehler, Phasen, Zeitnot-Quote, Eröffnungszuordnung inkl. Sammelcodes und Zugumstellung, Genauigkeit, Urteils-Regeln inkl. „zu wenig Daten“, Filter, Adresse, Puzzle-Filter), `tests/e2e/statistik.spec.ts` (Mac und Handy: Urteile mit erfundenen analysierten Partien, Filter, Aktion → gefiltertes Training, Trainingsfilter, Vermutungen eines Freundes anlegen/bearbeiten/löschen).

---

## 4e. Partiebericht (Block C, Stand 9.12.2026)

Jede analysierte Partie (Chess.com, gegen den Computer, gegen Freunde, Brett) bekommt im Reiter **„Bericht“**:
- **Genauigkeit beider Spieler** – Gewinnchance je Stellung aus der Bewertung (Lichess-Kurve), je Zug 103,17·e^(−0,10·Verlust) − 3,17 (0–100), Partie = 80 % einfaches + 20 % harmonisches Mittel; an Chess.com angeglichen in Block E2 (`src/stats/accuracy.ts`, s. unten).
- **Zugkategorien mit Anzahl für beide Spieler** (`src/analysis/labels.ts`, eigene Regeln – Chess.com legt seine nicht offen; Verlust = Prozentpunkte Gewinnchance, Tiefe 16): Buch (Stellung in der Eröffnungsliste, ab dem 1. Zug ununterbrochen) · Bester Zug (Engine-Zug) · Ausgezeichnet (≤ 2) · Gut (< 5) · Ungenauigkeit / Fehler / Patzer (≥ 5 / 10 / 15, wie bisher) · Brillant (bester oder fast bester Zug mit Opfer ≥ 2 Bauerneinheiten laut Engine-Variante, danach ≥ 45 %, vorher < 80 %) · Verpasste Chance (Gegner hat gerade Fehler/Patzer gemacht, mein Fehler gibt nur dieses Geschenk zurück) · Sehr gut folgt in Block D.
- **Eröffnung mit vollem Namen** aus der freien Liste lichess-org/chess-openings (CC0), Familie auf Deutsch, erkennt Zugumstellungen; auch im Kopf der Partie. Daten: `src/data/openingBook.json` (erzeugt mit `node scripts/opening-book.mjs`, ≈ 93 kB gepackt, nur bei Bedarf geladen).
- Neue Analysen bekommen den Bericht sofort; ältere werden nach dem Start im Hintergrund nachgetragen (`labelsVersion`). Klassen für Statistik und Puzzles bleiben unverändert.
- **Sehr gut (Block D):** Engine-Zug, und der zweitbeste Zug (Stockfish MultiPV 2, gleiche Tiefe) wäre ≥ 10 Punkte schlechter gewesen; danach ≥ 30 %; kein einfaches Zurückschlagen. Nachgerechnet nur dort, wo der Engine-Zug gespielt wurde (`src/analysis/alternatives.ts`), direkt nach der Analyse; ältere Analysen bekommen es im Hintergrund, wenn sonst nichts zu tun ist (neueste zuerst, pausierbar). In Testpartien 0–2 je Spieler und Partie.
- **Schlüsselmomente (Block D):** bis zu 2 gute Züge (Brillant, Sehr gut) plus die Fehler mit dem größten Verlust, höchstens 6, anklickbar; Bewertungskurve weiter im Reiter „Verlauf“.
- **Spielstärke aus den letzten Partien (statt Elo pro Partie, Entscheidung 9.12.2026):** Übersicht → „Spielstärke aus deinen Partien“. Mittlere Genauigkeit meiner letzten bis zu 20 analysierten Partien (alle Konten und Quellen, je ≥ 10 eigene Züge), ab 10 Partien. Vergleich mit der Kurve „Chess.com-Rapid-Wertung → mittlere Genauigkeit“ aus 1280 Lichess-Partien (2560 Seiten), gemessen genau wie die App-Analyse (Tiefe 16, ganze Partie; `scripts/calibrate/strength-fit.mjs` → `src/stats/strengthCurve.json`): Mit der angepassten Formel (Block E2, neu gemessen 10.12.2026): Genauigkeit ≈ 63,3 + 0,00599 · Elo, also 1 Punkt ≈ 167 Elo (vorher 65,2 + 0,00884 · Elo, 113 Elo). Ungenauigkeit = Streuung der eigenen Genauigkeiten / √n plus ±156 Elo Kurvenfehler; bei 20 Partien typisch ±400, bei 10 ±550 (eine Standardabweichung; vorher ±300–350 bzw. ±450 – die neue Formel trennt die Stufen weniger stark). Pro Partie keine Elo (Genauigkeit einer Partie streut um ±10 Punkte ≈ ±1700 Elo), nur die Genauigkeit. Außerhalb 160–2150: „unter 200“/„über 2150“.

### Genauigkeit gegen Chess.com (Block E1, Stand 10.12.2026)

Anlass: Die Genauigkeit wirkte zu großzügig. Gemessen mit `node scripts/accuracy-compare.mjs <Konto> …`: holt alle Partien der Konten über die öffentliche Chess.com-API, behält die, für die Chess.com eine Genauigkeit liefert (nur von Chess.com ausgewertete Partien), und rechnet sie wie die App (Stockfish 19 lite, Tiefe 16, `gameAccuracy()`); Bericht in `scripts/.cache/accuracy/report.md`.

Ergebnis mit beiden eigenen Konten: 59 von 247 Partien haben eine Chess.com-Genauigkeit (118 Seiten, fast alle Rapid).
- **Im Mittel kaum höher, im Median schon:** unsere − Chess.com = +1,6 (95-%-Bereich −0,6 … +3,9), Median +4,1; wir liegen bei 66 % der Seiten höher.
- **Großzügig vor allem bei schwachen Partien:** Chess.com unter 60 → wir +5,2 (+0,8 … +9,5); 60–70 +2,1; 70–80 −0,4; 80–90 −3,7; über 90 +1,3.
- **Große Streuung je Partie:** mittlere Abweichung 10,4 Punkte, Korrelation nur 0,68. In beide Richtungen bis über 20 Punkte. Beispiel: ein einzelner Patzer in einer kurzen, sonst guten Partie → wir 43, Chess.com 86 (das harmonische Mittel bestraft einen Patzer stark); langsames Abrutschen ohne einzelnen großen Fehler → wir 57, Chess.com 31 (bei uns zählen ruhige Phasen wenig).
- **Die Rechentiefe erklärt es nicht:** 30 Partien mit Tiefe 20 statt 16 → Abweichung +3,4 statt +3,9, Streuung gleich.

### Angepasste Genauigkeit (Block E2, Stand 10.12.2026, Entscheidung 10.12.2026)

An denselben 59 Partien wurden Varianten geprüft (Steilheit k der Zug-Genauigkeit, „+1 Unsicherheitsbonus“ ja/nein, Gewichtung nach Spannung ja/nein, Anteil harmonisches Mittel), ausgewählt mit Kreuzvalidierung (20 zufällige Teilungen in Hälften: Formel an einer Hälfte gewählt, an der anderen gemessen).
- **Gewählt:** Zug-Genauigkeit `103,17 · e^(−0,10 · Verlust) − 3,17` (0–100, kein Bonus); Partie = 80 % einfaches Mittel + 20 % harmonisches Mittel (Werte unter 1 zählen als 1), ohne Gewichtung nach Spannung (`src/stats/accuracy.ts`).
- **Ergebnis:** mittlere Abweichung zu Chess.com 5,7 statt 10,4 Punkte (Kreuzvalidierung 6,0 statt 10,4), im Mittel +1,3. Die Beispiele oben: ein einzelner Patzer zieht eine sonst gute Partie nicht mehr unter 75; langsames Abrutschen ohne großen Fehler fällt deutlich (jeder Zug mit Verlust zählt voll).
- **Folgen:** `LABELS_VERSION` 2 → gespeicherte Genauigkeiten werden im Hintergrund neu berechnet. Spielstärke-Kurve neu gemessen (s. 4e). Die Bot-Kalibrierung vergleicht Genauigkeiten und wird in Block F mit der neuen Formel neu vermessen.
- Texte in der App sprechen nicht mehr von der „Lichess-Formel“, sondern von einer an Chess.com angeglichenen Formel (±6 Punkte im Mittel).

## 4f. Partieanalyse Zug für Zug (Block G, Stand 10.12.2026)

Aufbau wie ein „Game Review“, im Klubhaus-Design (keine fremden Logos, Figuren oder Farben). Eine analysierte Partie öffnet jetzt mit dem Reiter **„Bericht“**; aus der Fehlerliste (Sprung zu einem Halbzug) weiter mit „Fehler“.
- **Übersicht** (`src/components/GameReport.tsx`): beide Spieler mit Farbstein, Name, Wertung; Genauigkeit groß, eigene Seite mit Messing-Rahmen. Darunter die Kategorien in fester Reihenfolge (`REVIEW_ORDER` in `labels.ts`): Brillant, Sehr gut, Bester Zug, Ausgezeichnet, Gut, Buch, Ungenauigkeit, Fehler, Verpasst, Patzer, je Seite die Anzahl (0 gedämpft). Knopf **„Partieanalyse starten“** bleibt am Mac unten sichtbar (klebt am Rand der Seitenspalte), darunter Schlüsselmomente und Eröffnung. Keine Elo pro Partie.
- **Symbole** (`src/components/MoveLabelIcon.tsx`): runde Plakette mit Zeichen, Bedeutung nie nur über die Farbe: !! Brillant (Messing), ! Sehr gut (dunkles Waldgrün), ★ Bester Zug (Waldgrün), ✓ Ausgezeichnet (hellgrün), Daumen Gut (Grau), Buch (Papierbraun), ?! Ungenauigkeit (Blau), ? Fehler (Orange), ✕ Verpasst (Pflaume), ?? Patzer (Rot). Feste Farben in hell und dunkel; geprüft: Zeichen auf Plakette Kontrast ≥ 4,5, Paare, die sich bei Farbschwäche ähneln, haben verschiedene Zeichen. Dieselbe SVG für Liste, Zugleiste und Brett.
- **Zug für Zug** (`src/pages/GameViewPage.tsx`, Zustand `review`):
  - **Kommentar-Blase** über dem Brett: Symbol, „Df1 ist ein Patzer“, Bewertung als Zahl (Sicht Weiß), dazu höchstens zwei kurze Sätze aus `src/analysis/reviewComment.ts`. Eigene schlechte Züge: erster Satz der bestehenden Erklärung plus Änderung der Gewinnchance. Züge des Gegners und neutrale Ansicht („Gegen Freund“): nur belegte Fakten (Matt zugelassen/übersehen, Material laut Engine-Variante ≥ 1 Bauer, besserer Zug). Gute Züge: feste Sätze je Kategorie.
  - **Brett:** Stellung nach dem Zug, Plakette oben rechts auf dem Zielfeld (chessground `customSvg`), grüner Pfeil = besserer Zug, roter Pfeil = stärkste Antwort (bei Ungenauigkeit, Fehler, Patzer, Verpasst), Bewertungsbalken.
  - **Zugleiste** unten (`src/components/ReviewMoveStrip.tsx`): waagerecht scrollbar, Symbole an den Zügen, aktueller Zug in der Mitte, ‹ › und Pfeiltasten.
  - **Knöpfe:** *Nochmal* (Stellung davor, selbst ziehen; richtig = Engine-Zug oder höchstens 3 Punkte Verlust wie bei den Puzzles, `judgeTry`), *Anzeigen* (Antwort des Gegners als Variante), *Bester Zug* (bessere Fortsetzung als Variante), *Nächster* (am Ende „Fertig“ → Übersicht). Bei guten Zügen (Brillant, Sehr gut, Bester Zug, Buch) sind die ersten drei aus. „Übersicht“ führt zurück; die Reiter Fehler, Züge, Verlauf bleiben.
- Der Startknopf nutzt die Hauptfarbe der App (Messing) statt Waldgrün, damit er wie alle anderen Hauptknöpfe aussieht.

Tests: `tests/unit/reviewComment.test.ts` (Sätze je Kategorie, eigene/gegnerische/neutrale Sicht, keine Aussage ohne Beleg, Prüfung bei „Nochmal“), `tests/e2e/review.spec.ts` (Mac und Handy: Zählungen und Reihenfolge, Blase, Plakette am Brett, Pfeile, Nochmal falsch → richtig, Anzeigen, Bester Zug, Zugleiste, Pfeiltasten, zurück zur Übersicht; Bildschirmfotos).

## 5. Datenmodell (IndexedDB)

Von Anfang an so angelegt, dass es später zu Supabase passt (eindeutige IDs, Zeitstempel, Feld für Benutzer).

| Tabelle | Inhalt |
|---|---|
| `games` | ID, Datum, Quelle (`app` / `chesscom` / `brett`), Modus (gegen Computer / gegen Freund am selben Gerät / am Brett), bei Brettpartien `board` (Anlass, wo entschieden, Gründe, Notiz), Spielernamen, meine Farbe, Gegner-Stärke, Bedenkzeit, Ergebnis, Abbruchgrund, **PGN mit Restzeit pro Zug** (Standard-Format `{[%clk 0:14:32]}`, wie Lichess/Chess.com) |
| `analyses` | Partie-ID, Engine-Version, Tiefe, pro Zug: Bewertung, bester Zug, Klasse, Phase, Merkmale (Figur eingestellt, Matt übersehen, Zeitnot) |
| `puzzles` | ID, Partie-ID, Stellung (FEN), Lösung(en), Thema/Merkmale, Leitner-Kasten, nächster Fälligkeitstag |
| `attempts` | Puzzle-ID, Datum, richtig/falsch, benötigte Zeit |
| `settings` | Letzte Bedenkzeit, Stärke, Farbe, Brett-Design |

Datensicherung: Export/Import aller Daten als Datei (wichtig, weil Browser-Daten z. B. beim Löschen des Verlaufs verloren gehen können).

Seit Schritt 13 (Dexie-Version 4) trägt jede Zeile zusätzlich `updatedAt` (Änderungszeit, ms) und `dirty` (noch hochzuladen, indiziert); Löschungen stehen bis zum Hochladen in `tombstones`. Auf dem Server hat jede der fünf Tabellen die Spalten `user_id`, `id`, `data` (der lokale Datensatz als JSON), `updated_at`, `deleted`, `synced_at`.

## 5b. Konten und Synchronisierung (Schritt 13, Stand 12.11.2026)

- **Supabase-Projekt „Schach“**, Region **Frankfurt (eu-central-1)**, Gratis-Plan. Datenbank-Struktur als Migrationen in `supabase/migrations/`, Auth-Einstellungen in `supabase/config.toml` (`npx supabase db push --remote`, `npx supabase config push`), Edge Function `supabase/functions/login`. Die CLI ist per Browser-Login verbunden (`npx supabase login` in einem echten Terminal), kein Token im Repo.
- **Schlüssel:** In der App stehen nur Projekt-URL und der öffentliche `sb_publishable_…`-Schlüssel (`src/sync/config.ts`). Der geheime Schlüssel existiert nur auf dem Supabase-Server (Umgebungsvariable der Edge Function) – nicht im Code, nicht bei GitHub, nicht im Browser.
- **E-Mails – geprüft:** Ohne eigenen Mail-Server verschickt Supabase seit 26.9.2024 nur an Mitglieder des eigenen Supabase-Teams (höchstens 2 pro Stunde). Deshalb **ohne E-Mail-Versand**: Bestätigungs-Mail aus, Freigabe per **Einladungscode**, „Passwort vergessen“ über den Admin.
- **Nur eingeladene Personen:** Tabelle `invites` (E-Mail + Code als bcrypt-Hash, nur über Admin-Funktionen erreichbar). Der Auth-Hook „Before User Created“ (Gratis-Plan) lehnt jede Registrierung ohne passende E-Mail + Code ab, prüft den Benutzernamen (3–30 Zeichen, eindeutig ohne Rücksicht auf Groß-/Kleinschreibung) und gibt eine deutsche Meldung zurück. Ein Trigger entfernt den Code aus den Benutzerdaten, legt das Profil an und markiert die Einladung als benutzt (nur einmal nutzbar).
- **Login** mit Benutzername oder E-Mail + Passwort (mindestens 8 Zeichen). Bei Benutzername schlägt die Edge Function `login` die E-Mail auf dem Server nach und meldet an – die E-Mail verlässt den Server nie, Fehlermeldung immer gleich („Benutzername/E-Mail oder Passwort falsch.“).
- **Admin** (Tabelle `admins`): E-Mail freigeben → Code wird einmal angezeigt (mit fertiger Nachricht zum Kopieren), Freigaben ansehen/entfernen, vorläufiges Passwort setzen. Alles in **Einstellungen → „Freunde einladen“** (nur für Admins sichtbar).
- **Row Level Security** auf allen Tabellen: jeder liest/ändert/löscht nur Zeilen mit seiner `user_id`; ohne Anmeldung kein Zugriff. Bewiesen im Live-Test (`tests/live/supabase.test.ts`): Benutzer B kann die Daten von A weder lesen noch ändern, löschen oder eine Zeile mit A's `user_id` anlegen; Admin-Funktionen sind für B gesperrt.
- **Offline zuerst:** Ohne Konto bleibt alles wie bisher (IndexedDB), Supabase wird gar nicht geladen. Mit Konto gleicht die App im Hintergrund ab: beim Start, alle 60 s (wenn sichtbar), beim Wiederkehren in den Tab, wenn das Netz zurückkommt und 4 s nach jeder Änderung. Erst hoch (alle `dirty`-Zeilen und Löschungen, in Paketen bis 400 kB), dann runter (alles mit `synced_at` nach dem letzten Stand, 10 s Überlappung).
- **Konflikte:** Der **neueste Stand gewinnt** (`updated_at` der Änderung). Der Server verwirft ältere Uploads (Trigger), das Gerät übernimmt beim Herunterladen nur Neueres. Daten von vor Schritt 13 haben `updated_at = 0` → bei gleicher ID gewinnt der Stand im Konto.
- **Reihenfolge beim Herunterladen:** Puzzles → Versuche → Einstellungen → Analysen → Partien. So entstehen keine neuen, ungeübten Puzzles über geübte, und kein Gerät analysiert eine Partie neu, deren Analyse schon im Konto liegt (**Analysen werden mitsynchronisiert**).
- **Erster Login auf einem Gerät:** Alle lokalen Daten werden zum Hochladen vorgemerkt und ins Konto übernommen – nichts geht verloren (Test mit zwei Geräten). **Abmelden** lädt erst alles hoch und leert dann nur dieses Gerät (geht nicht, solange etwas nicht hochgeladen ist). **Konto löschen** entfernt Konto, Profil, Einladung und alle Daten (Server und Gerät).
- **Datenschutzhinweis** in den Einstellungen: welche Daten, wo (Frankfurt, EU), wer sie sieht (nur man selbst; der Betreiber sieht E-Mail und Benutzername in der Einladungsliste und könnte als Projekt-Inhaber technisch zugreifen).
- **Tests:** Offline in CI `tests/unit/sync.test.ts` (Server-Nachbau, zwei Geräte, Konflikte, Löschen, erster Login, Version-4-Update, Abmelden löscht nichts im Konto). Live nur lokal: `npm run test:live` (Vitest gegen Supabase + Browser-Test Registrieren → zweites Gerät → Abmelden → Konto löschen; Testkonten werden danach gelöscht).

**Speicherbedarf (gemessen mit den echten 101 Partien):** Partien 183 kB, Analysen 605 kB (Postgres komprimiert die großen JSON-Felder), 478 Puzzles 291 kB, zusammen **ca. 1,1 MB**; mit Indizes, Lösungsversuchen und Änderungsständen grob **1,5 MB pro 100 Partien**. Die leere Datenbank belegt 14 MB. Von den **500 MB** bleiben gut 480 MB → **ca. 300 Nutzer mit je 100 Partien** oder **ca. 60 Nutzer mit je 500 Partien**. Für eine Freundesgruppe reicht das lange.

**Pausieren im Gratis-Plan:** Supabase pausiert Gratis-Projekte nach **7 Tagen ohne Nutzung** (es reichen schon wenige Anfragen pro Tag, damit das nicht passiert – jeder angemeldete App-Nutzer gleicht ab). Ein pausiertes Projekt bleibt laut Supabase lange wiederherstellbar (Dokumentation: bis zu 1 Jahr, ältere Angabe 90 Tage). **Reaktivieren:** https://supabase.com/dashboard → Projekt „Schach“ → **„Resume project“** (bzw. „Restore“) klicken, 1–2 Minuten warten; Daten und Einstellungen sind wieder da. Während der Pause funktioniert die App offline weiter; die Synchronisierung meldet einen Fehler und holt alles nach, sobald das Projekt wieder läuft.

---

## 6. Ordnerstruktur

```
schach/
├── PLAN.md                 ← dieses Dokument
├── README.md               ← Kurzanleitung, Lizenz-Hinweis (GPL)
├── LICENSE                 ← GPL-3.0
├── package.json            ← Liste der verwendeten Bibliotheken
├── vite.config.ts          ← Einstellungen Build + PWA
├── public/
│   ├── engine/             ← stockfish-19-lite-single.js + .wasm
│   └── icons/              ← App-Icons für den Homescreen
├── scripts/                ← Hilfsskripte (später: Lichess-Puzzles aufbereiten)
├── src/
│   ├── main.tsx            ← Startpunkt
│   ├── app/                ← Navigation, Seitenrahmen
│   ├── pages/              ← Start, Spielen, Partien, Analyse, Puzzles, Einstellungen
│   ├── components/         ← Brett, Uhr, Zugliste, Bewertungskurve, Knöpfe …
│   ├── engine/             ← Stockfish-Anbindung (Worker, UCI-Befehle, Warteschlange)
│   ├── chess/              ← Spiellogik, Uhr, PGN mit Zeiten
│   ├── analysis/           ← Klassifizierung, Phase, Taktik-Erkennung, Zeitnot
│   ├── training/           ← Puzzle-Erzeugung, Leitner-System, Filter „Meine Fehler“
│   ├── stats/              ← Coach, Wertung, Statistik (Vermutungen, Genauigkeit, Eröffnungen)
│   ├── data/               ← Lichess-Puzzles und Eröffnungsliste (CC0)
│   ├── db/                 ← Datenbank-Schema und Zugriffe (Dexie)
│   └── styles/             ← Farben, Schrift, Abstände
└── tests/                  ← automatische Tests (Vitest + Playwright)
```

Tests: **Vitest** = prüft einzelne Rechenregeln (z. B. „ist das ein Patzer?“). **Playwright** = steuert einen echten Browser und klickt die App automatisch durch – so teste ich nach jedem Block, auch in Handy-Größe.

---

## 7. Design-Richtung „Klubhaus“ (neu, 12.11.2026)

Gewählt aus zwei Entwürfen (`design-entwurf/`: A „Klubhaus“, B „Studio“) → **A „Klubhaus“**, dunkle Variante als Standard.

- **Farben:** tiefes Anthrazit (dunkel, Standard) bzw. warmes Papier (hell, Schalter in den Einstellungen). Akzent **Waldgrün**, zweiter Akzent **Messing** für das Wichtigste (Startknopf, Ränge, aktive Reiter). Eigene Farben für **Sieg / Niederlage / Remis** und für Patzer (rot) / Fehler (orange) / Ungenauigkeit (blau). Alle Text-Farbpaare WCAG AA (≥ 4,5:1), die meisten AAA – nachgerechnet.
- **Schrift:** Instrument Serif für große Zahlen und Überschriften (z. B. „10 Puzzles“, Rating), Instrument Sans für alles andere; beide lokal eingebunden.
- **Karten mit unterschiedlichem Gewicht:** eine gefüllte Hauptkarte (grün) pro Seite, sonst ruhige Flächen.
- **Navigation:** Linien-Symbole; am Mac oben, am Handy als Leiste unten (Daumen). Einstellungen über das Zahnrad.
- **Übersicht** (Startseite): Heute fällig, darunter die Trainingsarten „Meine Fehler“ (Startknopf; nach dem Tagesziel „Weiter üben“) und „Allgemeines Training“ (eigener Startknopf, Puzzle-Rating), Chess.com-Wertung je Zeitklasse auf echter Zeitachse (Zeitraum Woche / 4 Wochen [Standard] / 3 Monate / Alles; Tagespunkte bzw. Wochenpunkte mit Wertung am Wochenende; Pausen als Lücke; Veränderung im gewählten Zeitraum; unter 5 Partien Hinweis statt Grafik; Info-Symbol erklärt die Wertung), 3 häufigste **konkrete** Fehlerarten (Fehler ohne klare Taktik als eigene Zeile darunter), letzte 5 Partien, Analyse-Fortschritt.
- **Analyse:** am Mac kein Scrollen – rechte Spalte so hoch wie das Brett mit Reitern „Fehler / Züge / Verlauf“; Navigation und „Nächster Fehler“ direkt unter dem Brett; Nebenaktionen im „…“-Menü. Dicker Bewertungsbalken mit Zahl (am Handy waagerecht über dem Brett), große Bewertungskurve. Letzter Zug mit Farbe **und** Rahmen markiert.
- **Partienliste:** Ergebnis-Abzeichen, Zeitklassen-Symbol, Rating-Unterschied, Patzer-Zahl, Analyse-Status; Filter nach Quelle, Zeitklasse, Ergebnis.
- **Brett-Themes:** Walnuss (Standard), Schiefer, Turniergrün – in den Einstellungen.
- **Bewegung:** kurze, dezente Übergänge (Einblenden, Reiter, Knopfdruck); bei „Bewegung reduzieren“ im System abgeschaltet.
- **Handy:** Brett bildschirmbreit, Bedienknöpfe groß und unten, keine abgeschnittenen Texte (Filter als gleichmäßige Raster).

### Umsetzung mit shadcn/ui (Stand 12.11.2026, in main)

- **Grundlage:** shadcn/ui (Preset `b0` = Stil Nova, Base UI, Lucide-Symbole) mit Tailwind v4 (`@tailwindcss/vite`), Pfad-Alias `@/`. Komponenten liegen in `src/components/ui/` (Card, Button, Badge, Tabs, ToggleGroup, Dialog, DropdownMenu, Tooltip, Popover, Slider, Switch, Input, Alert, Progress, Chart …).
- **Farben:** Klubhaus-Farben auf die shadcn-Variablen gelegt (`src/index.css`, `:root` hell, `.dark` dunkel = Standard); Zusatzfarben für Messing, Sieg/Niederlage/Remis und Fehler-Markierungen. Eigene CSS-Datei `app.css` und `Icons.tsx` entfallen; übrig: `layout.css` (Brettgröße), `board.css`, `tokens.css` (Brett-Themes). Chessground-CSS liegt in der Ebene `base`, damit Tailwind es nicht überschreibt.
- **Grafiken:** Wertungsverlauf und Bewertungskurve mit Recharts (shadcn Chart), Tooltip mit Datum, Wertung und Partien.
- **Ladezeit:** Seiten werden erst bei Bedarf geladen. Bundle vorher 503 kB JS (gzip 162) + 54 kB CSS; nachher 1157 kB JS (gzip 384) in 34 Dateien + 103 kB CSS (gzip 19), davon Recharts 335 kB; beim Öffnen der Übersicht ca. 960 kB.

## 7b. App fürs iPhone (Block 8, Stand 12.11.2026)

- **Progressive Web App** mit `vite-plugin-pwa` 2.0 (Workbox). Manifest: Name „Schach“, `display: standalone` (Vollbild ohne Safari-Leiste), Start und Bereich `/schach/` (GitHub Pages), dunkle Theme- und Hintergrundfarbe `#121519`.
- **Icons** im Klubhaus-Stil (Waldgrün, Messing-Ring, Springer aus dem Brett-Figurensatz cburnett), erzeugt mit `node scripts/icons.mjs` (rendert mit dem Chromium aus Playwright): 192 und 512 px, „maskable“ 512 px mit Rand für Android, `apple-touch-icon` 180 px, Favicon 32 px und SVG.
- **iPhone-Angaben** in `index.html`: `apple-mobile-web-app-capable`, Statusleiste `black-translucent` (App reicht bis unter die Uhr), `viewport-fit=cover`.
- **Safe Areas:** Kopfzeile mit Abstand zur Notch, Navigation unten mit Abstand zur Home-Leiste, links/rechts Abstand im Querformat; das Handy-Brett zieht die seitlichen Ränder ab.
- **Offline:** Der Service Worker speichert beim ersten Besuch die ganze App vorab (ca. 73 Dateien, 4,1 MB): Seiten, Schriften, Stockfish (JS + WASM, 1,8 MB) und **alle 14 Puzzle-Themen**. Ohne Internet funktionieren Spielen, Analyse und beide Trainingsarten. Supabase und Chess.com werden nie aus dem Speicher bedient; die Synchronisierung merkt sich Änderungen und gleicht ab, sobald wieder Internet da ist (Ereignis „online“).
- **Updates:** Eine neue Version wird im Hintergrund geladen (Prüfung beim Start, beim Zurückkehren in die App und stündlich). Dann erscheint unten „Neue Version verfügbar – Neu laden“. Aktiviert wird sie **nur auf Klick** – nie automatisch mitten in einer Partie oder einem Puzzle. Die Version steht in den Einstellungen.
- **Hinweis für iPhone-Nutzer:** In Safari am iPhone/iPad zeigt die Übersicht eine ausblendbare Anleitung „Zum Home-Bildschirm“ (Teilen → Zum Home-Bildschirm → Hinzufügen) mit dem Hinweis, dass die Homescreen-App **einen eigenen Speicher** hat (einmal anmelden). In der installierten App ohne Konto erscheint stattdessen ein kurzer Hinweis „einmal anmelden“. Dauerhaft unter Einstellungen → „App aufs iPhone“.
- **Tests:** `tests/e2e/pwa.spec.ts` baut zwei Versionen und liefert sie wie GitHub Pages unter `/schach/` aus: Manifest/Icons, Offline-Start (Spielen gegen Stockfish, Partie + Analyse, Lichess-Puzzle ohne Internet), Update-Meldung (kein Neuladen von selbst, erst auf Klick die neue Version), iPhone-Hinweise und Safe Areas in Handy-Größe.

## 8. Reihenfolge der Schritte

Jeder Block endet mit: Test (automatisch + im Browser in Mac- und Handy-Größe) → kurze Zusammenfassung, wie du es ausprobierst.

### Neue Reihenfolge (ab 12. November 2026)

Schwerpunkt verschoben: Die App soll vor allem ein **persönlicher Schachberater** für meine Chess.com-Partien sein – analysieren, Fehler finden, gezielt darauf trainieren. Chess.com-Partien enthalten die Restzeit pro Zug (`%clk`), dafür braucht es die eigene Uhr noch nicht. Fehler erkennt Stockfish; kostenpflichtige KI-APIs nutzen wir vorerst nicht.

Reihenfolge: **4 Speichern + Chess.com-Import** → 5 Analyse-Rechnung → 6 Analyse-Ansicht → 7 Puzzles → 9 Statistik → erst danach 3 Uhr → 8 App & Feinschliff.

| Block | Inhalt | Ergebnis zum Ausprobieren |
|---|---|---|
| **0 Einrichtung** ✅ | Projekt anlegen, Bibliotheken installieren, Git-Repo, GitHub Pages + automatisches Veröffentlichen | Leere App läuft lokal und unter einer öffentlichen Adresse |
| **1 Brett & Regeln** ✅ | Brett mit chessground + chess.js, legale Züge, Umwandlung (Bauer → Dame etc.), Grund-Layout, Design-Grundlagen | Man kann eine Partie gegen sich selbst ziehen |
| **2 Gegen Stockfish** ✅ | Engine im Worker, Start-Bildschirm: Farbe, Stärke (Elo/Skill) · zweiter Modus „Gegen Freund (am selben Gerät)“ mit Namen · Aufgeben · Materialvorteil und geschlagene Figuren · Zurückblättern (Pfeiltasten, Knöpfe, Zugliste) · größere Koordinaten | Partie gegen den Computer oder einen Freund |
| **4 Speichern + Chess.com-Import** ✅ | IndexedDB (alle Tabellen aus Abschnitt 5), App-Partien automatisch speichern, Partienliste mit Filter, Partie ansehen, PGN-Export, Datensicherung · Chess.com-Import über die öffentliche API (geprüft: funktioniert direkt aus dem Browser, CORS erlaubt), nur normales Schach, keine Doppelten, Fortschrittsanzeige | Partien bleiben nach Neuladen erhalten; eigene Chess.com-Partien in der Liste |
| **5 Analyse-Rechnung** ✅ | Hintergrund-Analyse, Gewinnchance, Klassen, Phase, Figur eingestellt, Matt übersehen, Zeitnot (aus `%clk` der Chess.com-Partien) | Analyse läuft für App- und Chess.com-Partien |
| **6 Analyse-Ansicht** ✅ | Durchklicken, Bewertungskurve, bester Zug als Pfeil, Zusammenfassung | Eigene Partie Zug für Zug nachvollziehen |
| **7 Puzzles** ✅ | Puzzles aus Fehlern, Lösen am Brett, Leitner-Wiederholung, „Heute fällig“ | Eigene Fehler als Training |
| **13 Konten & Synchronisierung** ✅ (vorgezogen) | Supabase (Gratis-Plan, Frankfurt): Registrierung nur mit Einladungscode, Login mit Benutzername/E-Mail, Row Level Security, Offline-zuerst-Abgleich aller fünf Tabellen, Konto löschen, Datenschutzhinweis (s. Abschnitt 5b) | Gleiche Daten auf Mac und iPhone; Freunde einladen |
| **10 Lichess-Puzzles** ✅ (vorgezogen) | Allgemeines Training aus der Lichess-Datenbank (CC0): 14 Themen, Puzzle-Rating, „Passend zu meinen Schwächen“ oder Thema wählen; „Weiter üben“ ohne Tageslimit (s. Abschnitt 4b) | Zwei Trainingsarten mit eigenem Startknopf |
| **12 Brettpartien eintragen** ✅ (vorgezogen) | Schnell-Eintrag am Handy: Ergebnis, Farbe, Gegner, Anlass, Phase, Hauptgründe, Notiz, optional Züge (PGN → Analyse); Abzeichen und Filter „Brett“, bearbeiten/löschen, synchronisiert (s. Abschnitt 4c) | Brettpartie in ca. 30 s eintragen |
| **9 Statistik** ✅ | Vermutungen gegen die Daten (Urteil mit Anzahl Partien, „noch zu wenig Daten“ unter 10), Einzelheiten nach Farbe, Phase, Zeitnot, Eröffnung, Woche, Zeitklasse und Quelle, Übung zu jeder Erkenntnis (s. Abschnitt 4d) | Wo/wie ich verliere – und ob meine Einschätzung stimmt |
| **3 Uhr & Partieende** | Schachuhr mit Inkrement (Standard 15+10, wählbar), Partieende durch Zeit, keine Zugrücknahme, keine Hinweise | Vollständige Partie mit Uhr |
| **8 App fürs iPhone** ✅ | PWA (Homescreen, offline, Update-Meldung, Safe Areas, Installationshinweis) – s. Abschnitt 7b | App aufs iPhone installieren und nutzen |

### Spätere Schritte (nur vorgesehen, noch nicht gebaut)

| Schritt | Inhalt | Vorbereitet durch |
|---|---|---|
| 13b Freundesgruppe | Rangliste (z. B. gelöste Puzzles, Serien) auf Basis der Konten aus Schritt 13. | Konten, Profile (Abschnitt 5b) |
| 14 Maia (optional) | Menschlich spielender Gegner (trainiert auf Lichess-Partien). Im Browser technisch aufwendiger → vorher kurze Machbarkeitsprüfung. | Engine-Anbindung ist austauschbar gebaut |

Bewusst **nicht** geplant: Online-Spiel gegeneinander.

---

## 9. Kosten & Lizenzen

- Laufende Kosten: **0 €**. GitHub (Repo + Pages) und Supabase-Gratis-Plan (500 MB Datenbank, 50 000 aktive Nutzer/Monat, Edge Functions inklusive) ohne Kreditkarte.
- Lizenz des Repos: **GPL-3.0** (wegen Stockfish und chessground).
- Lichess-Puzzles: **CC0** (gemeinfrei); Hinweis „Puzzles: Lichess, CC0“ in der App.
- Eröffnungsliste `lichess-org/chess-openings`: **CC0-1.0**; Hinweis unten auf der Statistik-Seite.
- Ohne Konto bleiben die Daten ausschließlich auf dem Gerät; mit Konto bei Supabase in Frankfurt (EU), siehe Abschnitt 5b.

## 10. Offene Punkte / Annahmen

- ~~Puzzles aus „Gegen Freund“-Partien~~ → entschieden (Block 7): „Wer bist du?“ beim Start, Puzzles nur aus eigenen Zügen.
- Fesselung, Spieß, Abzugsangriff: im Begriffs-Wörterbuch, aber noch ohne Erkennungsregel.
- Analyse-Dauer: am Mac gemessen (~9 s/Partie bei Tiefe 16, s. Abschnitt 3). Am iPhone noch selbst ablesen (Anzeige in „Partien“).
- Ladezeit: Seiten und Puzzle-Themen werden bei Bedarf geladen, die PWA speichert alles nach dem ersten Besuch; Recharts (ca. 330 kB) ist der größte Brocken.
- Puzzle-Rating: Startwert (+400 auf Chess.com) und K-Faktor sind Annahmen → nach einigen Wochen am eigenen Verlauf prüfen.
- Schwellen für Spielphase und „Figur eingestellt“ → an echten Partien feinjustieren.
- Statistik: Phase „Eröffnung“ endet spätestens mit Zug 12 – 21 von 37 entscheidenden Fehlern lagen dort; prüfen, ob die Grenze für meine Partien passt. Schwellen der Urteile (`THRESHOLDS`) nach einigen Wochen mit mehr Partien überprüfen.
