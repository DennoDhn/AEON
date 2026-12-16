# AEON – Beyond Infinity

> *From Nothing. Beyond Everything.*

AEON ist ein kosmisches Incremental-Game. Es beginnt mit einem einzelnen Energiefunken und führt über zwölf Zeitalter bis jenseits der Unendlichkeit. Das Spiel läuft vollständig im Browser, ist als PWA offline spielbar und kommt ohne Werbung, Mikrotransaktionen oder Energiesperren aus.

## Schnellstart

```bash
npm install
npm run dev        # Entwicklungsserver (http://localhost:5173)
npm run build      # Typprüfung + Produktionsbuild nach dist/
npm run preview    # gebauten Stand lokal ausliefern (inkl. Service Worker)
```

Qualitätssicherung:

```bash
npm run typecheck  # tsc --noEmit (strict)
npm test           # vitest: Unit- und Integrationstests (Engine, Saves, Inhalte)
npm run e2e        # Playwright-E2E gegen den Produktionsbuild (vorher npm run build)
npm run balance    # Headless-Balancing-Simulator → reports/balance-report.md
npm run balance -- quick          # kurze Matrix
npm run balance -- active 7d      # ein Spielertyp, ein Zeitraum
```

Für die E2E-Tests muss Playwright mit Chromium verfügbar sein. `tools/pw.mjs` findet auch eine global installierte Version.

## Inhalt (Stand dieser Version)

| Bereich | Umfang |
|---|---|
| Zeitalter | 12 (Genesis → Beyond Infinity), jedes mit eigenen Ressourcen, Gebäuden, Forschung, Doktrinen, Lore und eigener 3D-Atmosphäre |
| Ressourcen | 35 (30 produzierbar, 5 Prestige-Währungen) |
| Gebäude | 101 (Produzenten, Umwandler, Lager, Verstärker) |
| Technologien | 464 in 16 Forschungszweigen, mit Liste und Baumansicht sowie Forschungswarteschlange |
| Prestige | 5 Ebenen (Rebirth, Ascension, Singularity, Reality Reset, Infinity), 32 Upgrades, 6 Realitäten |
| Herausforderungen | 18 Regelwerke × 3 Stufen = 54 |
| Errungenschaften | 306, davon 10 geheim |
| Megaprojekte | 11, mehrstufig |
| Ereignisse | 19, mit Entscheidungen |
| Expeditionen | prozedurale Sternkarte, Kolonisierung, Artefakte |
| Automatisierung | Autokäufer (smart, Reserve, Zielschutz), Auto-Forschung, Auto-Zeitalter, Auto-Prestige und ein visueller Regel-Editor (WENN … UND/ODER … DANN … BIS Reserve) |

## Bedienung in Kürze

- **Bauen:** Kaufmengen ×1/10/100/1000/MAX/eigene Zahl. Jede Karte zeigt Ertrag, Effizienz und Engpässe und hat einen Pause-Schalter.
- **Impuls:** Tippen auf die Welt erzeugt aktive Produktion. Fähigkeiten (Überladung, Zeitsprung, …) haben Abklingzeiten.
- **Prestige:** Jede Ebene zeigt vor dem Zurücksetzen, was verloren geht und was bleibt. Vor jedem Prestige wird automatisch ein Wiederherstellungspunkt angelegt.
- **Einstellungen:** Notation (kompakt, wissenschaftlich, Ingenieur, Buchstaben), Grafikqualität, FPS-Limit, Energiesparmodus, vier Lautstärkeregler, Spielstände, Export/Import.
- **Entwicklerwerkzeuge:** Unter *Einstellungen → Über* siebenmal auf die Versionsnummer tippen. Jede Aktion legt vorher einen Wiederherstellungspunkt an und markiert den Spielstand dauerhaft als **TEST**. Es gibt einen eigenen Test-Slot.

## Projektstruktur

```
src/core        Big-Number-Arithmetik, deterministischer RNG
src/content     datengetriebene Inhalte (Ressourcen, Zeitalter, Gebäude, Techs, Prestige, …)
src/engine      Simulation ohne Grafik: Ökonomie, Fortschritt, Prestige, Automatisierung, Offline
src/save        Serialisierung, Migrationen, Validierung, IndexedDB-Speicher
src/balance     Spieler-Bots für den Balancing-Simulator
src/render      Three.js-Welt (8 Ebenen, Bloom, Instancing, LOD)
src/audio       generative Web-Audio-Musik und Klangeffekte
src/ui          mobile-first Oberfläche (Panels, Modale, Regel-Editor, Dev-Menü)
src/workers     Web Worker (Offline-Simulation, Testprofile)
src/dev         reine Hilfsfunktionen der Entwicklerwerkzeuge und Testprofile
tests           vitest
tools           E2E, Balancing, Icons, Schnellchecks
docs            Architektur, Status, Balancing
```

Weitere Dokumentation:

- [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md): Aufbau, Datenfluss, Zahlenmodell und Erweiterung.
- [docs/BALANCING.md](docs/BALANCING.md): Wirtschaftsmodell, Stellschrauben und Simulatorergebnisse.
- [docs/STATUS.md](docs/STATUS.md): was fertig ist, was fehlt und bekannte Einschränkungen.
