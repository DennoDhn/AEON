# Architektur

## Leitprinzipien

1. **Simulation ohne Grafik.** `src/engine` hängt weder von DOM noch von Three.js ab. Dieselben Funktionen laufen im Browser-Hauptthread, in Web Workern (Offline-Simulation, Testprofile), in vitest und im Balancing-Simulator unter Node.
2. **Datengetriebene Inhalte.** Zeitalter, Ressourcen, Gebäude, Technologien, Prestige-Ebenen, Herausforderungen, Errungenschaften, Megaprojekte und Ereignisse sind Daten in `src/content`. Wirkungen werden als kleine Effekt-Objekte beschrieben (`src/content/effects.ts`, z. B. `{ t: 'prodMul', target: 'era:4', v: 2 }`) und zentral von `engine/modifiers.ts` ausgewertet.
3. **Ein Zustand, serialisierbar.** `GameState` (`engine/state.ts`) ist ein reines Datenobjekt. Abgeleitete Werte wie Multiplikatoren und Raten werden gecacht und über `markDirty(s)` invalidiert.
4. **Determinismus.** Zufall läuft nur über den gespeicherten Mulberry32-RNG (`core/rng.ts`). Gleicher Seed und gleiche Eingaben ergeben denselben Spielverlauf. Ein Test prüft das.

## Schichten

```
main.ts ──► Game (game.ts)            Spielschleife, Autosave, Backups, Offline-Aufholung, Ereignisbus
             │
             ├─► engine/*             tick(), Kaufen, Forschen, Prestige, Automatisierung …
             ├─► save/*               serialize/migrate/revive/validate, IndexedDB-Backend
             ├─► ui/App + panels/*    DOM-Oberfläche (liest State, ruft Engine-Funktionen)
             ├─► render/World         Three.js-Engine, 12 Ära-Szenen, liest 2×/s einen Snapshot
             └─► audio/AudioEngine    Web Audio, reagiert auf Spielereignisse (AudioApi)
```

UI, Welt und Audio sind austauschbar. Ohne WebGL läuft das Spiel ohne Welt weiter, ohne AudioContext mit `NullAudio`.

## Zahlenmodell (`core/bignum.ts`)

- `Big` ist unveränderlich: Mantisse `m ∈ [1,10)` und Exponent `e` als Number, Wertebereich bis etwa 10^(10^15).
- Jede Operation normalisiert. NaN, ±Infinity und negative Ergebnisse werden auf 0 bzw. gültige Werte geklemmt, Subtraktion sättigt bei 0.
- Serialisiert wird als `"m|e"`. `formatBig` kennt vier Notationen: kompakt (K, M, … Dc, Vg …), wissenschaftlich, Ingenieur und Buchstaben.

## Wirtschaft (`engine/economy.ts`, `content/buildings.ts`)

- Jede Ressource hat einen **Wertpegel** `lv`: log10 ihres Werts in Energieeinheiten. Jedes Zeitalter hat eine **Skala**, den log10-Wert, ab dem es beginnt.
- Gebäudekosten und -erträge werden **aus Skala, Stufe `t` und Amortisationszeit erzeugt** (`ECON` in `buildings.ts`). Kosten liegen bei `10^(Skala + t·Spanne·0.15)`. Die Amortisation wächst mit Stufe (×1.55) und Zeitalter (×1.8). Damit bleibt jede Ressourcenkette numerisch konsistent, auch wenn Inhalte hinzukommen.
- Multiplikatoren werden als **log10-Summen** geführt (`engine/modifiers.ts`). Quellen sind Effekte aus Techs, Upgrades, Errungenschaften, Projekten, Artefakten, Realitäten und Herausforderungen. Die UI zeigt jede Quelle einzeln (*Statistik → Multiplikatoren*).
- `computeRates` berechnet Produktion, Verbrauch und Netto. **Engpässe** werden in drei Iterationen gedrosselt: Fehlt ein Input, laufen die Verbraucher anteilig langsamer. Lagerkapazitäten begrenzen den Bestand.
- Zeitalterwechsel sind Schwellen: Jede geforderte Ressource muss `10^(nächste Skala + 0.5 − lv)` erreichen. Verbraucht wird dabei nichts.

## Fortschrittsebenen

