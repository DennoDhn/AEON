# Usability-Bericht (Phase IV)

## Wie getestet wurde

- **Spielertest IV-0:** frischer, regulärer Spielstand. Keine Entwicklerwerkzeuge, keine Zustandsänderungen, keine programmatischen Menüaufrufe.
  - Umgebung: Playwright-Chromium mit Touch-Emulation, iPhone-13-Viewport (390 × 844).
  - Gespielt wurden etwa 6 Minuten, ausschließlich mit echten Taps auf sichtbare Bedienelemente.
  - Dazu kamen Screenshots nach jedem Schritt. Danach wurde dasselbe auf dem Desktop (1400 × 860) wiederholt.
- **Gerätegrenze:** Es stand **kein echtes Telefon, Tablet und keine Desktop-GPU** zur Verfügung.
  - Grafik lief per Software-Rasterizer (SwiftShader).
  - Touch war emuliert.
  - Haptik, echte Safe Areas (Notch, Home-Indikator), Leistung und Ton wurden **nicht** auf Hardware geprüft.
- **Nachtests:** nach jeder Korrektur erneut mit echten Taps im Browser, zusätzlich die E2E-Tests unten.

## Befunde und Korrekturen

| # | Befund (IV-0) | Korrektur | Nachweis |
|---|---|---|---|
| 1 | **Bedienelemente wackeln**, sobald Werte schnell wachsen oder schwanken: wechselnde Ziffernbreiten, Notationswechsel, Kostenchips erscheinen und verschwinden, Neuaufbau während des Tippens. | Neue Zahlformatierung mit fester Form: 3 signifikante Stellen, Nullen bleiben stehen, feste Suffixe, echtes Minuszeichen. Tabellenziffern überall. Kostenchips werden nur gepatcht. Feste Spalten für Kaufknöpfe. Einzeilige Platzhalter. Ressourcenchips bleiben, wenn sie einmal sichtbar waren. Kein Umbau unter dem Finger (`interacting()`-Sperre). | E2E „UI-Stabilität (Telefon/Desktop)“: Ressourcen-Sturm von 0 bis 10¹⁵⁰, 12 Panels und Hauptansicht, gemessene Knopfverschiebung **0 px**. Den Sturm gibt es auch im Dev-Panel. |
| 2 | **Kinomodus ließ sich kaum verlassen:** Der Ausgang war unsichtbar, ein Tippen auf den Bildschirm beendete ihn nicht, und Kameraeingaben schalteten den Autopiloten still ab. | Ein „Beenden“-Knopf liegt immer über allem (Safe Area, 44 px). Tippen weckt ihn auf. Esc, die Taste C, jede Panel-Taste und der Atlas verlassen den Modus. Danach fliegt die Kamera zur vorherigen Ansicht zurück. Beim Ziehen pausiert der Autopilot nur. | E2E „Kinomodus: Ein- und Ausstieg …“ (Knopf, Esc, Kamerafahrt, Ziehen, Sequenz, Panel-Taste) und „Kinomodus: Desktop, Vollbild, 2D-Karte“. |
| 3 | **Kein Einstieg:** keine Erklärung des Impulses, kein Ziel. | Kampagne mit 15 Kapiteln. Eine Startkarte erscheint nur beim wirklich frischen Spiel. Die Missionsleiste zeigt Fortschritt; „Los“ führt direkt zum Bedienelement und hebt es hervor. Alles lässt sich ausblenden und überspringen. | E2E „Kampagne (Telefon)“, Browser-Durchlauf mit echten Taps: Karte → Impuls hervorgehoben → Mission erledigt → Baumenü mit hervorgehobener Funkenzelle. |
| 4 | Das Ziel nannte den **englischen Ära-Namen** („Ziel Industrial Awakening“). | „Ziel Zeitalter 2: …“ | Unit-Test des Beraters. |
| 5 | Die **Erfolgsmeldung überdeckte die Ortsleiste**. | Toasts sitzen auf Telefonen links unterhalb der Ortsleiste, mit begrenzter Breite. | Screenshots Telefon. |
| 6 | Das **Welt-Dock** hatte Symbole ohne Beschriftung (Globus, Fadenkreuz, Film). | Beschriftete Knöpfe „Karte“, „Kamera“, „Kino“. Fokus und Vollbild liegen im Kamerablatt. | E2E „Navigation (Telefon)“ prüft die Beschriftungen. |
| 7 | Der **Atlas mischte** Navigation, Kamera und Kino. | Getrennt in ein Navigationsblatt (Basis, Ebene hinauf, Favoriten, Verlauf, Suche, Neu freigeschaltet, Maßstab, Baum) und ein Kamerablatt. | E2E „Navigation (Telefon)“. |
| 8 | „Erste Basis ist überbelegt“ **beherrschte das Hinweisband**, ohne zu sagen, was zu tun ist. | Neuer Titel „… überbelegt – Platz schaffen“ mit konkreter Aktion. Das Band zeigt vorrangig die aktuelle Mission. | Screenshot Telefon (Hinweistext im Code geprüft, kein eigener Unit-Test). |
| 9 | Die **Ereigniskarte war riesig** und voller Leerraum. | Auf Telefonen kompakt und scrollbar. Sie wird nicht mehr zwischen oben und unten gestreckt. | Screenshot Telefon. |
| 10 | Die **Stecknadeln** an einem Standort waren winzig und überlappten. | Auf Telefonen höchstens 8 Gebäudenadeln, Mindestgröße und Überlappungsauslese. Kartennadeln sind nach Erschließung sortiert. | Screenshots Telefon und Desktop. |
| 11 | Nach 6 Minuten skriptartigen Spiels stand man noch in **Zeitalter 1**. | Kapitel 1–2 der Kampagne führen gezielt zu den Anlagen, die den Fortschritt tragen. Die Belohnungen (Ressourcensekunden, kurzer Schub) sind begrenzt, damit das Balancing erhalten bleibt (siehe [BALANCING.md](BALANCING.md#phase-iv-kampagne-und-frontier-04)). | Bot-Vergleich mit und ohne Kampagne. |
| 12 | Wichtige Funktionen waren **schwer auffindbar** (Ortsverwaltung, Rückweg zur Basis). | Die Ortsleiste hat klickbare Pfadglieder, „Zur Basis“ und „Ebene hinauf“. Das Navigationsblatt bietet „Ort verwalten“, eine Suche über Orte und Anlagen und das Abzeichen „Neu“. | E2E „Navigation (Telefon)“. |

## Neu in Phase IV und mit echten Taps geprüft

- **Frontier Operations** (ab Zeitalter 5, unter „Mehr“):
  - Schiffe bauen, Formation wählen, einen riskanten Sektor ansteuern (Warnung → Abbrechen), ein Gefecht starten.
  - Die 3D-Gefechtsansicht öffnet sich; die Bedienung (Pause, ×1, ×4, ×16, Live, Zum Ende) wurde ausprobiert. Geschlossen wird sie per Knopf (≥ 44 px) oder Esc; danach läuft die Welt weiter.
  - Der Einsatz übersteht ein Neuladen, und der Bericht erscheint nach Ablauf der Zeit.
  - Getestet auf Telefon und Desktop sowie mit der 2D-Karte als Ersatz.
  - Befunde aus diesem Durchlauf, alle behoben:
    - Schildblasen wirkten wie undurchsichtige graue Scheiben (jetzt Fresnel-Rand).
    - Anzeige „−0/2“ (negative Null aus der Simulation).
    - Flotten liefen im Hochformat aus dem Bild.
    - Ein 20-s-Gefecht wurde auf 2 Minuten gestreckt (jetzt ehrlicher „Anflug“, dann Echtzeit).
    - In der Sektorkarte liefen Zeilen ineinander.
    - Die 2D-Ersatzansicht war auf Telefonen zu klein.
    - Explosionen wurden als eckige Flächen gezeichnet (unstrukturierte Punkte). Gefunden bei der Live-Prüfung von 0.4.0; jetzt runde, weiche Lichtblitze.
    - Schiffspreise wurden in einer Ressource berechnet, die vollständig verbraucht wird, und waren damit unbezahlbar. Jetzt zählt die höchste Ressource, die tatsächlich wächst.

## Was ausdrücklich nicht geprüft werden konnte

- Echte Geräte (iOS Safari, Android Chrome, Tablets) und ihre Safe Areas, Gesten-Navigation, Leistung und Akku.
- Hörtest der Musik und Klänge, weil kein Audioausgang verfügbar war.
- Beobachtung echter Spieler: Alle Zeiten stammen von Bots oder skriptgesteuerten Taps.

# Phase V (0.5): Bestandsaufnahme und Korrekturen

**Wie getestet wurde:** Echtzeit-Spieltest 60 min mit einem frischen, regulären Spielstand, nur echte
Taps (Telefon-Emulation 390 × 844, Touch, SwiftShader), einmal mit 0.4.0 und einmal mit 0.5.0; dazu
Bildschirmfotos aller 12 Zeitalter auf Telefon, Tablet und Desktop und Codeanalyse. Ergebnisse des
Spieltests: [PHASE5.md](PHASE5.md#3-echtzeit-spieltest-telefon-nur-tippen). Es standen wieder **keine
echten Geräte** zur Verfügung.

| # | Befund | Korrektur in 0.5 | Nachweis |
|---|---|---|---|
| U1 | Nach dem Erkunden ist unklar, was als Nächstes zu tun ist; Erkunden, Erschließen und Bauen liegen nur im Panel „Ort verwalten“. | Kontext-Hauptaktion unter der Ortsleiste: nennt und führt genau den nächsten Schritt aus, mit Fortschrittsbalken während der Erkundung und Begründung, wenn nichts geht. | `tests/context.test.ts` (6), E2E „Kontext-Hauptaktion (Telefon) …“ mit echten Taps |
| U2 | Der Navigator listet alle gesperrten Maßstabsebenen bis zum Multiversum. | Nur die nächste gesperrte Ebene wird gezeigt, die übrigen als eine Zeile. | E2E „Navigation (Telefon) …“ |
| U3 | Auf dem Telefon verdecken mehrere Menüs gleichzeitig die Welt (Ereigniskarte über dem offenen Panel, gestapelte Meldungen). | Ein Hauptpanel; die Ereigniskarte wird bei offenem Panel zum Chip; höchstens zwei Meldungen. | Bildschirmfotos Telefon, E2E „UI-Stabilität“ (0 px) |
| U4 | Meldungen überdecken auf dem Telefon die Ortsleiste. | Meldungen sitzen über den Aktionsknöpfen statt unter der Ortsleiste. | Bildschirmfotos Telefon |
| U5 | Wo eine Produktionskette stockt, ist nur aus der Multiplikator-Tabelle ablesbar. | Panel „Produktionsketten“: Engpässe zuerst, gedrosselte Verbraucher mit Effizienz, „+1 Erzeuger“. | E2E „Ansicht (Telefon) …“ öffnet das Panel; Bildschirmfotos Telefon/Desktop |
| U6 | Neue Spieler sehen früh Expertenwerkzeuge (Spezialisierung, Verlagern, Multiplikatoren). | Einsteigeransicht bis Zeitalter 3 oder zum ersten Prestige, umschaltbar in den Einstellungen; ein Hinweis nennt, dass etwas ausgeblendet ist. | E2E „Ansicht (Telefon) …“ |
| U7 | Beim Neuladen oder Schließen direkt nach einer Aktion ging der Fortschritt seit dem letzten automatischen Speichern verloren (bis zu 30 s): Der Browser bricht das IndexedDB-Speichern in `pagehide` ab. Gefunden bei der Vorbereitung der Live-Prüfung; bestand schon vor 0.5. | Synchrone Rettungskopie je Slot in `pagehide` und beim Ausblenden; beim Laden gewinnt die neuere Fassung, jedes reguläre Speichern entfernt die Kopie. Der Testslot hat eine eigene Kopie. | E2E „Neuladen direkt nach einer Aktion (ohne Speichern) verliert nichts“ – ohne die Korrektur schlägt er fehl (1 Anlage → 0) |
| U8 | Mission „Erste Automatisierung“ blockierte den Tap-Spieler in beiden 60-Minuten-Läufen: Ohne die Forschung ist das Ziel-Panel unsichtbar, die Mission zeigte nur eine Meldung; die Hervorhebung traf in Forschungskarten „+ Warteschlange“ statt „Erforschen“. | Missionen mit gesperrtem Ziel führen zur nächsten nötigen Forschung (Kette der Voraussetzungen), danach zum Bedienelement selbst; die Hervorhebung bevorzugt die Hauptaktion einer Karte. Artefakt-Missionen zählen beide Artefakt-Generationen und führen ins Archiv. | E2E „Kampagne (Telefon): Mission ‚Erste Automatisierung‘ …“ (echte Taps bis zur erfüllten Mission), `tests/campaign.test.ts` |
