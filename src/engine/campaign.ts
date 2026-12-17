/**
 * Campaign: 15 chapters from the first spark to Beyond Infinity.
 *
 *  - every mission reads its progress from the real game state (no counters of
 *    its own), so missions are never "faked" and saves from before the campaign
 *    catch up on their own,
 *  - rewards are modest and scale with the player's own production (seconds of
 *    output) or are short production boosts – they help, they never explode,
 *  - side missions, long-term goals and repeatable tasks are optional.
 *
 * The UI decides how a mission is presented; `go` says where it is done.
 */
import { Big } from '../core/bignum';
import { SITES } from '../content/atlas';
import type { Effect } from '../content/effects';
import { ERAS } from '../content/eras';
import { RES_BY_ID } from '../content/resources';
import { TECH_BY_ID } from '../content/techs';
import { computeRates, mainResource, totalBuildings } from './economy';
import { markDirty } from './modifiers';
import type { GameState } from './state';
import { isOpen } from './world';

/** where a mission is done: a panel (+ element to highlight), a place, the era badge, the pulse button */
/**
 * Where a mission is done. `tech`: the control in `panel` only exists after this
 * research – until then the mission leads to the next researchable step of its chain.
 */
export interface Target { panel?: string; sel?: string; place?: string; era?: boolean; pulse?: boolean; nav?: boolean; tech?: string }

export type Reward =
  | { k: 'res'; res: string | 'main'; sec: number; min: number }
  | { k: 'boost'; v: number; sec: number };

export interface Progress { have: number; need: number; log?: boolean }

export interface MissionDef {
  id: string;
  title: string;
  /** what to do and why – one or two sentences */
  text: string;
  goal: (s: GameState) => Progress;
  go?: Target;
  reward: Reward;
}

export interface ChapterDef {
  n: number;
  id: string;
  title: string;
  sub: string;
  story: string;
  missions: MissionDef[];
  side: MissionDef[];
}

// ---------------------------------------------------------------- measures

const res = (s: GameState, id: string) => s.res[id] ?? Big.ZERO;
/** resource goal measured on a log scale when it gets huge (progress bars stay meaningful) */
const resGoal = (id: string, need: number) => (s: GameState): Progress =>
  need > 1e12 ? { have: Math.max(0, res(s, id).log10()), need: Math.log10(need), log: true } : { have: Math.min(need, res(s, id).toNumber()), need };
const bld = (id: string, n: number) => (s: GameState): Progress => ({ have: s.buildings[id] ?? 0, need: n });
const anyBld = (n: number, era?: number) => (s: GameState): Progress => ({ have: totalBuildings(s, era), need: n });
const eraGoal = (e: number) => (s: GameState): Progress => ({ have: Math.min(e, Math.max(s.era, s.stats.maxEra)), need: e });
const techs = (n: number) => (s: GameState): Progress => ({ have: Object.keys(s.techs).length, need: n });
const layer = (id: string, n = 1) => (s: GameState): Progress => ({ have: s.prestige[id as keyof GameState['prestige']]?.count ?? 0, need: n });
const openSites = (n: number) => (s: GameState): Progress => ({ have: SITES.filter((x) => isOpen(s, x.id)).length, need: n });
const knownSites = (n: number) => (s: GameState): Progress => ({ have: SITES.filter((x) => s.world.known[x.id]).length, need: n });
const govs = (n: number) => (s: GameState): Progress => ({ have: Object.keys(s.world.gov).length, need: n });
const clicks = (n: number) => (s: GameState): Progress => ({ have: s.stats.clicks, need: n });
const rules = (n: number) => (s: GameState): Progress => ({ have: s.auto.rules.length, need: n });
const autobuys = (n: number) => (s: GameState): Progress => ({ have: Object.values(s.auto.autobuy).filter(Boolean).length, need: n });
const exps = (n: number) => (s: GameState): Progress => ({ have: s.exp.done, need: n });
const stages = (n: number) => (s: GameState): Progress => ({ have: s.stats.projectStages, need: n });
const challenges = (n: number) => (s: GameState): Progress => ({ have: Object.values(s.challenge.completed).reduce((a, v) => a + (v > 0 ? 1 : 0), 0), need: n });
/** artefacts of both generations: expedition finds (0.4) and the collection (0.5) */
const artifacts = (n: number) => (s: GameState): Progress => ({ have: s.artifacts.length + Object.keys(s.relics.owned).length, need: n });
const achievements = (n: number) => (s: GameState): Progress => ({ have: Object.keys(s.achievements).length, need: n });

