# Render-Performance

Erzeugt mit `node tools/perf.mjs endgame` (Profil „endgame“, 1280×720, alle 12 Ären × Presets eco, medium, high, cinematic).

**Wichtig:** Gemessen in headless Chromium mit **ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)** (Software-Rasterizer, keine GPU). Die FPS-Werte sind daher **nicht** repräsentativ für echte Geräte – vergleichbar und hardwareunabhängig sind Draw Calls, Dreiecke, Instanzen und Szenenaufbauzeit. Echte Geräte (iPhone, Android, Desktop-GPU) standen in dieser Umgebung **nicht** zur Verfügung.

| Preset | Ära | Szene | Draw Calls | Dreiecke | Instanzen | Objekte | CPU/Frame | FPS (SwiftShader) | Auflösung | Aufbau |
|---|---|---|---|---|---|---|---|---|---|---|
| eco | 1 | 1 · Kristallhang | 43 | 44.182 | 32 | 39 | 43.8 ms | 60 | 0.60× (dyn. 100 %) | 99 ms |
| eco | 2 | 2 · Eisenader | 48 | 57.742 | 48 | 58 | 34.1 ms | 13 | 0.60× (dyn. 100 %) | 111 ms |
| eco | 3 | 3 · Rechenzentrum-Campus | 50 | 63.638 | 55 | 54 | 18.8 ms | 13 | 0.54× (dyn. 90 %) | 94 ms |
| eco | 4 | 4 · Megastadt Ysmir | 70 | 80.014 | 56 | 52 | 16.6 ms | 15 | 0.54× (dyn. 90 %) | 87 ms |
| eco | 5 | 5 · Niedriger Orbit | 46 | 69.792 | 40 | 34 | 7.7 ms | 15 | 0.50× (dyn. 80 %) | 54 ms |
| eco | 6 | 6 · Neu-Kepler | 38 | 22.530 | 32 | 60 | 3.0 ms | 26 | 0.50× (dyn. 80 %) | 54 ms |
| eco | 7 | 7 · Dyson-Schale Atlas | 38 | 87.202 | 32 | 29 | 4.7 ms | 28 | 0.50× (dyn. 80 %) | 54 ms |
| eco | 8 | 8 · Kohärenz-Labore | 37 | 46.620 | 32 | 26 | 4.5 ms | 21 | 0.50× (dyn. 70 %) | 57 ms |
| eco | 9 | 9 · Ereignishorizont Sagitta | 45 | 46.538 | 48 | 31 | 2.6 ms | 26 | 0.50× (dyn. 70 %) | 45 ms |
| eco | 10 | 10 · Branenschmiede | 51 | 41.976 | 48 | 36 | 3.4 ms | 26 | 0.50× (dyn. 70 %) | 55 ms |
| eco | 11 | 11 · Essenz-Destille Kappa | 49 | 115.188 | 48 | 27 | 6.1 ms | 21 | 0.50× (dyn. 70 %) | 51 ms |
| eco | 12 | 12 · Omega-Werk | 53 | 85.260 | 64 | 29 | 3.4 ms | 24 | 0.50× (dyn. 70 %) | 48 ms |
| medium | 1 | 1 · Kristallhang | 60 | 117.937 | 72 | 58 | 26.9 ms | 24 | 0.70× (dyn. 70 %) | 213 ms |
| medium | 2 | 2 · Eisenader | 69 | 129.341 | 108 | 86 | 26.2 ms | 18 | 0.70× (dyn. 70 %) | 168 ms |
| medium | 3 | 3 · Rechenzentrum-Campus | 69 | 165.893 | 126 | 82 | 27.6 ms | 10 | 0.70× (dyn. 70 %) | 169 ms |
| medium | 4 | 4 · Megastadt Ysmir | 90 | 168.091 | 126 | 70 | 31.8 ms | 10 | 0.70× (dyn. 70 %) | 108 ms |
| medium | 5 | 5 · Niedriger Orbit | 62 | 131.565 | 90 | 43 | 25.3 ms | 10 | 0.70× (dyn. 70 %) | 69 ms |
| medium | 6 | 6 · Neu-Kepler | 56 | 52.015 | 72 | 68 | 19.3 ms | 11 | 0.70× (dyn. 70 %) | 57 ms |
| medium | 7 | 7 · Dyson-Schale Atlas | 69 | 142.701 | 72 | 35 | 18.2 ms | 10 | 0.70× (dyn. 70 %) | 89 ms |
| medium | 8 | 8 · Kohärenz-Labore | 63 | 134.773 | 72 | 34 | 18.4 ms | 10 | 0.70× (dyn. 70 %) | 66 ms |
| medium | 9 | 9 · Ereignishorizont Sagitta | 88 | 108.191 | 108 | 39 | 14.7 ms | 10 | 0.70× (dyn. 70 %) | 44 ms |
| medium | 10 | 10 · Branenschmiede | 73 | 105.445 | 108 | 44 | 15.0 ms | 10 | 0.70× (dyn. 70 %) | 52 ms |
| medium | 11 | 11 · Essenz-Destille Kappa | 75 | 164.905 | 108 | 34 | 17.7 ms | 10 | 0.70× (dyn. 70 %) | 46 ms |
| medium | 12 | 12 · Omega-Werk | 75 | 146.387 | 144 | 37 | 14.1 ms | 10 | 0.70× (dyn. 70 %) | 45 ms |
| high | 1 | 1 · Kristallhang | 85 | 338.841 | 96 | 58 | 39.8 ms | 11 | 0.70× (dyn. 70 %) | 270 ms |
| high | 2 | 2 · Eisenader | 87 | 226.625 | 144 | 86 | 43.6 ms | 10 | 0.70× (dyn. 70 %) | 214 ms |
| high | 3 | 3 · Rechenzentrum-Campus | 95 | 355.609 | 168 | 82 | 49.3 ms | 10 | 0.70× (dyn. 70 %) | 213 ms |
| high | 4 | 4 · Megastadt Ysmir | 99 | 254.997 | 168 | 70 | 55.9 ms | 10 | 0.70× (dyn. 70 %) | 164 ms |
| high | 5 | 5 · Niedriger Orbit | 62 | 177.027 | 120 | 43 | 40.4 ms | 10 | 0.70× (dyn. 70 %) | 77 ms |
| high | 6 | 6 · Neu-Kepler | 57 | 65.471 | 96 | 68 | 27.1 ms | 10 | 0.70× (dyn. 70 %) | 57 ms |
| high | 7 | 7 · Dyson-Schale Atlas | 69 | 194.287 | 96 | 35 | 25.4 ms | 10 | 0.70× (dyn. 70 %) | 82 ms |
| high | 8 | 8 · Kohärenz-Labore | 62 | 237.649 | 96 | 34 | 23.4 ms | 10 | 0.70× (dyn. 70 %) | 67 ms |
| high | 9 | 9 · Ereignishorizont Sagitta | 88 | 161.963 | 144 | 39 | 18.2 ms | 10 | 0.70× (dyn. 70 %) | 43 ms |
| high | 10 | 10 · Branenschmiede | 78 | 156.835 | 144 | 44 | 17.7 ms | 10 | 0.70× (dyn. 70 %) | 46 ms |
| high | 11 | 11 · Essenz-Destille Kappa | 75 | 233.341 | 144 | 34 | 20.6 ms | 10 | 0.70× (dyn. 70 %) | 52 ms |
| high | 12 | 12 · Omega-Werk | 75 | 189.953 | 192 | 37 | 16.0 ms | 10 | 0.70× (dyn. 70 %) | 41 ms |
| cinematic | 1 | 1 · Kristallhang | 89 | 390.531 | 160 | 58 | 41.3 ms | 10 | 0.70× (dyn. 70 %) | 349 ms |
| cinematic | 2 | 2 · Eisenader | 85 | 328.277 | 237 | 85 | 47.9 ms | 10 | 0.70× (dyn. 70 %) | 286 ms |
| cinematic | 3 | 3 · Rechenzentrum-Campus | 95 | 529.173 | 280 | 82 | 52.2 ms | 10 | 0.70× (dyn. 70 %) | 298 ms |
| cinematic | 4 | 4 · Megastadt Ysmir | 133 | 933.663 | 271 | 70 | 66.7 ms | 10 | 0.70× (dyn. 70 %) | 178 ms |
| cinematic | 5 | 5 · Niedriger Orbit | 62 | 259.647 | 198 | 43 | 50.3 ms | 10 | 0.70× (dyn. 70 %) | 80 ms |
| cinematic | 6 | 6 · Neu-Kepler | 60 | 90.697 | 160 | 68 | 36.1 ms | 10 | 0.70× (dyn. 70 %) | 56 ms |
| cinematic | 7 | 7 · Dyson-Schale Atlas | 74 | 288.615 | 158 | 35 | 32.5 ms | 10 | 0.70× (dyn. 70 %) | 78 ms |
| cinematic | 8 | 8 · Kohärenz-Labore | 62 | 369.051 | 160 | 34 | 32.1 ms | 10 | 0.70× (dyn. 70 %) | 75 ms |
| cinematic | 9 | 9 · Ereignishorizont Sagitta | 88 | 253.605 | 240 | 39 | 25.4 ms | 10 | 0.70× (dyn. 70 %) | 48 ms |
| cinematic | 10 | 10 · Branenschmiede | 80 | 249.655 | 240 | 44 | 25.7 ms | 10 | 0.70× (dyn. 70 %) | 53 ms |
| cinematic | 11 | 11 · Essenz-Destille Kappa | 77 | 262.767 | 233 | 34 | 26.3 ms | 10 | 0.70× (dyn. 70 %) | 50 ms |
| cinematic | 12 | 12 · Omega-Werk | 75 | 283.217 | 320 | 37 | 23.2 ms | 10 | 0.70× (dyn. 70 %) | 43 ms |

- **eco**: max. 70 Draw Calls, max. 115.188 Dreiecke, max. 64 Instanzen.
- **medium**: max. 90 Draw Calls, max. 168.091 Dreiecke, max. 144 Instanzen.
- **high**: max. 99 Draw Calls, max. 355.609 Dreiecke, max. 192 Instanzen.
- **cinematic**: max. 133 Draw Calls, max. 933.663 Dreiecke, max. 320 Instanzen.
