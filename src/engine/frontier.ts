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

// ---------------------------------------------------------------- components

export type DmgType = 'energy' | 'kinetic' | 'explosive';
export type ChassisId = 'corvette' | 'frigate' | 'cruiser';
export type WeaponId = 'laser' | 'railgun' | 'missiles';
export type DefenseId = 'shield' | 'armor' | 'pd';
export type Formation = 'line' | 'wedge' | 'screen';

export interface ChassisDef { id: ChassisId; name: string; hp: number; speed: number; cost: number; size: number; desc: string }
export interface WeaponDef { id: WeaponId; name: string; type: DmgType; dmg: number; range: number; desc: string }
export interface DefenseDef { id: DefenseId; name: string; desc: string }

// prettier-ignore
export const CHASSIS: Record<ChassisId, ChassisDef> = {
  corvette: { id: 'corvette', name: 'Korvette', hp: 60, speed: 3.2, cost: 1, size: 1, desc: 'Schnell und billig. Schließt rasch auf – gut für Laser.' },
  frigate: { id: 'frigate', name: 'Fregatte', hp: 150, speed: 2.2, cost: 2.2, size: 2, desc: 'Ausgewogen. Rückgrat jeder Flotte.' },
  cruiser: { id: 'cruiser', name: 'Kreuzer', hp: 420, speed: 1.4, cost: 5.5, size: 4, desc: 'Schwer gepanzert, langsam, enorme Feuerkraft.' },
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

/** component tier (Mk I–IV): +30 % per tier on damage and hit points */
export const TIER_MUL = 0.3;
export const MAX_TIER = 4;

export interface Design { id: string; name: string; chassis: ChassisId; weapon: WeaponId; defense: DefenseId }

// prettier-ignore
export const STARTER_DESIGNS: Design[] = [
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
}

export interface Operation { kind: 'battle' | 'expedition'; sector: number; start: number; end: number; squads: Squad[]; tiers: number[]; formation: Formation; seed: number; result: BattleResult }

export interface Squad { design: string; n: number }

export interface Report { t: number; kind: Operation['kind']; sector: number; won: boolean; lost: Record<string, number>; killed: number; reward: string; ticks: number }

export function createFrontier(): FrontierState {
  return { designs: STARTER_DESIGNS.map((d) => ({ ...d })), units: {}, tier: {}, formation: 'line', cleared: 0, op: null, reports: [], wins: 0, losses: 0 };
}

export function frontierUnlocked(s: GameState): boolean { return Math.max(s.era, s.stats.maxEra) >= FRONTIER_ERA; }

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
  if (!d || !frontierUnlocked(s) || n <= 0) return 0;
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
  if (s.frontier.designs.length >= 6) return null;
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

export interface EnemyStack { design: Design; n: number; tier: number }
export interface SectorDef { n: number; name: string; trait: string; threat: number; stacks: EnemyStack[] }

const SECTOR_NAMES = ['Kepler-Saum', 'Velas Riff', 'Aschegürtel', 'Halo-Bruch', 'Leerenmark', 'Glutnebel', 'Rand der Spirale', 'Taurus-Tiefe', 'Schwarzes Archiv', 'Omega-Grenze'];
// prettier-ignore
const TRAITS: { name: string; mix: [ChassisId, WeaponId, DefenseId][] }[] = [
  { name: 'Schildschwärme', mix: [['corvette', 'laser', 'shield'], ['frigate', 'laser', 'shield']] },
  { name: 'Raketenträger', mix: [['frigate', 'missiles', 'armor'], ['cruiser', 'missiles', 'shield']] },
  { name: 'Panzerkeile', mix: [['cruiser', 'railgun', 'armor'], ['frigate', 'railgun', 'armor']] },
  { name: 'Gemischter Verband', mix: [['corvette', 'missiles', 'pd'], ['frigate', 'railgun', 'shield'], ['cruiser', 'laser', 'armor']] },
];

/** sector n (1-based): deterministic per save seed */
export function sector(seed: number, n: number): SectorDef {
  const r = new Rng((seed ^ (n * 2654435761)) >>> 0);
  const trait = TRAITS[Math.floor(r.next() * TRAITS.length)]!;
  const tier = Math.min(MAX_TIER, 1 + Math.floor((n - 1) / 3));
  const budget = 440 * Math.pow(1.32, n - 1);
  const stacks: EnemyStack[] = [];
  // random split of the budget (normalised: the total threat follows the curve)
  const wts = trait.mix.map(() => 0.8 + 0.4 * r.next());
  const wsum = wts.reduce((a, x) => a + x, 0);
  trait.mix.forEach(([c, w, d], i) => {
    const design: Design = { id: `e${n}_${i}`, name: `${CHASSIS[c].name} (${WEAPONS[w].name})`, chassis: c, weapon: w, defense: d };
    const per = power(design, 1, tier);
    const share = budget * wts[i]! / wsum;
    stacks.push({ design, n: Math.max(1, Math.round(share / per)), tier });
  });
  const threat = stacks.reduce((a, x) => a + power(x.design, x.n, x.tier), 0);
  return { n, name: `${SECTOR_NAMES[(n - 1) % SECTOR_NAMES.length]}${n > SECTOR_NAMES.length ? ` ${Math.ceil(n / SECTOR_NAMES.length)}` : ''}`, trait: trait.name, threat, stacks };
}

// ---------------------------------------------------------------- battle

interface Stack { side: 0 | 1; design: Design; n0: number; hp: number; hpEach: number; shield: number; shieldMax: number; u: UnitStats }

export interface Shot { a: number; b: number; type: DmgType; k: number }
export interface Frame { d: number; alive: number[]; shield: number[]; shots: Shot[] }
export interface BattleResult { won: boolean; ticks: number; stacks: { side: 0 | 1; design: Design; n0: number; n: number }[]; frames: Frame[] }

const START_DIST = 100;
export const MAX_TICKS = 600;

/** deterministic fight; returns survivors per stack and a replay timeline */
export function simulate(mine: { design: Design; n: number; tier: number }[], foe: EnemyStack[], formation: Formation, seed: number): BattleResult {
  const rng = new Rng(seed >>> 0);
  const mk = (side: 0 | 1, design: Design, n: number, tier: number): Stack => {
    const u = unitStats(design, tier);
    return { side, design, n0: n, hp: u.hp * n, hpEach: u.hp, shield: u.shield * n, shieldMax: u.shield * n, u };
  };
  const st: Stack[] = [...mine.filter((x) => x.n > 0).map((x) => mk(0, x.design, x.n, x.tier)), ...foe.map((x) => mk(1, x.design, x.n, x.tier))];
  const alive = (x: Stack) => Math.max(0, Math.ceil(x.hp / x.hpEach - 1e-9));
  const sideAlive = (side: 0 | 1) => st.some((x) => x.side === side && x.hp > 0);
  const F = FORMATIONS[formation];
  let d = START_DIST;
  const frames: Frame[] = [];
  let t = 0;
  for (; t < MAX_TICKS && sideAlive(0) && sideAlive(1); t++) {
    // approach: each side closes until its own (shortest) weapon range is reached
    const minRange = (side: 0 | 1) => Math.min(...st.filter((x) => x.side === side && x.hp > 0).map((x) => x.u.range));
    const speed = (side: 0 | 1) => Math.min(...st.filter((x) => x.side === side && x.hp > 0).map((x) => x.u.speed));
    const want = Math.min(minRange(0), minRange(1));
    if (d > want) d = Math.max(want, d - (speed(0) + speed(1)));
    const shots: Shot[] = [];
    const dmgIn: Record<DmgType, number>[] = st.map(() => ({ energy: 0, kinetic: 0, explosive: 0 }));
    const pdShare = (side: 0 | 1) => {
      const all = st.filter((x) => x.side === side && x.hp > 0);
      const tot = all.reduce((a, x) => a + alive(x), 0);
      return tot ? all.reduce((a, x) => a + (x.u.pd ? alive(x) : 0), 0) / tot : 0;
    };
    st.forEach((x, i) => {
      if (x.hp <= 0 || x.u.range < d) return;
      const foes = st.map((y, j) => ({ y, j })).filter((o) => o.y.side !== x.side && o.y.hp > 0);
      if (!foes.length) return;
      // target: line/screen fire at the biggest stack, wedge focuses the weakest (finishing blows); small jitter
      const tgt = (x.side === 0 && formation === 'wedge' ? foes.sort((a, b) => a.y.hp - b.y.hp) : foes.sort((a, b) => b.y.hp - a.y.hp))[rng.next() < 0.8 ? 0 : Math.floor(rng.next() * foes.length)]!;
      let dmg = alive(x) * x.u.dmg * (0.9 + 0.2 * rng.next());
      if (x.side === 0) dmg *= F.dealt;
      if (x.u.type === 'explosive') dmg *= 1 - 0.6 * pdShare(tgt.y.side);
      if (tgt.y.side === 0) dmg *= F.taken;
      dmgIn[tgt.j]![x.u.type] += dmg;
      shots.push({ a: i, b: tgt.j, type: x.u.type, k: Math.min(8, Math.max(1, Math.round(alive(x) / 4))) });
    });
    st.forEach((y, j) => {
      if (y.hp <= 0) return;
      const def = y.design.defense;
      let hull = 0;
      for (const type of ['energy', 'kinetic', 'explosive'] as DmgType[]) {
        let dmg = dmgIn[j]![type];
        if (!dmg) continue;
        const abs = ABSORB[def][type];
        if (def === 'shield') {
          // the shield catches its share while it holds
          const caught = Math.min(y.shield, dmg * abs);
          y.shield -= caught;
          dmg -= caught;
        } else dmg *= 1 - abs;
        hull += dmg;
      }
      y.hp = Math.max(0, y.hp - hull);
    });
    for (const y of st) if (y.hp > 0 && y.shieldMax) y.shield = Math.min(y.shieldMax * (y.hp / (y.hpEach * y.n0)), y.shield + y.u.regen * alive(y));
    frames.push({ d, alive: st.map(alive), shield: st.map((y) => (y.shieldMax ? y.shield / y.shieldMax : 0)), shots });
  }
  const won = sideAlive(0) && !sideAlive(1);
  return { won, ticks: t, stacks: st.map((x) => ({ side: x.side, design: x.design, n0: x.n0, n: alive(x) })), frames };
}

/** quick estimate: share of 5 simulated fights won with the current fleet */
export function predict(s: GameState, n: number): { chance: number; mine: number; threat: number } {
  const sec = sector(s.seed, n);
  const mine = squadsFromHangar(s);
  const my = mine.reduce((a, x) => a + power(x.design, x.n, x.tier), 0);
  if (!mine.length) return { chance: 0, mine: 0, threat: sec.threat };
  let w = 0;
  for (let i = 0; i < 5; i++) if (simulate(mine, sec.stacks, s.frontier.formation, s.seed + n * 97 + i).won) w++;
  return { chance: w / 5, mine: my, threat: sec.threat };
}

function squadsFromHangar(s: GameState): { design: Design; n: number; tier: number }[] {
  return s.frontier.designs.map((d) => ({ design: d, n: s.frontier.units[d.id] ?? 0, tier: tierOf(s, d) })).filter((x) => x.n > 0);
}

// ---------------------------------------------------------------- operations

export const EXPEDITION_TIMES = [600, 1800, 3600];

export type LaunchCheck = { ok: true } | { ok: false; why: string };

export function canLaunch(s: GameState, n: number): LaunchCheck {
  if (!frontierUnlocked(s)) return { ok: false, why: `Ab Zeitalter ${FRONTIER_ERA}.` };
  if (s.frontier.op) return { ok: false, why: 'Es läuft bereits ein Einsatz.' };
  if (n > s.frontier.cleared + 1) return { ok: false, why: 'Sektor noch nicht erreicht.' };
  if (!squadsFromHangar(s).length) return { ok: false, why: 'Keine Einheiten im Hangar.' };
  return { ok: true };
}

/**
 * Starts an operation. Active battles last as long as the simulated fight
 * (clamped to 2–10 minutes of real time), expeditions run for the chosen time
 * in the background. The whole hangar goes out.
 */
export function launch(s: GameState, kind: Operation['kind'], n: number, duration = 0): Operation | null {
  if (!canLaunch(s, n).ok) return null;
  const mine = squadsFromHangar(s);
  const seed = (s.seed + n * 7919 + s.frontier.wins * 31 + s.frontier.losses * 17) >>> 0;
  const result = simulate(mine, foeOf(s.seed, kind, n), s.frontier.formation, seed);
  const len = kind === 'battle' ? Math.max(120, Math.min(600, result.ticks)) : (EXPEDITION_TIMES.includes(duration) ? duration : EXPEDITION_TIMES[0]!);
  s.frontier.op = { kind, sector: n, start: s.time.played, end: s.time.played + len, squads: mine.map((x) => ({ design: x.design.id, n: x.n })), tiers: mine.map((x) => x.tier), formation: s.frontier.formation, seed, result };
  for (const x of mine) s.frontier.units[x.design.id] = 0;
  return s.frontier.op;
}

/** expeditions face a weaker, scattered resistance */
function foeOf(seed: number, kind: Operation['kind'], n: number): EnemyStack[] {
  const sec = sector(seed, n);
  return kind === 'expedition' ? sec.stacks.map((x) => ({ ...x, n: Math.max(1, Math.round(x.n * 0.6)) })) : sec.stacks;
}

/** seconds of approach before first contact (an operation lasts at least 2 minutes) */
export function approachTime(op: Operation): number {
  return op.kind === 'battle' ? Math.max(0, op.end - op.start - op.result.ticks) : 0;
}

/** rebuild a saved operation (its result is re-simulated from the stored seed) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function restoreOp(f: FrontierState, raw: Record<string, any>, saveSeed?: number): Operation | null {
  const kind: Operation['kind'] = raw.kind === 'expedition' ? 'expedition' : 'battle';
  const squads: Squad[] = (raw.squads as Squad[]).filter((q) => f.designs.some((d) => d.id === q.design) && q.n > 0).map((q) => ({ design: q.design, n: Math.floor(q.n) }));
  if (!squads.length) return null;
  const tiers: number[] = Array.isArray(raw.tiers) ? raw.tiers.map((t: unknown) => Math.max(1, Math.min(MAX_TIER, Math.floor(Number(t) || 1)))) : squads.map(() => 1);
  const formation: Formation = String(raw.formation) in FORMATIONS ? raw.formation : 'line';
  const n = Math.max(1, Math.floor(Number(raw.sector) || 1));
  const seed = Number(raw.seed) >>> 0;
  const mine = squads.map((q, i) => ({ design: f.designs.find((d) => d.id === q.design)!, n: q.n, tier: tiers[i] ?? 1 }));
  const result = simulate(mine, foeOf(saveSeed ?? Number(raw.saveSeed ?? 0), kind, n), formation, seed);
  return { kind, sector: n, start: Number(raw.start) || 0, end: Number(raw.end) || 0, squads, tiers, formation, seed, result };
}

/** reward of a won operation, in seconds of production */
export function rewardSeconds(s: GameState, op: Operation): number {
  const first = op.kind === 'battle' && op.sector > s.frontier.cleared;
  const f = frontierFactor(s);
  if (op.kind === 'expedition') return Math.round((op.end - op.start) * 0.12 * (1 + 0.1 * op.sector) * f);
  // first clear: a one-off ~10 min of income; repeats ≈ half the income of the time spent (≥ 2 min per battle)
  return Math.round((first ? 600 + 60 * op.sector : 60 + 6 * op.sector) * f);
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
  if (r.won) {
    const sec = rewardSeconds(s, op);
    const g = secondsOf(s, sec);
    s.res[g.res] = (s.res[g.res] ?? Big.ZERO).add(g.amt);
    reward = `${RES_BY_ID[g.res]?.name ?? g.res}: ${Math.round(sec / 60)} min Produktion`;
    const first = op.kind === 'battle' && op.sector > s.frontier.cleared;
    const found = frontierHooks.onWin?.(s, op.sector, first, op.kind);
    if (found) reward += ` · ${found}`;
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
    }
    s.frontier.wins++;
  } else s.frontier.losses++;
  const rep: Report = { t: s.time.played, kind: op.kind, sector: op.sector, won: r.won, lost, killed, reward, ticks: r.ticks };
  s.frontier.reports.unshift(rep);
  s.frontier.reports = s.frontier.reports.slice(0, 6);
  s.frontier.op = null;
  return rep;
}

/** one-line summary for log and toasts */
export function reportText(r: Report): string {
  const what = r.kind === 'battle' ? 'Gefecht' : 'Expedition';
  const lost = Object.values(r.lost).reduce((a, n) => a + n, 0);
  return r.won
    ? `Frontier: ${what} in Sektor ${r.sector} gewonnen – ${r.reward}${lost ? ` · ${lost} ${lost === 1 ? 'Schiff' : 'Schiffe'} verloren` : ''}.`
    : `Frontier: ${what} in Sektor ${r.sector} verloren – ${lost} ${lost === 1 ? 'Schiff' : 'Schiffe'} zerstört, Überlebende zurück. Dein Fortschritt bleibt unberührt.`;
}
