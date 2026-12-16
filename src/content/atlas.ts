/**
 * Atlas: the spatial structure of the civilisation.
 *
 * A fixed tree of places from the first base up to the multiverse. Leaf nodes
 * are *sites* (Standorte): buildings are physically located there. Every
 * other node is an aggregate level (region, continent, planet, star system,
 * galaxy, universe, multiverse) that groups the places below it, is shown
 * as its own map in the world and can be governed as a whole.
 *
 * Opening costs reference the era's own buildings (the price of their n-th
 * unit), so they always use the right resources at the right scale.
 * Adding a place = adding one entry.
 */

export type Level = 'site' | 'region' | 'continent' | 'planet' | 'system' | 'galaxy' | 'universe' | 'multiverse';

export const LEVELS: Level[] = ['site', 'region', 'continent', 'planet', 'system', 'galaxy', 'universe', 'multiverse'];

export const LEVEL_NAMES: Record<Level, string> = {
  site: 'Standort', region: 'Region', continent: 'Kontinent', planet: 'Himmelskörper', system: 'Sternsystem',
  galaxy: 'Galaxie', universe: 'Universum', multiverse: 'Multiversum',
};

/** Governance (Verwaltung) per level: name and the era from which it is available. */
export const GOVERNANCE: Record<Level, { name: string; era: number; desc: string }> = {
  site: { name: 'Komplexsteuerung', era: 2, desc: 'Modernisiert die Anlagen des Standorts und baut seine Infrastruktur selbständig aus.' },
  region: { name: 'Regionalverwaltung', era: 3, desc: 'Verwaltet alle Standorte der Region, erkundet und erschließt neue Gebiete und wählt Spezialisierungen.' },
  continent: { name: 'Kontinentalverwaltung', era: 4, desc: 'Verwaltet sämtliche Regionen des Kontinents.' },
  planet: { name: 'Planetare Verwaltung', era: 4, desc: 'Verwaltet den gesamten Himmelskörper mit allen Kontinenten und Orbitzonen.' },
  system: { name: 'Systemverwaltung', era: 5, desc: 'Verwaltet alle Welten, Monde und Gürtel eines Sternsystems.' },
  galaxy: { name: 'Galaktische Verwaltung', era: 7, desc: 'Verwaltet alle Sternsysteme der Galaxie.' },
  universe: { name: 'Universelle Steuerung', era: 10, desc: 'Verwaltet ein ganzes Universum.' },
  multiverse: { name: 'Multiversale Steuerung', era: 11, desc: 'Verwaltet die gesamte Zivilisation über alle Universen.' },
};

/** Look of a site in the 3D world: which era scene renders it. */
export interface NodeDef {
  id: string;
  name: string;
  level: Level;
  parent: string | null;
  /** era from which the place can be discovered */
  era: number;
  desc: string;
  /** position on the parent's map, roughly −1…1 */
  pos: [number, number];
  /** map colour accent */
  color: string;
  // ---- sites only
  /** building eras that can be placed here */
  eras?: [number, number];
  /** era scene used to render the site */
  scene?: number;
  /** resource deposits: production multiplier for buildings producing that resource */
  deposits?: Record<string, number>;
  /** base capacity in building units */
  cap?: number;
  /** cost to open: the price of the n-th unit of building #i of the site's era */
  open?: { i: number; n: number };
  /** tech required to open */
  requires?: string;
  /** colonies (resource) required to open */
  colonies?: number;
  /** a site that is open from the start */
  home?: boolean;
}

const N = (d: NodeDef) => d;

