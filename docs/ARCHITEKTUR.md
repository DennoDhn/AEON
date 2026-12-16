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
             ├─► render/World         Three.js, liest 2×/s einen Snapshot (WorldApi)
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

Abwesenheit wird **mit der vollständigen Simulation** nachgespielt: Produktion, Engpässe, Kapazitäten, Automatisierung, Forschungswarteschlange, Expeditionen und Ereignisse mit Standardentscheidung. Dafür werden höchstens 2400 geometrisch wachsende Schritte verwendet. Über 600 s läuft das in einem Web Worker mit Fortschrittsanzeige. Danach zeigt eine Zusammenfassung Gewinne, Forschungen, Käufe, Expeditionen, Ereignisse und Erfolge. Tests sichern zwei Eigenschaften ab: Online und offline weichen um weniger als 0.1 log10 ab, und 30 Tage offline bleiben endlich.

## Speicherung (`save/*`)

- **Backend.** Bevorzugt IndexedDB, sonst localStorage, sonst Arbeitsspeicher. `navigator.storage.persist()` wird angefragt.
- **Slots.** `main`, `slot2`, `slot3` und `test`. Autosave alle 30 s sowie bei `visibilitychange` und `pagehide`. Automatische Sicherung alle 10 min, außerdem vor Prestige, Import, Slotwechsel und jeder Dev-Aktion. Bis zu 12 Backups je Slot.
- **Versionierte Migrationen.** `SAVE_VERSION` ist derzeit 4. `migrate()` führt die Schritte 1→2→3→4 aus. Danach repariert `revive()` defekte Werte (NaN, negativ, unbekannte IDs) und `validateState()` meldet Probleme.
- **Export.** Base64-JSON mit Prüfsumme. Ein manipulierter oder beschädigter Import wird abgelehnt.

## Darstellung (`render/world.ts`)

- Three.js mit ACES-Tonemapping und UnrealBloom. Qualitätsstufen low, medium, high und ultra steuern Auflösung, Partikelzahl, Bloom und Instanzen. Bei niedrigen FPS wird die Qualität automatisch gesenkt. Es gibt ein FPS-Limit und einen Energiesparmodus. Ist der Tab verborgen, pausiert das Rendering.
- **Acht Ebenen**, die mit der Zivilisationsskala überblenden: Maschinen, Industriestadt, Planet, Orbit, Sternsystem mit Dyson-Schwarm, Galaxie, kosmisches Netz und Multiversum-Blasen. Instancing wird für Gebäude, Satelliten und Partikel genutzt. Jedes Zeitalter hat eigene Farbe und Atmosphäre.
- Ein WebGL-Kontextverlust wird abgefangen, nach der Wiederherstellung wird die Szene neu aufgebaut.

## Audio (`audio/engine.ts`)

Die Musik ist generativ und unterscheidet sich je Zeitalter in Tonart, Tempo und Helligkeit. Sie besteht aus Pad, Bass, Arpeggio und Puls mit Look-ahead-Scheduler. Dazu kommen Ambient-Rauschen und Drone sowie Klangeffekte mit Ratenbegrenzung. Es gibt vier Busse (Master, Musik, Effekte, Ambient) mit Reglern, Kompressor und Faltungshall. Der AudioContext entsteht erst bei der ersten Interaktion.

## Erweiterung

- **Neues Gebäude:** einen Eintrag in `content/buildings.ts` anlegen (Zeitalter, Stufe `t`, Kosten- und Ertragsgewichte, ggf. `requires`). Kosten, Ertrag, Freischalt-Tech, drei Verfeinerungs-Techs und Meilenstein-Erfolge werden generiert.
- **Neue Ressource:** in `content/resources.ts` mit passendem `lv` anlegen. Der Integritätstest prüft, dass jede Ressource produziert und genutzt wird.
- **Neue Prestige-Upgrades, Herausforderungen oder Ereignisse:** als Daten mit Effekt-Objekten anlegen. Neue Effektarten werden in `content/effects.ts` und `engine/modifiers.ts` ergänzt.
- **Neue Inhalte im Save:** `SAVE_VERSION` erhöhen und einen Migrationsschritt in `save/serialize.ts` ergänzen.