| Ebene | Datei | Kern |
|---|---|---|
| Forschung | `engine/progression.ts` | DAG aus 464 Techs (azyklisch, getestet), Doktrinen (exklusive Wahl), Warteschlange |
| Megaprojekte | `engine/progression.ts` | mehrstufige Beiträge, dauerhafte Laufboni |
| Expeditionen | `engine/expeditions.ts` | prozedurale Systeme aus dem Seed, Risiko, Kolonien, Artefakte |
| Ereignisse | `engine/events.ts` | gewichtete Ziehung, Entscheidungen, Standardwahl offline |
| Prestige | `engine/prestige.ts` | Gewinn = x^p · 10^Multiplikatoren mit x = (log10(Laufwert) − Schwelle)/Teiler. Ebenen setzen definierte Teilmengen zurück. Upgrades mit überlinear wachsenden Kosten |
| Herausforderungen | `engine/prestige.ts` | Regelmodifikatoren, Zielzeitalter, dauerhafte Belohnungen |
| Errungenschaften | `engine/achievements.ts` | generiert aus Meilensteintabellen plus geheime Bedingungen |

## Automatisierung (`engine/automation.ts`)

- **Autokäufer.** Im Smart-Modus wählt er nach Amortisation und Engpass, überspringt Umwandler, die ihre Inputs aushungern würden (`wouldStarve`), und hält eine Reserve.
- **Zielschutz.** Ressourcen, die für das nächste Zeitalter fehlen und nicht wachsen, werden geschützt: Verbraucher werden pausiert, bis das Ziel erreicht ist (mit Hysterese).
- **Regeln.** Der visuelle Editor erzeugt Datenobjekte: Bedingungen (Ressource, Rate, Füllstand, Gebäudeanzahl, Zeitalter, Prestigegewinn, Laufzeit) mit UND/ODER, Aktionen (kaufen, forschen, Fähigkeit, Projekt, Zeitalter, Prestige) und optional *BIS Reserve*. Die Zahl der Regelplätze wird freigeschaltet.

## Offline (`engine/offline.ts`, `workers/offline.worker.ts`)

Abwesenheit wird **mit der vollständigen Simulation** nachgespielt: Produktion, Engpässe, Kapazitäten, Automatisierung, Forschungswarteschlange, Expeditionen und Ereignisse mit Standardentscheidung. Dafür werden höchstens 2400 geometrisch wachsende Schritte verwendet. Über 600 s läuft das in einem Web Worker mit Fortschrittsanzeige. Danach zeigt eine Zusammenfassung Gewinne, Forschungen, Käufe, Expeditionen, Ereignisse und Erfolge. Tests sichern zwei Eigenschaften ab: Online und offline stimmen in den Kapazitätsmetriken (Gebäude, Forschung, Wertrate) überein, und 30 Tage offline bleiben endlich. Die frühere „×27-Abweichung“ beim Energiebestand ist in [BALANCING.md](BALANCING.md) analysiert: ein Messzeitpunkt-Artefakt des Sägezahn-Bestands, dazu ein echter Fehler im Automatik-Takt (behoben, Regressionstest).

## Speicherung (`save/*`)

- **Backend.** Bevorzugt IndexedDB, sonst localStorage, sonst Arbeitsspeicher. `navigator.storage.persist()` wird angefragt.
- **Slots.** `main`, `slot2`, `slot3` und `test`. Autosave alle 30 s sowie bei `visibilitychange` und `pagehide`. Automatische Sicherung alle 10 min, außerdem vor Prestige, Import, Slotwechsel und jeder Dev-Aktion. Bis zu 12 Backups je Slot.
- **Versionierte Migrationen.** `SAVE_VERSION` ist derzeit 5. `migrate()` führt die Schritte 1→2→3→4→5 aus. Danach repariert `revive()` defekte Werte (NaN, negativ, unbekannte IDs) und `validateState()` meldet Probleme.
- **Export.** Base64-JSON mit Prüfsumme. Ein manipulierter oder beschädigter Import wird abgelehnt.

## Welt als Spielfläche (`content/atlas.ts`, `engine/world.ts`) – seit 0.3

Die Wirtschaft ist räumlich. `s.buildings` bleibt die **maßgebliche Gesamtzahl** je Gebäudetyp (Kosten, Prestige, Erfolge, Bots rechnen weiter damit); `s.world.sites` verteilt genau diese Stückzahlen auf Standorte. `syncWorld` hält beide Seiten deckungsgleich (Test „placement sums“).

