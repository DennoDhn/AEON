/**
 * Resource definitions.
 *
 * `lv` is the log10 "value" of one unit of the resource measured in early
 * energy units. The content generator uses it to translate abstract building
 * values into concrete per-resource costs and outputs, which keeps the whole
 * economy internally consistent when new content is added.
 */
export interface ResourceDef {
  id: string;
  name: string;
  short: string;
  era: number;
  lv: number;
  color: string;
  icon: string;
  desc: string;
  /** Base storage cap (absent = unlimited). */
  baseCap?: number;
  /** Special passive effect description (implemented in engine/modifiers). */
  passive?: string;
  /** Prestige/meta currencies are not produced by buildings. */
  meta?: boolean;
}

export const RESOURCES: ResourceDef[] = [
  // Era 1 — Genesis
  { id: 'energy', name: 'Energie', short: 'EN', era: 1, lv: 0, color: '#4fd8ff', icon: '⚡', desc: 'Grundlage jeder Aktivität. Wird von fast allen Anlagen verbraucht.', baseCap: 2000 },
  { id: 'matter', name: 'Materie', short: 'MA', era: 1, lv: 0.3, color: '#b9c3d6', icon: '◆', desc: 'Ungeordnete Rohmaterie. Ausgangsstoff aller Verarbeitungsketten.' },
  { id: 'data', name: 'Forschungsdaten', short: 'FD', era: 1, lv: 1.2, color: '#7cf7c4', icon: '◈', desc: 'Erkenntnis in verwertbarer Form. Währung der Forschung.' },
  // Era 2 — Industrial Awakening
  { id: 'metal', name: 'Metall', short: 'ME', era: 2, lv: 1.6, color: '#c9ccd6', icon: '▣', desc: 'Geschmolzene Materie. Rückgrat der Industrie.' },
  { id: 'silicon', name: 'Silizium', short: 'SI', era: 2, lv: 2.1, color: '#8fa8ff', icon: '⬢', desc: 'Halbleitergrundstoff für Elektronik und Rechenleistung.' },
  { id: 'crystal', name: 'Kristalle', short: 'KR', era: 2, lv: 3, color: '#7ff0ff', icon: '✦', desc: 'Gezüchtete Gitterstrukturen für Optik und Energiespeicherung.' },
  // Era 3 — Technological Singularity
  { id: 'compute', name: 'Rechenleistung', short: 'RL', era: 3, lv: 4.5, color: '#5d9bff', icon: '⌬', desc: 'Verteilte Rechenkapazität. Treibt KI und Optimierung.' },
  { id: 'nano', name: 'Nanomaterial', short: 'NA', era: 3, lv: 5.5, color: '#a0ffd8', icon: '⁂', desc: 'Selbstassemblierende Materie im Nanometerbereich.' },
  { id: 'rare', name: 'Seltene Elemente', short: 'SE', era: 3, lv: 6.2, color: '#ffcf6b', icon: '✧', desc: 'Lanthanoide und exotische Isotope.' },
  // Era 4 — Planetary Ascension
  { id: 'plasma', name: 'Plasma', short: 'PL', era: 4, lv: 8, color: '#ff7ad9', icon: '☄', desc: 'Ionisiertes Gas. Brennstoff für Fusion und Terraforming.', baseCap: 1e9 },
  { id: 'fusion', name: 'Fusionsenergie', short: 'FU', era: 4, lv: 9.5, color: '#ffb347', icon: '☀', desc: 'Hochverdichtete Energie aus kontrollierter Kernfusion.' },
  { id: 'population', name: 'Bevölkerung', short: 'BV', era: 4, lv: 9, color: '#ffe3a3', icon: '☗', desc: 'Bewohner deiner Megastädte. Steigert passiv die gesamte Produktion.', passive: 'Globale Produktion ×(1 + log10(1+Bevölkerung) × 4%)' },
  // Era 5 — Orbital Dominion
  { id: 'orbital', name: 'Orbitalerz', short: 'OE', era: 5, lv: 13, color: '#d0d6ff', icon: '◉', desc: 'Erz aus Asteroiden und Mondgestein.' },
  { id: 'helium3', name: 'Helium-3', short: 'H3', era: 5, lv: 14, color: '#b8fffa', icon: '◍', desc: 'Leichtes Isotop aus Mondregolith – idealer Fusionsbrennstoff.' },
  { id: 'ships', name: 'Raumschiffe', short: 'RS', era: 5, lv: 16, color: '#e8f0ff', icon: '⟁', desc: 'Raumschiffrümpfe. Werden für Expeditionen benötigt.' },
  // Era 6 — Interstellar Expansion
  { id: 'exotic', name: 'Exotische Materie', short: 'EX', era: 6, lv: 21, color: '#ff8af0', icon: '❂', desc: 'Materie mit negativer Energiedichte. Stabilisiert Warpblasen.' },
  { id: 'trade', name: 'Handelsgüter', short: 'HG', era: 6, lv: 22, color: '#ffd27a', icon: '⚖', desc: 'Interstellare Handelsware aus deinen Kolonien.' },
  { id: 'colonies', name: 'Kolonien', short: 'KO', era: 6, lv: 26, color: '#9dffa1', icon: '⌂', desc: 'Besiedelte Welten. Jede Kolonie verstärkt die gesamte Zivilisation.', passive: 'Globale Produktion ×(1 + 10 % × log10(1+Kolonien)^1.5)' },
  // Era 7 — Galactic Empire
  { id: 'stellar', name: 'Stellare Energie', short: 'ST', era: 7, lv: 32, color: '#ffe066', icon: '✺', desc: 'Direkt eingefangene Sternenleistung.' },
  { id: 'dark', name: 'Dunkle Materie', short: 'DM', era: 7, lv: 35, color: '#8d7bff', icon: '●', desc: 'Unsichtbare Masse, die Galaxien zusammenhält.' },
  // Era 8 — Quantum Supremacy
  { id: 'antimatter', name: 'Antimaterie', short: 'AM', era: 8, lv: 44, color: '#ff5d8f', icon: '⊖', desc: 'Annihilationsbrennstoff. Benötigt Eindämmung.', baseCap: 1e6 },
  { id: 'qubits', name: 'Quanteninformation', short: 'QI', era: 8, lv: 46, color: '#c58bff', icon: '⧖', desc: 'Kohärente Qubits für Wahrscheinlichkeitsberechnungen.' },
  // Era 9 — Gravity & Time
  { id: 'gravity', name: 'Gravitationsenergie', short: 'GR', era: 9, lv: 57, color: '#7a8cff', icon: '◎', desc: 'Aus Raumzeitkrümmung gewonnene Energie.' },
  { id: 'temporal', name: 'Temporale Energie', short: 'TE', era: 9, lv: 59, color: '#6dffe7', icon: '⌛', desc: 'Gespeicherte Zeit. Kann für Zeitsprünge aufgewendet werden.', baseCap: 1e8 },
  // Era 10 — Dimensional Ascension
  { id: 'fragments', name: 'Dimensionsfragmente', short: 'DF', era: 10, lv: 72, color: '#b16dff', icon: '⬡', desc: 'Splitter angrenzender Realitätsebenen.' },
  { id: 'void', name: 'Leerenessenz', short: 'LE', era: 10, lv: 75, color: '#5a4b8f', icon: '◌', desc: 'Substanz des Raums zwischen Dimensionen.' },
  // Era 11 — Multiverse Engineering
  { id: 'essence', name: 'Kosmische Essenz', short: 'KE', era: 11, lv: 105, color: '#ffa6f2', icon: '✵', desc: 'Destillat ganzer Universen.' },
  { id: 'seeds', name: 'Universumssamen', short: 'US', era: 11, lv: 109, color: '#fff3b0', icon: '❋', desc: 'Kompakte Startbedingungen neuer Universen.' },
  // Era 12 — Beyond Infinity
  { id: 'reality', name: 'Realitätsfragmente', short: 'RF', era: 12, lv: 143, color: '#ffffff', icon: '◇', desc: 'Bruchstücke der Wirklichkeit selbst.' },
  { id: 'existence', name: 'Existenzenergie', short: 'EE', era: 12, lv: 147, color: '#ffd700', icon: '∞', desc: 'Die Energie, aus der Dasein entsteht. Erreicht sie 1e18 (Omega-Schwelle), wird Infinity möglich.' },
  // Meta currencies (prestige)
  { id: 'echoes', name: 'Echos', short: 'EC', era: 2, lv: 0, color: '#4fd8ff', icon: '↺', desc: 'Nachhall vergangener Durchläufe (Rebirth).', meta: true },
  { id: 'sparks', name: 'Aszendenzfunken', short: 'AF', era: 5, lv: 0, color: '#ffcf6b', icon: '✶', desc: 'Kristallisierte Transzendenz (Ascension).', meta: true },
  { id: 'cores', name: 'Singularitätskerne', short: 'SK', era: 9, lv: 0, color: '#9b7bff', icon: '◉', desc: 'Komprimierte Raumzeit (Singularity).', meta: true },
  { id: 'shards', name: 'Realitätssplitter', short: 'RSp', era: 10, lv: 0, color: '#ff8af0', icon: '⟡', desc: 'Überreste aufgegebener Realitäten (Reality Reset).', meta: true },
  { id: 'ip', name: 'Infinity-Punkte', short: 'IP', era: 12, lv: 0, color: '#ffd700', icon: '∞', desc: 'Universenübergreifende Meta-Progression (Infinity).', meta: true },
];

export const RES_BY_ID: Record<string, ResourceDef> = Object.fromEntries(RESOURCES.map((r) => [r.id, r]));
export const PRODUCIBLE = RESOURCES.filter((r) => !r.meta);
