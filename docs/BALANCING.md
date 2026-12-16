# Balancing

## Modell

### Wertskala
Jedes Zeitalter beginnt bei einer log10-Wertskala:

| Zeitalter | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Skala | 1 | 4 | 8 | 13 | 19 | 27 | 37 | 49 | 63 | 79 | 97 | 117 |

- Die Abstände wachsen von 3 auf 20 Größenordnungen.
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
| Infinity | 154 (Existenz ≥ 1e40) | 6 | 1.25 | 1.0 |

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
5. **Zeitsprung zu stark.** Er wirkte etwa 6× schneller. Lösung: Abklingzeit 30 min, Wirkung höchstens 2 h.

### Aktuelle Kurve

Grundlage ist ein Lauf des Simulators nach den Anpassungen. Die vollständigen Zahlen stehen im Bericht.

- **active** (perfekt, ununterbrochen): Zeitalter 5 nach ~1 h, Zeitalter 9 nach ~9 h, Zeitalter 12 nach ~1 Tag, erstes Infinity nach ~1–4 Tagen (je nach Seed und Strategie). Für einen Menschen mit einigen Stunden aktiver Spielzeit pro Tag entspricht das grob 1–3 Wochen bis Infinity.
- **casual:** Zeitalter 8 nach ~20 h, Singularity innerhalb der ersten Woche.
- **idle:** Zeitalter 8 nach ~5 Tagen, erste Rebirths in den ersten Tagen.
- **Ohne Prestige** stagniert ein Lauf in Zeitalter 6. Das ist gewollt: Ab hier sind die Prestige-Ebenen der Weg nach vorn.

### Stellschrauben bei weiterem Tuning

- Tempo im Spätspiel: `PASSIVE_EXP` (`engine/economy.ts`), `CROSS_LAYER_GAIN`, `IP_GAIN` und `UPGRADE_SQ` (`engine/prestige.ts`).
- Länge einzelner Zeitalter: die Skalen in `content/eras.ts`. `lv` der Ressourcen dieses Zeitalters mitverschieben!
- Frühes Tempo: `ECON.basePayback` und `eraPayback`.