- **Atlas.** Ein fester Baum aus 52 Knoten auf 8 Maßstabsebenen: Standort (28) → Region (7) → Kontinent → Planet → Sternsystem → Galaxie → Universum → Multiversum. Jeder Standort hat Zeitalterfenster, Fläche (`cap`), Lagerstätten (z. B. Erz ×1,5), erlaubte Gebäudezweige und Kosten fürs Erkunden/Erschließen. Ein neuer Spielstand beginnt an `s_base`; `horizon(s)` ist die höchste Ebene, die der Fortschritt schon erreicht hat – höhere Ebenen sind weder sichtbar noch ansteuerbar.
- **Erkunden → Erschließen → Bauen.** Erkunden kostet Ressourcen und Zeit (läuft auch offline weiter), Erschließen kostet einmalig. Neue Anlagen entstehen am aktuell betrachteten Standort, wenn er Platz hat und den Typ zulässt, sonst am besten freien Standort (`placeScore`: Lagerstätte, Spezialisierung, Auslastung).
- **Wirksame Stückzahl.** `computeRates` rechnet mit `effective(s)`: je Standort und Typ `n × Lagerstätte × Spezialisierung × Modernisierung × Logistik × Betriebsmodus × Überlast`. Daraus folgen Produktion *und* Verbrauch; der Detailbildschirm zeigt jeden Faktor einzeln.
  - Lagerstätte: `1 + (m−1)·0,2` (`DEPOSIT_EFFECT`; ×1,5-Vorkommen → +10 %).
  - Spezialisierung (ab 12 Anlagen): passende Zweige ×1,08, übrige ×0,95 (`SPEC_MUL`).
  - Modernisierung (Stufe 0–5, Obergrenze wächst mit erforschten Zweig-Techs): Produktion ×1,04, Verbrauch ×1,02 je Stufe (`MODERN`); Kosten: 25 % der Gruppe × (Stufe+1)^1,4 zum Preis der nächsten Einheit (`MODERN_COST`).
  - Infrastruktur: Versorgungsnetz (−5 % Verbrauch/Stufe), Logistik (+3 % Produktion, +10 % Lager), Erschließung (+50 % Fläche).
  - Betriebsmodus: Spar (×0,7 Produktion / ×0,45 Verbrauch), Normal, Volllast (×1,5 / ×2,0); dazu Aus und eine Kaufpriorität je Typ.
  - Überlast: Anlagen über der Fläche arbeiten mit 50 %. Die Fläche wächst mit späteren Zeitaltern (Verdichtung bis ×16), alte Standorte bleiben so nutzbar.
- **Verwaltung (Automatisierung über Maßstäbe).** `tickGovernors` läuft im Automatik-Takt. Komplex-/Standortsteuerung ab Zeitalter 2 (Fläche, Modernisierung, Netz/Logistik), Regionalverwaltung ab 3 (zusätzlich: erkundet und erschließt neue Standorte der Region, wählt Spezialisierungen), Kontinental/Planetar ab 4, System ab 5, Galaxie ab 7, Universum ab 10, Multiversum ab 11. Eine höhere Verwaltung deckt alle Unterknoten ab. Ausgegeben wird höchstens ein fester Anteil des Bestands (25–30 %).
- **Prestige.** Anlagen, Modernisierung und Modi verschwinden mit dem Lauf; Land, Erkundung, Infrastruktur und Verwaltungen bleiben (`resetWorldRun`).
- **Speicherstand.** `SAVE_VERSION` 5. Die Migration 4→5 verteilt vorhandene Gebäude auf die Standorte ihres Zeitalters und markiert sie als erschlossen; ältere Stände laufen 1→…→5.

## Darstellung der Welt (Phase III)

`WorldView` (`render/api.ts`) ist die Schnittstelle zwischen Oberfläche und Darstellung. Es gibt zwei Umsetzungen:

| Umsetzung | Datei | Wann |
|---|---|---|
| `World` (`kind '3d'`) | `render/world.ts`, `render/scenes/atlas.ts` | WebGL2 verfügbar und Gesundheitsprüfung bestanden |
| `FlatWorld` (`kind '2d'`) | `render/flat.ts` | kein WebGL2, Fehler im 3D-Pfad, oder Einstellung *Weltdarstellung: 2D-Karte* |

