/**
 * Frontier Operations – optional PvE mode (from Orbital Dominion, era 5).
 *
 * Mechanics only (no rendering): units are assembled from components
 * (chassis + weapon + defence), fleets of up to three squadrons fight
 * procedurally generated enemy sectors. The battle is simulated
 * deterministically at launch (1 s ticks) and recorded as a timeline that the
 * 3D view replays; the outcome never depends on the frame rate.
 *
 * Balance rules:
 *  - unit costs and rewards are measured in seconds of the player's own
 *    production (main resource of the current era) – the mode can neither
 *    break nor carry the economy, and it is never required,
 *  - no permanent multipliers: rewards are resources and new component tiers,
 *  - a defeat costs only units (with a warning before launch), never progress.
 */
import { Big } from '../core/bignum';
import { Rng } from '../core/rng';
import { PRODUCIBLE, RES_BY_ID } from '../content/resources';
import { computeRates, mainResource } from './economy';
import type { GameState } from './state';
import { frontierFactor } from './relicfx';

/** set by engine/relics.ts (avoids an import cycle): returns a short find text */
export const frontierHooks: { onWin?: (s: GameState, sector: number, first: boolean, kind: string) => string | null } = {};

export const FRONTIER_ERA = 5;
/** drone patrols open earlier (Frontier 2.0: early drone missions) */
export const PATROL_ERA = 3;

// ---------------------------------------------------------------- components

export type DmgType = 'energy' | 'kinetic' | 'explosive';
export type ChassisId = 'drone' | 'corvette' | 'frigate' | 'cruiser' | 'dread';
export type WeaponId = 'laser' | 'railgun' | 'missiles';
export type DefenseId = 'shield' | 'armor' | 'pd';
export type Formation = 'line' | 'wedge' | 'screen';

export interface ChassisDef { id: ChassisId; name: string; hp: number; speed: number; cost: number; size: number; desc: string; era: number; enemyOnly?: boolean }
export interface WeaponDef { id: WeaponId; name: string; type: DmgType; dmg: number; range: number; desc: string }
export interface DefenseDef { id: DefenseId; name: string; desc: string }

// prettier-ignore
export const CHASSIS: Record<ChassisId, ChassisDef> = {
  drone: { id: 'drone', name: 'Drohne', hp: 22, speed: 4, cost: 0.35, size: 0.45, era: PATROL_ERA, desc: 'Unbemannt, sehr billig, zerbrechlich. Für Patrouillen ab Zeitalter 3.' },
  corvette: { id: 'corvette', name: 'Korvette', hp: 60, speed: 3.2, cost: 1, size: 1, era: FRONTIER_ERA, desc: 'Schnell und billig. Schließt rasch auf – gut für Laser.' },
  frigate: { id: 'frigate', name: 'Fregatte', hp: 150, speed: 2.2, cost: 2.2, size: 2, era: FRONTIER_ERA, desc: 'Ausgewogen. Rückgrat jeder Flotte.' },
  cruiser: { id: 'cruiser', name: 'Kreuzer', hp: 420, speed: 1.4, cost: 5.5, size: 4, era: FRONTIER_ERA, desc: 'Schwer gepanzert, langsam, enorme Feuerkraft.' },
  dread: { id: 'dread', name: 'Leviathan', hp: 2600, speed: 1, cost: 40, size: 14, era: 99, enemyOnly: true, desc: 'Flaggschiff einer Fraktion (Boss).' },
};
// prettier-ignore
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  laser: { id: 'laser', name: 'Laser', type: 'energy', dmg: 24, range: 30, desc: 'Kurze Reichweite, hoher Dauerschaden. Schwach gegen Schilde, stark gegen Panzerung.' },
  railgun: { id: 'railgun', name: 'Railgun', type: 'kinetic', dmg: 7.5, range: 80, desc: 'Große Reichweite. Durchschlägt Schilde, scheitert an Panzerung.' },
  missiles: { id: 'missiles', name: 'Raketen', type: 'explosive', dmg: 12, range: 60, desc: 'Mittlere Reichweite, guter Allrounder – Punktverteidigung fängt sie ab.' },
};
// prettier-ignore
export const DEFENSES: Record<DefenseId, DefenseDef> = {
  shield: { id: 'shield', name: 'Schild', desc: 'Regenerierender Schild: fängt Energiewaffen fast ganz, Projektile kaum.' },
  armor: { id: 'armor', name: 'Panzerung', desc: 'Mehr Struktur, reduziert kinetischen Schaden stark.' },
  pd: { id: 'pd', name: 'Punktverteidigung', desc: 'Schießt anfliegende Raketen ab, schwache Panzerung.' },
};

/** how much of each damage type a defence stops */
const ABSORB: Record<DefenseId, Record<DmgType, number>> = {
  shield: { energy: 0.75, kinetic: 0.1, explosive: 0.35 },
  armor: { energy: 0, kinetic: 0.55, explosive: 0.25 },
  pd: { energy: 0.2, kinetic: 0.2, explosive: 0.0 },
};
export const FORMATIONS: Record<Formation, { name: string; dealt: number; taken: number; desc: string }> = {
  line: { name: 'Linie', dealt: 1, taken: 1, desc: 'Ausgewogen; die vorderste Staffel zieht das Feuer.' },
  wedge: { name: 'Keil', dealt: 1.2, taken: 1.15, desc: 'Angriff: +20 % Schaden, +15 % erlittener Schaden.' },
  screen: { name: 'Schirm', dealt: 0.9, taken: 0.8, desc: 'Verteidigung: −20 % erlittener Schaden, −10 % Schaden.' },
};

// ---------------------------------------------------------------- Frontier 2.0: command

export type TargetPrio = 'biggest' | 'weakest' | 'dangerous' | 'shields';
export type CmdAbility = 'focus' | 'barrier' | 'evade';
/** energy distribution: weapons / shields / engines, each 0–2 in steps of 0.5, sum 3 */
export interface Power { w: number; s: number; e: number }
export interface Orders { power: Power; target: TargetPrio; retreat: number; ability: CmdAbility; autoAbility: boolean }
export type Cmd =
  | { t: number; k: 'power'; v: Power }
  | { t: number; k: 'target'; v: TargetPrio }
  | { t: number; k: 'ability' }
  | { t: number; k: 'retreat' };