/** a mission tied to an era counts as fulfilled once the player has been past that era (rebirths reset buildings) */
const past = (era: number, g: MissionDef['goal']) => (s: GameState): Progress => {
  const p = g(s);
  return s.stats.maxEra > era ? { ...p, have: p.need } : p;
};
/**
 * Reward strength, calibrated with the balancing bot (campaign on vs. off):
 * rewards compound early (resources are reinvested at once), so boosts only
 * keep 20 % of their nominal excess (×2 → ×1.2) and resource rewards pay 25 %
 * of the nominal seconds. See docs/BALANCING.md (Phase IV).
 */
export const REWARD_SCALE = { boost: 0.2, sec: 0.25 };
const R = (sec: number, min = 10, r: string = 'main'): Reward => ({ k: 'res', res: r, sec: Math.round(sec * REWARD_SCALE.sec), min });
const B = (v: number, sec: number): Reward => ({ k: 'boost', v: Math.round((1 + (v - 1) * REWARD_SCALE.boost) * 100) / 100, sec });
const M = (id: string, title: string, text: string, goal: MissionDef['goal'], go: Target | undefined, reward: Reward): MissionDef => ({ id, title, text, goal, go, reward });

const toPanel = (panel: string, sel?: string, tech?: string): Target => ({ panel, sel, tech });

/** next unresearched step towards a tech: its first missing prerequisite (depth first), else the tech itself */
export function nextTechStep(s: GameState, id: string, seen = new Set<string>()): string | null {
  if (s.techs[id] || seen.has(id)) return null;
  seen.add(id);
  const t = TECH_BY_ID[id];
  if (!t) return null;
  for (const r of t.req) { const n = nextTechStep(s, r, seen); if (n) return n; }
  return id;
}
const buildT = (bid: string): Target => ({ panel: 'build', sel: `[data-bid="${bid}"]` });

// ---------------------------------------------------------------- chapters

