# Projektstatus

Ehrlicher Stand dieser Version (0.1.0). „Fertig“ heißt: implementiert, im Spiel erreichbar und durch Unit-, E2E- oder Simulatortests abgedeckt.

## Fertig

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
- Export und Import mit Prüfsumme, versionierte Migrationen (v1 bis v4), Reparatur und Validierung beschädigter Stände.

**Präsentation**
- Mobile-first-UI mit 12 Panels und Desktop-Layout.
- Three.js-Welt mit 8 Ebenen, Bloom, Instancing, vier Qualitätsstufen mit Auto-Anpassung, FPS-Limit, Energiesparmodus und Behandlung von Kontextverlust.
- Generative Musik je Zeitalter, Klangeffekte, Ambient und 4 Lautstärkebusse.
- PWA: Manifest, Icons, Service Worker (Precache, Offline-Neustart E2E-getestet).

**Entwicklerwerkzeuge** (versteckt; jede Aktion legt einen Wiederherstellungspunkt an und markiert den Stand als TEST)
- Ressourcen und Freischaltungen manipulieren, Subsysteme zurücksetzen.
- Zeit: 1–1000×, Pause, Einzeltick, Offline-Simulation bis 30 Tage.
- Diagnose: FPS, Tickdauer, Multiplikatoren, Engpässe, Savegröße, Service Worker, Validierung, Roundtrip und Fehlerprotokoll.
- 11 Testprofile: frisch, 10 min, 1 h, 1 Tag, 1 Woche, fortgeschritten, alle Zeitalter, Endgame, Extrem, beschädigt und alter v1-Stand.

**Qualitätssicherung**
- vitest: Zahlen, Inhaltsintegrität, Ökonomie, Prestige, Automatisierung, Offline gegen Online, 30 Tage offline, Saves und Migration.
- 32 Playwright-E2E-Tests:
  - Boot, Rendering und Kauf
  - alle Panels und alle Weltebenen
  - Offline, Prestige und Persistenz
  - beschädigte und extreme Stände
  - Export/Import und PWA-Offline
- Balancing-Simulator mit 8 Spielertypen von 10 min bis 365 Tage. Der Bericht liegt in `reports/balance-report.md`, siehe auch [BALANCING.md](BALANCING.md).

## Offen / bewusst nicht umgesetzt

- **Sprache:** Die Oberfläche gibt es nur auf Deutsch. Texte liegen in den Inhaltsdateien; ein i18n-Layer fehlt.
- **Cloud-Speicher und Konten:** Es gibt keine. Spielstände sind nur lokal und lassen sich per Export übertragen.
- **Post-Infinity:** Nach Infinity beginnt der Zyklus von vorn mit stärkeren IP-Upgrades. Eine weitere Ebene mit eigenen Mechaniken (z. B. „Eternity“) gibt es nicht.
- **LOD:** Die Detailstufen kommen aus Qualitätsstufen (Partikelzahl, Auflösung, Bloom) und dem Überblenden der Ebenen. Eine geometrische Distanz-LOD je Objekt gibt es nicht.
- **Barrierefreiheit:** Es gibt „Bewegung reduzieren“, Tastaturbedienung der Buttons und ARIA-Grundlagen. Ein vollständiger Screenreader-Durchgang wurde nicht gemacht.
- **Audio:** Die Musik ist algorithmisch und nutzt keine Samples. Die Qualität hängt vom Gerät ab und wurde nicht auf echten Mobilgeräten abgehört.
- **Grafiktests:** Die E2E-Tests laufen mit SwiftShader (Software-WebGL). Auf echter mobiler GPU-Hardware wurden Leistung und Optik nicht gemessen.

## Bekannte Einschränkungen

- **Balancing:** Die Kurve ist mit Bots kalibriert, nicht mit echten Spielern. Die Bots sind teils besser (Dauerbetrieb, perfekte Prestige-Zeitpunkte), teils schlechter (keine Ereignisplanung, einfache Herausforderungsstrategie) als Menschen.
  - Späte Prestige-Ebenen hängen stark von Upgrade-Kosten und passiven Exponenten ab. Die Konstanten stehen zentral in `content/prestige.ts`, `engine/prestige.ts` und `engine/economy.ts`.
- **Spielerbeobachtung:** Gemessen wurden nur Bots. Wie lange echte Spieler bis zu einem Meilenstein brauchen, ist noch nicht beobachtet.
- **Startphase des Idle-Spielers:** Wer nie klickt und nur alle 8 h fünf Minuten spielt, kommt in den ersten Stunden langsam voran, weil die Energiekapazität früh begrenzt. Ab den ersten Automatisierungen wird das deutlich besser.
- **Bestehende Spielstände:** Ältere Stände (vor der Skalenänderung ab Zeitalter 6) laden fehlerfrei, ihre späten Ressourcenmengen passen aber nicht mehr exakt zur neuen Skala.