export const POWER_PRESETS: { id: string; name: string; p: Power; desc: string }[] = [
  { id: 'bal', name: 'Ausgewogen', p: { w: 1, s: 1, e: 1 }, desc: 'Gleichmäßige Verteilung.' },
  { id: 'atk', name: 'Angriff', p: { w: 2, s: 0.5, e: 0.5 }, desc: 'Waffen +30 % Schaden, Schilde schwächer.' },
  { id: 'def', name: 'Verteidigung', p: { w: 0.5, s: 2, e: 0.5 }, desc: 'Schilde und Struktur halten mehr aus, weniger Schaden.' },
  { id: 'eng', name: 'Schub', p: { w: 0.5, s: 0.5, e: 2 }, desc: 'Schneller Anflug und verlustarmer Rückzug.' },
];
export const TARGETS: Record<TargetPrio, { name: string; desc: string }> = {
  biggest: { name: 'Größte Gruppe', desc: 'Feuer auf den stärksten Verband – hält das Gegenfeuer gering, dauert länger.' },
  weakest: { name: 'Schwächste Gruppe', desc: 'Angeschlagene Verbände zuerst vernichten – weniger feindliche Schüsse pro Runde.' },
  dangerous: { name: 'Gefährlichste', desc: 'Der Verband mit dem höchsten Schaden zuerst.' },
  shields: { name: 'Schildträger', desc: 'Zuerst geschützte Ziele – sinnvoll mit Railguns.' },
};
// prettier-ignore
export const ABILITIES: Record<CmdAbility, { name: string; desc: string; cd: number; dur: number }> = {
  focus: { name: 'Konzentriertes Feuer', desc: '6 s lang +80 % Schaden.', cd: 30, dur: 6 },
  barrier: { name: 'Notschilde', desc: 'Schilde zu 40 % wiederhergestellt, 4 s lang −25 % Schaden.', cd: 45, dur: 4 },
  evade: { name: 'Ausweichmanöver', desc: '5 s lang −60 % erlittener Schaden – ideal gegen angekündigtes Sperrfeuer.', cd: 40, dur: 5 },
};
export type CommanderId = 'vey' | 'isar' | 'koll' | 'rhea';
// prettier-ignore
export const COMMANDERS: Record<CommanderId, { name: string; title: string; unlock: number; desc: string; dealt: number; taken: number; speed: number; cd: number; reward: number; boss: number }> = {
  vey: { name: 'Admiral Vey', title: 'Angriffsdoktrin', unlock: 0, desc: '+10 % Schaden, Fähigkeiten laden 25 % schneller.', dealt: 1.1, taken: 1, speed: 1, cd: 0.75, reward: 1, boss: 1 },
  isar: { name: 'Kommandantin Isar', title: 'Schildwall', unlock: 3, desc: '−15 % erlittener Schaden.', dealt: 1, taken: 0.85, speed: 1, cd: 1, reward: 1, boss: 1 },
  koll: { name: 'Navigator Koll', title: 'Langstrecke', unlock: 6, desc: '+40 % Tempo, +25 % Beute bei Expeditionen und Patrouillen.', dealt: 1, taken: 1, speed: 1.4, cd: 1, reward: 1.25, boss: 1 },
  rhea: { name: 'Jägerin Rhea', title: 'Leviathanjagd', unlock: 10, desc: '+40 % Schaden gegen Flaggschiffe (Bosse).', dealt: 1, taken: 1, speed: 1, cd: 1, reward: 1, boss: 1.4 },
};
export type FactionId = 'glass' | 'choir' | 'ash' | 'free';
// prettier-ignore
export const FACTIONS: Record<FactionId, { name: string; desc: string; tactic: string; every: number; boss: string }> = {
  glass: { name: 'Glasschwarm', desc: 'Kristalline Schwärme mit starken Schilden.', tactic: 'Schildpuls: alle 40 s stellen sie 35 % ihrer Schilde wieder her.', every: 40, boss: 'Prisma-Mutter' },
  choir: { name: 'Stiller Chor', desc: 'Raketenträger, die über Störsender kommunizieren.', tactic: 'Störfeld: alle 45 s für 5 s −40 % Schaden deiner Flotte.', every: 45, boss: 'Der Dirigent' },
  ash: { name: 'Aschekollektiv', desc: 'Gepanzerte Keile aus ausgebrannten Welten.', tactic: 'Sperrfeuer: alle 35 s, 3 s vorher angekündigt, 4 s lang +80 % Schaden.', every: 35, boss: 'Schlackenfürst' },
  free: { name: 'Freie Kapitäne', desc: 'Gemischte Söldnerverbände ohne gemeinsame Taktik.', tactic: 'Keine Sondertaktik.', every: 0, boss: 'Kaperkönig' },
};

export const DEFAULT_ORDERS: Orders = { power: { w: 1, s: 1, e: 1 }, target: 'biggest', retreat: 0, ability: 'focus', autoAbility: true };

export function validPower(p: Power): boolean {
  const ok = (x: number) => Number.isFinite(x) && x >= 0 && x <= 2 && Math.abs(x * 2 - Math.round(x * 2)) < 1e-9;
  return ok(p.w) && ok(p.s) && ok(p.e) && Math.abs(p.w + p.s + p.e - 3) < 1e-9;
}

export function commanderUnlocked(s: GameState, id: CommanderId): boolean { return s.frontier.cleared >= COMMANDERS[id].unlock; }

/** component tier (Mk I–IV): +30 % per tier on damage and hit points */
export const TIER_MUL = 0.3;
export const MAX_TIER = 4;

export interface Design { id: string; name: string; chassis: ChassisId; weapon: WeaponId; defense: DefenseId }

// prettier-ignore
export const STARTER_DESIGNS: Design[] = [
  { id: 'd_wasp', name: 'Wespe', chassis: 'drone', weapon: 'missiles', defense: 'armor' },
  { id: 'd_lance', name: 'Lanze', chassis: 'corvette', weapon: 'laser', defense: 'armor' },
  { id: 'd_warden', name: 'Wächter', chassis: 'frigate', weapon: 'railgun', defense: 'shield' },
  { id: 'd_hammer', name: 'Hammer', chassis: 'cruiser', weapon: 'missiles', defense: 'pd' },
];

export interface UnitStats { hp: number; shield: number; regen: number; armor: number; pd: number; speed: number; dmg: number; type: DmgType; range: number }

export function unitStats(d: Design, tier = 1): UnitStats {
  const c = CHASSIS[d.chassis], w = WEAPONS[d.weapon];
  const m = 1 + TIER_MUL * (tier - 1);
  const hp = c.hp * m * (d.defense === 'armor' ? 1.2 : 1);
  const shield = d.defense === 'shield' ? c.hp * 0.85 * m : 0;
  return { hp, shield, regen: shield * 0.05, armor: d.defense === 'armor' ? 1 : 0, pd: d.defense === 'pd' ? 1 : 0, speed: c.speed, dmg: w.dmg * c.size * m, type: w.type, range: w.range };
}

