# Visuelle QA – Release 0.2.0

Kontaktbögen aller 12 Ären (Testprofil, Spätspiel-Zustand, gerendert mit Headless-Chromium/SwiftShader – **keine echten Geräte**).

| Datei | Gerät / Viewport | Preset |
|---|---|---|
| before-desktop.jpg | Desktop 1280×720 | Stand 0.1 (vor Phase II) |
| before-phone.jpg | Phone 390×844 | Stand 0.1 |
| after-desktop-high.jpg | Desktop 1280×720 | high, mit UI |
| after-desktop-cinematic-world.jpg | Desktop 1280×720 | cinematic, nur Welt |
| after-tablet-high.jpg | Tablet 820×1180 | high, mit UI |
| after-phone-medium.jpg | Phone 390×844 | medium, mit UI |
| after-phone-eco-world.jpg | Phone 390×844 | eco, nur Welt |

Erzeugt mit `node tools/shots.mjs`. Bildrate und Farbwiedergabe auf echter Hardware sind damit nicht belegt.

## Phase IV (0.4.0) – `phase4/`

Aufgenommen mit Playwright, echten Taps und Klicks und emuliertem Touch. Gerendert wurde mit SwiftShader, **nicht auf echten Geräten**.

| Datei | Inhalt |
|---|---|
| c1-go.jpg, c3-build-hl.jpg | Kampagne (Telefon): Mission „Los“ → Ziel hervorgehoben (Impuls bzw. Funkenzelle im Baumenü) |
| phone-1-nav-fresh.jpg, desk-4-nav-adv.jpg | Navigationsblatt auf Telefon (frisch) und Desktop (fortgeschritten) |
| ops-off.jpg, ops-over.jpg | Betriebszustand derselben Anlagen: aus gegenüber Volllast |
| lm-p_grid.jpg, lm-p_archive.jpg, lm-p_beacon.jpg | Wahrzeichen der Megaprojekte (Kontinentalnetz, Archiv, Leuchtfeuer) mit Bau-Hologramm |
| frontier-panel2.jpg, frontier-panel4.jpg, frontier-d_panel2.jpg | Frontier-Panel: Hangar, Formation, Sektoren mit Siegchance; nach dem Einsatz mit Bericht |
| frontier-battle0/1/2.jpg | 3D-Gefechtsansicht (Telefon): Anflug (Live), Vorschau ×16, Ende mit Ergebnis |
| frontier-d_battle1.jpg | 3D-Gefechtsansicht (Desktop) |
| frontier-f_battle1.jpg | 2D-Ersatzansicht (Telefon, Weltdarstellung 2D) |
| frontier-explosions.jpg | Gefechtsansicht: Lichtblitze zerstörter Schiffe (nach Korrektur) |
