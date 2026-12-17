# Balancing

## Modell

### Wertskala
Jedes Zeitalter beginnt bei einer log10-Wertskala:

| Zeitalter | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Skala | 1 | 4 | 8 | 13 | 19 | 27 | 37 | 49 | 63 | 79 | 112 | 150 |

- Die Abstände wachsen von 3 auf 16 Größenordnungen. Danach springen sie auf 33 und 38: Ab Zeitalter 10 ist Reality Reset verfügbar, und dessen Multiplikator würde kleinere Lücken sofort überspringen.
- Jede Ressource hat einen Wertpegel `lv`, also log10 des Werts einer Einheit.
- Zeitalterschwellen fordern für jede gelistete Ressource `10^(nächste Skala + 0.5 − lv)` Einheiten.

### Gebäude
Kosten und Erträge werden aus `ECON` (`src/content/buildings.ts`) erzeugt:

| Knopf | Wert | Wirkung |
|---|---|---|
| `stepFrac` | 0.15 | Kostenschritt je Stufe als Anteil der Zeitalterspanne |
| `basePayback` | 12 s | Amortisation des ersten Gebäudes |
| `paybackGrowth` | 1.55 | Amortisation × je Stufe |
| `eraPayback` | 1.8 | Amortisation × je Zeitalter |
| `defaultGrowth` / `eraGrowth` | 1.15 / +0.008 je Zeitalter | Kostenwachstum je gekaufter Einheit |
| `flowDiscount` / `costDiscount` | 0.85 / 0.5 | Rabattexponent für Ressourcen älterer Zeitalter |

### Prestige
- **Gewinn:** `x^p · 10^M` mit `x = (log10 Laufwert − Schwelle) / Teiler`. Der Gewinn ist polynomiell im Logarithmus des Laufwerts und wächst deshalb stabil, ohne Explosion.

| Ebene | Schwelle | Teiler | p | Passiv: Produktion × (1+Währung)^k |
|---|---|---|---|---|
| Rebirth | 7 | 1 | 2 | 0.4 |
| Ascension | 20 | 2 | 1.75 | 0.5 |
| Singularity | 60 | 4 | 1.5 | 0.6 |
| Reality | 79 | 5 | 1.5 | 0.7 |
| Infinity | 165 (Existenz ≥ 1e18) | 6 | 1.25 | 1.0 |

- **Querverstärkung:** Jede höhere Ebene verstärkt den Gewinn der Ebene darunter mit (1+Währung)^0.1. IP verstärkt alle Ebenen mit ^0.15.
- **Upgrade-Kosten:** `Basis · g^(Stufe · (1 + Stufe/12))`, also überlinear. Damit sättigen die Produktions-Upgrades.

## Kalibrierung mit dem Simulator

`npm run balance` spielt acht Bot-Typen über 10 min bis 365 Tage. Die Läufe sind parallel, einer pro CPU-Kern.

| Bot | Verhalten |
|---|---|
| active | dauerhaft anwesend, entscheidet alle 2 s, 4 Klicks/s |
| casual | 30 min Spiel, 4 h Pause |
| idle | 5 min Spiel, 8 h Pause, klickt nie |
| researcher | forscht zuerst |
| industrialist | baut zuerst |
| optimizer | häufige Entscheidungen, frühes Prestige |
| prestiger | prestigt sehr früh |
| random | zufällige Entscheidungen |

Abwesenheiten werden wie im Spiel nur mit Automatisierung simuliert. Der Bericht (`reports/balance-report.md`) enthält:

- Zeitpunkte der Zeitalter, Prestiges und Währungen
- längsten Stillstand, Techs, Erfolge und Herausforderungen
- dominante Produzenten
- nie gekaufte Gebäude
- Zustandsprüfungen auf NaN, Infinity, negative Werte und Save-Roundtrip
- Vergleich online gegen offline
- Extremwerttest

### Gefundene und behobene Probleme

1. **Antimaterie-Kapazität unter der Zeitalter-8-Schwelle.** Das führte zu einem dauerhaften Stillstand. Lösung: Nicht-Energie-Lager wachsen ×1.15 je Einheit.
2. **Umwandler entziehen Zielressourcen.** Beispiel: Archen verbrauchten die exotische Materie, die für das nächste Zeitalter fehlte. Lösung:
   - pausierbare Gebäude
   - Zielschutz im Autokäufer
   - Schutz gegen das Aushungern von Inputs (`wouldStarve`)