/** rough fighting value of a stack (for threat comparison and predictions) */
export function power(d: Design, n: number, tier = 1): number {
  const u = unitStats(d, tier);
  return n * Math.sqrt((u.hp + u.shield) * u.dmg);
}

// ---------------------------------------------------------------- state

export interface FrontierState {
  designs: Design[];
  units: Record<string, number>;
  /** component tier per weapon/defence id */
  tier: Record<string, number>;
  formation: Formation;
  /** highest sector cleared */
  cleared: number;
  /** running operation */
  op: Operation | null;
  /** last reports (newest first) */
  reports: Report[];
  wins: number;
  losses: number;
  /** standing orders for the next operation (Frontier 2.0) */
  orders: Orders;
  commander: CommanderId;
  /** highest drone patrol cleared */
  patrol: number;
}

export type OpKind = 'battle' | 'expedition' | 'patrol' | 'raid';
export interface Operation {
  kind: OpKind; sector: number; start: number; end: number; squads: Squad[]; tiers: number[]; formation: Formation; seed: number; result: BattleResult;
  /** seconds of approach before first contact (fixed at launch) */
  approach?: number;
  orders?: Orders;
  commander?: CommanderId;
  /** commands given during the fight (re-simulated deterministically) */
  cmds?: Cmd[];
}

export interface Squad { design: string; n: number }

export interface Report { t: number; kind: Operation['kind']; sector: number; won: boolean; lost: Record<string, number>; killed: number; reward: string; ticks: number; retreat?: boolean; boss?: boolean }

export function createFrontier(): FrontierState {
  return { designs: STARTER_DESIGNS.map((d) => ({ ...d })), units: {}, tier: {}, formation: 'line', cleared: 0, op: null, reports: [], wins: 0, losses: 0, orders: structuredClone(DEFAULT_ORDERS), commander: 'vey', patrol: 0 };
}

const reached = (s: GameState) => Math.max(s.era, s.stats.maxEra);
/** the mode opens with drone patrols (era 3); ships and sectors from era 5 */
export function frontierUnlocked(s: GameState): boolean { return reached(s) >= PATROL_ERA; }
export function shipsUnlocked(s: GameState): boolean { return reached(s) >= FRONTIER_ERA; }
export function chassisUnlocked(s: GameState, c: ChassisId): boolean { return !CHASSIS[c].enemyOnly && reached(s) >= CHASSIS[c].era; }

export function hangarCap(s: GameState): number { return 20 + 10 * Math.max(0, Math.max(s.era, s.stats.maxEra) - FRONTIER_ERA) + 5 * Math.min(10, s.frontier.cleared); }

export function fleetSize(s: GameState): number {
  return Object.values(s.frontier.units).reduce((a, n) => a + n, 0) + (s.frontier.op?.squads.reduce((a, q) => a + q.n, 0) ?? 0);
}

export function tierOf(s: GameState, d: Design): number {
  return Math.max(1, Math.min(MAX_TIER, Math.round(((s.frontier.tier[d.weapon] ?? 1) + (s.frontier.tier[d.defense] ?? 1)) / 2)));
}

// ---------------------------------------------------------------- economy link (relative)

/**
 * The currency of the mode: the most advanced resource (up to the current era)
 * that actually accumulates – positive net income, no storage cap. Era main
 * resources are often consumed completely by the next production stage; pricing
 * in those would make ships unaffordable (or rewards meaningless).
 */
export function frontierRes(s: GameState): { res: string; rate: Big } {
  const rates = computeRates(s, 1);
  let best: { res: string; rate: Big } | null = null;
  for (const r of PRODUCIBLE) {
    if (r.era > s.era) continue;
    const net = rates.net[r.id] ?? Big.ZERO;
    if (!net.gt(0) || rates.caps[r.id]) continue;
    if (!best || r.era >= (RES_BY_ID[best.res]?.era ?? 0)) best = { res: r.id, rate: net };
  }
  if (best) return best;
  const res = mainResource(s.era);
  return { res, rate: (s.res[res] ?? Big.ZERO).mul(0.01).max(1) };
}

/** seconds of net income of the mode's currency */
export function secondsOf(s: GameState, sec: number): { res: string; amt: Big } {
  const f = frontierRes(s);
  return { res: f.res, amt: f.rate.mul(sec) };
}

/** a unit costs 25 s of production per chassis cost point (cruiser ≈ 2.3 min) */
export function unitCost(s: GameState, d: Design, n = 1): { res: string; amt: Big } {
  return secondsOf(s, 25 * CHASSIS[d.chassis].cost * n);
}

export function buildUnits(s: GameState, designId: string, n: number): number {
  const d = s.frontier.designs.find((x) => x.id === designId);
  if (!d || !frontierUnlocked(s) || !chassisUnlocked(s, d.chassis) || n <= 0) return 0;
  n = Math.min(n, hangarCap(s) - fleetSize(s));
  if (n <= 0) return 0;
  const c = unitCost(s, d, n);
  const have = s.res[c.res] ?? Big.ZERO;
  if (have.lt(c.amt)) {
    // as many as affordable
    const one = unitCost(s, d, 1).amt;
    n = Math.floor(have.div(one).toNumber());
    if (n <= 0) return 0;
    s.res[c.res] = have.sub(one.mul(n)).clamp0();
  } else s.res[c.res] = have.sub(c.amt).clamp0();
  s.frontier.units[designId] = (s.frontier.units[designId] ?? 0) + n;
  return n;
}

/** a new design (up to 6) */
export function addDesign(s: GameState, d: Omit<Design, 'id'>): Design | null {
  if (s.frontier.designs.length >= 6 || !(d.chassis in CHASSIS) || CHASSIS[d.chassis].enemyOnly) return null;
  const id = `d_${Date.now().toString(36)}${s.frontier.designs.length}`;
  const nd = { ...d, id };
  s.frontier.designs.push(nd);
  return nd;
}

export function scrapDesign(s: GameState, id: string): boolean {
  if (s.frontier.designs.length <= 1 || (s.frontier.units[id] ?? 0) > 0) return false;
  if (s.frontier.op?.squads.some((q) => q.design === id)) return false;
  s.frontier.designs = s.frontier.designs.filter((d) => d.id !== id);
  return true;
}

// ---------------------------------------------------------------- sectors

export interface EnemyStack { design: Design; n: number; tier: number; boss?: boolean }
export interface SectorDef { n: number; name: string; trait: string; faction: FactionId; boss: boolean; threat: number; stacks: EnemyStack[] }