// prettier-ignore
export const NODES: NodeDef[] = [
  N({ id: 'mv', name: 'Multiversum', level: 'multiverse', parent: null, era: 11, pos: [0, 0], color: '#ffa6f2', desc: 'Die Gesamtheit aller Universen, die deine Zivilisation berührt.' }),
  N({ id: 'u_prime', name: 'Primäruniversum', level: 'universe', parent: 'mv', era: 10, pos: [-0.35, 0.1], color: '#b16dff', desc: 'Das Universum, in dem alles mit einem Funken begann.' }),
  N({ id: 'g_home', name: 'Aeon-Spirale', level: 'galaxy', parent: 'u_prime', era: 7, pos: [-0.2, 0.15], color: '#ffe066', desc: 'Die Heimatgalaxie: vierhundert Milliarden Sterne, ein Ursprung.' }),
  N({ id: 'sys_home', name: 'Heimatsystem Solace', level: 'system', parent: 'g_home', era: 5, pos: [0.42, 0.2], color: '#ffcf6b', desc: 'Ein gelber Stern, drei Gesteinswelten, ein Asteroidengürtel.' }),
  N({ id: 'p_home', name: 'Aeon Prime', level: 'planet', parent: 'sys_home', era: 4, pos: [0, 0], color: '#7cf7c4', desc: 'Die Heimatwelt. Hier stand die erste Funkenzelle.' }),
  N({ id: 'c_kerrah', name: 'Kerrah', level: 'continent', parent: 'p_home', era: 1, pos: [-0.25, 0.1], color: '#4fd8ff', desc: 'Der Ursprungskontinent: Basaltebenen, Erzgebirge und Flussdeltas.' }),
  N({ id: 'r_valley', name: 'Talkessel Genesis', level: 'region', parent: 'c_kerrah', era: 1, pos: [-0.3, 0.25], color: '#4fd8ff', desc: 'Ein geschützter Basaltkessel. Hier beginnt alles.' }),
  N({ id: 's_base', name: 'Erste Basis', level: 'site', parent: 'r_valley', era: 1, pos: [0, 0], color: '#4fd8ff', home: true, eras: [1, 2], scene: 1, cap: 40,
    desc: 'Der Landeplatz. Wenig Fläche, aber alles beginnt hier.' }),
  N({ id: 's_vents', name: 'Thermalfelder', level: 'site', parent: 'r_valley', era: 1, pos: [0.55, -0.35], color: '#ff9a4f', eras: [1, 2], scene: 1, cap: 90,
    deposits: { energy: 1.5 }, open: { i: 1, n: 24 }, desc: 'Heiße Spalten im Gestein. Energieanlagen arbeiten hier deutlich ergiebiger.' }),
  N({ id: 's_crystal', name: 'Kristallhang', level: 'site', parent: 'r_valley', era: 1, pos: [-0.5, -0.45], color: '#7cf7c4', eras: [1, 2], scene: 1, cap: 90,
    deposits: { data: 1.5, matter: 1.25 }, open: { i: 3, n: 26 }, desc: 'Ein Hang voller natürlicher Gitterkristalle – ideal für Messgeräte und Materiegewinnung.' }),
  N({ id: 'r_basin', name: 'Erzbecken', level: 'region', parent: 'c_kerrah', era: 2, pos: [0.35, -0.1], color: '#ffb347', desc: 'Ein weites Becken mit offenliegenden Erzadern und Dünenfeldern.' }),
  N({ id: 's_ore', name: 'Eisenader', level: 'site', parent: 'r_basin', era: 2, pos: [-0.35, 0.2], color: '#ffb347', eras: [1, 3], scene: 2, cap: 180,
    deposits: { metal: 1.5, matter: 1.25 }, open: { i: 0, n: 18 }, desc: 'Eisenreiche Gesteinsschichten direkt unter der Oberfläche.' }),
  N({ id: 's_dunes', name: 'Silizium-Dünen', level: 'site', parent: 'r_basin', era: 2, pos: [0.4, 0.3], color: '#8fa8ff', eras: [1, 3], scene: 2, cap: 180,
    deposits: { silicon: 1.5, crystal: 1.3 }, open: { i: 1, n: 20 }, desc: 'Quarzsand bis zum Horizont – Rohstoff für Halbleiter und Kristalle.' }),
  N({ id: 's_delta', name: 'Flussdelta', level: 'site', parent: 'r_basin', era: 2, pos: [0.05, -0.45], color: '#5dc8ff', eras: [1, 3], scene: 2, cap: 260,
    deposits: { energy: 1.3 }, open: { i: 2, n: 22 }, desc: 'Viel ebene Fläche und Wasserkraft. Großer Platz für Industrie.' }),
  N({ id: 'r_tech', name: 'Technopolis-Ebene', level: 'region', parent: 'c_kerrah', era: 3, pos: [0, -0.55], color: '#5d9bff', desc: 'Eine kühle Hochebene – perfekt für Rechenzentren.' }),
  N({ id: 's_campus', name: 'Rechenzentrum-Campus', level: 'site', parent: 'r_tech', era: 3, pos: [-0.3, 0], color: '#5d9bff', eras: [2, 4], scene: 3, cap: 160,
    deposits: { compute: 1.5, data: 1.3 }, open: { i: 0, n: 16 }, desc: 'Kalte Luft und stabile Netze: Rechenleistung wird hier günstiger.' }),
  N({ id: 's_crater', name: 'Nanofabrik-Krater', level: 'site', parent: 'r_tech', era: 3, pos: [0.35, 0.25], color: '#a0ffd8', eras: [2, 4], scene: 3, cap: 160,
    deposits: { nano: 1.5 }, open: { i: 1, n: 20 }, desc: 'Ein staubfreier Meteoritenkrater für Nanoassembler.' }),
  N({ id: 's_lanth', name: 'Lanthaniden-Mine', level: 'site', parent: 'r_tech', era: 3, pos: [0.3, -0.4], color: '#ffcf6b', eras: [2, 4], scene: 3, cap: 160,
    deposits: { rare: 1.5 }, open: { i: 2, n: 22 }, desc: 'Tiefe Schächte zu seltenen Erden.' }),
  N({ id: 'c_ysmir', name: 'Ysmir', level: 'continent', parent: 'p_home', era: 4, pos: [0.35, -0.2], color: '#7cf7c4', desc: 'Der Nordkontinent: Küsten, Eisfelder, endlose Ebenen.' }),
  N({ id: 'r_coast', name: 'Küstenmetropolen', level: 'region', parent: 'c_ysmir', era: 4, pos: [-0.2, 0.2], color: '#7cf7c4', desc: 'Eine Küstenlinie, auf der Megastädte wachsen.' }),
  N({ id: 's_mega', name: 'Megastadt Ysmir', level: 'site', parent: 'r_coast', era: 4, pos: [-0.2, 0.1], color: '#ffe3a3', eras: [3, 4], scene: 4, cap: 140,
    deposits: { population: 1.5 }, open: { i: 0, n: 14 }, desc: 'Raum für hundert Millionen Menschen.' }),
  N({ id: 's_fusion', name: 'Fusionsküste', level: 'site', parent: 'r_coast', era: 4, pos: [0.35, -0.25], color: '#ffb347', eras: [3, 4], scene: 4, cap: 140,
    deposits: { fusion: 1.5 }, open: { i: 1, n: 18 }, desc: 'Meerwasser als Deuteriumquelle – Fusionsreaktoren am Meer.' }),
  N({ id: 'r_polar', name: 'Polarwüste', level: 'region', parent: 'c_ysmir', era: 4, pos: [0.3, -0.3], color: '#b8fffa', desc: 'Eis, Wind und starke Magnetfelder.' }),
  N({ id: 's_plasma', name: 'Plasmafelder', level: 'site', parent: 'r_polar', era: 4, pos: [0, 0], color: '#ff7ad9', eras: [3, 4], scene: 4, cap: 140,
    deposits: { plasma: 1.5 }, open: { i: 2, n: 22 }, desc: 'Polarlichter, die man ernten kann.' }),
  N({ id: 'o_orbit', name: 'Orbitalring', level: 'region', parent: 'p_home', era: 5, pos: [0, 0.65], color: '#d0d6ff', desc: 'Der Raum direkt über der Heimatwelt.' }),
  N({ id: 's_leo', name: 'Niedriger Orbit', level: 'site', parent: 'o_orbit', era: 5, pos: [0, 0], color: '#d0d6ff', eras: [5, 5], scene: 5, cap: 60,
    deposits: { ships: 1.5 }, open: { i: 0, n: 10 }, desc: 'Werften und Stationen im Schatten der Heimatwelt.' }),
  N({ id: 'm_selene', name: 'Mond Selene', level: 'planet', parent: 'sys_home', era: 5, pos: [0.2, 0.35], color: '#c9ccd6', desc: 'Ein grauer Mond mit Helium-3 im Regolith.' }),
  N({ id: 's_selene', name: 'Selene-Basis', level: 'site', parent: 'm_selene', era: 5, pos: [0, 0], color: '#b8fffa', eras: [5, 5], scene: 5, cap: 60,
    deposits: { helium3: 1.5 }, open: { i: 1, n: 14 }, desc: 'Regolith-Bagger und Massetreiber auf der Mondoberfläche.' }),
  N({ id: 'b_belt', name: 'Asteroidengürtel', level: 'region', parent: 'sys_home', era: 5, pos: [-0.55, -0.4], color: '#b9c3d6', desc: 'Millionen Gesteinsbrocken zwischen den Planeten.' }),
  N({ id: 's_belt', name: 'Gürtelbergbau', level: 'site', parent: 'b_belt', era: 5, pos: [0, 0], color: '#d0d6ff', eras: [5, 5], scene: 5, cap: 60,
    deposits: { orbital: 1.5 }, open: { i: 2, n: 18 }, desc: 'Erz aus Asteroiden – ohne Schwerkraftbrunnen.' }),
  N({ id: 'sys_kepler', name: 'Kepler-Kolonie', level: 'system', parent: 'g_home', era: 6, pos: [0.15, -0.35], color: '#9dffa1', desc: 'Ein roter Zwerg mit einer erdähnlichen Welt.' }),
  N({ id: 's_kepler', name: 'Neu-Kepler', level: 'site', parent: 'sys_kepler', era: 6, pos: [0, 0], color: '#9dffa1', eras: [6, 6], scene: 6, cap: 50,
    deposits: { trade: 1.5 }, open: { i: 0, n: 10 }, desc: 'Die erste Kolonie außerhalb des Heimatsystems.' }),
  N({ id: 'sys_vela', name: 'Vela-Nebel', level: 'system', parent: 'g_home', era: 6, pos: [-0.45, -0.2], color: '#ff8af0', desc: 'Ein Sternentstehungsgebiet voller exotischer Materie.' }),
  N({ id: 's_vela', name: 'Nebelstation Vela', level: 'site', parent: 'sys_vela', era: 6, pos: [0, 0], color: '#ff8af0', eras: [6, 6], scene: 6, cap: 50,
    deposits: { exotic: 1.5 }, open: { i: 1, n: 14 }, colonies: 2, desc: 'Sammler im Leuchten eines Emissionsnebels.' }),
  N({ id: 'sys_atlas', name: 'Riesenstern Atlas', level: 'system', parent: 'g_home', era: 7, pos: [-0.1, 0.5], color: '#ffe066', desc: 'Ein blauer Überriese – genug Licht für eine ganze Zivilisation.' }),
  N({ id: 's_dyson', name: 'Dyson-Schale Atlas', level: 'site', parent: 'sys_atlas', era: 7, pos: [0, 0], color: '#ffe066', eras: [7, 7], scene: 7, cap: 60,
    deposits: { stellar: 1.5 }, open: { i: 0, n: 10 }, desc: 'Kollektoren in einer Kugel um den Stern.' }),
  N({ id: 'sys_halo', name: 'Dunkler Halo', level: 'system', parent: 'g_home', era: 7, pos: [0.6, -0.55], color: '#8d7bff', desc: 'Der unsichtbare Rand der Galaxie.' }),
  N({ id: 's_halo', name: 'Halo-Kollektoren', level: 'site', parent: 'sys_halo', era: 7, pos: [0, 0], color: '#8d7bff', eras: [7, 7], scene: 7, cap: 60,
    deposits: { dark: 1.5 }, open: { i: 1, n: 14 }, desc: 'Fallen für Dunkle Materie am Galaxienrand.' }),
  N({ id: 'sys_core', name: 'Galaktischer Kern', level: 'system', parent: 'g_home', era: 8, pos: [0, 0], color: '#ff5d8f', desc: 'Dichte Sternhaufen rund um das zentrale Schwarze Loch.' }),
  N({ id: 's_qlab', name: 'Kohärenz-Labore', level: 'site', parent: 'sys_core', era: 8, pos: [-0.4, 0.2], color: '#c58bff', eras: [8, 8], scene: 8, cap: 50,
    deposits: { qubits: 1.5 }, open: { i: 0, n: 10 }, desc: 'Kälteste Orte der Galaxis für stabile Qubits.' }),
  N({ id: 's_anti', name: 'Antimaterie-Ringe', level: 'site', parent: 'sys_core', era: 8, pos: [0.4, 0.25], color: '#ff5d8f', eras: [8, 8], scene: 8, cap: 50,
    deposits: { antimatter: 1.5 }, open: { i: 1, n: 14 }, desc: 'Speicherringe im Strahlungsfeld des Kerns.' }),
  N({ id: 's_sagitta', name: 'Ereignishorizont Sagitta', level: 'site', parent: 'sys_core', era: 9, pos: [0, -0.35], color: '#7a8cff', eras: [9, 9], scene: 9, cap: 50,
    deposits: { gravity: 1.5 }, open: { i: 0, n: 10 }, desc: 'Am Rand des Schwarzen Lochs wird Raumzeit zur Energiequelle.' }),
  N({ id: 's_chrono', name: 'Chronosphäre', level: 'site', parent: 'sys_core', era: 9, pos: [0.15, -0.7], color: '#6dffe7', eras: [9, 9], scene: 9, cap: 50,
    deposits: { temporal: 1.5 }, open: { i: 1, n: 14 }, desc: 'Eine Zone, in der Zeit langsamer vergeht.' }),
  N({ id: 'g_branes', name: 'Branen-Taschen', level: 'galaxy', parent: 'u_prime', era: 10, pos: [0.35, -0.25], color: '#b16dff', desc: 'Falten im Raum, die in angrenzende Dimensionen führen.' }),
  N({ id: 's_brane', name: 'Branenschmiede', level: 'site', parent: 'g_branes', era: 10, pos: [-0.3, 0.1], color: '#b16dff', eras: [10, 10], scene: 10, cap: 50,
    deposits: { fragments: 1.5 }, open: { i: 0, n: 10 }, desc: 'Fragmente benachbarter Ebenen werden hier gebrochen.' }),
  N({ id: 's_void', name: 'Leerenschlund', level: 'site', parent: 'g_branes', era: 10, pos: [0.35, -0.2], color: '#5a4b8f', eras: [10, 10], scene: 10, cap: 50,
    deposits: { void: 1.5 }, open: { i: 1, n: 14 }, desc: 'Der Raum zwischen den Dimensionen, angezapft.' }),
  N({ id: 'u_kappa', name: 'Universum Kappa', level: 'universe', parent: 'mv', era: 11, pos: [0.35, 0.3], color: '#ffa6f2', desc: 'Ein junges Universum mit anderen Naturkonstanten.' }),
  N({ id: 's_kappa', name: 'Essenz-Destille Kappa', level: 'site', parent: 'u_kappa', era: 11, pos: [0, 0], color: '#ffa6f2', eras: [11, 11], scene: 11, cap: 50,
    deposits: { essence: 1.5 }, open: { i: 0, n: 10 }, desc: 'Ein ganzes Universum als Rohstoff.' }),
  N({ id: 'u_sigma', name: 'Universum Sigma', level: 'universe', parent: 'mv', era: 11, pos: [0.2, -0.45], color: '#fff3b0', desc: 'Ein Universum am Anfang seiner Inflation.' }),
  N({ id: 's_sigma', name: 'Saatgarten Sigma', level: 'site', parent: 'u_sigma', era: 11, pos: [0, 0], color: '#fff3b0', eras: [11, 11], scene: 11, cap: 50,
    deposits: { seeds: 1.5 }, open: { i: 1, n: 14 }, desc: 'Hier keimen die Samen neuer Universen.' }),
  N({ id: 'u_omega', name: 'Omega-Grenze', level: 'universe', parent: 'mv', era: 12, pos: [-0.1, -0.1], color: '#ffd700', desc: 'Der Rand dessen, was existieren kann.' }),
  N({ id: 's_omega', name: 'Omega-Werk', level: 'site', parent: 'u_omega', era: 12, pos: [0, 0], color: '#ffd700', eras: [12, 12], scene: 12, cap: 50,
    deposits: { existence: 1.5, reality: 1.3 }, open: { i: 0, n: 10 }, desc: 'Die letzte Werkstatt: Existenz aus Möglichkeit.' }),
];