- Die 3D-Standortansicht zeigt die Anlagen des Standorts als Komplexe (Instancing je Typ), Straßen, Lagerstätten und Warenflüsse; Karten-Ebenen (Region bis Multiversum) zeigen Kinder als Marker mit Zustand, Verbindungen und Transportströmen.
- **Pins** (`ui/worldui.ts`) sind HTML-Elemente über der Welt: die 12 größten Anlagengruppen bzw. die Kinderknoten. Tippen öffnet das Anlagen- bzw. Gebietspanel. Pins werden aus Bildschirmrändern, Leisten und Bottom-Sheet herausgehalten.
- **Navigation.** Ortsleiste (Ebene hinauf, Pfad, Verwalten), Herauszoomen über die Kamera wechselt eine Ebene hinauf, Tippen auf einen Marker hinein, der Atlas-Baum im Welt-Sheet springt überallhin (nur bis zum Horizont).
- **2D-Karte.** Canvas 2D ohne WebGL: Standort mit Hub, Sechseck-Feldern je Anlagengruppe, Straßen und Flusspunkten; Karten-Ebenen mit Hintergrund je Maßstab. Gleiche Pins, gleiche Panels, gleiche Navigation (Ziehen, Rad/Pinch, Tippen).

### Kompatibilität: Befund „nur Planetenansicht / kein 3D“

Echte Geräte standen nicht zur Verfügung. Die Ursachen wurden aus dem Code und durch Nachstellen in headless Chromium (SwiftShader sowie `--disable-3d-apis` für „kein WebGL“) ermittelt; Kontextverlust und fehlende Float-Erweiterungen sind nur im Code behandelt, nicht auf Hardware nachgestellt:

1. **Three.js r18x setzt WebGL2 voraus.** Die alte Prüfung akzeptierte auch WebGL1; Geräte ohne WebGL2 (ältere iOS-Versionen, Blocklisten-GPUs) bekamen eine Ausnahme beim Renderer-Aufbau und sahen nur den Hintergrund. Jetzt: WebGL2-Probe vorab.
2. **Float-Render-Targets.** Bloom braucht `EXT_color_buffer_float`/half-float. Fehlt die Erweiterung, wird ohne Nachbearbeitung gerendert statt schwarz.
3. **Veralteter Service-Worker-Cache.** Der alte Service Worker löschte beim Update alle alten Caches sofort. Eine noch offene Seite lud danach Lazy-Chunks (die 3D-Engine wird nachgeladen) mit 404 – übrig blieb die statische Oberfläche. Jetzt: der vorherige Cache bleibt erhalten, Navigationen gehen mit `no-cache`, `updateViaCache: 'none'`, Chunk-Import mit einmaligem Neuladen, Hinweis bei neuer Version.
4. **„Nur Planet“** war in 0.2 die Orbital-Szene ab Zeitalter 5: Wer dort einstieg, sah nur den Planeten, nicht seine Anlagen – Spielfläche gab es nicht. Seit 0.3 öffnet das Spiel den Standort mit den eigenen Anlagen.
5. **Laufzeitfehler und Kontextverlust.** Renderfehler werden gezählt, nach dem ersten Bild prüft ein 16×16-`readPixels`, ob überhaupt gezeichnet wird; ein Kontextverlust über 5 s oder wiederholte Fehler schalten auf die 2D-Karte um (`onFail`).

## Darstellung (`src/render`)

Die Welt ist eine eigene Render-Engine auf Three.js. Sie zeigt den Spielstand, ist aber nie dessen Quelle: `World` liest zweimal pro Sekunde einen `Snap` (Zeitalter, Gebäudezahlen, Megaprojekt-Stufen, Kolonien, Prestige, Wertrate).