const SECTOR_NAMES = ['Kepler-Saum', 'Velas Riff', 'Aschegürtel', 'Halo-Bruch', 'Leerenmark', 'Glutnebel', 'Rand der Spirale', 'Taurus-Tiefe', 'Schwarzes Archiv', 'Omega-Grenze'];
// prettier-ignore
const TRAITS: { name: string; faction: FactionId; boss: [WeaponId, DefenseId]; mix: [ChassisId, WeaponId, DefenseId][] }[] = [
  { name: 'Schildschwärme', faction: 'glass', boss: ['laser', 'shield'], mix: [['corvette', 'laser', 'shield'], ['frigate', 'laser', 'shield']] },
  { name: 'Raketenträger', faction: 'choir', boss: ['missiles', 'pd'], mix: [['frigate', 'missiles', 'armor'], ['cruiser', 'missiles', 'shield']] },
  { name: 'Panzerkeile', faction: 'ash', boss: ['railgun', 'armor'], mix: [['cruiser', 'railgun', 'armor'], ['frigate', 'railgun', 'armor']] },
  { name: 'Gemischter Verband', faction: 'free', boss: ['missiles', 'armor'], mix: [['corvette', 'missiles', 'pd'], ['frigate', 'railgun', 'shield'], ['cruiser', 'laser', 'armor']] },
];
/** every fifth sector is guarded by a faction flagship */
export const BOSS_EVERY = 5;

/** sector n (1-based): deterministic per save seed */
export function sector(seed: number, n: number): SectorDef {
  const r = new Rng((seed ^ (n * 2654435761)) >>> 0);
  const trait = TRAITS[Math.floor(r.next() * TRAITS.length)]!;
  const tier = Math.min(MAX_TIER, 1 + Math.floor((n - 1) / 3));
  const budget = 440 * Math.pow(1.32, n - 1);
  const boss = n % BOSS_EVERY === 0;
  const stacks: EnemyStack[] = [];
  // random split of the budget (normalised: the total threat follows the curve)
  const wts = trait.mix.map(() => 0.8 + 0.4 * r.next());
  const wsum = wts.reduce((a, x) => a + x, 0);
  const escort = boss ? 0.65 : 1;
  trait.mix.forEach(([c, w, d], i) => {
    const design: Design = { id: `e${n}_${i}`, name: `${CHASSIS[c].name} (${WEAPONS[w].name})`, chassis: c, weapon: w, defense: d };
    const per = power(design, 1, tier);
    const share = budget * escort * wts[i]! / wsum;
    stacks.push({ design, n: Math.max(1, Math.round(share / per)), tier });
  });
  if (boss) {
    const [w, d] = trait.boss;
    stacks.push({ design: { id: `e${n}_boss`, name: FACTIONS[trait.faction].boss, chassis: 'dread', weapon: w, defense: d }, n: 1, tier, boss: true });
  }
  const threat = stacks.reduce((a, x) => a + power(x.design, x.n, x.tier), 0);
  return { n, name: `${SECTOR_NAMES[(n - 1) % SECTOR_NAMES.length]}${n > SECTOR_NAMES.length ? ` ${Math.ceil(n / SECTOR_NAMES.length)}` : ''}`, trait: trait.name, faction: trait.faction, boss, threat, stacks };
}

/** drone patrol p (1-based): raider drones near home, before the ship era */
export function patrolDef(seed: number, p: number): SectorDef {
  const r = new Rng((seed ^ (p * 40503 + 77)) >>> 0);
  const tier = Math.min(MAX_TIER, 1 + Math.floor((p - 1) / 4));
  const budget = 55 * Math.pow(1.3, p - 1);
  const mix: [WeaponId, DefenseId][] = [['missiles', 'armor'], ['laser', 'shield'], ['railgun', 'pd']];
  const k = 1 + Math.floor(r.next() * 2);
  const stacks: EnemyStack[] = [];
  for (let i = 0; i < k; i++) {
    const [w, d] = mix[(Math.floor(r.next() * 3) + i) % 3]!;
    const design: Design = { id: `pd${p}_${i}`, name: `Plünderdrohne (${WEAPONS[w].name})`, chassis: 'drone', weapon: w, defense: d };
    stacks.push({ design, n: Math.max(2, Math.round(budget / k / power(design, 1, tier))), tier });
  }
  const threat = stacks.reduce((a, x) => a + power(x.design, x.n, x.tier), 0);
  return { n: p, name: `Patrouille ${p}`, trait: 'Plünderdrohnen', faction: 'free', boss: false, threat, stacks };
}

// ---------------------------------------------------------------- battle

interface Stack { side: 0 | 1; design: Design; n0: number; hp: number; hpEach: number; shield: number; shieldMax: number; u: UnitStats; boss: boolean }

export interface Shot { a: number; b: number; type: DmgType; k: number }
export interface Frame { d: number; alive: number[]; shield: number[]; shots: Shot[]; ev?: string[] }
export interface BattleResult {
  won: boolean; ticks: number; stacks: { side: 0 | 1; design: Design; n0: number; n: number }[]; frames: Frame[];
  /** the fleet withdrew (ordered or by threshold) */
  retreat?: boolean;
  /** ticks at which the command ability fired */
  uses?: number[];
  /** share of enemy fighting value destroyed (raids) */
  destroyed?: number;
}
export interface SimCfg { orders?: Orders; cmds?: Cmd[]; cmdr?: CommanderId; faction?: FactionId; maxTicks?: number; raid?: boolean }

const START_DIST = 100;
export const MAX_TICKS = 600;
export const RAID_TICKS = 90;

/**
 * Deterministic fight; returns survivors per stack and a replay timeline.
 * Orders (energy distribution, target priority, retreat threshold, command
 * ability) and timed commands change the fight; the same inputs always give
 * the same result, so active play and offline resolution are identical.
 */