export const NODE_BY_ID: Record<string, NodeDef> = Object.fromEntries(NODES.map((n) => [n.id, n]));
export const SITES = NODES.filter((n) => n.level === 'site');
export const HOME_SITE = SITES.find((s) => s.home)!.id;
export const ROOT = 'mv';

export function children(id: string): NodeDef[] {
  return NODES.filter((n) => n.parent === id);
}

export function ancestors(id: string): NodeDef[] {
  const out: NodeDef[] = [];
  let n = NODE_BY_ID[id];
  while (n && n.parent) { n = NODE_BY_ID[n.parent]; if (n) out.push(n); }
  return out;
}

/** all sites below (or equal to) a node */
export function sitesUnder(id: string): NodeDef[] {
  const n = NODE_BY_ID[id];
  if (!n) return [];
  if (n.level === 'site') return [n];
  return children(id).flatMap((c) => sitesUnder(c.id));
}

export function isUnder(siteId: string, nodeId: string): boolean {
  if (siteId === nodeId) return true;
  return ancestors(siteId).some((a) => a.id === nodeId);
}

/** earliest era in which anything below a node exists */
export function nodeEra(id: string): number {
  const n = NODE_BY_ID[id]!;
  if (n.level === 'site') return n.era;
  return Math.min(n.era, ...sitesUnder(id).map((s) => s.era));
}

