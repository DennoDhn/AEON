# Projektstatus

Ehrlicher Stand dieser Version (0.5.0 – „Awakening“). „Fertig“ heißt: implementiert, im Spiel erreichbar und durch Unit-, E2E- oder Simulatortests abgedeckt.

## Fertig

**Phase V – Awakening (neu in 0.5)** – Umfang, Aufteilung und Nachweise: [PHASE5.md](PHASE5.md)
- **Bestandsaufnahme:** Echtzeit-Spieltest 60 min mit echten Taps vor und nach den Änderungen (Telefon-Emulation), Bildschirmfotos aller 12 Zeitalter vorher/nachher.
- **Bedienung:** Kontext-Hauptaktion je Ort; Navigator nur mit der nächsten gesperrten Ebene; Telefon mit einem Hauptpanel, Ereigniskarte als Chip, höchstens zwei Meldungen; Produktionsketten mit Engpässen und Ein-Klick-Behebung; Einsteiger-/Expertenansicht.
- **Welt:** simulationsgetriebener Verkehr (nur echte Warenflüsse), Bauphasen, sichtbare Modernisierungsstufen 1–5 an allen Modellen, Ankunftskamera auf den größten Bezirk, gedämpfte Farben statt Neon in Zeitalter 1, 2, 6, 8, 11.
- **Artefakte 2.0:** 62 Katalogeinträge in 7 Seltenheiten plus prozedurale Einzelstücke, Funde aus Erkundung, Frontier und Expeditionen mit Schutz gegen Pechsträhnen, 6 Geheimnisse, Fähigkeiten, Ausstellung, Rekonstruktion, Fundsequenz, Archiv-Pavillon in der Welt. Wirtschaftseffekte gedeckelt und gedämpft, Kurve per Bot-Vergleich bewahrt.
- **Frontier 2.0:** Doktrin (Energie, Ziel, Rückzug, Fähigkeiten), Live-Befehle im Gefecht (deterministisch neu simuliert, offline-fähig), 4 Kommandanten, 4 Fraktionen, Flaggschiffe, Drohnenpatrouillen ab Zeitalter 3, Überfälle.
- **Spielstand v7** mit Migration von v1–v6.
- **Stabilität:** Speicherleck beim Szenenwechsel behoben (Material-Texturen, Schattenkarten, szeneneigene Instanz-Geometrien, PMREM-Renderziel); ein E2E-Test prüft, dass Geometrien, Texturen und Shader-Programme über drei Runden durch alle 12 Zeitalter gleich bleiben. Kein Fortschrittsverlust mehr beim Neuladen oder Schließen direkt nach einer Aktion (synchrone Rettungskopie).

**Phase IV – Stabilität, Navigation, Kampagne, Immersion, Frontier (neu in 0.4)**
- **Spielertest und Befunde:** [USABILITY.md](USABILITY.md) listet zwölf Befunde aus einem Durchlauf mit echten Taps; alle sind behoben und nachgeprüft.
- **UI-Stabilität:**
  - Zahlen haben eine feste Form (3 signifikante Stellen, Tabellenziffern), Kostenchips werden gepatcht, Kaufknöpfe haben feste Spalten.
  - Unter dem Finger wird nichts umgebaut.
  - Der Regressionstest misst Knopfpositionen während eines Ressourcen-Sturms (0 bis 10¹⁵⁰) auf Telefon und Desktop: 0 px.
- **Kinomodus:** Der „Beenden“-Knopf liegt immer obenauf (Safe Area, 44 px). Esc, C, Tippen, Panel-Tasten und Atlas beenden den Modus; danach fliegt die Kamera zurück. Getestet in 3D, in der 2D-Karte, im Vollbild und während Sequenzen.
- **Navigation:**
  - Navigationsblatt mit Zur Basis, Ebene hinauf, Merken (Favoriten), Zuletzt besucht, Suche über Orte und eigene Anlagen, „Neu freigeschaltet“ mit Abzeichen, Maßstabsleiter mit Sperrhinweisen und aufklappbarem Baum.
  - Die Kamera hat ein eigenes Blatt.
  - Das Welt-Dock ist beschriftet; die Ortsleiste hat klickbare Pfadglieder.