export function simulate(mine: { design: Design; n: number; tier: number }[], foe: EnemyStack[], formation: Formation, seed: number, cfg: SimCfg = {}): BattleResult {
  const rng = new Rng(seed >>> 0);
  const mk = (side: 0 | 1, design: Design, n: number, tier: number, boss = false): Stack => {
    const u = unitStats(design, tier);
    return { side, design, n0: n, hp: u.hp * n, hpEach: u.hp, shield: u.shield * n, shieldMax: u.shield * n, u, boss };
  };
  const st: Stack[] = [...mine.filter((x) => x.n > 0).map((x) => mk(0, x.design, x.n, x.tier)), ...foe.map((x) => mk(1, x.design, x.n, x.tier, !!x.boss))];
  const alive = (x: Stack) => Math.max(0, Math.ceil(x.hp / x.hpEach - 1e-9));
  const sideAlive = (side: 0 | 1) => st.some((x) => x.side === side && x.hp > 0);
  const F = FORMATIONS[formation];
  const C = COMMANDERS[cfg.cmdr ?? 'vey'];
  const ord: Orders = cfg.orders ?? DEFAULT_ORDERS;
  let pw: Power = { ...ord.power };
  let target: TargetPrio = ord.target;
  const cmds = [...(cfg.cmds ?? [])].sort((a, b) => a.t - b.t);
  const AB = ABILITIES[ord.ability];
  const cd = Math.round(AB.cd * C.cd);
  const fac = cfg.faction ? FACTIONS[cfg.faction] : null;
  const limit = cfg.maxTicks ?? MAX_TICKS;
  const hp0 = st.filter((x) => x.side === 0).reduce((a, x) => a + x.hp, 0) || 1;
  const foeValue = (x: Stack) => power(x.design, 1, 1) * x.hp / x.hpEach;
  const foe0 = st.filter((x) => x.side === 1).reduce((a, x) => a + foeValue(x), 0) || 1;
  let d = START_DIST;
  const frames: Frame[] = [];
  const uses: number[] = [];
  let ready = 0; // tick from which the ability is ready
  let abUntil = -1;
  let foeBuffUntil = -1, jamUntil = -1;
  let lastIn = 0;
  let retreat = false;
  let t = 0;
  for (; t < limit && sideAlive(0) && sideAlive(1); t++) {
    const ev: string[] = [];
    let wantAbility = false;
    let orderRetreat = false;
    while (cmds.length && cmds[0]!.t <= t) {
      const c = cmds.shift()!;
      if (c.k === 'power' && validPower(c.v)) { pw = { ...c.v }; ev.push('Energie umverteilt'); }
      else if (c.k === 'target') { target = c.v; ev.push(`Ziel: ${TARGETS[c.v].name}`); }
      else if (c.k === 'ability') wantAbility = true;
      else if (c.k === 'retreat') orderRetreat = true;
    }
    const dealtM = (0.7 + 0.3 * pw.w) * C.dealt * F.dealt;
    const takenM = (1.15 - 0.15 * pw.s) * C.taken * F.taken;
    const absorbM = 0.7 + 0.3 * pw.s;
    const speedM = (0.6 + 0.4 * pw.e) * C.speed;
    // approach: each side closes until its own (shortest) weapon range is reached
    const minRange = (side: 0 | 1) => Math.min(...st.filter((x) => x.side === side && x.hp > 0).map((x) => x.u.range));
    const speed = (side: 0 | 1) => Math.min(...st.filter((x) => x.side === side && x.hp > 0).map((x) => x.u.speed));
    const want = Math.min(minRange(0), minRange(1));
    if (d > want) d = Math.max(want, d - (speed(0) * speedM + speed(1)));
    const contact = st.some((x) => x.hp > 0 && x.u.range >= d);
    // retreat: ordered, or the fleet fell below the threshold
    const myHp = st.filter((x) => x.side === 0).reduce((a, x) => a + x.hp, 0);
    if (orderRetreat || (ord.retreat > 0 && myHp / hp0 < ord.retreat / 100)) {
      retreat = true;
      ev.push('Rückzug');
    }
    // command ability: on command, or automatically by doctrine
    if (contact && t >= ready && !retreat) {
      let use = wantAbility;
      if (!use && ord.autoAbility) {
        if (ord.ability === 'focus') use = true;
        else if (ord.ability === 'barrier') { const sh = st.filter((x) => x.side === 0 && x.shieldMax).reduce((a, x) => a + x.shield / x.shieldMax, 0); use = myHp / hp0 < 0.8 || sh < 0.35; }
        else use = t + 1 >= foeBuffUntil - 4 && t < foeBuffUntil || lastIn > 0.06 * myHp;
      }
      if (use) {
        uses.push(t);
        ready = t + cd;
        abUntil = t + AB.dur;
        if (ord.ability === 'barrier') for (const y of st) if (y.side === 0 && y.hp > 0 && y.shieldMax) y.shield = Math.min(y.shieldMax, y.shield + y.shieldMax * 0.4);
        ev.push(AB.name);
      }
    }
    const abActive = t < abUntil;
    // withdrawing: the fleet turns away – engines decide how much fire it still takes
    const retreatM = retreat ? 0.5 * (1.2 - 0.2 * pw.e) : 1;
    // faction tactic (from first contact)
    if (fac && fac.every && contact && t > 0 && t % fac.every === 0) {
      if (cfg.faction === 'glass') { for (const y of st) if (y.side === 1 && y.hp > 0 && y.shieldMax) y.shield = Math.min(y.shieldMax, y.shield + y.shieldMax * 0.35); ev.push('Feind: Schildpuls'); }
      if (cfg.faction === 'choir') { jamUntil = t + 5; ev.push('Feind: Störfeld'); }
      if (cfg.faction === 'ash') foeBuffUntil = t + 3 + 4;
    }
    if (cfg.faction === 'ash' && foeBuffUntil - 4 - 3 === t) ev.push('Feind: Sperrfeuer in 3 s');
    if (cfg.faction === 'ash' && foeBuffUntil - 4 === t) ev.push('Feind: Sperrfeuer');
    const foeBuff = t >= foeBuffUntil - 4 && t < foeBuffUntil;
    const shots: Shot[] = [];
    const dmgIn: Record<DmgType, number>[] = st.map(() => ({ energy: 0, kinetic: 0, explosive: 0 }));
    const pdShare = (side: 0 | 1) => {
      const all = st.filter((x) => x.side === side && x.hp > 0);
      const tot = all.reduce((a, x) => a + alive(x), 0);
      return tot ? all.reduce((a, x) => a + (x.u.pd ? alive(x) : 0), 0) / tot : 0;
    };
    st.forEach((x, i) => {
      if (x.hp <= 0 || x.u.range < d) return;
      if (retreat && x.side === 0) return; // withdrawing ships do not fire
      const foes = st.map((y, j) => ({ y, j })).filter((o) => o.y.side !== x.side && o.y.hp > 0);
      if (!foes.length) return;
      let order: typeof foes;
      if (x.side === 1) order = foes.sort((a, b) => b.y.hp - a.y.hp);
      else if (target === 'weakest' || (target === 'biggest' && formation === 'wedge')) order = foes.sort((a, b) => a.y.hp - b.y.hp);
      else if (target === 'dangerous') order = foes.sort((a, b) => alive(b.y) * b.y.u.dmg - alive(a.y) * a.y.u.dmg);
      else if (target === 'shields') order = foes.sort((a, b) => b.y.shield - a.y.shield || b.y.hp - a.y.hp);
      else order = foes.sort((a, b) => b.y.hp - a.y.hp);
      const tgt = order[rng.next() < 0.8 ? 0 : Math.floor(rng.next() * order.length)]!;
      let dmg = alive(x) * x.u.dmg * (0.9 + 0.2 * rng.next());
      if (x.side === 0) {
        dmg *= dealtM;
        if (abActive && ord.ability === 'focus') dmg *= 1.8;
        if (t < jamUntil) dmg *= 0.6;
        if (tgt.y.boss) dmg *= C.boss;
      } else if (foeBuff) dmg *= 1.8;
      if (x.u.type === 'explosive') dmg *= 1 - 0.6 * pdShare(tgt.y.side);
      if (tgt.y.side === 0) {
        dmg *= takenM * retreatM;
        if (abActive && ord.ability === 'evade') dmg *= 0.4;
        if (abActive && ord.ability === 'barrier') dmg *= 0.75;
      }
      dmgIn[tgt.j]![x.u.type] += dmg;
      shots.push({ a: i, b: tgt.j, type: x.u.type, k: Math.min(8, Math.max(1, Math.round(alive(x) / 4))) });
    });
    lastIn = 0;
    st.forEach((y, j) => {
      if (y.hp <= 0) return;
      const def = y.design.defense;
      let hull = 0;
      for (const type of ['energy', 'kinetic', 'explosive'] as DmgType[]) {
        let dmg = dmgIn[j]![type];
        if (!dmg) continue;
        const abs = Math.min(0.95, ABSORB[def][type] * (y.side === 0 ? absorbM : 1));
        if (def === 'shield') {
          // the shield catches its share while it holds
          const caught = Math.min(y.shield, dmg * abs);
          y.shield -= caught;
          dmg -= caught;
        } else dmg *= 1 - abs;
        hull += dmg;
      }
      if (y.side === 0) lastIn += hull;
      y.hp = Math.max(0, y.hp - hull);
    });
    for (const y of st) if (y.hp > 0 && y.shieldMax) y.shield = Math.min(y.shieldMax * (y.hp / (y.hpEach * y.n0)), y.shield + y.u.regen * alive(y) * (y.side === 0 ? absorbM : 1));
    frames.push({ d, alive: st.map(alive), shield: st.map((y) => (y.shieldMax ? y.shield / y.shieldMax : 0)), shots, ...(ev.length ? { ev } : {}) });
    if (retreat) { t++; break; }
  }
  const foeLeft = st.filter((x) => x.side === 1).reduce((a, x) => a + foeValue(x), 0);
  const destroyed = 1 - foeLeft / foe0;
  const won = !retreat && sideAlive(0) && (!sideAlive(1) || (!!cfg.raid && destroyed >= 0.6));
  return { won, ticks: t, stacks: st.map((x) => ({ side: x.side, design: x.design, n0: x.n0, n: alive(x) })), frames, ...(retreat ? { retreat } : {}), ...(uses.length ? { uses } : {}), destroyed };
}