// prettier-ignore
export const CHAPTERS: ChapterDef[] = [
  { n: 1, id: 'c1', title: 'Der erste Funke', sub: 'Genesis', story: 'Eine einzelne Zelle zwingt Energie aus der Kälte. Jeder Impuls, den du gibst, ist der Anfang einer Zivilisation.',
    missions: [
      M('c1a', 'Gib den ersten Impuls', 'Tippe auf den Blitz-Knopf: jeder Impuls erzeugt Energie.', clicks(10), { pulse: true }, R(0, 25, 'energy')),
      M('c1b', 'Baue eine Funkenzelle', 'Öffne „Bauen“ und kaufe eine Funkenzelle – sie erzeugt Energie von selbst.', past(1, bld('spark_cell', 1)), buildT('spark_cell'), R(0, 30, 'energy')),
      M('c1c', 'Fünf Funkenzellen', 'Mehr Zellen, mehr Strom. Jede weitere kostet etwas mehr.', past(1, bld('spark_cell', 5)), buildT('spark_cell'), R(30, 40, 'energy')),
    ],
    side: [M('c1s', 'Rhythmus', '100 Impulse von Hand.', clicks(100), { pulse: true }, B(1.5, 60))] },
  { n: 2, id: 'c2', title: 'Die erste Basis', sub: 'Genesis', story: 'Aus Strom wird Stoff. Der Landeplatz wächst zu einer kleinen Anlage, die sich selbst versorgt.',
    missions: [
      M('c2a', 'Materie gewinnen', 'Ein Materiesauger wandelt Energie in Materie um – Grundstoff für alles Weitere.', past(1, bld('matter_siphon', 3)), buildT('matter_siphon'), R(30, 40, 'matter')),
      M('c2b', 'Erste Forschungsdaten', 'Eine Analyse-Einheit erzeugt Daten. Mit Daten erforschst du neue Technik.', past(1, bld('analyzer', 2)), buildT('analyzer'), R(30, 20, 'data')),
      M('c2c', 'Erste Technologie', 'Öffne „Forschung“ und erforsche eine Technologie.', past(1, techs(1)), toPanel('research'), R(60, 50)),
    ],
    side: [M('c2s', 'Kleine Siedlung', '25 Anlagen in der Ersten Basis.', anyBld(25), toPanel('build'), B(1.5, 90))] },
  { n: 3, id: 'c3', title: 'Erwachen der Maschinen', sub: 'Industrial Awakening', story: 'Hitze, Takt und Stahl. Genesis hat genug Grundlagen geschaffen – jetzt beginnt die Industrie.',
    missions: [
      M('c3a', 'Grundlagen sichern', 'Sammle die Ressourcen für das nächste Zeitalter. Der Fortschrittsring oben links zeigt, was fehlt.', past(1, resGoal('matter', 1.5e4)), { era: true }, R(60, 100)),
      M('c3b', 'Evolution: Zeitalter 2', 'Tippe auf den Zeitalter-Ring und löse die Evolution aus, sobald alle Ziele erfüllt sind.', eraGoal(2), { era: true }, R(120, 100)),
      M('c3c', 'Schmelzöfen', 'Metall ist der Stoff des neuen Zeitalters.', past(2, bld('smelter', 5)), buildT('smelter'), R(60, 100)),
    ],
    side: [M('c3s', 'Wissbegierig', '8 Technologien erforscht.', techs(8), toPanel('research'), R(120, 100))] },
  { n: 4, id: 'c4', title: 'Netze und Ordnung', sub: 'Industrial Awakening', story: 'Ein Standort reicht nicht mehr. Erkunde das Tal und lass Maschinen für dich bauen.',
    missions: [
      M('c4a', 'Erste Automatisierung', 'Erforsche „Erste Automatisierung“ und schalte einen Autokäufer ein.', past(2, autobuys(1)), toPanel('automation', '[data-autobuy-era]', 't_autobuild'), B(2, 120)),
      M('c4b', 'Ein neuer Standort', 'Öffne den Navigator, wähle einen Standort im Tal, erkunde ihn und erschließe ihn.', past(2, openSites(2)), { nav: true }, R(120, 200)),
      M('c4c', 'Industrie im Takt', '60 Anlagen des Industriezeitalters.', past(2, anyBld(60, 2)), toPanel('build'), R(120, 200)),
    ],
    side: [M('c4s', 'Kartograf', '4 Standorte erkundet.', knownSites(4), { nav: true }, R(180, 200))] },
  { n: 5, id: 'c5', title: 'Denkende Systeme', sub: 'Technological Singularity', story: 'Die Maschinen beginnen, sich selbst zu verbessern. Erkenntnis wird zur Ressource.',
    missions: [
      M('c5a', 'Evolution: Zeitalter 3', 'Erfülle die Ziele des Industriezeitalters.', eraGoal(3), { era: true }, R(120, 300)),
      M('c5b', 'Rechenzentren', 'Serverfarmen liefern Rechenleistung.', past(3, bld('server_farm', 10)), buildT('server_farm'), R(120, 300)),
      M('c5c', 'Komplexsteuerung', 'Öffne „Ort verwalten“ an einem Standort und aktiviere die Komplexsteuerung.', past(3, govs(1)), { nav: true }, B(2, 180)),
    ],
    side: [M('c5s', 'Logik', 'Eine Automatisierungsregel anlegen.', rules(1), toPanel('automation', undefined, 't_logic'), B(1.5, 180))] },
  { n: 6, id: 'c6', title: 'Wiedergeburt', sub: 'Rebirth', story: 'Alles, was du gebaut hast, hinterlässt ein Echo. Wer neu beginnt, beginnt stärker.',
    missions: [
      M('c6a', 'Erstes Rebirth', 'Öffne „Prestige“ und leite die Wiedergeburt ein. Echos verstärken jeden künftigen Durchlauf dauerhaft.', layer('rebirth'), { panel: 'prestige', sel: '[data-layer="rebirth"]' }, B(2, 300)),
      M('c6b', 'Zurück im Takt', 'Erreiche nach dem Rebirth erneut Zeitalter 3.', (s) => ({ have: s.prestige.rebirth.count > 0 ? Math.min(3, s.era) : 0, need: 3 }), { era: true }, R(180, 500)),
      M('c6c', 'Echo der Erfahrung', 'Drei Rebirths – jedes schneller als das letzte.', layer('rebirth', 3), toPanel('prestige'), B(2, 300)),
    ],
    side: [M('c6s', 'Sammler', '15 Errungenschaften.', achievements(15), toPanel('achievements'), R(300, 500))] },
  { n: 7, id: 'c7', title: 'Eine Welt nach deinem Plan', sub: 'Planetary Ascension', story: 'Megastädte überziehen die Kontinente. Der Planet wird zum Werkzeug.',
    missions: [
      M('c7a', 'Evolution: Zeitalter 4', 'Erfülle die Ziele der Singularität.', eraGoal(4), { era: true }, R(180, 1e3)),
      M('c7b', 'Fusion', 'Fusionsreaktoren tragen das planetare Zeitalter.', past(4, bld('fusion_reactor', 10)), buildT('fusion_reactor'), R(180, 1e3)),
      M('c7c', 'Weit verzweigt', '8 erschlossene Standorte.', past(4, openSites(8)), { nav: true }, R(300, 1e3)),
    ],
    side: [M('c7s', 'Großprojekt', 'Eine Megaprojekt-Stufe abschließen.', stages(1), toPanel('expansion', undefined, 't_megaprojects'), B(2, 300))] },
  { n: 8, id: 'c8', title: 'Jenseits des Himmels', sub: 'Orbital Dominion', story: 'Werften im Orbit, Aufzüge in den Himmel. Die Schwerkraft verliert ihren Griff.',
    missions: [
      M('c8a', 'Evolution: Zeitalter 5', 'Erfülle die planetaren Ziele.', eraGoal(5), { era: true }, R(180, 1e4)),
      M('c8b', 'Startkomplex', 'Ohne Startrampe kein Orbit.', past(5, bld('launch_complex', 5)), buildT('launch_complex'), R(180, 1e4)),
      M('c8c', 'Mondkolonie', 'Der erste Schritt fort von der Heimatwelt.', past(5, bld('lunar_colony', 3)), buildT('lunar_colony'), R(300, 1e4)),
    ],
    side: [
      M('c8s', 'Erste Expedition', 'Eine Expedition abschließen.', exps(1), toPanel('expansion', undefined, 't_expeditions'), R(300, 1e4)),
      M('c8f', 'Grenzsicherung', 'Optional: Sichere unter „Mehr → Frontier“ den ersten Sektor mit eigenen Schiffen.', (s) => ({ have: s.frontier.cleared, need: 1 }), toPanel('frontier'), B(1.5, 300)),
    ] },
  { n: 9, id: 'c9', title: 'Aufstieg', sub: 'Ascension', story: 'Echos genügen nicht mehr. Der Aufstieg bündelt ganze Zivilisationszyklen zu Funken.',
    missions: [
      M('c9a', 'Erster Aufstieg', 'Vollziehe in „Prestige“ den Aufstieg.', layer('ascension'), { panel: 'prestige', sel: '[data-layer="ascension"]' }, B(2, 600)),
      M('c9b', 'Forschungsdrang', '60 Technologien erforscht.', techs(60), toPanel('research'), R(300, 1e5)),
      M('c9c', 'Netz der Regeln', 'Drei Automatisierungsregeln.', rules(3), toPanel('automation', undefined, 't_logic'), B(2, 300)),
    ],
    side: [M('c9s', 'Herausforderer', 'Eine Herausforderung abschließen.', challenges(1), toPanel('challenges'), B(2, 600))] },
  { n: 10, id: 'c10', title: 'Zu fremden Sonnen', sub: 'Interstellar Expansion', story: 'Flotten tragen deine Zivilisation zu fremden Sternen. Jede Kolonie ist ein neuer Anfang.',
    missions: [
      M('c10a', 'Evolution: Zeitalter 6', 'Erfülle die orbitalen Ziele.', eraGoal(6), { era: true }, R(300, 1e6)),
      M('c10b', 'Warpgießerei', 'Antrieb für den Sprung zwischen den Sternen.', past(6, bld('warp_foundry', 10)), buildT('warp_foundry'), R(300, 1e6)),
      M('c10c', 'Kolonien', 'Fünf abgeschlossene Expeditionen.', exps(5), toPanel('expansion', undefined, 't_expeditions'), R(600, 1e6)),
    ],
    side: [M('c10s', 'Sternkarte', '15 erschlossene Standorte.', openSites(15), { nav: true }, R(600, 1e6))] },
  { n: 11, id: 'c11', title: 'Sterne als Kraftwerke', sub: 'Galactic Empire', story: 'Dyson-Schwärme umhüllen Sterne. Die Galaxis wird ein einziges Produktionsnetz.',
    missions: [
      M('c11a', 'Evolution: Zeitalter 7', 'Erfülle die interstellaren Ziele.', eraGoal(7), { era: true }, R(300, 1e8)),
      M('c11b', 'Dyson-Schwarm', 'Umhülle einen Stern mit Schwarmsegmenten.', past(7, bld('dyson_segment', 25)), buildT('dyson_segment'), R(600, 1e8)),
      M('c11c', 'Megaprojekte', 'Fünf Megaprojekt-Stufen abgeschlossen.', stages(5), toPanel('expansion', undefined, 't_megaprojects'), B(2.5, 600)),
    ],
    side: [M('c11s', 'Artefakt', 'Ein Artefakt finden.', artifacts(1), toPanel('relics'), B(2, 600))] },
  { n: 12, id: 'c12', title: 'Die Herrschaft über das Unbestimmte', sub: 'Quantum Supremacy · Gravity & Time', story: 'Wahrscheinlichkeit wird verhandelbar, Zeit wird gekrümmt.',
    missions: [
      M('c12a', 'Evolution: Zeitalter 8', 'Erfülle die galaktischen Ziele.', eraGoal(8), { era: true }, R(300, 1e10)),
      M('c12b', 'Evolution: Zeitalter 9', 'Beherrsche das Quantenzeitalter.', eraGoal(9), { era: true }, R(600, 1e12)),
      M('c12c', 'Singularität', 'Zünde die Singularität in „Prestige“.', layer('singularity'), { panel: 'prestige', sel: '[data-layer="singularity"]' }, B(2.5, 900)),
    ],
    side: [M('c12s', 'Zeitbeherrschung', 'Fünf Herausforderungen abgeschlossen.', challenges(5), toPanel('challenges'), B(2, 900))] },
  { n: 13, id: 'c13', title: 'Andere Ebenen', sub: 'Dimensional Ascension', story: 'Portale öffnen sich zu parallelen Zivilisationen. Dort gelten andere Regeln.',
    missions: [
      M('c13a', 'Evolution: Zeitalter 10', 'Krümme Raum und Zeit weit genug.', eraGoal(10), { era: true }, R(600, 1e14)),
      M('c13b', 'Dimensionsportal', 'Öffne Portale zu anderen Ebenen.', past(10, bld('rift_gate', 10)), buildT('rift_gate'), R(600, 1e14)),
      M('c13c', 'Realität neu schreiben', 'Führe einen Reality Reset durch.', layer('reality'), { panel: 'prestige', sel: '[data-layer="reality"]' }, B(2.5, 900)),
    ],
    side: [M('c13s', 'Sammlung', '5 Artefakte.', artifacts(5), toPanel('relics'), B(2, 900))] },
  { n: 14, id: 'c14', title: 'Universen als Werkstücke', sub: 'Multiverse Engineering', story: 'Du säst Universen und stimmst ihre Konstanten.',
    missions: [
      M('c14a', 'Evolution: Zeitalter 11', 'Erfülle die dimensionalen Ziele.', eraGoal(11), { era: true }, R(600, 1e16)),
      M('c14b', 'Universumssäer', 'Säe die ersten Universen.', past(11, bld('universe_seeder', 10)), buildT('universe_seeder'), R(600, 1e16)),
      M('c14c', 'Multiversale Steuerung', 'Drei Verwaltungen gleichzeitig aktiv.', past(11, govs(3)), { nav: true }, B(2.5, 900)),
    ],
    side: [M('c14s', 'Lebenswerk', '1000 Anlagen gleichzeitig.', anyBld(1000), toPanel('build'), B(2, 900))] },
  { n: 15, id: 'c15', title: 'Beyond Infinity', sub: 'Beyond Infinity', story: 'Existenz selbst wird formbar. Am Ende jeder Unendlichkeit wartet eine weitere.',
    missions: [
      M('c15a', 'Evolution: Zeitalter 12', 'Erreiche das letzte Zeitalter.', eraGoal(12), { era: true }, R(900, 1e20)),
      M('c15b', 'Aeon-Turm', 'Errichte den Turm, der allem seinen Namen gibt.', bld('aeon_spire', 1), buildT('aeon_spire'), R(900, 1e20)),
      M('c15c', 'Unendlichkeit überschreiten', 'Vollziehe das Infinity-Prestige.', layer('infinity'), { panel: 'prestige', sel: '[data-layer="infinity"]' }, B(3, 1200)),
    ],
    side: [M('c15s', 'Ewige Wiederkehr', 'Drei Infinity-Durchläufe.', layer('infinity', 3), toPanel('prestige'), B(3, 1200))] },
];