- **Kampagne:**
  - 15 Kapitel („Der erste Funke“ … „Beyond Infinity“) mit je 3 Hauptmissionen und Nebenmissionen.
  - Die Bedingungen werden aus dem echten Spielstand gemessen.
  - Belohnungen: Ressourcensekunden oder ein einzelner, nicht stapelbarer Schub (höchstens ×3).
  - „Los“ öffnet das zuständige Menü und hebt das Bedienelement hervor.
  - Dazu 5 Langzeitziele und 4 wiederholbare Aufgaben.
  - Überspringen, Ausblenden und Wiederöffnen sind möglich. Fortgeschrittene Spielstände holen erledigte Ziele still nach.
- **Immersion:**
  - Der Betriebszustand jeder Anlagengruppe ist in der Welt sichtbar (aus, Mangel, Sparbetrieb, Volllast) – Farbe, Leuchten und Animationstempo kommen aus der Simulation.
  - Fünf Megaprojekte haben ein Wahrzeichen in der Welt: je Stufe ein Bauteil, die laufende Stufe als Hologramm, das mit dem Baufortschritt wächst.
  - „In der Welt ansehen“ fliegt zur Nahansicht.
- **Frontier Operations** (optional, ab Zeitalter 5, „Mehr → Frontier“):
  - Schiffe aus Rumpf, Waffe und Verteidigung; Konter Energie/kinetisch/explosiv gegen Schild/Panzerung/Punktverteidigung; drei Formationen.
  - Deterministische Gefechtssimulation, prozedurale Sektoren mit steigender Bedrohung.
  - Gefechte dauern 2–10 min, Expeditionen 10/30/60 min.
  - Bauteilstufen Mk I–IV; Siegchance und Warnung vor riskanten Gefechten.
  - Eine Niederlage kostet nur Schiffe.
  - Kosten und Beute werden in Sekunden des eigenen Nettoeinkommens gemessen, ohne Multiplikatoren.
  - 3D-Gefechtsansicht mit eigenem Renderer (Welt pausiert), 2D-Ersatz.
  - Einsätze laufen offline weiter und überstehen das Neuladen. Die Zeitleiste wird nicht gespeichert, sondern neu simuliert.
- **Entwicklerwerkzeuge:**
  - Neuer Tab „Kampagne & Frontier“: Mission erledigen, Kapitel springen, Kampagne zurücksetzen, Hangar füllen, Einsatz beenden, Sektoren und Bauteilstufen setzen, Frontier zurücksetzen, Sektorvorschau.
  - „Ressourcen-Sturm“ im Ressourcen-Tab.
- **Spielstand v6** mit Migration (Navigation, Kampagne, Frontier).
- **Live-Prüfung 0.4.0** am 17.12.2026 auf https://dennodhn.github.io/AEON/ (Telefon-Viewport, 3D per SwiftShader und 2D ohne WebGL):
  - Startkarte, Mission 1 mit echten Taps, Version 0.4.0, Speicherformat v6.
  - Frontier-Gefecht geöffnet und geschlossen, Service Worker aktiv.
  - Keine Konsolenfehler, keine fehlgeschlagenen Anfragen.