/** the enemy of an operation and the simulation settings that go with it */
function opFoe(seed: number, kind: OpKind, n: number): { foe: EnemyStack[]; def: SectorDef } {
  if (kind === 'patrol') { const def = patrolDef(seed, n); return { foe: def.stacks, def }; }
  const def = sector(seed, n);
  // expeditions face a weaker, scattered resistance; raids a reinforced one (but only 90 s)
  const k = kind === 'expedition' ? 0.6 : kind === 'raid' ? 1.3 : 1;
  const foe = k === 1 ? def.stacks : def.stacks.filter((x) => !x.boss).map((x) => ({ ...x, n: Math.max(1, Math.round(x.n * k)) }));
  return { foe, def };
}

function simCfg(_s: GameState, kind: OpKind, def: SectorDef, orders: Orders, commander: CommanderId, cmds?: Cmd[]): SimCfg {
  return { orders, cmdr: commander, faction: kind === 'patrol' ? undefined : def.faction, cmds, raid: kind === 'raid', maxTicks: kind === 'raid' ? RAID_TICKS : MAX_TICKS };
}

/** quick estimate: share of 5 simulated fights won with the current fleet and orders */
export function predict(s: GameState, n: number, kind: OpKind = 'battle'): { chance: number; mine: number; threat: number } {
  const { foe, def } = opFoe(s.seed, kind, n);
  const mine = squadsFromHangar(s);
  const my = mine.reduce((a, x) => a + power(x.design, x.n, x.tier), 0);
  const threat = foe.reduce((a, x) => a + power(x.design, x.n, x.tier), 0);
  if (!mine.length) return { chance: 0, mine: 0, threat };
  let w = 0;
  const cfg = simCfg(s, kind, def, s.frontier.orders, s.frontier.commander);
  for (let i = 0; i < 5; i++) if (simulate(mine, foe, s.frontier.formation, s.seed + n * 97 + i, cfg).won) w++;
  return { chance: w / 5, mine: my, threat };
}

function squadsFromHangar(s: GameState): { design: Design; n: number; tier: number }[] {
  return s.frontier.designs.map((d) => ({ design: d, n: s.frontier.units[d.id] ?? 0, tier: tierOf(s, d) })).filter((x) => x.n > 0 && chassisUnlocked(s, x.design.chassis));
}

// ---------------------------------------------------------------- operations

export const EXPEDITION_TIMES = [600, 1800, 3600];
export const OP_NAMES: Record<OpKind, string> = { battle: 'Gefecht', expedition: 'Expedition', patrol: 'Drohnenpatrouille', raid: 'Überfall' };

export type LaunchCheck = { ok: true } | { ok: false; why: string };

export function canLaunch(s: GameState, n: number, kind: OpKind = 'battle'): LaunchCheck {
  if (!frontierUnlocked(s)) return { ok: false, why: `Ab Zeitalter ${PATROL_ERA}.` };
  if (kind !== 'patrol' && !shipsUnlocked(s)) return { ok: false, why: `Sektoren ab Zeitalter ${FRONTIER_ERA}.` };
  if (s.frontier.op) return { ok: false, why: 'Es läuft bereits ein Einsatz.' };
  if (kind === 'patrol' ? n > s.frontier.patrol + 1 : n > s.frontier.cleared + 1) return { ok: false, why: kind === 'patrol' ? 'Patrouille noch nicht erreicht.' : 'Sektor noch nicht erreicht.' };
  if (kind === 'raid' && n > s.frontier.cleared) return { ok: false, why: 'Überfälle nur in gesicherten Sektoren.' };
  const sq = squadsFromHangar(s);
  if (!sq.length) return { ok: false, why: 'Keine Einheiten im Hangar.' };
  if (kind === 'patrol' && sq.some((x) => x.design.chassis !== 'drone')) return { ok: false, why: 'Patrouillen fliegen nur Drohnen – Schiffe bleiben im Hangar.' };
  return { ok: true };
}