/** long-term goals (no reward beyond the record; shown as milestones) */
// prettier-ignore
export const LONG_GOALS: MissionDef[] = [
  M('lg_era', 'Alle Zeitalter', 'Erreiche Zeitalter 12.', eraGoal(12), { era: true }, B(1, 0)),
  M('lg_sites', 'Weltenbauer', 'Alle Standorte des Atlas erschließen.', openSites(SITES.length), { nav: true }, B(1, 0)),
  M('lg_tech', 'Allwissen', '200 Technologien erforschen.', techs(200), toPanel('research'), B(1, 0)),
  M('lg_ach', 'Chronist', '100 Errungenschaften.', achievements(100), toPanel('achievements'), B(1, 0)),
  M('lg_inf', 'Unendlich', '10 Infinity-Durchläufe.', layer('infinity', 10), toPanel('prestige'), B(1, 0)),
];

/** repeatable tasks: targets double with every completion */
export interface RepeatDef { id: string; title: string; text: string; base: number; grow: number; measure: (s: GameState) => number; go?: Target; reward: Reward }
// prettier-ignore
export const REPEATS: RepeatDef[] = [
  { id: 'r_pulse', title: 'Impulsgeber', text: 'Impulse von Hand (gesamt).', base: 250, grow: 2, measure: (s) => s.stats.clicks, go: { pulse: true }, reward: B(1.5, 60) },
  { id: 'r_build', title: 'Baumeister', text: 'Gebäude gekauft (gesamt).', base: 100, grow: 2, measure: (s) => s.stats.bought, go: { panel: 'build' }, reward: B(1.5, 90) },
  { id: 'r_research', title: 'Forscherdrang', text: 'Technologien erforscht (gesamt).', base: 10, grow: 2, measure: (s) => s.stats.researched, go: { panel: 'research' }, reward: B(1.5, 120) },
  { id: 'r_events', title: 'Krisenmanager', text: 'Ereignisse entschieden (gesamt).', base: 5, grow: 2, measure: (s) => s.stats.eventsSeen, reward: B(1.5, 120) },
];