**Welt als Spielfläche (Phase III, neu)** – Details: [ARCHITEKTUR.md](ARCHITEKTUR.md#welt-als-spielfläche-contentatlasts-engineworldts--seit-03)
- Atlas aus 52 Orten auf 8 Maßstabsebenen (28 Standorte, 7 Regionen, 2 Kontinente, 2 Planeten, 6 Sternsysteme, 2 Galaxien, 4 Universen, Multiversum). Das Spiel beginnt an einer einzigen Basis; höhere Ebenen werden erst mit dem Fortschritt sichtbar.
- Jede Anlage steht an einem Standort. Lagerstätten, Fläche/Überlast, Spezialisierung, Infrastruktur (Netz, Logistik, Erschließung), Modernisierung, Betriebsmodi (Spar/Normal/Volllast), Aus-Schalter und Prioritäten ändern die **echte** Produktion und den Verbrauch in `computeRates` – nicht nur die Anzeige (Unit-Tests).
- Anlagen in der Welt antippen → Detailansicht mit Live-Werten, Faktortabelle, Hier bauen, Modernisieren, Modus, Aus, Priorität, Autokauf, Umsiedeln, zugehörige Forschung.
- Gebiete: Erkunden (dauert, läuft offline weiter) → Erschließen → dort bauen. Frühere Gebiete bleiben besuchbar und verwaltbar.
- Navigation: Ortsleiste mit „Ebene hinauf“ und Pfad, Herauszoomen, Marker antippen, Atlas-Baum. Eine 3D-Ansicht je Maßstab (Standort mit Anlagenkomplexen und Warenflüssen; Region, Kontinent, Planet, System, Galaxie, Universum, Multiversum als Karten mit Transportströmen).
- Verwaltung über Maßstäbe: Komplex (Z2), Region (Z3, erkundet und erschließt selbständig), Kontinent/Planet (Z4), System (Z5), Galaxie (Z7), Universum (Z10), Multiversum (Z11).
- Berater kennt die Welt (erschließbares Gebiet, erkundbares Gebiet, überfüllter Standort, Verwaltung verfügbar).
- Spielstand v5 mit Migration: bestehende Stände werden auf die Standorte ihres Zeitalters verteilt.
- Dev-Tab „Welt“: jeden Ort ansehen, kostenlos erkunden/erschließen, Anlagen hier hinzufügen, Verwaltungen schalten, alles erschließen und neu verteilen.

**Kompatibilität (Phase III, neu)**
- WebGL2-Probe, Float-Render-Target-Prüfung, Fehlerzählung und Pixel-Gesundheitsprüfung, Kontextverlust > 5 s → automatische Umschaltung auf eine vollwertige **2D-Karte** (Canvas 2D) mit denselben Orten, Pins, Panels und derselben Navigation. Manuell wählbar unter *Einstellungen → Weltdarstellung*. Ursachenanalyse „nur Planetenansicht / kein 3D“: [ARCHITEKTUR.md](ARCHITEKTUR.md#kompatibilität-befund-nur-planetenansicht--kein-3d).
- Service Worker: alter Cache bleibt beim Update erhalten (verhindert fehlende Lazy-Chunks), Navigation ohne HTTP-Cache, Hinweis bei neuer Version, Chunk-Import mit einmaligem Neuladen.

**Kern und Simulation**
- Big-Number-Arithmetik mit vier Notationen, geklemmt gegen NaN, Infinity und negative Werte (Unit-Tests).
- Deterministischer RNG mit gespeichertem Seed. Determinismus ist getestet.
- Wertnormalisierte Ökonomie mit 35 Ressourcen und 101 Gebäuden in 12 Zeitaltern. Dazu gehören Engpassdrosselung, Kapazitäten, Meilensteine, Verstärker und pausierbare Gebäude.
- 464 Technologien in 16 Zweigen (azyklisch, getestet) mit Doktrinen, Forschungswarteschlange, Listen- und Baumansicht.
- 5 Prestige-Ebenen mit 32 Upgrades und 6 Realitäten. Vor dem Zurücksetzen werden Verlust und Erhalt angezeigt.
- 54 Herausforderungsstufen, jederzeit abbrechbar. 306 Errungenschaften, davon 10 geheim. 11 Megaprojekte. 19 Ereignisse mit Entscheidungen. Expeditionen mit prozeduraler Sternkarte, Kolonien und Artefakten.
- Fähigkeiten: Überladung, Woge, Zeitsprung.
- Automatisierung: Autokäufer (smart, Reserve, Zielschutz, Prioritäten), Auto-Forschung, Auto-Zeitalter, Auto-Expedition, Auto-Projekte, Auto-Prestige und Ereignisrichtlinie. Dazu der visuelle Regel-Editor mit WENN/UND/ODER/DANN/BIS.
- Offline-Fortschritt mit der vollen Simulation, im Worker, mit Zusammenfassung.

**Speicherung**
- IndexedDB mit Fallback auf localStorage und Arbeitsspeicher. Vier Slots, darunter ein Test-Slot.
- Autosave sowie automatische Backups und Wiederherstellungspunkte vor riskanten Aktionen.
- Export und Import mit Prüfsumme, versionierte Migrationen (v1 bis v5), Reparatur und Validierung beschädigter Stände.

**Präsentation (Phase II, neu)**
- Eigene Render-Engine: 12 Ära-Szenen mit eigener Beleuchtung, Atmosphäre und Kamerapresets; 46 prozedurale Bauwerkstypen mit beweglichen Teilen (Vertex-Shader), Instancing je Typ, Distanz-LOD (hoch/niedrig), Einwachs-Animation, Aggregation großer Stückzahlen. Details: [ARCHITEKTUR.md](ARCHITEKTUR.md#darstellung-srcrender).
- Die Welt spiegelt den Zustand: Gebäudezahlen, Gebäude früherer Ären, Megaprojekt-Stufen (Orbitalring, Dyson-Schwarm …), Kolonien.
- Effekte: Bloom, GPU-Partikel, Akkretionsscheibe, Gravitationslinse, Schockwellen, Vignette/Körnung/Chroma – einzeln abschaltbar (Dev).
- Kamera: Orbit, Touch, Pinch, Pan, Flüge, Bauwerksfokus per Tippen, Evolutionsflug zwischen den Welten, Kinomodus mit Autopilot, Vollbild.
- Qualitätspresets Eco, Low, Medium, High, Ultra, Cinematic; Auto mit dynamischer Auflösung und Preset-Stufen; Energiesparmodus; Kontextverlust-Behandlung; Ressourcenfreigabe beim Szenenwechsel.
- Filmsequenzen für Evolution, Durchbruch, Megaprojekt, erste Kolonie, Prestige, Reality Reset, erste Infinity – überspringbar, gedrosselt, Voll/Kurz/Aus.
- UI: eigenes SVG-Icon-System ohne Emoji, eigene Schriften (OFL, lokal), Welt-Dock, Ära-Auswahl, animierte Zähler, Desktop-/Tablet-/Hoch- und Querformat-Layouts mit Safe Areas.
- Berater mit ausschließlich zustandsbasierten Hinweisen (Unit-Tests), abschaltbar.
- Audio: Klanglandschaft je Zeitalter, Musik in vier dynamischen Schichten, Sequenz-Cues, leise Kaufgeräusche; komplett prozedural, keine Audiodateien.
- PWA: Manifest, Icons, Service Worker (Precache inkl. Schriften, Offline-Neustart E2E-getestet), GitHub-Pages-Workflow. Die Live-URL wurde am 16.12.2026 im Browser verifiziert. Offen ist ein manueller Schritt: Pages-Quelle auf „GitHub Actions“ umstellen, siehe README.

**Entwicklerwerkzeuge** (versteckt; jede *Spielstand*-Manipulation legt einen Wiederherstellungspunkt an und markiert den Stand als TEST)
- Ressourcen und Freischaltungen manipulieren, Subsysteme zurücksetzen.
- Zeit: 1–1000×, Pause, Einzeltick, Offline-Simulation bis 30 Tage.
- **Grafik & Welt (neu, reine Darstellung – verändert den Spielstand nicht):** alle 12 Weltansichten, Übergänge, Kamerapresets, freie Kamera, Kino-Autopilot, Qualitätsumschaltung, Effekt-Schalter, Stresstest (×10⁹), Megaprojekt-Vorschau, Live-Werte (FPS, Frame-Zeit, Draw Calls, Dreiecke, Objekte, Instanzen, Geometrien, Texturen, Shader, WebGL-Version, Kontext), Screenshot (PNG) und UI-Ausblenden, Modellvorschau mit LOD-Umschaltung.
- **Sequenzen & Audio (neu):** jede Sequenzart abspielen, Effekte, Cues, Klanglandschaften aller Ären, Intensitätsregler.
- Diagnose: FPS, Tickdauer, Multiplikatoren, Engpässe, Savegröße, Service Worker, Validierung, Roundtrip und Fehlerprotokoll.
- 11 Testprofile: frisch, 10 min, 1 h, 1 Tag, 1 Woche, fortgeschritten, alle Zeitalter, Endgame, Extrem, beschädigt und alter v1-Stand.

**Qualitätssicherung**
- **Stand 0.5.0:** vitest 112/112 bestanden, Playwright-E2E 54/54 bestanden (vollständiger Lauf gegen den finalen Produktionsbuild, SwiftShader). Die folgenden Zeilen beschreiben, was in früheren Versionen hinzukam.
**Live-Prüfung 0.5.0** (2026-12-17, https://dennodhn.github.io/AEON/, Deploy von `f9a0f3d`, headless Chromium/SwiftShader, kein echtes Gerät): Versionszeile „Version 0.5.0 · Speicherformat v7 · Speicher: IndexedDB“; frischer Spielstand, Kontext-Hauptaktion „Bauen“ per Tippen → 1 Anlage; Spielstand nicht als Test markiert; Produktionsketten (3 Zeilen) und Artefakte-Panel öffnen; Service Worker aktiv; **Offline-Neustart** (Netz getrennt, Seite neu geladen) startet mit 3D-Welt, Zeitalter 1 und der gebauten Anlage; 0 Konsolenfehler, 0 fehlgeschlagene Anfragen.
- vitest (54 Tests, davon 17 zur Welt): Zahlen, Inhaltsintegrität, Ökonomie, Prestige, Automatisierung, Offline gegen Online, 30 Tage offline, Saves und Migration (v4→v5), Berater; Welt: Atlas-Baum, Verteilung = Gesamtzahl, Modi/Aus/Lagerstätte/Überlast wirken auf `computeRates`, Prioritäten, Modernisierung/Spezialisierung/Infrastruktur, Erkunden → Erschließen → dort bauen, Horizont, Verwaltung, Prestige behält Land, Offline-Erkundung.
- 41 Playwright-E2E-Tests gegen den Produktionsbuild. Neu in 0.3 – die Abnahmepunkte im Browser:
  - frisches Spiel: erste Anlage bauen → Schild in der Welt antippen → Detailansicht → Volllast ändert die Energierate messbar (×1,5);
  - Ebene hinauf → Gebiet erkunden (Echtzeit) → erschließen → betreten → dort bauen → über den Atlas zur ersten Basis zurück;
  - Regionalverwaltung einschalten → sie erkundet und erschließt selbständig neue Standorte;
  - alle 9 Maßstabsebenen von Standort bis Multiversum rendern;
  - ohne WebGL (`--disable-3d-apis`) übernimmt die 2D-Karte, Bauen, Anlagenwahl und Ebenenwechsel funktionieren;
  - Kontextverlust (`WEBGL_lose_context`) → nach 5 s 2D-Karte, Spiel läuft weiter, keine Konsolenfehler.
- Visuelle QA: Screenshots aller 12 Ären auf Telefon, Tablet und Desktop in mehreren Presets (`tools/shots.mjs`, Kontaktbögen in `reports/visual-qa/`), vorher/nachher.
- Browser-Durchlauf des Frühspiels in Echtzeit (frischer, regulärer Spielstand, nur Impuls + Berater-Aktionen + Forschung): Zeitalter 2 nach ca. 5:50 min, keine Laufzeitfehler, Spielstand nicht als Test markiert.
- Render-Leistungsmatrix (`tools/perf.mjs` → `reports/PERFORMANCE.md`).
- Balancing-Simulator mit 8 Spielertypen von 10 min bis 365 Tage; die Bots spielen die Welt mit (Erkunden, Erschließen, Modernisieren, Infrastruktur, Spezialisierung). Bericht: `reports/balance-report.md`. Die Welt-Boni wurden nach Messung gegen den Phase-II-Code gedämpft; Abweichungen und Restunterschiede stehen in [BALANCING.md](BALANCING.md#phase-iii-räumliche-wirtschaft-03).

## Offen / bewusst nicht umgesetzt

- **Phase IV, Punkt 6 (allgemeines High-End-Modell-Upgrade):** nur teilweise umgesetzt.
  - Umgesetzt: sichtbarer Betriebszustand aller Anlagen und fünf neue Wahrzeichen.
  - Nicht umgesetzt: Die 46 Bauwerksmodelle selbst wurden in Phase IV **nicht** neu modelliert; sie stammen aus Phase II.
  - Kein PBR-Texturpaket.
- **Phase V, auf 0.6+ verschoben** (siehe [PHASE5.md](PHASE5.md#4-release-aufteilung)): Ingenieurslabor, prozedurale Welterweiterung, Kreativmodus/Sandbox, Audio 2.0, weitere Sequenzen, dynamische Ereignisse und Post-Infinity-Endspiel, Dev-Tools 3.0, Einzelüberarbeitung der 46 Gebäudemodelle (0.5 bringt Stufen, Bauphasen und Verkehr für alle Modelle; die Grundformen sind die aus 0.4).
- **Frontier Operations** (0.5):
  - Umfang: 4 eigene Rümpfe, 3 Waffen, 3 Verteidigungen, 3 Formationen, Doktrin und Live-Befehle, 4 Kommandanten, 4 Fraktionen, Flaggschiffe; Gefecht, Patrouille, Überfall, Expedition; endlose Sektoren.
  - Nicht vorhanden: mehrere gleichzeitige Einsätze, eigene Missionsketten, Wiedergabe älterer Berichte, Fraktions-Diplomatie.
  - Die Kampfwerte sind per Simulator abgestimmt, nicht mit Spielern. Der Balancing-Bot spielt Frontier nicht.

- **Welt-Inhalt:** 52 handgesetzte Orte. Es gibt keine prozedural erzeugten weiteren Standorte; ab einer gewissen Größe wachsen vorhandene Standorte durch Verdichtung statt durch neue Orte. Die 3D-Kartenebenen sind stilisiert (Marker, Verbindungen, Transportströme), keine frei begehbaren Planetenoberflächen.
- **Sprache:** Die Oberfläche gibt es nur auf Deutsch. Texte liegen in den Inhaltsdateien; ein i18n-Layer fehlt.
- **Cloud-Speicher und Konten:** Es gibt keine. Spielstände sind nur lokal und lassen sich per Export übertragen.
- **Post-Infinity:** Nach Infinity beginnt der Zyklus von vorn mit stärkeren IP-Upgrades. Eine weitere Ebene mit eigenen Mechaniken (z. B. „Eternity“) gibt es nicht.
- **Barrierefreiheit:** Es gibt „Bewegung reduzieren“, Tastaturbedienung der Buttons und ARIA-Grundlagen. Ein vollständiger Screenreader-Durchgang wurde nicht gemacht.
- **Keine Tests auf echten Geräten.** In der Entwicklungsumgebung standen weder iPhone/iPad noch Android-Geräte noch eine Desktop-GPU zur Verfügung. Alle Grafik- und Leistungsprüfungen liefen in headless Chromium mit SwiftShader (Software-Rasterizer) und emulierten Viewports (390×844, 844×390, 1024×768, 1600×900). Hardwareunabhängige Werte (0.5: Draw Calls ≤ 133, Dreiecke ≤ 0,93 Mio. bei *Cinematic*, ≤ 0,36 Mio. bei *High*, ≤ 0,17 Mio. bei *Medium*) sind gemessen; das 60-FPS-Ziel auf echten Telefonen ist **nicht** verifiziert. Ebenso wurden Safe Areas, Touch-Gesten, Vollbild und Audio nicht auf echter Hardware geprüft. Für 0.3 und 0.4 gilt dasselbe – die Phase-IV-Prüfungen (Kinomodus-Ausstieg, Navigation, Kampagne, Gefechtsansicht) liefen mit emuliertem Touch auf einem 390 × 844-Viewport, nicht auf echten Telefonen: Die gemeldeten Probleme „nur Planetenansicht / kein 3D“ konnten nicht auf den betroffenen Geräten nachgestellt werden. Die Ursachen sind aus Code und Browser-Simulation abgeleitet; dass die 2D-Karte auf genau diesen Geräten einspringt, ist plausibel, aber **nicht auf echter Hardware bestätigt**. Ebenfalls nur emuliert: Touch-Bedienung der Weltschilder (Playwright `hasTouch`).
- **Audio:** Die Musik ist algorithmisch und nutzt keine Samples. Sie wurde in dieser Umgebung nicht abgehört (kein Audioausgang); geprüft sind nur Fehlerfreiheit und Ablauf.

## Bekannte Einschränkungen

- **Balancing:** Die Kurve ist mit Bots kalibriert, nicht mit echten Spielern. Die Bots sind teils besser (Dauerbetrieb, perfekte Prestige-Zeitpunkte), teils schlechter (keine Ereignisplanung, einfache Herausforderungsstrategie) als Menschen.
  - Späte Prestige-Ebenen hängen stark von Upgrade-Kosten und passiven Exponenten ab. Die Konstanten stehen zentral in `content/prestige.ts`, `engine/prestige.ts` und `engine/economy.ts`.
- **Spielerbeobachtung:** Gemessen wurden nur Bots. Wie lange echte Spieler bis zu einem Meilenstein brauchen, ist noch nicht beobachtet.
- **Startphase des Idle-Spielers:** Wer nie klickt und nur alle 8 h fünf Minuten spielt, kommt in den ersten Stunden langsam voran, weil die Energiekapazität früh begrenzt. Ab den ersten Automatisierungen wird das deutlich besser.
- **Bestehende Spielstände:** Ältere Stände (vor der Skalenänderung ab Zeitalter 6) laden fehlerfrei, ihre späten Ressourcenmengen passen aber nicht mehr exakt zur neuen Skala.