/** units that go out: all of the hangar (patrols: only drones) */
function launchSquads(s: GameState, kind: OpKind) {
  return squadsFromHangar(s).filter((x) => kind !== 'patrol' || x.design.chassis === 'drone');
}

/**
 * Starts an operation. Active battles last as long as the simulated fight
 * (clamped to 2–10 minutes of real time), expeditions run for the chosen time
 * in the background. The whole hangar goes out.
 */
export function launch(s: GameState, kind: OpKind, n: number, duration = 0): Operation | null {
  if (kind === 'patrol') {
    // patrols ignore ships in the hangar: only check the drones
    const sq = launchSquads(s, kind);
    if (!frontierUnlocked(s) || s.frontier.op || n > s.frontier.patrol + 1 || !sq.length) return null;
  } else if (!canLaunch(s, n, kind).ok) return null;
  const mine = launchSquads(s, kind);
  const seed = (s.seed + n * 7919 + s.frontier.wins * 31 + s.frontier.losses * 17) >>> 0;
  const { foe, def } = opFoe(s.seed, kind, n);
  const orders = structuredClone(s.frontier.orders);
  const commander = s.frontier.commander;
  const result = simulate(mine, foe, s.frontier.formation, seed, simCfg(s, kind, def, orders, commander));
  const fight = kind === 'battle' || kind === 'raid' || kind === 'patrol';
  const minLen = kind === 'battle' ? 120 : 45;
  const len = fight ? Math.max(minLen, Math.min(600, result.ticks)) : (EXPEDITION_TIMES.includes(duration) ? duration : EXPEDITION_TIMES[0]!);
  s.frontier.op = {
    kind, sector: n, start: s.time.played, end: s.time.played + len, squads: mine.map((x) => ({ design: x.design.id, n: x.n })), tiers: mine.map((x) => x.tier),
    formation: s.frontier.formation, seed, result, approach: fight ? Math.max(0, len - result.ticks) : 0, orders, commander, cmds: [],
  };
  for (const x of mine) s.frontier.units[x.design.id] = 0;
  return s.frontier.op;
}

/** seconds of approach before first contact (an operation lasts at least 2 minutes) */
export function approachTime(op: Operation): number {
  if (op.kind === 'expedition') return 0;
  return op.approach ?? Math.max(0, op.end - op.start - op.result.ticks);
}

/** current tick of a running fight */
export function opTick(op: Operation, now: number): number {
  return Math.max(0, Math.min(op.result.ticks, Math.floor(now - op.start - approachTime(op))));
}

function resim(op: Operation, f: FrontierState, saveSeed: number): BattleResult {
  const mine = op.squads.map((q, i) => ({ design: f.designs.find((d) => d.id === q.design)!, n: q.n, tier: op.tiers[i] ?? 1 }));
  const { foe, def } = opFoe(saveSeed, op.kind, op.sector);
  return simulate(mine, foe, op.formation, op.seed, { orders: op.orders ?? DEFAULT_ORDERS, cmdr: op.commander ?? 'vey', faction: op.kind === 'patrol' ? undefined : def.faction, cmds: op.cmds, raid: op.kind === 'raid', maxTicks: op.kind === 'raid' ? RAID_TICKS : MAX_TICKS });
}

export type IssueCheck = { ok: true } | { ok: false; why: string };

/** can the player still command the running fight (it is under way and not decided)? */
export function canCommand(s: GameState): IssueCheck {
  const op = s.frontier.op;
  if (!op) return { ok: false, why: 'Kein Einsatz läuft.' };
  if (op.kind === 'expedition') return { ok: false, why: 'Expeditionen laufen selbständig.' };
  const t = s.time.played - op.start - approachTime(op);
  if (t >= op.result.ticks) return { ok: false, why: 'Das Gefecht ist entschieden.' };
  return { ok: true };
}

/** ability readiness at the current tick of the running fight */
export function abilityState(s: GameState): { ready: boolean; left: number } {
  const op = s.frontier.op;
  if (!op) return { ready: false, left: 0 };
  const t = opTick(op, s.time.played);
  const cd = Math.round(ABILITIES[op.orders?.ability ?? 'focus'].cd * COMMANDERS[op.commander ?? 'vey'].cd);
  const last = (op.result.uses ?? []).filter((u) => u <= t).pop();
  const left = last === undefined ? 0 : Math.max(0, last + cd - t);
  return { ready: left === 0, left };
}

/**
 * Give a command to the running fight. The fight is re-simulated
 * deterministically with the command at the current tick: everything before
 * stays as it was, what follows changes. Returns false if not possible.
 */
export type CmdIn = { k: 'power'; v: Power } | { k: 'target'; v: TargetPrio } | { k: 'ability' } | { k: 'retreat' };
export function issue(s: GameState, cmd: CmdIn): boolean {
  if (!canCommand(s).ok) return false;
  const op = s.frontier.op!;
  // the fight starts at first contact: commands during the approach apply at tick 0
  const t = Math.max(0, Math.ceil(s.time.played - op.start - approachTime(op)));
  if (cmd.k === 'power' && !validPower(cmd.v)) return false;
  op.cmds = [...(op.cmds ?? []), { ...cmd, t } as Cmd].slice(-40);
  op.result = resim(op, s.frontier, s.seed);
  // the operation ends when the new fight ends (never before now)
  op.end = Math.max(s.time.played + 1, op.start + approachTime(op) + op.result.ticks);
  return true;
}