export const MISSION_BY_ID: Record<string, MissionDef> = Object.fromEntries(
  [...CHAPTERS.flatMap((c) => [...c.missions, ...c.side]), ...LONG_GOALS].map((m) => [m.id, m]),
);

// ---------------------------------------------------------------- queries

/** done (time in s), or skipped (−1) */
export function done(s: GameState, id: string): boolean { return s.campaign.done[id] !== undefined; }
export function skipped(s: GameState, id: string): boolean { return s.campaign.done[id] === -1; }
export function progressOf(s: GameState, m: MissionDef): number {
  const p = m.goal(s);
  return p.need <= 0 ? 1 : Math.max(0, Math.min(1, p.have / p.need));
}
export function chapterDone(s: GameState, c: ChapterDef): boolean { return c.missions.every((m) => done(s, m.id)); }

/** first chapter with unfinished main missions (null: campaign complete) */
export function currentChapter(s: GameState): ChapterDef | null {
  return CHAPTERS.find((c) => !chapterDone(s, c)) ?? null;
}

/** the mission to show: first unfinished main mission of the current chapter */
export function currentMission(s: GameState): MissionDef | null {
  const c = currentChapter(s);
  return c?.missions.find((m) => !done(s, m.id)) ?? null;
}

export function repeatNeed(r: RepeatDef, reps: number): number { return Math.round(r.base * Math.pow(r.grow, reps)); }