| Datei | Aufgabe |
|---|---|
| `kit.ts` | `ModelBuilder`: Teile (Box, Fase, Zylinder, Drehkörper, Torus, Hyperboloid, Rotor …) werden zu **einer** Geometrie mit 6 Materialgruppen verschmolzen (Rumpf, Metall, Glühen, Glas, Akzent, Fenster). Bewegliche Teile tragen `aAnim`/`aPivot`-Attribute und werden im Vertex-Shader animiert (Rotation, Schwingen) – ohne CPU-Kosten je Instanz. Eigene Materialien: PBR mit Panelfugen und Fensterlicht, Glühen mit Puls, Holo-Fresnel. |
| `models.ts` | 46 prozedurale Bauwerkstypen (Zelle, Hochofen, Raffinerie, Serverfarm, KI-Kern, Fusionsreaktor, Arkologie, Weltraumlift, Werft, Dyson-Kollektor, Quantenrechner, Zeitkristall, Tesserakt, Universenblase …), jeweils in hoher und niedriger Detailstufe. |
| `field.ts` | `ModelField`: ein `InstancedMesh` je Gebäudetyp, LOD-Wechsel nach Kameradistanz, Einwachs-Animation. **Aggregation:** Bis 10 Gebäude wird jedes gezeigt, darüber wächst die Zahl logarithmisch (`10 + 7·log2(n/10)`, gedeckelt je Qualitätsstufe) und jede Instanz wird größer und heller (`boostFor`). 1 Milliarde Maschinen sehen dadurch deutlich mächtiger aus als 1000, ohne Millionen Objekte zu zeichnen. Layouts: Distrikte, Orbits, Cluster. |
| `fx.ts` | GPU-Partikel (aufsteigend, Ströme, Orbits – im Shader animiert), Himmels- und Weltraumkuppeln, Terrain mit emissiven Mustern (Adern, Leiterbahnen, Risse), Wasser, Planet mit Stadtlichtern, Atmosphäre, Stern mit Korona, Akkretionsscheibe mit Doppler-Helligkeit, Galaxie, Leuchtlinien, Schockwellen. |
| `scenes/*.ts` | **12 Ära-Szenen**, je eine eigene `THREE.Scene` mit eigener Beleuchtung, Umgebung (PMREM), Bloom-/Belichtungswerten und Kamerapresets: Genesis, Industrial, Singularity, Planetary (Oberflächen), Orbital, Interstellar, Galactic (Raum), Quantum, Gravity (Schwarzes Loch mit Linseneffekt), Dimensional, Multiverse, Beyond (exotisch). Gebäude früherer Ären bleiben als äußere Ringe sichtbar; Megaprojekte (Orbitalring, Dyson-Schwarm, …) wachsen mit ihren Stufen. |
| `camera.ts` | `CameraRig`: Orbit mit Trägheit, Pinch/Wheel-Zoom, Zwei-Finger-Pan, Flüge mit Bogen und Easing, Fokus auf Bauwerke (Tippen), Kino-Autopilot, freie Kamera (Dev), Kamerawackeln, Hochformat-Kompensation. |
| `world.ts` | Renderer, Nachbearbeitung (RenderPass → UnrealBloom → OutputPass → Finish-Shader mit Gravitationslinse, Vignette, Körnung, chromatischer Aberration), Szenenwechsel mit Überblendung bzw. Evolutionsflug, Qualitätspresets, dynamische Auflösung, Kontextverlust. |
| `preview.ts` | Dev-Werkzeug: eigenständige Drehteller-Vorschau eines Modells (eigener Kontext, wird beim Schließen freigegeben). |

**Qualitätspresets** `eco`, `low`, `medium`, `high`, `ultra`, `cinematic` steuern Pixelverhältnis, Instanz-Obergrenze, Partikel, Schatten, Bloom-Auflösung, Detailstufe und FPS-Ziel. In *Auto* senkt die Engine zuerst die dynamische Auflösung (bis 60 %) und erst danach das Preset; bei stabil hoher Bildrate geht es wieder hoch. Energiesparmodus erzwingt `eco` und 30 FPS. Verborgene Tabs rendern nicht. Messwerte: [`reports/PERFORMANCE.md`](../reports/PERFORMANCE.md).

## Oberfläche (`src/ui`)

