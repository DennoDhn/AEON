# AEON – Beyond Infinity

> *From Nothing. Beyond Everything.*

AEON ist ein kosmisches Incremental-Game. Es beginnt mit einem einzelnen Energiefunken und führt über zwölf Zeitalter bis jenseits der Unendlichkeit. Das Spiel läuft vollständig im Browser, ist als PWA offline spielbar und kommt ohne Werbung, Mikrotransaktionen oder Energiesperren aus.

**Version 0.5 „Awakening“:**
- Jeder Ort nennt seinen nächsten Schritt: Die Ortsleiste trägt eine Hauptaktion (Erkunden, Erschließen, Bauen, Ausbauen, Modernisieren, Betreten), und die **Produktionsketten** zeigen Erzeuger, Verbraucher und Engpässe je Ressource mit Ein-Klick-Behebung.
- Einsteigeransicht bis Zeitalter 3, danach (oder auf Wunsch) die volle Expertenansicht.
- **Artefakte 2.0:** 62 Artefakte in 7 Seltenheiten plus prozedurale Einzelstücke, Katalog mit Fundhinweisen, Fundgeschichte, Rekonstruktion, Geheimnisse, Ausstellung an einem Standort und ein Archiv-Pavillon in der Welt.
- **Frontier 2.0:** Kommando-Doktrin (Energieverteilung, Zielpriorität, Rückzug, Fähigkeiten), Live-Befehle mitten im Gefecht, Kommandanten, Fraktionen, Flaggschiffe, Drohnenpatrouillen ab Zeitalter 3.
- Lebendige Welt: Transporte folgen den echten Warenflüssen, Modernisierungsstufen und Bauphasen sind an den Anlagen sichtbar, ruhigere Farben statt Neon.

**Version 0.4 „Kommando“:**
- Stabile Oberfläche: Knöpfe bewegen sich auch bei rasenden Zahlen nicht mehr.
- Ein Kinomodus, der sich immer verlassen lässt.
- Navigation mit Zur Basis, Favoriten, Verlauf, Suche und Neu-Freischaltungen.
- Eine Kampagne mit 15 Kapiteln, deren Missionen direkt zum richtigen Bedienelement führen.
- Sichtbarer Betriebszustand aller Anlagen und wachsende Wahrzeichen der Megaprojekte.
- Neu und optional: **Frontier Operations**. Eigene Schiffe aus Bauteilen kämpfen in einer 3D-Gefechtsansicht um Grenzsektoren. Das Gefecht wird deterministisch simuliert; Kosten und Beute bemessen sich an der eigenen Produktion.

**Version 0.3 „Lebendige Welt“:** Die Welt ist jetzt die Spielfläche. Jede Anlage steht an einem Ort; Standorte, Regionen, Kontinente, Planeten, Sternsysteme, Galaxien, Universen und das Multiversum werden nacheinander erkundet, erschlossen und schließlich von Verwaltungen selbständig geführt. Anlagen lassen sich in der Welt antippen und steuern (Modus, Modernisierung, Priorität, Umsiedeln …) – mit echter Wirkung auf die Simulation. Ohne WebGL2 übernimmt eine 2D-Karte.

Version 0.2 „Cinematic Evolution“ brachte die eigene 3D-Engine mit zwölf Welten, Filmsequenzen, Kinomodus, Berater und dynamischer Musik.

Online spielen: <https://dennodhn.github.io/AEON/> (GitHub Pages, siehe [Veröffentlichung](#veröffentlichung-github-pages)).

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
npx tsx tools/balance.ts --offline  # Online-gegen-Offline-Vergleich
node tools/shots.mjs out phone,tablet,desktop 1-12 high   # Screenshots aller Ären
node tools/perf.mjs endgame       # Render-Leistungsmatrix → reports/PERFORMANCE.md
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
| Expeditionen | prozedurale Sternkarte, Kolonisierung |
| Artefakte | 62 in 7 Seltenheiten (Gewöhnlich … Transzendent) plus prozedurale Einzelstücke; Funde aus Erkundung, Frontier und Expeditionen, 6 Geheimnisse; Effekte mit Deckel, aktive Fähigkeiten, Ausstellung, Rekonstruktion |
| Automatisierung | Autokäufer (smart, Reserve, Zielschutz), Auto-Forschung, Auto-Zeitalter, Auto-Prestige und ein visueller Regel-Editor (WENN … UND/ODER … DANN … BIS Reserve) |
| Welt | 52 Orte auf 8 Maßstabsebenen, Lagerstätten, Infrastruktur, Spezialisierung, Modernisierung, Verwaltung je Ebene; 3D-Ansicht je Maßstab und 2D-Karte als Ausweichdarstellung |
| 3D-Engine | 12 Ära-Szenen, 46 prozedurale Bauwerkstypen mit beweglichen Teilen, Instancing + LOD, Megaprojekte sichtbar, 6 Qualitätspresets |
| Kampagne | 15 Kapitel × 3 Hauptmissionen + Nebenmissionen, 5 Langzeitziele, 4 wiederholbare Aufgaben; überspringbar, ausblendbar |
| Frontier Operations | optionaler PvE-Modus: Drohnenpatrouillen ab Zeitalter 3, Flotte ab Zeitalter 5; 4 Rümpfe (Drohne, Korvette, Fregatte, Kreuzer) × 3 Waffen × 3 Verteidigungen, 3 Formationen, Kommando-Doktrin und Live-Befehle, 4 Kommandanten, 4 Fraktionen, Flaggschiff alle 5 Sektoren, Gefechte, Überfälle, Expeditionen, Bauteilstufen Mk I–IV, 3D-Gefechtsansicht |
| Inszenierung | Filmsequenzen (Evolution, Durchbruch, Megaprojekt, Kolonie, Prestige, Reality, Infinity), Kinomodus, Klanglandschaft je Zeitalter, dynamische Musik |