// ---------------------------------------------------------------- rewards

export function rewardText(s: GameState, r: Reward): string {
  if (r.k === 'boost') return r.sec > 0 ? `Produktion ×${String(r.v).replace('.', ',')} für ${Math.round(r.sec / 60) >= 1 ? `${Math.round(r.sec / 60)} min` : `${r.sec} s`}` : '';
  const id = r.res === 'main' ? mainResource(s.era) : r.res;
  const name = RES_BY_ID[id]?.name ?? id;
  return r.sec > 0 ? `${name} für ${r.sec >= 60 ? `${Math.round(r.sec / 60)} min` : `${r.sec} s`} Produktion` : `${name} +${r.min}`;
}

export const BOOST_ID = 'campaign-boost';

export function grantReward(s: GameState, r: Reward, label: string): void {
  if (r.k === 'boost') {
    if (r.sec <= 0 || r.v <= 1) return;
    // one campaign boost at a time: a new one raises/extends it, never stacks
    const cur = s.temps.find((t) => t.id === BOOST_ID);
    const curV = cur?.effects[0]?.t === 'prodMul' ? cur.effects[0].v : 1;
    const effects: Effect[] = [{ t: 'prodMul', target: 'all', v: Math.max(r.v, curV) }];
    if (cur) { cur.effects = effects; cur.remaining = Math.max(cur.remaining, r.sec); cur.label = `Kampagne: ${label}`; }
    else s.temps.push({ id: BOOST_ID, label: `Kampagne: ${label}`, effects, remaining: r.sec });
    markDirty(s);
    return;
  }
  const id = r.res === 'main' ? mainResource(s.era) : r.res;
  if (!RES_BY_ID[id]) return;
  let amt = Big.fromNumber(r.min);
  if (r.sec > 0) {
    const rates = computeRates(s, 1);
    const rate = (rates.prod[id] ?? Big.ZERO).max(rates.net[id] ?? Big.ZERO);
    amt = amt.max(rate.mul(r.sec));
  }
  s.res[id] = res(s, id).add(amt);
}

