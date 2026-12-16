# Render-Performance

Erzeugt mit `node tools/perf.mjs endgame` (Profil „endgame“, 1280×720, alle 12 Ären × Presets eco, medium, high, cinematic).

**Wichtig:** Gemessen in headless Chromium mit **ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)** (Software-Rasterizer, keine GPU). Die FPS-Werte sind daher **nicht** repräsentativ für echte Geräte – vergleichbar und hardwareunabhängig sind Draw Calls, Dreiecke, Instanzen und Szenenaufbauzeit. Echte Geräte (iPhone, Android, Desktop-GPU) standen in dieser Umgebung **nicht** zur Verfügung.

| Preset | Ära | Szene | Draw Calls | Dreiecke | Instanzen | Objekte | CPU/Frame | FPS (SwiftShader) | Auflösung | Aufbau |
|---|---|---|---|---|---|---|---|---|---|---|
| eco | 1 | 1 · Genesis | 52 | 65.878 | 72 | 23 | 2.9 ms | 15 | 0.54× (dyn. 90 %) | 68 ms |
| eco | 2 | 2 · Industrial Awakening | 92 | 95.478 | 116 | 35 | 2.7 ms | 20 | 0.50× (dyn. 80 %) | 69 ms |
| eco | 3 | 3 · Technological Singularity | 92 | 94.966 | 112 | 33 | 2.2 ms | 22 | 0.50× (dyn. 80 %) | 57 ms |
| eco | 4 | 4 · Planetary Ascension | 89 | 123.222 | 108 | 34 | 3.3 ms | 19 | 0.50× (dyn. 70 %) | 56 ms |
| eco | 5 | 5 · Orbital Dominion | 47 | 72.632 | 72 | 23 | 1.1 ms | 23 | 0.50× (dyn. 60 %) | 38 ms |
| eco | 6 | 6 · Interstellar Expansion | 56 | 63.770 | 64 | 43 | 1.0 ms | 30 | 0.50× (dyn. 60 %) | 36 ms |
| eco | 7 | 7 · Galactic Empire | 35 | 98.522 | 48 | 20 | 0.9 ms | 28 | 0.50× (dyn. 60 %) | 48 ms |
| eco | 8 | 8 · Quantum Supremacy | 48 | 76.374 | 64 | 18 | 1.0 ms | 30 | 0.50× (dyn. 60 %) | 42 ms |
| eco | 9 | 9 · Gravity & Time | 39 | 56.290 | 64 | 21 | 0.9 ms | 28 | 0.50× (dyn. 60 %) | 41 ms |
| eco | 10 | 10 · Dimensional Ascension | 45 | 51.780 | 64 | 20 | 0.7 ms | 30 | 0.50× (dyn. 60 %) | 36 ms |
| eco | 11 | 11 · Multiverse Engineering | 41 | 120.698 | 56 | 18 | 1.1 ms | 28 | 0.50× (dyn. 60 %) | 40 ms |
| eco | 12 | 12 · Beyond Infinity | 41 | 74.004 | 64 | 21 | 0.9 ms | 28 | 0.50× (dyn. 60 %) | 42 ms |
| medium | 1 | 1 · Genesis | 67 | 141.157 | 162 | 32 | 6.8 ms | 11 | 0.60× (dyn. 60 %) | 99 ms |
| medium | 2 | 2 · Industrial Awakening | 107 | 191.321 | 234 | 54 | 7.1 ms | 11 | 0.60× (dyn. 60 %) | 95 ms |
| medium | 3 | 3 · Technological Singularity | 110 | 190.225 | 222 | 52 | 6.7 ms | 11 | 0.60× (dyn. 60 %) | 75 ms |
| medium | 4 | 4 · Planetary Ascension | 116 | 266.503 | 216 | 52 | 8.3 ms | 10 | 0.60× (dyn. 60 %) | 83 ms |
| medium | 5 | 5 · Orbital Dominion | 82 | 137.417 | 162 | 32 | 3.7 ms | 14 | 0.60× (dyn. 60 %) | 43 ms |
| medium | 6 | 6 · Interstellar Expansion | 81 | 149.551 | 144 | 51 | 2.9 ms | 17 | 0.60× (dyn. 60 %) | 37 ms |
| medium | 7 | 7 · Galactic Empire | 75 | 166.277 | 108 | 26 | 3.0 ms | 15 | 0.60× (dyn. 60 %) | 53 ms |
| medium | 8 | 8 · Quantum Supremacy | 62 | 162.067 | 144 | 26 | 3.4 ms | 14 | 0.60× (dyn. 60 %) | 44 ms |
| medium | 9 | 9 · Gravity & Time | 86 | 135.453 | 144 | 29 | 2.7 ms | 14 | 0.60× (dyn. 60 %) | 36 ms |
| medium | 10 | 10 · Dimensional Ascension | 60 | 110.985 | 144 | 28 | 2.2 ms | 16 | 0.60× (dyn. 60 %) | 34 ms |
| medium | 11 | 11 · Multiverse Engineering | 56 | 156.833 | 126 | 25 | 2.8 ms | 15 | 0.60× (dyn. 60 %) | 37 ms |
| medium | 12 | 12 · Beyond Infinity | 60 | 121.659 | 144 | 29 | 1.9 ms | 20 | 0.60× (dyn. 60 %) | 32 ms |
| high | 1 | 1 · Genesis | 75 | 228.649 | 216 | 32 | 10.6 ms | 15 | 0.60× (dyn. 60 %) | 122 ms |
| high | 2 | 2 · Industrial Awakening | 112 | 286.745 | 312 | 54 | 12.6 ms | 10 | 0.60× (dyn. 60 %) | 127 ms |
| high | 3 | 3 · Technological Singularity | 113 | 282.665 | 296 | 52 | 12.9 ms | 10 | 0.60× (dyn. 60 %) | 104 ms |
| high | 4 | 4 · Planetary Ascension | 119 | 375.117 | 288 | 52 | 15.9 ms | 10 | 0.60× (dyn. 60 %) | 110 ms |
| high | 5 | 5 · Orbital Dominion | 86 | 188.679 | 216 | 32 | 5.7 ms | 13 | 0.60× (dyn. 60 %) | 41 ms |
| high | 6 | 6 · Interstellar Expansion | 81 | 182.521 | 192 | 51 | 3.5 ms | 15 | 0.60× (dyn. 60 %) | 38 ms |
| high | 7 | 7 · Galactic Empire | 75 | 242.373 | 144 | 26 | 3.7 ms | 13 | 0.60× (dyn. 60 %) | 60 ms |
| high | 8 | 8 · Quantum Supremacy | 62 | 213.475 | 192 | 26 | 3.8 ms | 12 | 0.60× (dyn. 60 %) | 47 ms |
| high | 9 | 9 · Gravity & Time | 86 | 218.897 | 192 | 29 | 3.1 ms | 12 | 0.60× (dyn. 60 %) | 35 ms |
| high | 10 | 10 · Dimensional Ascension | 60 | 146.499 | 192 | 28 | 2.5 ms | 15 | 0.60× (dyn. 60 %) | 36 ms |
| high | 11 | 11 · Multiverse Engineering | 56 | 178.505 | 168 | 25 | 3.4 ms | 14 | 0.60× (dyn. 60 %) | 38 ms |
| high | 12 | 12 · Beyond Infinity | 60 | 163.859 | 192 | 29 | 2.5 ms | 17 | 0.60× (dyn. 60 %) | 34 ms |
| cinematic | 1 | 1 · Genesis | 75 | 321.545 | 360 | 32 | 12.7 ms | 14 | 0.60× (dyn. 60 %) | 127 ms |
| cinematic | 2 | 2 · Industrial Awakening | 112 | 409.893 | 517 | 54 | 13.9 ms | 10 | 0.60× (dyn. 60 %) | 117 ms |
| cinematic | 3 | 3 · Technological Singularity | 113 | 408.811 | 490 | 52 | 14.7 ms | 10 | 0.60× (dyn. 60 %) | 105 ms |
| cinematic | 4 | 4 · Planetary Ascension | 135 | 577.161 | 468 | 52 | 17.8 ms | 10 | 0.60× (dyn. 60 %) | 111 ms |
| cinematic | 5 | 5 · Orbital Dominion | 86 | 291.639 | 360 | 32 | 8.6 ms | 10 | 0.60× (dyn. 60 %) | 38 ms |
| cinematic | 6 | 6 · Interstellar Expansion | 81 | 263.913 | 320 | 51 | 5.3 ms | 12 | 0.60× (dyn. 60 %) | 38 ms |
| cinematic | 7 | 7 · Galactic Empire | 75 | 375.493 | 240 | 26 | 5.4 ms | 11 | 0.60× (dyn. 60 %) | 62 ms |
| cinematic | 8 | 8 · Quantum Supremacy | 62 | 350.563 | 320 | 26 | 5.4 ms | 10 | 0.60× (dyn. 60 %) | 59 ms |
| cinematic | 9 | 9 · Gravity & Time | 86 | 361.195 | 320 | 29 | 4.4 ms | 10 | 0.60× (dyn. 60 %) | 33 ms |
| cinematic | 10 | 10 · Dimensional Ascension | 65 | 242.083 | 320 | 28 | 3.4 ms | 12 | 0.60× (dyn. 60 %) | 31 ms |
| cinematic | 11 | 11 · Multiverse Engineering | 56 | 236.297 | 280 | 25 | 4.2 ms | 11 | 0.60× (dyn. 60 %) | 32 ms |
| cinematic | 12 | 12 · Beyond Infinity | 65 | 247.255 | 320 | 29 | 3.6 ms | 13 | 0.60× (dyn. 60 %) | 36 ms |

- **eco**: max. 92 Draw Calls, max. 123.222 Dreiecke, max. 116 Instanzen.
- **medium**: max. 116 Draw Calls, max. 266.503 Dreiecke, max. 234 Instanzen.
- **high**: max. 119 Draw Calls, max. 375.117 Dreiecke, max. 312 Instanzen.
- **cinematic**: max. 135 Draw Calls, max. 577.161 Dreiecke, max. 517 Instanzen.
