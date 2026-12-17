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