3. **Durchgehendes Prestige.** Zeitalter 12 und Infinity kamen nach etwa 7–9 h. Die Ursache war, dass globale Multiplikatoren schneller wuchsen, als die Zeitalterabstände erlaubten. Ab Zeitalter 7 fielen die Zeitalter dann im Minutentakt. Lösung:
   - Zeitalterabstände ab Zeitalter 6 vergrößert
   - passive Exponenten, Querverstärkung und Gewinnpotenzen gesenkt
   - überlineare Upgrade-Kosten
4. **Herausforderungen zu lohnend.** Alle Belohnungen zusammen ergaben etwa 10^6. Lösung: Belohnungen halbiert (im Logarithmus) und Zielzeitalter von 3/5/7 auf 4/6/8 angehoben. Außerdem kann man Herausforderungen jetzt explizit abbrechen; vorher war das ohne Echo-Gewinn nicht möglich.
5. **Zeitalter 11 wurde übersprungen.** Zeitalter 11 und 12 wurden im selben Moment erreicht, Gebäude aus Zeitalter 11 nie gekauft. Ursache: Der Multiplikatorsprung durch Reality Reset ist größer als die Lücke von 20 Größenordnungen. Lösung: Lücken 10→11 und 11→12 auf 33 und 38 vergrößert.
6. **Idle-Stillstand in Zeitalter 9.** Das Daten-Labor wurde vom Aushungerungsschutz blockiert, weil ein anderer Umwandler die Antimaterie verbrauchte. Lösung: Umwandler, die eine fehlende Zielressource liefern (`feedsGoal`), sind vom Schutz ausgenommen.
7. **Zeitsprung zu stark.** Er wirkte etwa 6× schneller. Lösung: Abklingzeit 30 min, Wirkung höchstens 2 h.

### Aktuelle Kurve

Grundlage ist `reports/balance-report.md` (volle Matrix, ein Seed je Konfiguration; die Werte streuen mit dem Seed spürbar).

| Spielertyp | Zeitalter 5 | Singularity (Z9) | Zeitalter 11 | Zeitalter 12 | Erstes Infinity |
|---|---|---|---|---|---|
| active (24/7, perfekt) | ~1–1.7 h | ~6.5 h | ~1–2.3 d | ~3–4 d | 7–30 d (19 Infinities bis Tag 30) |
| casual (~2.5 h/Tag aktiv) | ~5–9 h | ~2 d | ~8–10 d | ~13–16 d | ~3–4 Wochen (3 bis Tag 30, 18 bis Tag 90) |
| idle (5 min alle 8 h, klickt nie) | ~1.7 d | ~8.5 d | ~47–49 d | ~58–78 d | ~2–3 Monate (17 bis Tag 365) |

Einordnung:

- **Frühe Zeitalter 1–5** dauern Minuten bis Stunden. Das soll schnell Erfolgserlebnisse liefern.
- **Mittelspiel ab Zeitalter 6** wird mit Rebirth und Ascension geöffnet.
- **Zeitalter 10** ist die große Wand der Reality-Reset-Phase. Gelegenheitsspieler verbringen hier rund eine Woche.
- **Zeitalter 12 und Infinity** sind ein Ziel über Wochen bis Monate. Danach geht es mit jeder Infinity schneller.
- **Ohne Prestige** bleibt ein Lauf in Zeitalter 6 stehen. Das ist gewollt: Ab hier sind die Prestige-Ebenen der Weg nach vorn.
- **Online gegen offline (Ursachenanalyse Phase II):** Die dokumentierte Abweichung „Energie ×27“ war kein Ökonomiefehler, sondern ein Messartefakt. Im selben Lauf stimmen Gebäudezahl (3106 gegen 3107), Techs (115/115), Wertrate (Δlog10 0.004), Produktion/s und Gesamtproduktion (Δlog10 < 0.006) überein. Der Energie*bestand* ist ein Sägezahn: Der Autokäufer gibt ihn in Schüben aus. Online lagen zum Messzeitpunkt 66 s Produktion seit dem letzten Kauf auf dem Konto (614B), offline nur 2.4 s (22.7B).
  - Geprüft wurden Schrittweiten (Offline-Schrittplan 0.5–3.35 s), Autokäufe, Caps, Verbrauch, Prioritäten, Reihenfolge, Ereignisse, Forschungsabschluss und Zustandsübergänge.
  - Dabei kam ein echter, kleiner Fehler heraus: Der Automatisierungs-Akkumulator wurde auf 0 zurückgesetzt statt um 1 s verringert. Die Automatisierung lief damit je nach Schrittweite seltener als einmal pro Sekunde (bei 0.7-s-Schritten nur alle 1.4 s). Das ist behoben (Rest wird übertragen, ebenso bei der Erfolgsprüfung).
  - Danach liegt der Energiebestand bei 614B online gegen 688B offline.
  - Regressionstests in `tests/engine.test.ts`: „offline ≈ online with active autobuyer“ (Kapazitätsmaße < 1 % bzw. Δlog10 < 0.02) und „automation runs at a 1 s cadence independent of the step size“.
  - Der Bericht zeigt jetzt Kapazitätsmaße statt nur Momentanbeständen (`npm run balance -- --offline` für den Schnellvergleich).
  - Kurven und Balancing-Werte wurden nicht verändert.