export interface CampaignEvent { kind: 'mission' | 'chapter'; id: string; title: string; reward: string; side?: boolean }

/**
 * Marks fulfilled missions as done and pays their rewards. Returns what
 * happened (for toasts). Cheap enough for the 1 Hz UI cadence.
 */
export function evaluateCampaign(s: GameState, silent = false): CampaignEvent[] {
  const out: CampaignEvent[] = [];
  for (const c of CHAPTERS) {
    const wasDone = chapterDone(s, c);
    for (const m of [...c.missions, ...c.side]) {
      if (done(s, m.id) || progressOf(s, m) < 1) continue;
      s.campaign.done[m.id] = Math.round(s.time.played);
      if (!silent) grantReward(s, m.reward, m.title);
      out.push({ kind: 'mission', id: m.id, title: m.title, reward: rewardText(s, m.reward), side: c.side.includes(m) });
    }
    if (!wasDone && chapterDone(s, c)) out.push({ kind: 'chapter', id: c.id, title: `Kapitel ${c.n}: ${c.title}`, reward: '' });
  }
  for (const m of LONG_GOALS) {
    if (done(s, m.id) || progressOf(s, m) < 1) continue;
    s.campaign.done[m.id] = Math.round(s.time.played);
    out.push({ kind: 'mission', id: m.id, title: m.title, reward: '', side: true });
  }
  return out;
}

/** skip the rest of the current chapter (no rewards) */
export function skipChapter(s: GameState): ChapterDef | null {
  const c = currentChapter(s);
  if (!c) return null;
  for (const m of c.missions) if (!done(s, m.id)) s.campaign.done[m.id] = -1;
  return c;
}

/** a repeatable task can be claimed (manually) */
export function canClaimRepeat(s: GameState, r: RepeatDef): boolean {
  return r.measure(s) >= repeatNeed(r, s.campaign.reps[r.id] ?? 0);
}
export function claimRepeat(s: GameState, id: string): boolean {
  const r = REPEATS.find((x) => x.id === id);
  if (!r || !canClaimRepeat(s, r)) return false;
  s.campaign.reps[id] = (s.campaign.reps[id] ?? 0) + 1;
  grantReward(s, r.reward, r.title);
  return true;
}

export function eraName(n: number): string { return ERAS[n - 1]?.name ?? ''; }
