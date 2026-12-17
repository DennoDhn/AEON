/**
 * Pure effect side of Artefakte 2.0: definitions (including deterministic
 * procedural finds), reconstruction scaling and the capped totals that feed
 * into the economy. No imports of engine modules with side effects, so that
 * modifiers.ts and world.ts can use it without import cycles.
 */
import { Rng, hashSeed } from '../core/rng';
import { LEGACY_RARITY, RELIC_BY_ID, type Rarity, type RelicDef, type RelicFx } from '../content/relics';
import { RESOURCES } from '../content/resources';
import type { GameState } from './state';

export const RELIC_MAX_LV = 3;
/** caps of the summed bonuses (percent) – no multiplier cascades */
export const CAPS = { prodRes: 100, all: 50, cost: 25, scan: 40, frontier: 100, exp: 100 } as const;

// ------------------------------------------------------------------ procedural finds

const PRE = ['Flüsternde', 'Verschollene', 'Gebrochene', 'Gläserne', 'Schlafende', 'Uralte', 'Singende', 'Kalte', 'Verbogene', 'Leuchtlose'];
const NOUN: [string, RelicDef['shape']][] = [
  ['Spindel', 'spire'], ['Linse', 'orb'], ['Scherbe', 'shard'], ['Schale', 'ring'], ['Matrix', 'cube'], ['Kapsel', 'orb'], ['Nadel', 'spire'], ['Platte', 'cube'], ['Spirale', 'ring'], ['Chiffre', 'key'],
];
const ORIGIN = ['einer Station, die auf keiner Karte steht', 'eines Volkes, das nur Zahlen hinterließ', 'einer Werft im Kern eines Asteroiden', 'eines Labors unter dem Eis', 'einer Flotte, die nie zurückkehrte', 'eines Archivs, das sich selbst löschte'];
const SECOND: RelicFx['k'][] = ['scan', 'frontier', 'exp', 'site'];

const procCache = new Map<string, RelicDef>();

/** procedural artefacts have ids "p" + 8 hex digits; everything follows from the id */
export function procRelic(id: string): RelicDef | null {
  if (!/^p[0-9a-f]{8}$/.test(id)) return null;
  let d = procCache.get(id);
  if (d) return d;
  const r = new Rng(hashSeed(`relic:${id}`));
  const rarity = (2 + Math.floor(r.next() * 3)) as Rarity; // Selten..Legendär
  const era = 1 + Math.floor(r.next() * 12);
  const pool = RESOURCES.filter((x) => !x.meta && x.era === era);
  const res = pool.length ? r.pick(pool).id : 'energy';
  const [noun, shape] = r.pick(NOUN);
  const pre = r.pick(PRE);
  const base = [10, 15, 22][rarity - 2]!;
  const k2 = r.pick(SECOND);
  const fx: RelicFx[] = [{ k: 'prod', res, pct: base }];
  fx.push(k2 === 'site' ? { k: 'site', pct: base } : { k: k2, pct: Math.round(base * 0.8) } as RelicFx);
  d = {
    id, rarity, era, shape, fx, source: 'any',
    name: `${pre} ${noun}`,
    story: `Ein Einzelstück ${r.pick(ORIGIN)}. Kein zweites Exemplar ist bekannt.`,
  };
  procCache.set(id, d);
  return d;
}

export function relicDef(id: string): RelicDef | null {
  return RELIC_BY_ID[id] ?? procRelic(id);
}
export const relicExists = (id: string): boolean => !!relicDef(id);
export const isLegacy = (id: string): boolean => id in LEGACY_RARITY;

// ------------------------------------------------------------------ scaling

/**
 * Economy effects (production, global, cost, scan speed) are damped so that the collection
 * keeps the pre-0.5 progression curve (bot comparison in docs/BALANCING.md).
 */
export const ECON_SCALE = 0.6;

/** reconstruction: +50 % effect per level, abilities recharge 15 % faster per level */
export function scaled(fx: RelicFx, lv: number): RelicFx {
  const m = 1 + 0.5 * lv;
  switch (fx.k) {
    case 'prod':
    case 'all':
    case 'cost':
    case 'scan':
      return { ...fx, pct: Math.max(1, Math.round(fx.pct * m * ECON_SCALE)) } as RelicFx;
    case 'ability':
      return { ...fx, cd: Math.round(fx.cd * (1 - 0.15 * lv)), v: fx.v === undefined ? undefined : Math.round(fx.v * (1 + 0.25 * lv)) };
    default:
      return { ...fx, pct: Math.round(fx.pct * m) } as RelicFx;
  }
}

/** fragments needed to reconstruct from lv to lv+1 */
export function reconstructCost(rarity: number, lv: number): number {
  return (2 + rarity) * (lv + 1);
}

/** fragments a duplicate yields */
export const dupFrags = (rarity: number): number => 1 + rarity;

// ------------------------------------------------------------------ totals

export interface RelicTotals {
  prod: Record<string, number>;
  all: number;
  cost: number;
  scan: number;
  frontier: number;
  exp: number;
}

export function relicTotals(s: GameState): RelicTotals {
  const t: RelicTotals = { prod: {}, all: 0, cost: 0, scan: 0, frontier: 0, exp: 0 };
  for (const [id, o] of Object.entries(s.relics.owned)) {
    const d = relicDef(id);
    if (!d) continue;
    for (const f0 of d.fx) {
      const f = scaled(f0, o.lv);
      switch (f.k) {
        case 'prod': t.prod[f.res] = (t.prod[f.res] ?? 0) + f.pct; break;
        case 'all': t.all += f.pct; break;
        case 'cost': t.cost += f.pct; break;
        case 'scan': t.scan += f.pct; break;
        case 'frontier': t.frontier += f.pct; break;
        case 'exp': t.exp += f.pct; break;
        default: break;
      }
    }
  }
  for (const k of Object.keys(t.prod)) t.prod[k] = Math.min(CAPS.prodRes, t.prod[k]!);
  t.all = Math.min(CAPS.all, t.all);
  t.cost = Math.min(CAPS.cost, t.cost);
  t.scan = Math.min(CAPS.scan, t.scan);
  t.frontier = Math.min(CAPS.frontier, t.frontier);
  t.exp = Math.min(CAPS.exp, t.exp);
  return t;
}

/** production bonus of the artefact displayed at a site (percent) */
export function siteRelicPct(s: GameState, siteId: string): number {
  const id = s.relics?.display[siteId];
  if (!id) return 0;
  const o = s.relics.owned[id];
  const d = relicDef(id);
  if (!o || !d) return 0;
  let pct = 0;
  for (const f of d.fx) if (f.k === 'site') pct += (scaled(f, o.lv) as { pct: number }).pct;
  return pct;
}

export function scanFactor(s: GameState): number {
  return s.relics ? 1 - relicTotals(s).scan / 100 : 1;
}

export function frontierFactor(s: GameState): number {
  return s.relics ? 1 + relicTotals(s).frontier / 100 : 1;
}

/** rarity of any catalogue entry (legacy artefacts included) */
export function rarityOf(id: string): Rarity {
  return LEGACY_RARITY[id] ?? relicDef(id)?.rarity ?? 0;
}