## Bedienung in Kürze

- **Bauen:** Kaufmengen ×1/10/100/1000/MAX/eigene Zahl. Jede Karte zeigt Ertrag, Effizienz und Engpässe und hat einen Pause-Schalter.
- **Impuls:** Der runde Knopf (Telefon: unten rechts im Daumenbereich, Leertaste am Desktop) erzeugt aktive Produktion. Fähigkeiten (Overdrive, Erkenntnisschub, Zeitsprung) haben Abklingzeiten.
- **Welt:** Ziehen dreht, zwei Finger oder Mausrad zoomen. Die Schilder über den Anlagen öffnen deren Detailansicht (Leistung, Faktoren, Modus, Modernisierung, Priorität, Umsiedeln). Die Ortsleiste oben führt eine Ebene hinauf (auch: weit herauszoomen), Marker auf Karten führen hinein; „Verwalten“ öffnet das Gebietspanel (Erkunden, Erschließen, Infrastruktur, Spezialisierung, Verwaltung). Das Welt-Dock enthält „Karte“ (Navigation), „Kamera“ (Ansichten, Fokus, Vollbild) und „Kino“ (Taste C; verlassen über „Beenden“, Esc oder erneut C).
- **Weltdarstellung:** *Einstellungen → Weltdarstellung* schaltet zwischen 3D und 2D-Karte. Ohne WebGL2 oder bei wiederholten Grafikfehlern wechselt das Spiel selbst auf die 2D-Karte.
- **Kampagne:** Das Band oben zeigt die aktuelle Mission mit Fortschritt; Antippen führt direkt zum passenden Menü oder Ort und hebt das Bedienelement hervor. „Mehr → Kampagne“ zeigt alle Missionen, Langzeitziele und wiederholbaren Aufgaben, mit Überspringen und Ausblenden.
- **Navigation:** Welt-Dock „Karte“: Zur Basis, Ebene hinauf, Merken, Zuletzt besucht, Suche (Orte und eigene Anlagen), Neu freigeschaltet, Maßstabsleiter, Baum. „Kamera“: Ansichten, Fokus, Kino, Vollbild. Die Ortsleiste oben hat klickbare Pfadglieder.
- **Hauptaktion:** Der Knopf unter der Ortsleiste führt den nächsten sinnvollen Schritt am aktuellen Ort aus. Ist er nicht möglich, nennt er den Grund und öffnet den Ort.
- **Produktionsketten** („Mehr → Produktionsketten“): je Ressource Erzeuger links, Verbraucher rechts, Engpässe zuerst; „+1 …“ baut den passenden Erzeuger.
- **Artefakte** („Mehr → Artefakte“): Inventar, Katalog, Fundgeschichte; Fähigkeiten einsetzen, Artefakte an einem erschlossenen Standort ausstellen, aus Fragmenten rekonstruieren.
- **Frontier Operations** (Patrouillen ab Zeitalter 3, Flotte ab Zeitalter 5, „Mehr → Frontier“): Schiffe bauen, Kommandant und Doktrin wählen, Sektor wählen (Siegchance wird angezeigt, riskante Gefechte fragen nach), Gefecht, Überfall oder Expedition starten. Im laufenden Gefecht lassen sich Energie, Ziel, Fähigkeit und Rückzug live ändern. „Gefecht ansehen“ öffnet die 3D-Ansicht (Pause, ×1/×4/×16, Live, Zum Ende, Schließen oder Esc). Eine Niederlage kostet nur Schiffe.
- **Berater:** Das Band oben zeigt den wichtigsten Hinweis aus deinem Spielstand (Engpass, volles Lager, nächstes Ziel mit Restzeit, lohnende Forschung, Prestige …). Antippen zeigt alle Hinweise mit Begründung und direkter Aktion (Taste A).
- **Prestige:** Jede Ebene zeigt vor dem Zurücksetzen, was verloren geht und was bleibt. Vor jedem Prestige wird automatisch ein Wiederherstellungspunkt angelegt.
- **Einstellungen:** Notation (kompakt, wissenschaftlich, Ingenieur, Buchstaben), Grafikqualität (Auto, Eco … Kino), Auflösung, FPS-Limit, Energiesparmodus, Filmsequenzen (Voll/Kurz/Aus), Ansicht (Automatisch/Einsteiger/Experte), Berater, Lautstärkeregler, Spielstände, Export/Import.
- **Entwicklerwerkzeuge:** Unter *Einstellungen → Über* siebenmal auf die Versionsnummer tippen. Jede Spielstand-Aktion legt vorher einen Wiederherstellungspunkt an und markiert den Spielstand dauerhaft als **TEST**. Es gibt einen eigenen Test-Slot. Die Bereiche *Grafik & Welt* und *Sequenzen & Audio* wirken nur auf Darstellung und Ton und lassen den Spielstand unverändert.