/** Specializations a site can adopt. */
export interface SpecDef { id: string; name: string; desc: string; branches: string[] }
export const SPECS: SpecDef[] = [
  { id: 'energy', name: 'Energiezentrum', desc: 'Energieanlagen +15 %, alle übrigen −8 %.', branches: ['energy'] },
  { id: 'industry', name: 'Industriezentrum', desc: 'Industrie, Material, Robotik, Nano, Logistik und Raumfahrt +15 %, alle übrigen −8 %.', branches: ['industry', 'materials', 'robotics', 'nano', 'logistics', 'space'] },
  { id: 'research', name: 'Forschungszentrum', desc: 'Informatik, KI, Astronomie und Quantenphysik +15 %, alle übrigen −8 %.', branches: ['informatics', 'ai', 'astronomy', 'quantum'] },
  { id: 'cosmic', name: 'Kosmische Schmiede', desc: 'Gravitation, Zeit, Dimension, Kosmologie und Realität +15 %, alle übrigen −8 %.', branches: ['gravity', 'time', 'dimension', 'cosmology', 'reality'] },
];
export const SPEC_BY_ID: Record<string, SpecDef> = Object.fromEntries(SPECS.map((s) => [s.id, s]));

export const INFRA = {
  grid: { name: 'Versorgungsnetz', desc: 'Senkt den Ressourcenverbrauch aller Anlagen des Standorts um 5 % je Stufe.', max: 5 },
  logi: { name: 'Logistik & Lager', desc: '+3 % Produktion und +10 % Lagerkapazität der Anlagen des Standorts je Stufe.', max: 5 },
  area: { name: 'Erschließung', desc: '+50 % Fläche (Kapazität) je Stufe.', max: 8 },
} as const;
export type InfraId = keyof typeof INFRA;
export const INFRA_IDS = Object.keys(INFRA) as InfraId[];