### Phase III: räumliche Wirtschaft (0.3)

Die Welt bringt neue Multiplikatoren (Lagerstätten, Spezialisierung, Modernisierung, Infrastruktur). Vorgabe war, die bisherige Kurve zu bewahren. Vorgehen:

1. **Fehler gefunden:** `addUnits` las die Gesamtzahl nach der Änderung; nach einer Cache-Invalidierung zählte der erste Kauf doppelt, `syncWorld` nahm danach Anlagen von den Standorten – Produktion ging verloren. Behoben, Test „placement sums“.
2. **Ursachenmessung** mit 6 Seeds je Bot (1 h, Zeitpunkte in Minuten), verglichen mit dem *unveränderten* Phase-II-Code (Commit `362584e`, gleiche Seeds):

| Bot | Phase II | Welt, erste Werte (Lager 0,6 · Mod. 1,12 · Spez. 1,15) | Welt ohne Boni (Kontrolle) | **0.3 final** (Lager 0,2 · Mod. 1,04 · Spez. 1,08/0,95) |
|---|---|---|---|---|
| active Z4 | 54.9 (5/6 erreicht) | 50.9 (5/6) | 50.3 (4/6) | **49.6 (4/6)** |
| industrialist Z4 | 46.3 | 39.1 | 49.1 | **45.3** |
| optimizer Z4 | 46.2 | 37.5 | 43.3 | **42.3** |
| researcher Z4 | 56.3 (1/6) | 42.9 (6/6) | 54.1 (3/6) | **56.3 (6/6)** |
| casual Z3 | 13.0 | 13.1 | 13.1 | **12.6** |

   Ergebnis: Die Struktur selbst (Verteilung, Fläche, Infrastruktur, Verwaltung) ist nahezu neutral. Die Boni zusammen beschleunigten Zeitalter 3→4 um 15–25 %, weil sie sich multiplizieren und – gemessen an ihrem Ertrag – zu billig waren. Nach der Dämpfung liegen die Bots innerhalb von etwa ±10 % der Phase-II-Werte; Zeitalter 2 und 3 sind unverändert.
3. **Volle Matrix** (40 Konfigurationen, `reports/balance-report.md`, je ein Seed) gegen den Phase-II-Bericht: Das erreichte Endzeitalter ist in 33 von 40 Läufen gleich. Abweichungen gibt es in beide Richtungen und nur an Schwellen: Bei active/optimizer/researcher wird in 1 h Z5 statt Z3/Z4 erreicht, bei researcher 24 h und random 24 h ein Zeitalter weniger, bei prestiger 24 h eins mehr, bei idle 24 h fällt die erste Sitzung mit Zeitalter 2 auf eine andere 8-h-Runde. Einzelne Zeitalterzeiten streuen mit dem Seed um ×0,5–2 (das war in Phase II genauso); einen systematischen Trend zeigen erst die Mehrfach-Seeds oben. Infinities am Ende: active 30 d 21 (vorher 19), casual 90 d 20 (18), idle 90 d 4 (2), idle 365 d 13 (17). **casual 30 d** erreicht Zeitalter 12, das erste Infinity aber diesmal erst nach Tag 30 (vorher 3 bis Tag 30) – es liegt an der Grenze von „3–4 Wochen“.
4. Stellschrauben in `engine/world.ts`: `DEPOSIT_EFFECT`, `SPEC_MUL`, `MODERN`, `MODERN_COST`, `MODE`, `INFRA` (Beschreibung in `content/atlas.ts`).

Der Bot spielt die Welt wie ein aufmerksamer Spieler (`balance/bot.ts`: Erkunden/Erschließen, Fläche, Modernisierung, Infrastruktur, Spezialisierung; der Zufalls-Bot ohne Spezialisierung).