## Projektstruktur

```
src/core        Big-Number-Arithmetik, deterministischer RNG
src/content     datengetriebene Inhalte (Ressourcen, Zeitalter, Gebäude, Techs, Prestige, …)
src/engine      Simulation ohne Grafik: Ökonomie, Welt/Standorte, Fortschritt, Prestige, Automatisierung, Offline
src/save        Serialisierung, Migrationen, Validierung, IndexedDB-Speicher
src/balance     Spieler-Bots für den Balancing-Simulator
src/render      3D-Engine (Modellbaukasten, 46 Bauwerke, Felder/LOD, Effekte, Ära- und Atlas-Szenen, Kamera) und 2D-Karte
src/audio       prozedurale Klanglandschaften, Schichtmusik, Sequenz-Cues
src/ui          Oberfläche (Panels, Berater, Sequenzen, Icons, Regel-Editor, Dev-Menü)
src/workers     Web Worker (Offline-Simulation, Testprofile)
src/dev         reine Hilfsfunktionen der Entwicklerwerkzeuge und Testprofile
tests           vitest
tools           E2E, Balancing, Screenshots, Leistungsmatrix, Icons
docs            Architektur, Status, Balancing
reports         Balancing-, Leistungs- und visuelle QA-Berichte
```

Weitere Dokumentation:

- [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md): Aufbau, Datenfluss, Zahlenmodell und Erweiterung.
- [docs/BALANCING.md](docs/BALANCING.md): Wirtschaftsmodell, Stellschrauben und Simulatorergebnisse.
- [docs/STATUS.md](docs/STATUS.md): was fertig ist, was fehlt und bekannte Einschränkungen.

## Veröffentlichung (GitHub Pages)

`.github/workflows/pages.yml` baut bei jedem Push auf `main` (Typprüfung, Unit-Tests, Build) und veröffentlicht `dist/` über GitHub Actions. Der Build nutzt relative Pfade (`base: './'`), Service Worker und Manifest liegen im selben Verzeichnis – die Seite funktioniert daher unter `https://<user>.github.io/<repo>/` ohne Anpassung. Der Service Worker verwendet je Build einen neuen Cache-Namen, so dass nach einem Update keine veralteten Dateien ausgeliefert werden.

Einmalige Einstellung im Repository: *Settings → Pages → Build and deployment → Source: **GitHub Actions***.

**Aktueller Stand (17.12.2026, Version 0.3.0, Commit `6719641`):** Workflow „Deploy to GitHub Pages“ erfolgreich. <https://dennodhn.github.io/AEON/> im Browser geprüft (headless Chromium, Telefon-Viewport):
- ausgeliefert wird der Build 0.3.0 (Service-Worker-Cache `aeon-0.3.0-…`), Spielstand-Version 5;
- mit WebGL: 3D-Welt startet an der ersten Basis, Anlage bauen → Schild antippen → Volllast hebt die Energierate von 0,841 auf 1,262/s, „Ebene hinauf“ führt in die Region;
- ohne WebGL (`--disable-3d-apis`): derselbe Ablauf auf der 2D-Karte;
- keine Konsolenfehler, keine fehlgeschlagenen Anfragen, Service Worker registriert.

Die Pages-Quelle steht im Repository noch auf „Deploy from a branch“. Deshalb läuft neben dem Actions-Deployment bei jedem Push zusätzlich GitHub's Legacy-Jekyll-Build (`pages build and deployment`). Bisher hat jedes Mal das Actions-Deployment als letztes veröffentlicht. Garantiert ist diese Reihenfolge aber nicht: gewinnt der Legacy-Build, wären die rohen Quellen online (weißer Bildschirm). Der Versuch, das im Workflow per `workflow_run` abzufangen, funktioniert nicht, weil GitHub für diesen internen Build keinen solchen Trigger auslöst. Er wurde daher wieder entfernt. Die Einstellung lässt sich aus dieser Entwicklungsumgebung nicht ändern (API-Zugriff 403). **Kleinster manueller Schritt:** obige Einstellung auf „GitHub Actions“ umstellen.

Lizenzen von Drittinhalten: Three.js (MIT), Exo 2 und JetBrains Mono (SIL Open Font License 1.1, über `@fontsource-variable`). Audio ist vollständig prozedural erzeugt; es werden keine Audiodateien verwendet.