- **Layout.** Desktop: Welt im Zentrum, Ressourcenleiste links, Panels als Seitenleiste rechts, Navigationsleiste unten mittig, Welt-Dock rechts. Telefon (Hochformat): kompakte Kopfzeile mit horizontaler Ressourcenleiste, Impuls und Fähigkeiten im Daumenbereich unten rechts, Panels als Bottom-Sheet, Welt-Dock mit drei Knöpfen. Querformat auf Telefonen nutzt das Seitenleisten-Layout. Safe Areas (iOS) werden berücksichtigt.
- **Icons und Schrift** (`icons.ts`): eine eigene Linien-Icon-Familie als Inline-SVG für Navigation, Aktionen und alle 35 Ressourcen – keine Emoji. Schriften: Exo 2 und JetBrains Mono (SIL OFL), lokal gebündelt und vom Service Worker vorgehalten.
- **Berater** (`advisor.ts`): Hinweise werden ausschließlich aus dem aktuellen Zustand berechnet – Engpässe mit wirksamstem Erzeuger (gemessene Leistung je Gebäude aus `rates.bOut` geteilt durch Kosten), volle Lager, schwächste Zeitalteranforderung mit Restzeit, die Technologie, die einen fehlenden Erzeuger freischaltet, bezahlbare Forschung, lohnendes Prestige (Gewinn mindestens Verdopplung, Laufzeit > 10 min), ungenutzte Automatik, bereite Megaprojekte und Fähigkeiten. Jeder Hinweis hat eine Begründung und meist eine direkte Aktion. Abschaltbar.
- **Filmsequenzen** (`sequences.ts`): Letterbox-Karten mit Buchstaben-Animation, Liste der neuen Möglichkeiten und Kameraflug (`World.playEvolution` / `World.flourish`) für Evolution, Forschungsdurchbruch (Schlüsseltechnologien), vollendetes Megaprojekt, erste Kolonie, Prestige-Ebenen, Reality Reset und erste Infinity. Immer überspringbar (Knopf oder Esc), gedrosselt bei Serien (z. B. Auto-Prestige), Einstellung *Voll / Kurz / Aus* – *Aus* gilt ausnahmslos.
- **Kinomodus** (Taste C oder Welt-Dock „Kino“): UI ausgeblendet, Letterbox, Kamera-Autopilot. Ein „Beenden“-Knopf liegt außerhalb von `#ui` über allem (Safe Area); Tippen weckt ihn, Esc/C/Panel-Tasten beenden, Ziehen pausiert den Autopiloten nur. Beim Verlassen fliegt die Kamera zur vorherigen Ansicht. Vollbild ist davon getrennt (Fullscreen-API, wo verfügbar – nicht auf dem iPhone).
- **Animierte Werte:** Ressourcenzähler interpolieren zwischen den 5-Hz-UI-Ticks (Bestand + Netto·Δt, an Kapazität geklemmt).

## Phase IV: Navigation, Kampagne, Frontier (0.4)

- **Zahlen und Layout-Stabilität** (`core/bignum.ts` `formatStable`, `ui/dom.ts`, `ui/panel.ts`):
  - Jede Zahl hat eine feste Form: 3 signifikante Stellen, mitlaufende Nullen, Suffixe bis Dc, danach wissenschaftlich.
  - Kostenchips werden nur gepatcht (`patchCosts`).
  - `interacting()` verschiebt strukturelle Neuaufbauten, solange der Finger auf dem Bildschirm ist oder bis 1,2 s nach Scrollen oder Tippen.
  - Binder (5 Hz) ändern nur Text und Klassen.
- **Navigation** (`engine/nav.ts`, `ui/navigator.ts`):
  - Favoriten, Verlauf und gesehene Freischaltungen liegen im Spielstand (`nav`).
  - `ladder()` liefert die Maßstabsleiter des aktuellen Pfads mit Sperrhinweisen.
  - `search()` durchsucht Orte (ohne Spoiler über das nächste Zeitalter hinaus) und eigene Anlagen.
  - Kamera und Navigation sind getrennte Blätter.
- **Kampagne** (`engine/campaign.ts`, `ui/panels/campaign.ts`):
  - Missionen sind Daten: Bedingung als Funktion des Spielstands (`goal(s) → {have, need}`), Belohnung, Navigationsziel (`go`).
  - Ausgewertet wird mit 1 Hz in `app.update`. Die erste Auswertung nach dem Laden ist still: Sie holt erledigte Ziele ohne Belohnung nach.
  - Belohnungen sind entweder Ressourcensekunden der aktuellen Produktion oder ein einziger Schub `campaign-boost`, der verlängert, aber nie gestapelt wird.
  - `app.goMission` öffnet Panel oder Ort und hebt das Ziel hervor (`.mhl`, gefunden über `data-bid`, `data-tech` und `data-layer`).
- **Immersion** (`render/field.ts`, `render/kit.ts`, `render/landmark.ts`):
  - Der grüne Kanal der Instanzfarbe trägt die Aktivität einer Anlagengruppe (0,4 + 0,6 · Auslastung).
  - Der Vertex-Shader skaliert damit Drehung und Bewegung; die Farbe zeigt aus, Mangel, Spar- oder Volllast.
  - Wahrzeichen bauen sich je abgeschlossener Megaprojekt-Stufe aus Segmenten auf. Die laufende Stufe erscheint als Hologramm, skaliert mit dem Baufortschritt.