/** rebuild a saved operation (its result is re-simulated from the stored seed) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function restoreOp(f: FrontierState, raw: Record<string, any>, saveSeed?: number): Operation | null {
  const kind: OpKind = (['battle', 'expedition', 'patrol', 'raid'] as OpKind[]).includes(raw.kind) ? raw.kind : 'battle';
  const squads: Squad[] = (raw.squads as Squad[]).filter((q) => f.designs.some((d) => d.id === q.design) && q.n > 0).map((q) => ({ design: q.design, n: Math.floor(q.n) }));
  if (!squads.length) return null;
  const tiers: number[] = Array.isArray(raw.tiers) ? raw.tiers.map((t: unknown) => Math.max(1, Math.min(MAX_TIER, Math.floor(Number(t) || 1)))) : squads.map(() => 1);
  const formation: Formation = String(raw.formation) in FORMATIONS ? raw.formation : 'line';
  const n = Math.max(1, Math.floor(Number(raw.sector) || 1));
  const seed = Number(raw.seed) >>> 0;
  const orders = reviveOrders(raw.orders);
  const commander: CommanderId = String(raw.commander) in COMMANDERS ? raw.commander : 'vey';
  const cmds: Cmd[] = Array.isArray(raw.cmds) ? raw.cmds.filter((c: Cmd) => c && typeof c.t === 'number' && ['power', 'target', 'ability', 'retreat'].includes(c.k)).slice(-40) : [];
  const op: Operation = { kind, sector: n, start: Number(raw.start) || 0, end: Number(raw.end) || 0, squads, tiers, formation, seed, result: null as unknown as BattleResult, orders, commander, cmds };
  if (typeof raw.approach === 'number') op.approach = raw.approach;
  op.result = resim(op, f, saveSeed ?? Number(raw.saveSeed ?? 0));
  return op;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function reviveOrders(raw: any): Orders {
  const d = structuredClone(DEFAULT_ORDERS);
  if (!raw || typeof raw !== 'object') return d;
  if (raw.power && validPower(raw.power)) d.power = { w: raw.power.w, s: raw.power.s, e: raw.power.e };
  if (String(raw.target) in TARGETS) d.target = raw.target;
  if ([0, 25, 50].includes(raw.retreat)) d.retreat = raw.retreat;
  if (String(raw.ability) in ABILITIES) d.ability = raw.ability;
  if (typeof raw.autoAbility === 'boolean') d.autoAbility = raw.autoAbility;
  return d;
}

/** reward of a won operation, in seconds of production */
export function rewardSeconds(s: GameState, op: Operation): number {
  const f = frontierFactor(s) * (op.kind === 'expedition' || op.kind === 'patrol' ? COMMANDERS[op.commander ?? s.frontier.commander].reward : 1);
  if (op.kind === 'expedition') return Math.round((op.end - op.start) * 0.12 * (1 + 0.1 * op.sector) * f);
  if (op.kind === 'patrol') {
    const first = op.sector > s.frontier.patrol;
    return Math.round((first ? 240 + 30 * op.sector : 40 + 5 * op.sector) * f);
  }
  // raids: a share of the destroyed value, repeatable
  if (op.kind === 'raid') return Math.round((90 + 12 * op.sector) * Math.min(1, op.result.destroyed ?? 1) * f);
  const first = op.sector > s.frontier.cleared;
  const boss = op.sector % BOSS_EVERY === 0;
  // first clear: a one-off ~10 min of income (bosses ×1.5); repeats ≈ half the income of the time spent (≥ 2 min per battle)
  return Math.round((first ? (600 + 60 * op.sector) * (boss ? 1.5 : 1) : 60 + 6 * op.sector) * f);
}

/** finish the running operation (time up, or skipped by the player) */
export function resolve(s: GameState, now = s.time.played): Report | null {
  const op = s.frontier.op;
  if (!op || now < op.end) return null;
  return finish(s);
}

export function finish(s: GameState): Report | null {
  const op = s.frontier.op;
  if (!op) return null;
  const r = op.result;
  const lost: Record<string, number> = {};
  op.squads.forEach((q, i) => {
    const stk = r.stacks.filter((x) => x.side === 0)[i];
    const back = stk ? stk.n : 0;
    // a retreat (draw/loss) brings survivors home
    s.frontier.units[q.design] = (s.frontier.units[q.design] ?? 0) + back;
    if (q.n - back > 0) lost[q.design] = q.n - back;
  });
  const killed = r.stacks.filter((x) => x.side === 1).reduce((a, x) => a + (x.n0 - x.n), 0);
  let reward = '';
  const boss = op.kind === 'battle' && op.sector % BOSS_EVERY === 0;
  if (r.won) {
    const sec = rewardSeconds(s, op);
    const g = secondsOf(s, sec);
    s.res[g.res] = (s.res[g.res] ?? Big.ZERO).add(g.amt);
    reward = `${RES_BY_ID[g.res]?.name ?? g.res}: ${Math.round(sec / 60)} min Produktion`;
    const first = op.kind === 'battle' && op.sector > s.frontier.cleared;
    const found = op.kind === 'patrol' ? null : frontierHooks.onWin?.(s, op.sector, first, op.kind);
    if (found) reward += ` · ${found}`;
    if (op.kind === 'patrol' && op.sector > s.frontier.patrol) s.frontier.patrol = op.sector;
    if (first) {
      s.frontier.cleared = op.sector;
      // every third sector: next tier of a component
      if (op.sector % 3 === 0) {
        const comps: string[] = ['laser', 'railgun', 'missiles', 'shield', 'armor', 'pd'];
        const c = comps[(op.sector / 3 - 1) % comps.length]!;
        const nt = Math.min(MAX_TIER, (s.frontier.tier[c] ?? 1) + 1);
        s.frontier.tier[c] = nt;
        reward += ` · ${c in WEAPONS ? WEAPONS[c as WeaponId].name : DEFENSES[c as DefenseId].name} Mk ${['I', 'II', 'III', 'IV'][nt - 1]}`;
      }
      const cm = (Object.keys(COMMANDERS) as CommanderId[]).find((k) => COMMANDERS[k].unlock === op.sector);
      if (cm) reward += ` · Neue Kommandantur: ${COMMANDERS[cm].name}`;
    }
    s.frontier.wins++;
  } else s.frontier.losses++;
  const rep: Report = { t: s.time.played, kind: op.kind, sector: op.sector, won: r.won, lost, killed, reward, ticks: r.ticks, ...(r.retreat ? { retreat: true } : {}), ...(boss ? { boss: true } : {}) };
  s.frontier.reports.unshift(rep);
  s.frontier.reports = s.frontier.reports.slice(0, 6);
  s.frontier.op = null;
  return rep;
}

/** one-line summary for log and toasts */
export function reportText(r: Report): string {
  const what = `${OP_NAMES[r.kind] ?? 'Einsatz'}${r.boss ? ' gegen ein Flaggschiff' : ''}`;
  const lost = Object.values(r.lost).reduce((a, n) => a + n, 0);
  return r.won
    ? `Frontier: ${what} in Sektor ${r.sector} gewonnen – ${r.reward}${lost ? ` · ${lost} ${lost === 1 ? 'Schiff' : 'Schiffe'} verloren` : ''}.`
    : r.retreat ? `Frontier: Rückzug aus Sektor ${r.sector} befohlen – ${lost} ${lost === 1 ? 'Einheit' : 'Einheiten'} verloren, der Rest ist zurück.`
    : `Frontier: ${what} in Sektor ${r.sector} verloren – ${lost} ${lost === 1 ? 'Schiff' : 'Schiffe'} zerstört, Überlebende zurück. Dein Fortschritt bleibt unberührt.`;
}
