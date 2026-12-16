/**
 * Economy engine: production/consumption rates with bottleneck resolution,
 * storage caps, building costs and purchases. Pure functions over GameState.
 */
import { Big, bulkCost, maxAffordable } from '../core/bignum';
import { BUILDINGS, BLD_BY_ID, type BuildingDef } from '../content/buildings';
import { ERAS } from '../content/eras';
import { LAYERS } from '../content/prestige';
import { PRODUCIBLE, RES_BY_ID } from '../content/resources';
import { getMods, milestoneLog, type Mods } from './modifiers';
import type { GameState } from './state';
import { effective, placeUnits, removeUnits, touchWorld, type Effective } from './world';

export interface Rates {
  prod: Record<string, Big>;
  cons: Record<string, Big>;
  net: Record<string, Big>;
  eff: Record<string, number>;
  bLog: Record<string, number>;
  /** per building, per output resource: final rate */
  bOut: Record<string, Record<string, Big>>;
  /** per building, per input resource: final consumption rate */
  bCons: Record<string, Record<string, Big>>;
  valueRate: Big;
  caps: Record<string, Big | null>;
  bottlenecks: string[];
  globalLog: number;
  eraBoost: number[];
}

/** Consumption grows with exponent 0.9 of a building's multiplier (economies of scale). */
export const CONS_SCALE = 0.9;
const VALUE_POW: Record<string, number> = Object.fromEntries(PRODUCIBLE.map((r) => [r.id, r.lv]));

const g = (m: Map<string, number>, k: string) => m.get(k) ?? 0;

export function globalLog(s: GameState, m: Mods): number {
  let L = g(m.prod, 'all');
  if (m.rules.newestOnly && m.rules.prodMul) L -= Math.log10(m.rules.prodMul); // applied per era instead
  for (const l of LAYERS) {
    const cur = s.res[l.currency] ?? Big.ZERO;
    if (cur.isZero()) continue;
    const lg1 = Big.ONE.add(cur).log10();
    L += PASSIVE_EXP[l.id]! * lg1;
  }
  const pop = s.res.population;
  if (pop && pop.gt(0)) L += Math.log10(1 + Math.max(0, pop.add(1).log10()) * 0.04 * (m.passive.get('population') ?? 1));
  const col = s.res.colonies;
  if (col && col.gt(0)) L += Math.log10(1 + 0.1 * Math.pow(Math.max(0, col.add(1).log10()), 1.5) * (m.passive.get('colonies') ?? 1));
  if (s.abilities.overdrive.active > 0) L += Math.log10(1 + 2 * m.ability);
  if (m.rules.oscillate) L += Math.log10(1 + 0.9 * Math.sin((2 * Math.PI * s.time.run) / 120));
  return L;
}

export const PASSIVE_EXP: Record<string, number> = { rebirth: 0.4, ascension: 0.5, singularity: 0.6, reality: 0.7, infinity: 1 };

/** Diminishing returns for booster sums: linear up to +100 %, then v^0.75. */
export function boostDR(v: number): number {
  return v <= 1 ? v : Math.pow(v, 0.75);
}

/** log10 of the per-unit compounding factor of non-energy storage buildings. */
export const STORAGE_COMPOUND_LOG = Math.log10(1.15);

export function capOf(s: GameState, res: string, m: Mods = getMods(s), E?: Effective): Big | null {
  const def = RES_BY_ID[res];
  if (!def || def.baseCap === undefined) return null;
  const eff = E ?? effective(s);
  let total = Big.fromNumber(def.baseCap);
  let geo = 0;
  for (const b of BUILDINGS) {
    const st = b.storage[res];
    const c = s.buildings[b.id] ?? 0;
    if (!st || !c) continue;
    const L = g(m.storage, 'all') + g(m.storage, `b:${b.id}`);
    // linear part: effective units (site logistics raise storage), compounding by raw count
    total = total.add(Big.fromNumber(st * (eff.st[b.id] ?? c)).mul(Big.pow10(L)));
    // containment-type storage compounds (×1.15 per unit) so that late
    // capped resources can always reach their era targets
    if (res !== 'energy') geo += c * STORAGE_COMPOUND_LOG;
  }
  let L = g(m.cap, res) + geo;
  if (res === 'energy') L += 0.7 * (ERAS[s.era - 1]!.scale - 1);
  return total.mul(Big.pow10(L));
}