- **Frontier Operations** (`engine/frontier.ts`, `ui/panels/frontier.ts`, `ui/battle.ts`, `render/battle.ts`):
  - **Mechanik ohne Darstellung.** `simulate()` rechnet ein Gefecht deterministisch in 1-s-Schritten: Annäherung bis zur kürzesten Reichweite, Schaden je Typ gesammelt, dann Schild- bzw. Panzerungsabzug, Schildregeneration, Formationen auf ausgeteilten und erlittenen Schaden. Das Ergebnis enthält eine Zeitleiste (`frames`).
  - **Ablauf.** `launch()` legt den Einsatz mit Seed an, `sim.tick` beendet ihn nach Spielzeit, also auch offline (`finish()`: Überlebende zurück, Beute, Bericht).
  - **Speichern.** `frames` werden nie gespeichert (`serialize`-Replacer); `restoreOp()` simuliert sie beim Laden aus Seed, Staffeln, Stufen und Formation neu.
  - **Währung.** Kosten und Beute zählen in Sekunden der am weitesten entwickelten Ressource, die wirklich wächst (`frontierRes`: positives Netto, keine Kapazitätsgrenze). Hauptressourcen, die vollständig weiterverarbeitet werden, wären sonst unbezahlbar.
  - **Darstellung.** `render/battle.ts` spielt nur die Zeitleiste ab. `Battle3D` hat einen eigenen kleinen WebGL-Renderer (instanzierte Schiffe je Staffel, Strahlen, Geschosse und Raketen je Schadenstyp, Fresnel-Schilde, Explosionen, Drehen per Ziehen); die Welt pausiert so lange. `Battle2D` ist die Canvas-Ansicht für Geräte ohne WebGL2 oder für die 2D-Karte.
  - **Wiedergabe.** Live folgt der Spielzeit: erst der Anflug, dann das Gefecht in Echtzeit. ×4, ×16 und „Zum Ende“ sind eine Vorschau; die Beute kommt trotzdem erst zum Einsatzende.

## Phase V: Awakening (0.5)

- **Kontext-Hauptaktion** (`engine/context.ts`, `ui/worldui.ts`):
  - `contextAction(s, node)` liefert genau einen nächsten Schritt je Ort (`explore`, `open`, `enter`, `build`, `expand`, `modernize`, `manage`, `wait`) mit `ok` und Begründung.
  - `runContext()` ruft dieselben Engine-Funktionen auf wie die Panels (`startScan`, `openSite`, `buyBuilding` …); es gibt keinen Sonderweg.
  - Auf Kartenebenen zeigt die Aktion auf einen Ort darunter (erkunden, erschließen) oder betritt den Standort mit den meisten Anlagen.
- **Produktionsketten** (`ui/panels/chains.ts`): liest nur `game.rates` (`bOut`, `bCons`, `eff`, `net`) und den Spielstand; „+1 Erzeuger“ nutzt `buyBuilding`. Engpass = negatives Netto oder gedrosselte Verbraucher (`eff < 0,95`).
- **Einsteiger-/Expertenansicht** (`ui/panel.ts` `simpleUi`, `markExpert`): Nach jedem `build()` markiert die Basisklasse bekannte Expertenabschnitte (Titel und Geschwister bis zum nächsten Titel) und Expertentabs mit `x-only`; die Körperklasse `ui-simple` blendet sie per CSS aus. Die Panels selbst kennen den Modus nicht.
- **Lebendige Welt** (`render/traffic.ts`, `render/kit.ts`):
  - Verkehr: Routen kommen aus `siteFlows` (nur eingeschaltete Gruppen mit Ausstoß), das Gewicht folgt dem Logarithmus des Flusses; höchstens 48 Fahrzeuge als zwei instanzierte Meshes.
  - Bauphasen und Modernisierungsstufen: `ModelBuilder.add(..., stage)` schreibt ein `aStage`-Attribut; der Shader blendet Teile oberhalb der Stufe der Gruppe aus (keine CPU-Arbeit je Bild). Bodenanlagen bekommen gemeinsame Ausbauteile (`siteUpgrades`), Raumanlagen `orbitalUpgrades`, fünf Modelle eigene Teile.
