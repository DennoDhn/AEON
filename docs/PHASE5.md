# Phase V – Awakening: Bestandsaufnahme und Entwicklungsplan

Stand: 17.12.2026, Ausgangsversion 0.4.0 (Commit `fea7a61`, lokales Tag `phase4-stable`).

Dieses Dokument hält fest, was die Bestandsaufnahme ergeben hat, was daraus für 0.5.0 umgesetzt
wird und was ausdrücklich **nicht** in 0.5.0 enthalten ist. Die Phase-V-Vorgabe umfasst 15 große
Bereiche; sie in einem Release vollständig und geprüft umzusetzen ist nicht realistisch. Gemäß
Vorgabe („Falls der Umfang zu groß ist, teile ihn transparent in aufeinanderfolgende Releases auf“)
ist der Umfang unten auf Releases verteilt.

## 1. Methode

| Prüfung | Werkzeug | Ergebnis |
|---|---|---|
| Echtzeit-Spieltest, normaler Spielstand, nur Tippen (keine Dev-Hilfen) | `play.mjs` (Playwright, Telefon 390×844, Touch), 62 min Echtzeit | siehe Abschnitt 3 |
| Alle 12 Zeitalter, Telefon/Tablet/Desktop | `tools/shots.mjs` mit Profil `allEras` | 36 Bildschirmfotos (vorher) |
| Fortgeschrittene Spielstände | Testprofile `bot10m`, `advanced`, `allEras`, `endgame` (isolierter Testspeicher) | siehe Abschnitt 2 |
| Code-Analyse der drei gemeldeten UX-Probleme | `app.ts`, `worldui.ts`, `navigator.ts`, `place.ts` | siehe Abschnitt 2.1 |

Echte Geräte (iPhone/Android-Telefon/Tablet) stehen in dieser Umgebung **nicht** zur Verfügung; alle
Geräteangaben beruhen auf Chromium-Emulation mit Software-WebGL (SwiftShader). Bildraten aus dieser
Umgebung sind keine Aussage über echte Hardware.

## 2. Befunde

### 2.1 Bedienung (UX)

| # | Befund | Ursache im Code | Schwere |
|---|---|---|---|
| U1 | Nach dem Erkunden eines Standorts ist unklar, was als Nächstes zu tun ist. | Erkunden/Erschließen/Bauen liegen nur im Panel „Ort verwalten“; die Welt selbst zeigt keinen nächsten Schritt; die Abschlussmeldung nennt keine Folgeaktion. | hoch |
| U2 | Der Navigator zeigt viele irrelevante gesperrte Ebenen. | `ladder()` liefert alle Maßstabsebenen bis zum Multiversum; jede gesperrte wird als eigene Zeile mit „Sichtbar ab …“ gezeigt. | mittel |
| U3 | Mehrere Menüs gleichzeitig verdecken die Welt (Telefon). | Drawer und Navigator schließen sich zwar gegenseitig aus, aber die Ereigniskarte (z-index 20) liegt über dem offenen Drawer; bis zu drei Meldungen stapeln sich zusätzlich über Ortsleiste und Welt. | hoch |
| U4 | Meldungen (Toasts) überdecken auf dem Telefon die Ortsleiste. | `.toasts` sitzt bei 198 px, die Ortsleiste reicht bis ~196 px – mit Hauptaktion darunter überlappt sie. | mittel |

### 2.2 Grafik

| # | Befund | Zeitalter |
|---|---|---|
| G1 | In der Standard-Kameraposition sind die Anlagen auf dem Telefon nur winzige Punktwolken; die Ankunft zeigt eine leere Übersicht statt der eigenen Anlagen. | 1–3 |
| G2 | Interstellare Expansion: die 560 Anlagen kreisen um die Heimatwelt, sind in der System-Übersicht aber unsichtbar; das Preset „Heimatwelt“ zeigte ins Leere (Planet stand nicht an der Preset-Position). | 6 |
| G3 | Dyson-Schale und Ereignishorizont: überbelichteter weißer Fleck, keine Strukturen erkennbar. | 7, 9 |
| G4 | Kohärenz-Labore und Essenz-Destille: Neon-Pink-Ästhetik (Vorgabe: Neon vermeiden). | 8, 11 |
| G5 | Gebäudemodelle sind aus Grundkörpern zusammengesetzt (rund 10 Teile je Modell); keine Bauphasen, keine sichtbaren Modernisierungsstufen am Modell, keine Fahrzeuge/Logistik zwischen den Anlagen. | alle |

### 2.3 Spielfluss

Ergebnisse des Echtzeit-Spieltests stehen in Abschnitt 3.

## 3. Echtzeit-Spieltest (Telefon, nur Tippen)

| Zeitpunkt | Zeitalter | Anlagen | Forschungen | Missionen erfüllt | Aktuelles Ziel |
|---|---|---|---|---|---|
| 5 min | 1 | 32 | 7 | 7 | „Materie gewinnen 1/3“ |

(wird nach Ende des 62-Minuten-Laufs ergänzt)

## 4. Release-Aufteilung

### 0.5.0 – Awakening (dieses Release)

1. **Bedienung (Abschnitt 9 der Vorgabe)**
   - Kontext-Hauptaktion je Ort direkt in der Ortsleiste: Erkunden → Erkundung läuft (Fortschritt) →
     Erschließen → Bauen / Ausbauen / Modernisieren / Betreten / Verwalten. Die Aktion nutzt dieselben
     Engine-Funktionen wie die Panels (keine Sonderwege), ist nicht ausführbare Schritte erklärend
     (Begründung + Panel).
   - Navigator: nur die nächste gesperrte Ebene, der Rest als eine Zeile.
   - Telefon: ein Hauptpanel; Ereigniskarte wird bei offenem Drawer zum Chip, Meldungen wandern über
     die Aktionsknöpfe, höchstens zwei gleichzeitig.
2. **Grafik (Teilumfang)**
   - Ankunftskamera rahmt den größten Anlagen-Bezirk („Anlagen“-Ansicht), Heimatwelt in Zeitalter 6
     steht still, Belichtung in Zeitalter 7/9 reduziert.
   - Überarbeitung der Gebäudemodelle, beginnend mit den früh und am längsten gespielten Zeitaltern;
     Umfang wird im STATUS je Modell ehrlich ausgewiesen.
   - Lebendige Welt: simulationsgetriebene Transporte zwischen Anlagen (Menge und Tempo aus den echten
     Ressourcenflüssen; abgeschaltete Anlagen erzeugen keinen Verkehr).
3. **Artefakte 2.0** (≥ 60 Objekte, 7 Seltenheiten, Katalog, Fundgeschichte, Rekonstruktion) – ohne
   Multiplikator-Kaskaden.
4. **Frontier 2.0 (Kern)**: aktive Entscheidungen während des Gefechts (Energieverteilung, Zielpriorität,
   Rückzug, Fähigkeit mit Abklingzeit), frühe Drohneneinsätze, weitere Einsatzarten; Automatik bleibt
   offline-fähig.
5. Balancing-Nachweis, Tests, Doku, Live-Prüfung.

### 0.6.0 und später (bewusst nicht in 0.5.0)

- Ingenieurslabor (Abschnitt 6), prozedurale Welterweiterung (7), Kreativmodus und Sandbox (3),
  Audio 2.0 (11), weitere Sequenzen (10), dynamische Ereignisse und Post-Infinity-Endspiel (8, 14),
  Dev-Tools 3.0 im vollen Umfang (12).

Jeder Punkt wird erst als fertig bezeichnet, wenn Tests, Spieltest und Bildschirmfotos ihn belegen.