function boostsPerEra(s: GameState, m: Mods): { era: number[]; res: Record<string, number> } {
  const era = new Array(ERAS.length + 1).fill(0) as number[];
  const res: Record<string, number> = {};
  if (m.rules.noBoosters) return { era, res };
  for (const b of BUILDINGS) {
    if (!b.boost) continue;
    const c = s.buildings[b.id] ?? 0;
    if (!c) continue;
    const L = g(m.boost, 'all') + g(m.boost, `era:${b.era}`) + g(m.boost, `b:${b.id}`);
    const v = Math.min(1e12, b.boost.perUnit * c * Math.pow(10, L));
    const t = b.boost.target;
    if (t.kind === 'all') for (let e = 1; e <= ERAS.length; e++) era[e]! += v;
    else if (t.kind === 'era') era[t.era]! += v;
    else if (t.kind === 'eraRange') for (let e = t.from; e <= t.to; e++) era[e]! += v;
    else if (t.kind === 'res') res[t.res] = (res[t.res] ?? 0) + Math.min(v, 1.5);
  }
  return { era, res };
}

/**
 * Consumption of one additional unit of a converter at the current
 * multipliers (used by smart purchasing to avoid starving supply chains).
 */
export function unitConsumption(s: GameState, b: BuildingDef, rates: Rates, m: Mods = getMods(s)): Record<string, Big> {
  const L = rates.bLog[b.id] ?? buildingLog(s, m, b, rates.globalLog, rates.eraBoost);
  const cl = L * CONS_SCALE + g(m.cons, 'all') + g(m.cons, `era:${b.era}`) + g(m.cons, `b:${b.id}`);
  const out: Record<string, Big> = {};
  for (const [r, base] of Object.entries(b.cons)) out[r] = Big.fromNumber(base).mul(Big.pow10(cl));
  return out;
}

/** True if buying one more unit would push any input's demand above `limit` × its gross supply. */
export function wouldStarve(s: GameState, b: BuildingDef, rates: Rates, limit = 0.9): boolean {
  if (b.kind !== 'converter') return false;
  const u = unitConsumption(s, b, rates);
  for (const [r, v] of Object.entries(u)) {
    const supply = rates.prod[r] ?? Big.ZERO;
    if (supply.isZero()) continue; // stock-only inputs: purchase limited by affordability anyway
    if ((rates.cons[r] ?? Big.ZERO).add(v).gt(supply.mul(limit))) return true;
  }
  return false;
}

export function buildingLog(s: GameState, m: Mods, b: BuildingDef, gl: number, eraBoost: number[]): number {
  let L = gl + g(m.prod, `era:${b.era}`) + g(m.prod, `b:${b.id}`) + g(m.prod, `branch:${b.branch}`);
  L += Math.log10(1 + boostDR(eraBoost[b.era] ?? 0));
  L += milestoneLog(s.buildings[b.id] ?? 0);
  if (m.rules.newestOnly && b.era < s.era && m.rules.prodMul) L += Math.log10(m.rules.prodMul);
  return L;
}

/**
 * Compute production/consumption for a step of length dt (seconds).
 * Bottlenecks: if demand for a resource exceeds stock + production within dt,
 * all consumers of that resource are throttled proportionally.
 */