- **Artefakte 2.0** (`content/relics.ts`, `engine/relicfx.ts`, `engine/relics.ts`, `ui/panels/relics.ts`, `render/archive.ts`):
  - `relicfx.ts` ist rein (keine Engine-Importe): Definitionen, prozedurale Einzelstücke (`procRelic`, deterministisch aus der ID), Stufen-Skalierung, Summen mit Deckel (`CAPS`), Dämpfung der Wirtschaftseffekte (`ECON_SCALE`).
  - `relics.ts` würfelt Funde (`rollFind`: Fundchance je Quelle, Trockenserien-Schutz, Seltenheits-Schutz), prüft Geheimnisse alle 5 s, verwaltet Fähigkeiten, Ausstellung und Rekonstruktion. Es hängt sich über `worldHooks.onScanDone` und `frontierHooks.onWin` ein, damit `world.ts` und `frontier.ts` es nicht importieren (keine Zyklen).
  - Wirkung: `modifiers.ts` faltet die Summen als Quelle „Artefaktsammlung“ in log10 ein (keine Multiplikation untereinander, also keine Kaskaden); Erkundungstempo in `scanTime`, Ausstellung als Faktor in `groupMul`.
  - Spielstand v7 (`relics`); die Migration 6→7 übernimmt bisherige Expeditions-Artefakte in die Fundgeschichte.
- **Frontier 2.0** (`engine/frontier.ts`, `ui/panels/frontier.ts`, `ui/battle.ts`):
  - `simulate(mine, foe, formation, seed, cfg)` bekommt Doktrin (`orders`: Energie w/s/e, Ziel, Rückzugsschwelle, Fähigkeit, Automatik), Befehle (`cmds`: Tick + Änderung), Kommandant und Fraktion.
  - **Live-Befehle** werden mit dem aktuellen Tick an `op.cmds` angehängt; `issue()` simuliert den Einsatz aus Seed und allen Befehlen neu. Gespeichert werden nur Befehle, nie die Zeitleiste – das Ergebnis ist offline und nach dem Neuladen identisch.
  - Rückzug: Schiffe, die sich zurückziehen, feuern nicht und nehmen weniger Schaden; der Einsatz endet mit `retreat`.
  - Sektoren tragen eine Fraktion mit Taktik; jeder 5. Sektor hat ein Flaggschiff (`dread`, nur Gegner). Patrouillen (ab Zeitalter 3) schicken nur Drohnen.

## Audio (`audio/engine.ts`)

Vollständig prozedural mit Web Audio – es werden keine Audiodateien verwendet, rechtlich gibt es daher nichts zu lizenzieren.

- **Klanglandschaft je Zeitalter:** Rauschbett (Farbe, Pegel, Bewegung), Drone-Teiltöne, ggf. Netzbrummen und eine Textur aus seltenen Ereignissen (Blasen, Hochofen-Schläge, Datenzirpen, Funkrauschen, Chor-Formanten, Quanten-Pings, Gravitationsdruck, Glocken, Obertonreihe).
- **Musik in vier Schichten** (Pad/Bass, Arpeggio, Puls, Leitmelodie) mit Look-ahead-Scheduler; die Spielintensität (Zeitalterfortschritt, aktive Fähigkeiten, Evolution bereit) blendet die Schichten ein und aus.
- **Cues für Sequenzen:** Riser und Impact-Akkord; die normale Musik wird währenddessen abgesenkt.
- Kaufgeräusche sind bewusst leise und ratenbegrenzt. Busse: Master, Musik, Atmosphäre, Oberfläche, Effekte – mit Kompressor und Faltungshall. Der AudioContext entsteht erst bei der ersten Interaktion (iOS).

## Erweiterung

- **Neues Gebäude:** einen Eintrag in `content/buildings.ts` anlegen (Zeitalter, Stufe `t`, Kosten- und Ertragsgewichte, ggf. `requires`). Kosten, Ertrag, Freischalt-Tech, drei Verfeinerungs-Techs und Meilenstein-Erfolge werden generiert.
- **Neue Ressource:** in `content/resources.ts` mit passendem `lv` anlegen. Der Integritätstest prüft, dass jede Ressource produziert und genutzt wird.
- **Neue Prestige-Upgrades, Herausforderungen oder Ereignisse:** als Daten mit Effekt-Objekten anlegen. Neue Effektarten werden in `content/effects.ts` und `engine/modifiers.ts` ergänzt.
- **Neue Inhalte im Save:** `SAVE_VERSION` erhöhen (aktuell 6) und einen Migrationsschritt in `save/serialize.ts` ergänzen.
- **Neue Mission:** Eintrag in `CHAPTERS` (`engine/campaign.ts`) mit Bedingung, Navigationsziel und Belohnung; der Inhaltstest prüft eindeutige IDs und auswertbare Bedingungen.
- **Neue Schiffsbauteile:** Einträge in `CHASSIS`/`WEAPONS`/`DEFENSES` und `ABSORB` (`engine/frontier.ts`); die Unit-Tests prüfen Determinismus und Konter.
