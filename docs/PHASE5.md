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
| Echtzeit-Spieltest, normaler Spielstand, nur Tippen (keine Dev-Hilfen) | Tap-Bot mit Playwright (Telefon 390×844, Touch), je 60 min Echtzeit mit 0.4.0 und 0.5.0 | siehe Abschnitt 3 |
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

Normaler, frischer Spielstand; der Bot tippt nur auf sichtbare Bedienelemente (Impuls, hervorgehobenes
Missionsziel, Bauen, Forschen, Evolution). `window.aeon` wird nur gelesen, um den Stand zu protokollieren.
Telefon-Emulation 390×844 mit Touch, SwiftShader. Beide Läufe dauern 60 min Echtzeit.

| Zeitpunkt | 0.4.0: Zeitalter · Anlagen · Forschungen · Missionen · Standorte | 0.5.0: Zeitalter · Anlagen · Forschungen · Missionen · Standorte |
|---|---|---|
| 5 min | 1 · 16 · 7 · 5 · 1 | 1 · 51 · 8 · 8 · 1 |
| 15 min | 1 · 51 · 13 · 8 · 1 | 1 · 133 · 15 · 10 · 2 |
| 30 min | 1 · 104 · 17 · 9 · 1 | 2 · 288 · 26 · 14 · 3 |
| 60 min | 2 · 226 · 35 · 12 · 1 | 2 · 636 · 49 · 15 · 3 |
| Zeitalter 2 erreicht | nach 41,4 min | nach 28,4 min |
| Laufzeitfehler | keine | keine |

- Der 0.4-Spieler hat in 60 Minuten **nie einen zweiten Standort erkundet**: Erkunden lag nur im Panel „Ort
  verwalten“. Mit 0.5 tippt derselbe Spieler die Hauptaktion (428-mal in 60 min) und erschließt drei Standorte.
- Beide Läufe blieben am Ende an derselben Mission hängen: **„Erste Automatisierung 0/1“** (0.5 von Minute 30
  bis 60). Ursache: Die Mission verlangt eine Forschung, das Ziel-Panel „Automatik“ ist ohne sie unsichtbar,
  und das Antippen der Mission zeigte nur eine Meldung. Behoben nach dem Lauf: Missionen mit gesperrtem Ziel
  führen jetzt zur nächsten nötigen Forschung und heben dort „Erforschen“ hervor, danach den Autokäufer
  (gleiches Muster für Regeln, Megaprojekte, Expeditionen). Nachweis: E2E „Kampagne (Telefon): Mission
  ‚Erste Automatisierung‘ …“ mit echten Taps und Unit-Tests. Der 60-Minuten-Lauf wurde danach **nicht**
  wiederholt.
- Einschränkungen: Der Bot ist kein Mensch (er liest keine Texte, tippt nach festen Regeln), beide Läufe
  liefen in Telefon-Emulation mit Software-Grafik, und während des 0.5-Laufs liefen zeitweise andere Tests auf
  derselben Maschine (das verlangsamt den Bot eher, als dass es ihn bevorzugt).


## 4. Release-Aufteilung

### 0.5.0 – Awakening (dieses Release): was umgesetzt und geprüft ist