export function computeRates(s: GameState, dt = 1, m: Mods = getMods(s)): Rates {
  const gl = globalLog(s, m);
  const { era: eraBoost, res: resBoost } = boostsPerEra(s, m);
  // spatial layer: effective producing / consuming units per type (see engine/world.ts)
  const E = effective(s);
  const active = BUILDINGS.filter((b) => (s.buildings[b.id] ?? 0) > 0 && !s.paused[b.id] && (b.kind === 'producer' || b.kind === 'converter') && ((E.p[b.id] ?? 0) > 0 || (E.c[b.id] ?? 0) > 0));
  const bLog: Record<string, number> = {};
  const outBase: Record<string, Record<string, Big>> = {};
  const consBase: Record<string, Record<string, Big>> = {};
  const consAll = g(m.cons, 'all');
  for (const b of active) {
    const cp = E.p[b.id] ?? 0;
    const cc = E.c[b.id] ?? 0;
    const L = buildingLog(s, m, b, gl, eraBoost);
    bLog[b.id] = L;
    const o: Record<string, Big> = {};
    for (const [r, base] of Object.entries(b.prod)) {
      const rl = L + g(m.prod, `res:${r}`) + Math.log10(1 + (resBoost[r] ?? 0));
      o[r] = Big.fromNumber(base * cp).mul(Big.pow10(rl));
    }
    outBase[b.id] = o;
    const cs: Record<string, Big> = {};
    const cl = L * CONS_SCALE + consAll + g(m.cons, `era:${b.era}`) + g(m.cons, `b:${b.id}`);
    if (cl > -250 && cc > 0) for (const [r, base] of Object.entries(b.cons)) cs[r] = Big.fromNumber(base * cc).mul(Big.pow10(cl));
    consBase[b.id] = cs;
  }
  const eff: Record<string, number> = {};
  for (const b of active) eff[b.id] = 1;
  let prod: Record<string, Big> = {};
  let cons: Record<string, Big> = {};
  const bottlenecks = new Set<string>();
  const sum = () => {
    prod = {};
    cons = {};
    for (const b of active) {
      const e = eff[b.id]!;
      for (const [r, v] of Object.entries(outBase[b.id]!)) prod[r] = (prod[r] ?? Big.ZERO).add(e === 1 ? v : v.mul(e));
      for (const [r, v] of Object.entries(consBase[b.id]!)) cons[r] = (cons[r] ?? Big.ZERO).add(e === 1 ? v : v.mul(e));
    }
  };
  sum();
  // Bottlenecks: supply of a short resource goes to high-priority consumers
  // first, then normal, then low (s.world.prio); within a class proportionally.
  const prioOf = (id: string): number => s.world?.prio[id] ?? 0;
  const anyPrio = active.some((b) => prioOf(b.id) !== 0);
  for (let iter = 0; iter < 3; iter++) {
    const ratio: Record<string, [number, number, number]> = {};
    let any = false;
    for (const [r, c] of Object.entries(cons)) {
      const demand = c.mul(dt);
      const avail = (s.res[r] ?? Big.ZERO).add((prod[r] ?? Big.ZERO).mul(dt));
      if (!demand.gt(avail)) continue;
      bottlenecks.add(r);
      any = true;
      if (!anyPrio) {
        const f = Math.max(0, Math.min(1, avail.div(demand).toNumber()));
        ratio[r] = [f, f, f];
        continue;
      }
      // demand per priority class (index 0 = high, 1 = normal, 2 = low)
      const D = [Big.ZERO, Big.ZERO, Big.ZERO];
      for (const b of active) {
        const v = consBase[b.id]![r];
        if (!v) continue;
        const k = 1 - prioOf(b.id);
        D[k] = D[k]!.add(v.mul(eff[b.id]!).mul(dt));
      }
      let left = avail;
      const out: [number, number, number] = [1, 1, 1];
      for (let k = 0; k < 3; k++) {
        if (D[k]!.isZero()) continue;
        const f = left.gte(D[k]!) ? 1 : Math.max(0, Math.min(1, left.div(D[k]!).toNumber()));
        out[k] = f;
        left = left.sub(D[k]!.mul(f)).clamp0();
      }
      ratio[r] = out;
    }
    if (!any) break;
    for (const b of active) {
      let e = 1;
      const k = 1 - prioOf(b.id);
      for (const r of Object.keys(b.cons)) if (ratio[r] !== undefined) e = Math.min(e, ratio[r]![k]!);
      eff[b.id] = Math.min(eff[b.id]!, e === 1 ? 1 : eff[b.id]! * e);
    }
    sum();
  }
  const net: Record<string, Big> = {};
  const caps: Record<string, Big | null> = {};
  let valueRate = Big.ZERO;
  for (const r of PRODUCIBLE) {
    const p = prod[r.id] ?? Big.ZERO;
    const c = cons[r.id] ?? Big.ZERO;
    net[r.id] = p.sub(c);
    caps[r.id] = capOf(s, r.id, m, E);
    if (p.gt(0)) valueRate = valueRate.add(p.mul(Big.pow10(VALUE_POW[r.id]!)));
  }
  const bOut: Record<string, Record<string, Big>> = {};
  const bCons: Record<string, Record<string, Big>> = {};
  for (const b of active) {
    const e = eff[b.id]!;
    bOut[b.id] = Object.fromEntries(Object.entries(outBase[b.id]!).map(([r, v]) => [r, v.mul(e)]));
    bCons[b.id] = Object.fromEntries(Object.entries(consBase[b.id]!).map(([r, v]) => [r, v.mul(e)]));
  }
  return { prod, cons, net, eff, bLog, bOut, bCons, valueRate, caps, bottlenecks: [...bottlenecks], globalLog: gl, eraBoost };
}

// ---------------------------------------------------------------- costs

export function buildingGrowth(s: GameState, b: BuildingDef, m: Mods = getMods(s)): number {
  return b.growth + (m.rules.growthAdd ?? 0);
}

export function costLog(m: Mods, b: BuildingDef): number {
  return g(m.cost, 'all') + g(m.cost, `era:${b.era}`) + g(m.cost, `b:${b.id}`);
}

