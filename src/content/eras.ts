import { RES_BY_ID } from './resources';

export interface EraDef {
  id: number;
  key: string;
  name: string;
  subtitle: string;
  /** log10 value scale where the era begins (energy units). */
  scale: number;
  /** Advancement requirement: resource -> amount (to enter the NEXT era). */
  advance: Record<string, number>;
  palette: { bg: string; accent: string; glow: string; fog: string };
  /** Camera layer index (see render/world.ts) that best shows this era. */
  layer: number;
  music: { root: number; mode: 'aeolian' | 'dorian' | 'lydian' | 'phrygian' | 'mixolydian' | 'ionian'; tempo: number; brightness: number };
  lore: string;
}

export const ERAS: EraDef[] = [
  { id: 1, key: 'genesis', name: 'Genesis', subtitle: 'Ein Funke im Nichts', scale: 1, layer: 0,
    advance: { energy: 4e4, matter: 1.5e4, data: 400 },
    palette: { bg: '#05070c', accent: '#4fd8ff', glow: '#1b6cff', fog: '#070b14' },
    music: { root: 45, mode: 'aeolian', tempo: 64, brightness: 0.2 },
    lore: 'Am Anfang ist nur eine Zelle, die Energie aus der Kälte zwingt. Alles Weitere folgt aus diesem ersten Strom.' },
  { id: 2, key: 'industrial', name: 'Industrial Awakening', subtitle: 'Das Erwachen der Maschinen', scale: 4, layer: 1,
    advance: { metal: 4e5, silicon: 8e4, crystal: 2e3, data: 4e4 },
    palette: { bg: '#0a0806', accent: '#ffb347', glow: '#ff7a1b', fog: '#120c08' },
    music: { root: 43, mode: 'dorian', tempo: 76, brightness: 0.3 },
    lore: 'Hitze, Takt und Stahl. Aus einzelnen Maschinen werden Ketten, aus Ketten ein Netz.' },
  { id: 3, key: 'singularity', name: 'Technological Singularity', subtitle: 'Denkende Systeme', scale: 8, layer: 1,
    advance: { compute: 2e5, nano: 4e3, rare: 800, data: 2e7 },
    palette: { bg: '#040812', accent: '#5d9bff', glow: '#7cf7c4', fog: '#060c1a' },
    music: { root: 48, mode: 'lydian', tempo: 84, brightness: 0.45 },
    lore: 'Die Maschinen beginnen, sich selbst zu verbessern. Erkenntnis wird zur Ressource wie jede andere.' },
  { id: 4, key: 'planetary', name: 'Planetary Ascension', subtitle: 'Eine Welt nach deinem Plan', scale: 13, layer: 2,
    advance: { fusion: 1e5, population: 5e5, plasma: 1e6, data: 1e11 },
    palette: { bg: '#030a0a', accent: '#7cf7c4', glow: '#29ffb0', fog: '#041210' },
    music: { root: 41, mode: 'mixolydian', tempo: 70, brightness: 0.5 },
    lore: 'Megastädte überziehen die Kontinente, Atmosphären werden neu geschrieben. Der Planet wird zum Werkzeug.' },
  { id: 5, key: 'orbital', name: 'Orbital Dominion', subtitle: 'Jenseits des Himmels', scale: 19, layer: 3,
    advance: { orbital: 3e6, helium3: 2e5, ships: 60, data: 1e15 },
    palette: { bg: '#02040a', accent: '#d0d6ff', glow: '#6d8bff', fog: '#03060f' },
    music: { root: 46, mode: 'lydian', tempo: 60, brightness: 0.55 },
    lore: 'Werften im Orbit, Aufzüge in den Himmel, Kolonien auf dem Mond. Die Schwerkraft verliert ihren Griff.' },
  { id: 6, key: 'interstellar', name: 'Interstellar Expansion', subtitle: 'Zu fremden Sonnen', scale: 27, layer: 4,
    advance: { exotic: 5e6, trade: 1e7, colonies: 12, data: 1e20 },
    palette: { bg: '#04030a', accent: '#ff8af0', glow: '#b16dff', fog: '#08051a' },
    music: { root: 44, mode: 'dorian', tempo: 66, brightness: 0.6 },
    lore: 'Flotten tragen deine Zivilisation zu prozedural entdeckten Sternensystemen. Jede Kolonie ist ein neuer Anfang.' },
  { id: 7, key: 'galactic', name: 'Galactic Empire', subtitle: 'Sterne als Kraftwerke', scale: 37, layer: 5,
    advance: { stellar: 1e9, dark: 2e6, data: 1e26 },
    palette: { bg: '#0a0702', accent: '#ffe066', glow: '#ffb000', fog: '#120d03' },
    music: { root: 40, mode: 'ionian', tempo: 58, brightness: 0.7 },
    lore: 'Dyson-Schwärme umhüllen Sterne. Die Galaxis wird zum zusammenhängenden Produktionsnetz.' },
  { id: 8, key: 'quantum', name: 'Quantum Supremacy', subtitle: 'Die Herrschaft über das Unbestimmte', scale: 49, layer: 5,
    advance: { antimatter: 5e5, qubits: 1e9, data: 1e33 },
    palette: { bg: '#07030c', accent: '#c58bff', glow: '#ff5d8f', fog: '#0d0518' },
    music: { root: 47, mode: 'phrygian', tempo: 72, brightness: 0.65 },
    lore: 'Wahrscheinlichkeit wird verhandelbar. Antimaterie fließt in Ringen aus Licht.' },
  { id: 9, key: 'gravity', name: 'Gravity & Time', subtitle: 'Die Krümmung der Wirklichkeit', scale: 63, layer: 5,
    advance: { gravity: 1e10, temporal: 5e7, data: 1e41 },
    palette: { bg: '#020309', accent: '#6dffe7', glow: '#7a8cff', fog: '#03051a' },
    music: { root: 38, mode: 'aeolian', tempo: 52, brightness: 0.5 },
    lore: 'Künstliche Singularitäten biegen Licht und Zeit. Produktionsketten laufen in beschleunigten Zeitblasen.' },
  { id: 10, key: 'dimensional', name: 'Dimensional Ascension', subtitle: 'Andere Ebenen', scale: 79, layer: 6,
    advance: { fragments: 1e11, void: 1e9, data: 1e50 },
    palette: { bg: '#060210', accent: '#b16dff', glow: '#6dffe7', fog: '#0a041c' },
    music: { root: 42, mode: 'lydian', tempo: 62, brightness: 0.75 },
    lore: 'Portale öffnen sich zu parallelen Zivilisationen. Dort gelten andere Regeln – und andere Möglichkeiten.' },
  { id: 11, key: 'multiverse', name: 'Multiverse Engineering', subtitle: 'Universen als Werkstücke', scale: 112, layer: 7,
    advance: { essence: 1e12, seeds: 1e8, data: 1e60 },
    palette: { bg: '#0a0410', accent: '#ffa6f2', glow: '#fff3b0', fog: '#12061a' },
    music: { root: 45, mode: 'ionian', tempo: 56, brightness: 0.85 },
    lore: 'Du säst Universen, stimmst ihre Konstanten und verschmilzt sie zu etwas Größerem.' },
  { id: 12, key: 'beyond', name: 'Beyond Infinity', subtitle: 'Von Nichts. Über alles hinaus.', scale: 150, layer: 7,
    advance: {},
    palette: { bg: '#08070a', accent: '#ffd700', glow: '#ffffff', fog: '#0e0c12' },
    music: { root: 36, mode: 'lydian', tempo: 48, brightness: 1 },
    lore: 'Existenz selbst wird zur formbaren Größe. Am Ende jeder Unendlichkeit wartet eine weitere.' },
];

/**
 * Advancement thresholds are derived from the value scale: every listed
 * resource must reach the next era's scale (+ ADVANCE_OFFSET orders) in its
 * own units. The literal numbers above only name the required resources.
 */
export const ADVANCE_OFFSET = 0.5;
for (let i = 0; i < ERAS.length - 1; i++) {
  const next = ERAS[i + 1]!.scale;
  for (const r of Object.keys(ERAS[i]!.advance)) {
    const lv = RES_BY_ID[r]!.lv;
    const raw = Math.pow(10, next + ADVANCE_OFFSET - lv);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    ERAS[i]!.advance[r] = Math.round(raw / p) * p;
  }
}

export const ERA_BY_ID: Record<number, EraDef> = Object.fromEntries(ERAS.map((e) => [e.id, e]));
export const MAX_ERA = ERAS.length;