### Phase IV: Kampagne und Frontier (0.4)

Die Kampagne zahlt Belohnungen aus, Frontier Operations zahlen Beute. Vorgabe war wieder, die bisherige Kurve zu bewahren.

**Kampagne.** Der Bot kann die Kampagne mitspielen (`BOT_OPTS.campaign`: Missionen werten, wiederholbare Aufgaben sofort abholen). Das ist eine Obergrenze, denn ein Mensch holt langsamer ab. Gemessen wurde, wann das höchste Zeitalter erstmals erreicht wird, im 2-Minuten-Raster, Kampagne aus gegen an:

| Lauf | aus | erste Belohnungen (Schub ×2, volle Sekunden) | 0.4 final (Schub 20 %, Sekunden 25 %) |
|---|---|---|---|
| active Seed 1: Z3 / Z4 / Z5 | 14 / 68 / 132 min | 8 / 34 / 104 min | **12 / 66 / 130 min** |
| active Seed 2: Z3 / Z4 / Z5 | 14 / 70 / 144 min | – | **12 / 68 / 138 min** |
| casual Seed 1*: Z4 / Z5 / Z6 | 52 / 94 / 544 min | – | **44 / 90 / 512 min** |

\* Durch das 2-Minuten-Raster ist der casual-Bot hier dauernd anwesend und hat keine Abwesenheiten; es ist also kein echtes casual-Profil, sondern ein langsam entscheidender Dauerspieler.

- **Die ersten Belohnungen** halbierten die Zeit bis Zeitalter 4. Schübe und Ressourcen werden im Frühspiel sofort reinvestiert und verzinsen sich.
- **Jetzt** gilt `REWARD_SCALE` in `engine/campaign.ts`:
  - Ein Schub behält 20 % seines Überschusses (×2 wird ×1,2). Es gibt nur einen Schub gleichzeitig; er wird verlängert, nie gestapelt.
  - Ressourcenbelohnungen zahlen 25 % der nominalen Produktionssekunden.
- **Ergebnis:** Zeitalter 4 und 5 sind 1–6 % schneller, Zeitalter 3 um eine Rasterstufe (2 min).
  - Ausreißer: casual Z4 −15 %. Danach schrumpft der Abstand wieder (Z5 −4 %, Z6 −6 %).
  - Im 24-h-Lauf des active-Bots (Kampagne an, erste Belohnungsstärke) war das erreichte Endzeitalter nicht höher (10 gegenüber 11 ohne).

**Frontier Operations** sind optional und ändern das Balancing der Wirtschaft nicht:
- **Bemessung:** Kosten und Beute zählen in Sekunden des Nettoeinkommens der am weitesten entwickelten wachsenden Ressource.
- **Erstsicherung** eines Sektors: einmalig etwa 10–11 min Einkommen, plus Bauteilstufe alle 3 Sektoren (nur für Frontier).
- **Wiederholte Gefechte:** 60 + 6·n Sekunden je Einsatz von mindestens 2 Minuten, also höchstens etwa das halbe Einkommen der eingesetzten Zeit (Unit-Test). Dazu kommen Schiffsverluste.
- **Expeditionen:** 12 % der Laufzeit × (1 + 0,1·n).
- Es gibt keine dauerhaften Multiplikatoren.
- **Kampfwerte** sind mit einem Paarungs-Simulator abgestimmt: alle 27 Bauarten gegeneinander, gleiche Kosten. Vorher gewannen Railgun- und Panzer-Bauarten fast alles, Laser nichts. Jetzt gewinnt die beste Bauart 21 von 27 Paarungen, die schwächste 7. Die Konter sind per Unit-Test abgesichert.

### Phase V: Artefakte und Frontier 2.0 (0.5)

**Artefakte** bringen dauerhafte Effekte (Ressource, global, Kosten, Erkundungstempo). Vorgabe war wieder,
die bisherige Kurve zu bewahren. Gemessen wurde mit denselben Bots, Seeds 1–6, einmal mit Artefakten und
einmal ohne (keine Funde, keine Geheimnisse). Werte: Median der Minute, in der ein Zeitalter erstmals
erreicht wird, in Klammern wie viele der 6 Seeds es erreichen.

