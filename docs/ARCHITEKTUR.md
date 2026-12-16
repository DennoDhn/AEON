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
- **Versionierte Migrationen.** `SAVE_VERSION` ist derzeit 4. `migrate()` führt die Schritte 1→2→3→4 aus. Danach repariert `revive()` defekte Werte (NaN, negativ, unbekannte IDs) und `validateState()` meldet Probleme.
- **Export.** Base64-JSON mit Prüfsumme. Ein manipulierter oder beschädigter Import wird abgelehnt.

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
- **Kinomodus** (Taste C oder Welt-Dock): UI ausgeblendet, Letterbox, Kamera-Autopilot. Vollbild über die Fullscreen-API, wo verfügbar (nicht auf dem iPhone).
- **Animierte Werte:** Ressourcenzähler interpolieren zwischen den 5-Hz-UI-Ticks (Bestand + Netto·Δt, an Kapazität geklemmt).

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
- **Neue Inhalte im Save:** `SAVE_VERSION` erhöhen und einen Migrationsschritt in `save/serialize.ts` ergänzen.