| Bereich der Vorgabe | Umgesetzt | Nachweis |
|---|---|---|
| 9 Bedienung | Kontext-Hauptaktion in der Ortsleiste (Erkunden → Fortschritt → Erschließen → Bauen/Ausbauen/Modernisieren/Betreten/Verwalten, mit Begründung, wenn nicht ausführbar); Navigator zeigt nur die nächste gesperrte Ebene; Telefon: ein Hauptpanel, Ereigniskarte wird bei offenem Panel zum Chip, höchstens zwei Meldungen über den Aktionsknöpfen; **Produktionsketten** („Mehr → Produktionsketten“: Erzeuger/Verbraucher je Ressource, Engpässe zuerst, gedrosselte Verbraucher, „+1 Erzeuger“); **Einsteiger-/Expertenansicht** (automatisch Einsteiger bis Zeitalter 3 oder zum ersten Prestige; blendet Spezialisierung, Verlagern und die Multiplikator-Tabelle aus) | `tests/context.test.ts`; E2E „Kontext-Hauptaktion (Telefon) …“ (echte Taps), „Ansicht (Telefon) …“, UI-Stabilität 0 px |
| 2 Grafik (Teilumfang) | Ankunftskamera rahmt den größten Anlagenbezirk; simulationsgetriebener Verkehr (Lastdrohnen, Shuttles, Feldgleiter; Routen nur für eingeschaltete Gruppen mit Ausstoß, Dichte aus dem echten Fluss); Bauphasen; **sichtbare Modernisierungsstufen 1–5 an allen Modellen** (gemeinsame Ausbauteile für Boden- und Raumanlagen, eigene Teile an 5 Raummodellen); Neon-Reduktion in Zeitalter 1, 2, 6, 8, 11 | Bildschirmfotos aller 12 Zeitalter (vorher/nachher), Modellbetrachter |
| 4 Artefakte 2.0 | 50 neue Artefakte + 12 bisherige = 62 Katalogeinträge in 7 Seltenheiten, dazu prozedurale Einzelstücke; Effekte: Ressourcen, global, Kosten, Erkundungstempo, Frontier, Expeditionen, **Ausstellung an einem Standort**, **aktive Fähigkeiten mit Abklingzeit**; Inventar, Katalog mit Fundhinweisen, Fundgeschichte; Rekonstruktion aus Fragmenten (Duplikate); Fundsequenz ab Episch; Geheimnisse; physisches Archiv (Pavillon) in der Welt; Deckel je Effektart, keine Kaskaden | `tests/relics.test.ts` (17), Spielstand v7 mit verlustfreier Migration |
| 5 Frontier 2.0 (Kern) | Kommando-Doktrin (Energieverteilung, Zielpriorität, Rückzugsschwelle, Fähigkeiten Fokusfeuer/Barriere/Ausweichen mit Abklingzeit, Automatik); **Live-Befehle während des Gefechts** (deterministisch neu simuliert, offline-fähig); 4 Kommandanten; 4 Fraktionen mit Taktiken; Flaggschiff alle 5 Sektoren; Drohnenpatrouillen ab Zeitalter 3; Überfälle | `tests/frontier.test.ts`; E2E „Frontier 2.0 (Desktop) …“ |
| 13 Leistung | Ausbau- und Gerüstteile werden nur gezeichnet, wenn sie sichtbar sind (Teile je Materialgruppe nach Stufe sortiert, gezeichnet wird nur der nötige Anfang); das Baugerüst hängt nur noch an Gebäudemodellen statt an jeder Dekoration; Szenenwechsel geben Materialien, Texturen, Instanz-Puffer, Schattenkarten und die Umgebungs-Rendertextur frei; Notfall-Kopie des Spielstands beim Schließen/Verstecken der Seite | `tools/perf.mjs endgame` → [PERFORMANCE.md](../reports/PERFORMANCE.md); E2E „Speicher: drei Runden durch alle 12 Zeitalter …“ (Geometrien/Texturen/Shader konstant), „Neuladen direkt nach einer Aktion …“ |
| 14 Balancing | Bot-Vergleich mit/ohne Artefakte (6 Seeds × 4 Spielertypen), Dämpfung der Wirtschaftseffekte; Spielstände v1–v6 laden weiter | [BALANCING.md](BALANCING.md#phase-v-artefakte-und-frontier-20-05) |

**Nicht** in 0.5.0 enthalten, obwohl in Abschnitt 2 der Vorgabe genannt: eine Einzelüberarbeitung aller
46 Gebäudemodelle (Silhouette, Mechanik je Modell). 0.5 bringt Stufen, Bauphasen und Verkehr für alle
Modelle, die Grundformen der Bodenanlagen sind aber die aus 0.4.

**Render-Last 0.4 → 0.5** (Profil „endgame“, 1280×720, alle 12 Zeitalter, SwiftShader; Höchstwerte je Preset,
Dreiecke inkl. Schattenpässe):

| Preset | Draw Calls 0.4 → 0.5 | Dreiecke 0.4 → 0.5 |
|---|---|---|
| eco | 92 → 70 | 123 k → 115 k |
| medium | 116 → 90 | 267 k → 168 k |
| high | 119 → 99 | 375 k → 356 k |
| cinematic | 135 → 133 | 577 k → 934 k |

Ausreißer ist *Cinematic* in Zeitalter 4 (Megastadt Ysmir): Die Gebäude haben dort mit Modernisierungsstufen
bis zu 2 328 statt 856 Dreiecke je Modell, dazu Schatten. Die anderen Presets liegen auf oder unter 0.4.
Eine erste Messung vor der Korrektur zeigte, dass das Baugerüst (240 Dreiecke) an *jedem* Modell hing, auch an
Kristallflora und Dyson-Paneelen (24 → 264 bzw. 60 → 300 Dreiecke je Instanz); das ist behoben.
FPS auf echten Geräten wurden **nicht** gemessen (keine Hardware verfügbar).

### 0.6.0 und später (bewusst nicht in 0.5.0)

- Ingenieurslabor (Abschnitt 6), prozedurale Welterweiterung (7), Kreativmodus und Sandbox (3),
  Audio 2.0 (11), weitere Sequenzen (10), dynamische Ereignisse und Post-Infinity-Endspiel (8, 14),
  Dev-Tools 3.0 im vollen Umfang (12), Einzelüberarbeitung der Gebäudemodelle (2).

Jeder Punkt wird erst als fertig bezeichnet, wenn Tests, Spieltest und Bildschirmfotos ihn belegen.

**Live-Prüfung 0.5.0** (2026-12-17, https://dennodhn.github.io/AEON/, Deploy von `f9a0f3d`, headless Chromium/SwiftShader, kein echtes Gerät): Versionszeile „Version 0.5.0 · Speicherformat v7 · Speicher: IndexedDB“; frischer Spielstand, Kontext-Hauptaktion „Bauen“ per Tippen → 1 Anlage; Spielstand nicht als Test markiert; Produktionsketten (3 Zeilen) und Artefakte-Panel öffnen; Service Worker aktiv; **Offline-Neustart** (Netz getrennt, Seite neu geladen) startet mit 3D-Welt, Zeitalter 1 und der gebauten Anlage; 0 Konsolenfehler, 0 fehlgeschlagene Anfragen.