| Bot (Dauer) | Zeitalter | ohne Artefakte | erste Fassung | **0.5 final** (Wirtschaft ×0,6, Erkundung ×0,6, Deckel 40 %) |
|---|---|---|---|---|
| active (3 h) | Z4 / Z5 / Z6 | 49 / 54 / 100 (5) | 48 / 53 / 91 (5) | **48 / 53 / 87 (3)** |
| industrialist (3 h) | Z4 / Z5 / Z6 / Z7 | 44 / 49,5 / 92 / 121 (5) | 43 / 48,5 / 106,5 / 133,5 (6) | **43 / 47,5 / 88 / 114,5 (6)** |
| optimizer (3 h) | Z4 / Z5 / Z6 / Z7 | 44,5 / 48,5 / 77 (5) / 115 (5) | **38** / 45 / 75 / 114,5 | **44,5 / 49,5 / 74 (5) / 130 (5)** |
| casual (16 h) | Z4 / Z5 / Z6 / Z7 | 270 / 540 / 597,5 / 849 (4) | 270 / 298 / 584 / 838 (6) | **270 / 298 (4 von 6; 2× 540) / 580,5 / 850,5 (6)** |
| idle (72 h) | Z2 / Z3 / Z4 / Z5 | 970 / 1456 / 1941 / 2427,5 | 970 / 1456 / 1941 / 2426 | **970 / 1456 / 1941 / 2426,5** |

- Die erste Fassung beschleunigte den optimizer in Zeitalter 4 um 15 %. Mit der Dämpfung liegt er wieder auf dem Wert ohne Artefakte.
- **casual Zeitalter 5** liegt genau an einer Sitzungsgrenze (270 min = Ende einer Sitzung, 540 min = nächste Sitzung). Ursache war nicht die Produktionsstärke, sondern das schnellere Erkunden (Artefakte mit Erkundungstempo öffnen den nötigen Standort noch in derselben Sitzung): Mit nur dem geheimen Energie-Artefakt blieb Zeitalter 5 bei 540 min, mit Erkundungs-Artefakten (+12 % bis +40 %) fiel es auf ~298 min. Auch nach der Dämpfung kippt die Grenze in 4 von 6 Seeds. Der Bericht von 0.4 (`reports/balance-report.md`) zeigt dieselbe Schwelle schon ohne Artefakte: casual Zeitalter 5 bei 4,8–4,9 h (7-, 30- und 90-Tage-Läufe) und bei 9,0 h (24-h-Lauf). Der 0.5-Wert liegt also innerhalb der bisherigen Streuung; die späteren Zeitalter (Z6, Z7) liegen innerhalb von ±3 % des Werts ohne Artefakte.
- Die Werte einzelner Seeds streuen auch ohne Änderung um ±15 % (industrialist Z6: 92 ohne, 106,5 mit der ersten Fassung, 88 mit der Dämpfung).
- Stellschrauben: `ECON_SCALE` und `CAPS` in `engine/relicfx.ts`, Fundchancen `FIND_CHANCE`, `DRY_PITY`, `RARITY_PITY` in `engine/relics.ts`.

**Frontier 2.0** bleibt außerhalb der Wirtschaftskurve:
- Patrouillen (ab Zeitalter 3, nur Drohnen), Überfälle und Flaggschiffe zahlen in Sekunden des eigenen Nettoeinkommens wie in 0.4; das Flaggschiff zahlt beim ersten Sieg ×1,5, der Kommandant „Koll“ einen kleinen Beuteaufschlag. Es gibt weiterhin keine dauerhaften Multiplikatoren aus Frontier. Der Balancing-Bot spielt Frontier nicht; die Grenzen sind per Unit-Test abgesichert (`tests/frontier.test.ts`).

**Alte Spielstände:** Spielstand v7 migriert v1–v6 (`tests/save.test.ts`, `tests/nav.test.ts`, Profil `oldV1` im E2E-Test). Bisherige Expeditions-Artefakte erscheinen im Katalog mit Seltenheit und Fundgeschichte; ihre Wirkung bleibt unverändert.

### Stellschrauben bei weiterem Tuning

- Tempo im Spätspiel: `PASSIVE_EXP` (`engine/economy.ts`), `CROSS_LAYER_GAIN`, `IP_GAIN` und `UPGRADE_SQ` (`engine/prestige.ts`).
- Länge einzelner Zeitalter: die Skalen in `content/eras.ts`. `lv` der Ressourcen dieses Zeitalters mitverschieben!
- Frühes Tempo: `ECON.basePayback` und `eraPayback`.
- Kampagne: `REWARD_SCALE` (`engine/campaign.ts`). Frontier: `rewardSeconds`, `unitCost`, Sektorbudget in `sector()` (`engine/frontier.ts`).