export function buildingCost(s: GameState, id: string, n: number, m: Mods = getMods(s)): Record<string, Big> {
  const b = BLD_BY_ID[id]!;
  const owned = s.buildings[id] ?? 0;
  const gr = buildingGrowth(s, b, m);
  const cm = Big.pow10(costLog(m, b));
  const out: Record<string, Big> = {};
  for (const [r, base] of Object.entries(b.cost)) out[r] = bulkCost(Big.fromNumber(base).mul(cm), gr, owned, n);
  return out;
}

export function isBuildingUnlocked(s: GameState, b: BuildingDef): boolean {
  if (s.era < b.era) return false;
  return !b.requires || !!s.techs[b.requires];
}

export function maxBuyable(s: GameState, id: string, reserveFrac = 0, m: Mods = getMods(s)): number {
  return maxBuyableWith(s, id, (r) => (s.res[r] ?? Big.ZERO).mul(1 - reserveFrac), m);
}

/** Max affordable count given a per-resource budget function. */
export function maxBuyableWith(s: GameState, id: string, budget: (res: string) => Big, m: Mods = getMods(s)): number {
  const b = BLD_BY_ID[id]!;
  if (!isBuildingUnlocked(s, b)) return 0;
  const owned = s.buildings[id] ?? 0;
  const gr = buildingGrowth(s, b, m);
  const cm = Big.pow10(costLog(m, b));
  let n = Infinity;
  for (const [r, base] of Object.entries(b.cost)) {
    n = Math.min(n, maxAffordable(Big.fromNumber(base).mul(cm), gr, owned, budget(r).clamp0()));
  }
  if (m.rules.maxPerBuilding !== undefined) n = Math.min(n, Math.max(0, m.rules.maxPerBuilding - owned));
  return Number.isFinite(n) ? Math.min(n, 1e6) : 0;
}

/** Buy up to n buildings within a budget. Returns amount bought. */
export function buyWithBudget(s: GameState, id: string, n: number | 'max', budget: (res: string) => Big): number {
  const m = getMods(s);
  const max = maxBuyableWith(s, id, budget, m);
  const count = n === 'max' ? max : Math.min(n, max);
  if (count <= 0) return 0;
  const cost = buildingCost(s, id, count, m);
  for (const [r, c] of Object.entries(cost)) if ((s.res[r] ?? Big.ZERO).lt(c)) return 0;
  pay(s, cost);
  s.buildings[id] = (s.buildings[id] ?? 0) + count;
  placeUnits(s, id, count);
  s.stats.bought += count;
  return count;
}

export function canAfford(s: GameState, cost: Record<string, Big>, reserveFrac = 0): boolean {
  for (const [r, c] of Object.entries(cost)) if ((s.res[r] ?? Big.ZERO).mul(1 - reserveFrac).lt(c)) return false;
  return true;
}

export function pay(s: GameState, cost: Record<string, Big>): void {
  for (const [r, c] of Object.entries(cost)) s.res[r] = (s.res[r] ?? Big.ZERO).sub(c).clamp0();
}

/** Buy n (or as many as possible up to n) buildings, optionally at a chosen site. Returns amount bought. */
export function buyBuilding(s: GameState, id: string, n: number | 'max', reserveFrac = 0, site?: string | null): number {
  const m = getMods(s);
  const b = BLD_BY_ID[id];
  if (!b || !isBuildingUnlocked(s, b)) return 0;
  const max = maxBuyable(s, id, reserveFrac, m);
  const count = n === 'max' ? max : Math.min(n, max);
  if (count <= 0) return 0;
  const cost = buildingCost(s, id, count, m);
  if (!canAfford(s, cost, reserveFrac)) return 0;
  pay(s, cost);
  s.buildings[id] = (s.buildings[id] ?? 0) + count;
  placeUnits(s, id, count, site);
  s.stats.bought += count;
  return count;
}

export function sellBuilding(s: GameState, id: string, n: number, site?: string | null): number {
  const have = s.buildings[id] ?? 0;
  let k = Math.min(have, Math.max(0, Math.floor(n)));
  const st = site ? s.world.sites[site] : null;
  if (st) {
    k = Math.min(k, st.b[id] ?? 0);
    st.b[id] = (st.b[id] ?? 0) - k;
    if (!st.b[id]) { delete st.b[id]; delete st.lv[id]; delete st.mode[id]; delete st.off[id]; }
    touchWorld(s);
  } else removeUnits(s, id, k);
  s.buildings[id] = have - k;
  return k;
}

export function totalBuildings(s: GameState, era?: number): number {
  let t = 0;
  for (const b of BUILDINGS) if (era === undefined || b.era === era) t += s.buildings[b.id] ?? 0;
  return t;
}

/** Primary resource of the current era (used by events). */
export function mainResource(era: number): string {
  const list = PRODUCIBLE.filter((r) => r.era === era);
  return list[0]?.id ?? 'energy';
}
