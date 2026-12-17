/**
 * Spatial layer of the simulation.
 *
 * Every building unit is located at a site (Standort). `s.buildings` stays the
 * authoritative total per building type (all existing systems – costs,
 * milestones, automation, prestige – keep working unchanged); the world keeps
 * the per-site distribution in sync with it. Production is computed from
 * *effective* counts: each unit contributes according to where it stands
 * (deposits, specialisation, infrastructure, modernisation, operating mode,
 * free area). With no spatial bonuses every multiplier is 1, so the economy
 * reduces exactly to the original model.
 */
import { Big } from '../core/bignum';
import { ancestors, children, GOVERNANCE, HOME_SITE, INFRA, INFRA_IDS, isUnder, NODE_BY_ID, NODES, SITES, SPEC_BY_ID, SPECS, type InfraId, type Level, type NodeDef } from '../content/atlas';
import { BLD_BY_ID, BUILDINGS, type BuildingDef } from '../content/buildings';
import { ERAS } from '../content/eras';
import { RES_BY_ID } from '../content/resources';
import { TECHS } from '../content/techs';
import { buildingCost, canAfford, pay, type Rates } from './economy';
import { pushLog, type GameState } from './state';
import { scanFactor, siteRelicPct } from './relicfx';

/** set by engine/relics.ts (avoids an import cycle) */
export const worldHooks: { onScanDone?: (s: GameState, id: string) => void } = {};

export interface SiteState {
  /** units per building type */
  b: Record<string, number>;
  /** modernisation level per building type */
  lv: Record<string, number>;
  /** operating mode per building type: 1 overdrive, −1 economy */
  mode: Record<string, 1 | -1>;
  /** switched-off building groups */
  off: Record<string, 1>;
  spec: string | null;
  infra: Record<InfraId, number>;
}

export interface WorldState {
  /** opened sites */
  sites: Record<string, SiteState>;
  /** explored sites (deposits known, may be opened) */
  known: Record<string, 1>;
  scan: { id: string; left: number; total: number } | null;
  /** nodes with an active governor */
  gov: Record<string, 1>;
  /** older sites are governed automatically once complex control exists */
  legacy: boolean;
  /** production priority per building type (bottleneck allocation) */
  prio: Record<string, 1 | -1>;
  /** last viewed node (restored on load) */
  view: string;
}

export function emptySite(): SiteState {
  return { b: {}, lv: {}, mode: {}, off: {}, spec: null, infra: { grid: 0, logi: 0, area: 0 } };
}

export function createWorld(): WorldState {
  return { sites: { [HOME_SITE]: emptySite() }, known: { [HOME_SITE]: 1 }, scan: null, gov: {}, legacy: true, prio: {}, view: HOME_SITE };
}

// ------------------------------------------------------------------ basics

const node = (id: string): NodeDef => NODE_BY_ID[id]!;

export function isOpen(s: GameState, id: string): boolean {
  return !!s.world.sites[id];
}

export function accepts(siteId: string, b: BuildingDef): boolean {
  const n = node(siteId);
  return !!n.eras && b.era >= n.eras[0] && b.era <= n.eras[1];
}

export function siteLoad(s: GameState, id: string): number {
  const st = s.world.sites[id];
  if (!st) return 0;
  let t = 0;
  for (const v of Object.values(st.b)) t += v;
  return t;
}

/** densification: older sites hold more as technology advances (production complexes) */
export function densify(s: GameState, id: string): number {
  return Math.pow(2, Math.min(4, Math.max(0, s.era - node(id).era)));
}

export function siteCapacity(s: GameState, id: string): number {
  const n = node(id);
  const st = s.world.sites[id];
  const area = st?.infra.area ?? 0;
  return Math.floor((n.cap ?? 0) * (1 + 0.5 * area) * densify(s, id));
}

/** share of units that work at full output (units beyond the area work at 50 %) */
export function overflowFactor(load: number, cap: number): number {
  if (load <= cap || load <= 0) return 1;
  return (cap + 0.5 * (load - cap)) / load;
}

/** share of a deposit's nominal richness that turns into production (balancing knob) */
export const DEPOSIT_EFFECT = 0.2;

export function depositMul(siteId: string, b: BuildingDef): number {
  const d = node(siteId).deposits;
  if (!d) return 1;
  let m = 1;
  for (const r of Object.keys(b.prod)) m = Math.max(m, d[r] ?? 1);
  // deposits are listed as their nominal richness; production gains DEPOSIT_EFFECT of it (×1.5 → +15 %)
  return 1 + (m - 1) * DEPOSIT_EFFECT;
}

export function specMul(spec: string | null, b: BuildingDef): number {
  if (!spec || (b.kind !== 'producer' && b.kind !== 'converter')) return 1;
  const sp = SPEC_BY_ID[spec];
  if (!sp) return 1;
  return sp.branches.includes(b.branch) ? SPEC_MUL.on : SPEC_MUL.off;
}

/** specialisation: matching branches / all others (balancing knob) */
export const SPEC_MUL = { on: 1.08, off: 0.95 } as const;

export const MODE = { over: { p: 1.5, c: 2.0 }, eco: { p: 0.7, c: 0.45 } } as const;
export const MODERN = { p: 1.04, c: 1.02 } as const;
export const MODERN_MAX = 5;
/** modernisation price: this share of the group (× (level+1)^1.4) at the price of the next unit */
export const MODERN_COST = 0.25;

export interface GroupMul { relic: number; deposit: number; spec: number; modern: number; logi: number; mode: number; overflow: number; grid: number; modernC: number; modeC: number; p: number; c: number }

export function groupMul(s: GameState, siteId: string, b: BuildingDef, ovf?: number): GroupMul {
  const st = s.world.sites[siteId]!;
  const off = !!st.off[b.id];
  const lv = st.lv[b.id] ?? 0;
  const mode = st.mode[b.id];
  const deposit = depositMul(siteId, b);
  const spec = specMul(st.spec, b);
  const modern = Math.pow(MODERN.p, lv);
  const modernC = Math.pow(MODERN.c, lv);
  const logi = 1 + 0.03 * st.infra.logi;
  const grid = Math.pow(0.95, st.infra.grid);
  const mP = mode === 1 ? MODE.over.p : mode === -1 ? MODE.eco.p : 1;
  const mC = mode === 1 ? MODE.over.c : mode === -1 ? MODE.eco.c : 1;
  const overflow = ovf ?? overflowFactor(siteLoad(s, siteId), siteCapacity(s, siteId));
  const relic = 1 + siteRelicPct(s, siteId) / 100;
  const p = off ? 0 : deposit * spec * modern * logi * mP * overflow * relic;
  const c = off ? 0 : modernC * grid * mC * overflow;
  return { relic, deposit, spec, modern, logi, mode: mP, overflow, grid, modernC, modeC: mC, p, c };
}

// ------------------------------------------------------------------ sync & placement

const totals = new WeakMap<GameState, Record<string, number>>();

function tot(s: GameState): Record<string, number> {
  let t = totals.get(s);
  if (!t) {
    t = {};
    for (const st of Object.values(s.world.sites)) for (const [k, v] of Object.entries(st.b)) t[k] = (t[k] ?? 0) + v;
    totals.set(s, t);
  }
  return t;
}

/** invalidate the cached per-type totals after editing site contents directly */
export function touchWorld(s: GameState): void { totals.delete(s); }

/** Placement score of a building type at a site (higher = better). */
export function placeScore(s: GameState, siteId: string, b: BuildingDef): number {
  const st = s.world.sites[siteId]!;
  const n = node(siteId);
  let sc = depositMul(siteId, b) * specMul(st.spec, b) * (1 + 0.03 * st.infra.logi);
  // keep eras together: strongly prefer sites of the building's own era
  sc *= 1 - 0.3 * Math.abs(n.era - b.era);
  return sc;
}

export function candidateSites(s: GameState, b: BuildingDef): string[] {
  return Object.keys(s.world.sites).filter((id) => accepts(id, b));
}

/** best site with free area (or null) */
export function bestSite(s: GameState, b: BuildingDef, needFree = true): string | null {
  let best: string | null = null;
  let bs = -Infinity;
  for (const id of candidateSites(s, b)) {
    if (needFree && siteLoad(s, id) >= siteCapacity(s, id)) continue;
    const sc = placeScore(s, id, b);
    if (sc > bs) { bs = sc; best = id; }
  }
  return best;
}

/** fallback site for a type nobody accepts yet (should not happen with complete content) */
function anySite(s: GameState, b: BuildingDef): string {
  const open = candidateSites(s, b);
  if (open.length) return open[0]!;
  // open the first site of the building's era for free (keeps the invariant)
  const site = SITES.find((x) => x.eras && b.era >= x.eras[0] && b.era <= x.eras[1])!;
  s.world.sites[site.id] = s.world.sites[site.id] ?? emptySite();
  s.world.known[site.id] = 1;
  return site.id;
}

function addUnits(s: GameState, siteId: string, bid: string, n: number): void {
  const st = s.world.sites[siteId]!;
  const t = tot(s); // read (and build) the cache before changing the site, or the new units count twice
  st.b[bid] = (st.b[bid] ?? 0) + n;
  t[bid] = (t[bid] ?? 0) + n;
}

/** Distribute n new units of a type: preferred site (manual choice) or best free area. */
export function placeUnits(s: GameState, bid: string, n: number, prefer?: string | null): void {
  const b = BLD_BY_ID[bid];
  if (!b || n <= 0) return;
  if (prefer && s.world.sites[prefer] && accepts(prefer, b)) { addUnits(s, prefer, bid, n); return; }
  let left = n;
  let guard = 0;
  while (left > 0 && guard++ < 64) {
    const id = bestSite(s, b, true);
    if (!id) break;
    const free = Math.max(1, siteCapacity(s, id) - siteLoad(s, id));
    const k = Math.min(left, free);
    addUnits(s, id, bid, k);
    left -= k;
  }
  if (left > 0) addUnits(s, bestSite(s, b, false) ?? anySite(s, b), bid, left);
}

/** Remove units of a type: overflowing and weakest sites first. */
export function removeUnits(s: GameState, bid: string, n: number): void {
  const b = BLD_BY_ID[bid];
  if (!b || n <= 0) return;
  const t = tot(s);
  const ids = Object.keys(s.world.sites).filter((id) => (s.world.sites[id]!.b[bid] ?? 0) > 0);
  ids.sort((x, y) => (overflowFactor(siteLoad(s, x), siteCapacity(s, x)) - overflowFactor(siteLoad(s, y), siteCapacity(s, y))) || (placeScore(s, x, b) - placeScore(s, y, b)));
  let left = n;
  for (const id of ids) {
    if (left <= 0) break;
    const st = s.world.sites[id]!;
    const k = Math.min(left, st.b[bid] ?? 0);
    st.b[bid] = (st.b[bid] ?? 0) - k;
    if (!st.b[bid]) { delete st.b[bid]; delete st.lv[bid]; delete st.mode[bid]; delete st.off[bid]; }
    t[bid] = (t[bid] ?? 0) - k;
    left -= k;
  }
}

/** Make the per-site distribution match s.buildings (new purchases, sales, prestige, dev edits, old saves). */
export function syncWorld(s: GameState): void {
  if (!s.world) s.world = createWorld();
  const t = tot(s);
  for (const b of BUILDINGS) {
    const want = s.buildings[b.id] ?? 0;
    const have = t[b.id] ?? 0;
    if (want > have) placeUnits(s, b.id, want - have);
    else if (want < have) removeUnits(s, b.id, have - want);
  }
}

/** Move units between sites (free: relocation is the player's management tool). */
export function moveUnits(s: GameState, bid: string, from: string, to: string, n: number): number {
  const b = BLD_BY_ID[bid];
  const A = s.world.sites[from], B = s.world.sites[to];
  if (!b || !A || !B || from === to || !accepts(to, b)) return 0;
  const k = Math.min(Math.max(0, Math.floor(n)), A.b[bid] ?? 0);
  if (!k) return 0;
  A.b[bid] = (A.b[bid] ?? 0) - k;
  if (!A.b[bid]) { delete A.b[bid]; delete A.lv[bid]; delete A.mode[bid]; delete A.off[bid]; }
  B.b[bid] = (B.b[bid] ?? 0) + k;
  return k;
}

// ------------------------------------------------------------------ effective counts

export interface Effective {
  /** effective producing units per type */
  p: Record<string, number>;
  /** effective consuming units per type */
  c: Record<string, number>;
  /** effective storage units per type */
  st: Record<string, number>;
}

export function effective(s: GameState): Effective {
  syncWorld(s);
  const p: Record<string, number> = {}, c: Record<string, number> = {}, st: Record<string, number> = {};
  for (const [id, site] of Object.entries(s.world.sites)) {
    const keys = Object.keys(site.b);
    if (!keys.length) continue;
    const ovf = overflowFactor(siteLoad(s, id), siteCapacity(s, id));
    for (const bid of keys) {
      const n = site.b[bid]!;
      if (!n) continue;
      const b = BLD_BY_ID[bid];
      if (!b) continue;
      if (b.kind === 'storage') { st[bid] = (st[bid] ?? 0) + n * (1 + 0.1 * site.infra.logi); continue; }
      if (b.kind !== 'producer' && b.kind !== 'converter') continue;
      const m = groupMul(s, id, b, ovf);
      p[bid] = (p[bid] ?? 0) + n * m.p;
      c[bid] = (c[bid] ?? 0) + n * m.c;
    }
  }
  return { p, c, st };
}

// ------------------------------------------------------------------ exploration

export function visible(s: GameState, id: string): boolean {
  return node(id).era <= Math.max(s.era, s.stats.maxEra) + 1;
}

export function scanCost(id: string): Record<string, Big> {
  const e = node(id).era;
  const data = e <= 1 ? 25 : 0.05 * (ERAS[e - 2]!.advance.data ?? 100);
  return { data: Big.fromNumber(Math.max(10, data)) };
}

export function scanTime(id: string, s?: GameState): number {
  const n = node(id);
  const base = 20 + 8 * Math.min(10, n.era) + 6 * (n.open?.i ?? 0);
  return Math.max(5, Math.round(base * (s ? scanFactor(s) : 1)));
}

export type Check = { ok: true } | { ok: false; why: string };

export function canScan(s: GameState, id: string): Check {
  const n = node(id);
  if (n.level !== 'site') return { ok: false, why: 'Nur Standorte können erkundet werden.' };
  if (s.world.known[id]) return { ok: false, why: 'Bereits erkundet.' };
  if (s.world.scan) return { ok: false, why: `Erkundung läuft: ${node(s.world.scan.id).name}` };
  if (s.era < n.era) return { ok: false, why: `Erst ab Zeitalter ${n.era} (${ERAS[n.era - 1]!.name}).` };
  if (!canAfford(s, scanCost(id))) return { ok: false, why: 'Nicht genug Forschungsdaten.' };
  return { ok: true };
}

export function startScan(s: GameState, id: string): boolean {
  if (!canScan(s, id).ok) return false;
  pay(s, scanCost(id));
  const t = scanTime(id, s);
  s.world.scan = { id, left: t, total: t };
  return true;
}

export function openCost(id: string): Record<string, Big> {
  const n = node(id);
  if (!n.open) return {};
  const ref = BUILDINGS.filter((b) => b.era === n.era)[n.open.i] ?? BUILDINGS.find((b) => b.era === n.era)!;
  const out: Record<string, Big> = {};
  for (const [r, v] of Object.entries(ref.cost)) out[r] = Big.fromNumber(v).mul(Big.pow10(n.open.n * Math.log10(ref.growth))).ceil();
  return out;
}

export function canOpen(s: GameState, id: string): Check {
  const n = node(id);
  if (n.level !== 'site') return { ok: false, why: 'Nur Standorte können erschlossen werden.' };
  if (s.world.sites[id]) return { ok: false, why: 'Bereits erschlossen.' };
  if (s.era < n.era) return { ok: false, why: `Erst ab Zeitalter ${n.era} (${ERAS[n.era - 1]!.name}).` };
  if (!s.world.known[id]) return { ok: false, why: 'Zuerst erkunden.' };
  if (n.requires && !s.techs[n.requires]) return { ok: false, why: 'Benötigt Forschung.' };
  if (n.colonies && (s.res.colonies ?? Big.ZERO).lt(n.colonies)) return { ok: false, why: `Benötigt ${n.colonies} Kolonien.` };
  if (!canAfford(s, openCost(id))) return { ok: false, why: 'Nicht genug Ressourcen.' };
  return { ok: true };
}

export function openSite(s: GameState, id: string): boolean {
  if (!canOpen(s, id).ok) return false;
  pay(s, openCost(id));
  s.world.sites[id] = emptySite();
  pushLog(s, 'system', `Neues Gebiet erschlossen: ${node(id).name}`);
  return true;
}

export function tickWorld(s: GameState, dt: number): void {
  const sc = s.world.scan;
  if (!sc) return;
  sc.left -= dt;
  if (sc.left <= 0) {
    s.world.known[sc.id] = 1;
    s.world.scan = null;
    pushLog(s, 'expedition', `Erkundung abgeschlossen: ${node(sc.id).name} – jetzt erschließbar`);
    worldHooks.onScanDone?.(s, sc.id);
  }
}

// ------------------------------------------------------------------ modernisation & infrastructure

const TECHS_BY_BRANCH = new Map<string, string[]>();
for (const t of TECHS) TECHS_BY_BRANCH.set(t.branch, [...(TECHS_BY_BRANCH.get(t.branch) ?? []), t.id]);

export function branchTechs(s: GameState, branch: string): number {
  let n = 0;
  for (const id of TECHS_BY_BRANCH.get(branch) ?? []) if (s.techs[id]) n++;
  return n;
}

/** max modernisation level: building-specific research (techs of its branch) */
export function lvMax(s: GameState, b: BuildingDef): number {
  return Math.min(MODERN_MAX, 1 + Math.floor(branchTechs(s, b.branch) / 4));
}

export function modernizeCost(s: GameState, siteId: string, bid: string): Record<string, Big> {
  const st = s.world.sites[siteId];
  const n = st?.b[bid] ?? 0;
  const lv = st?.lv[bid] ?? 0;
  // k units at the price of the next unit (linear: large complexes stay upgradable)
  const k = Math.max(1, Math.ceil(n * MODERN_COST * Math.pow(lv + 1, 1.4)));
  const one = buildingCost(s, bid, 1);
  const out: Record<string, Big> = {};
  for (const [r, v] of Object.entries(one)) out[r] = v.mul(k);
  return out;
}

export function canModernize(s: GameState, siteId: string, bid: string): Check {
  const st = s.world.sites[siteId];
  const b = BLD_BY_ID[bid];
  if (!st || !b || !(st.b[bid] ?? 0)) return { ok: false, why: 'Keine Anlagen hier.' };
  if (b.kind !== 'producer' && b.kind !== 'converter') return { ok: false, why: 'Nur Produktionsanlagen.' };
  const lv = st.lv[bid] ?? 0;
  if (lv >= MODERN_MAX) return { ok: false, why: 'Höchststufe erreicht.' };
  if (lv >= lvMax(s, b)) return { ok: false, why: 'Nächste Stufe: mehr Forschung im Zweig dieser Anlage.' };
  if (!canAfford(s, modernizeCost(s, siteId, bid))) return { ok: false, why: 'Nicht genug Ressourcen.' };
  return { ok: true };
}

export function modernize(s: GameState, siteId: string, bid: string): boolean {
  if (!canModernize(s, siteId, bid).ok) return false;
  pay(s, modernizeCost(s, siteId, bid));
  const st = s.world.sites[siteId]!;
  st.lv[bid] = (st.lv[bid] ?? 0) + 1;
  return true;
}

export function infraCost(s: GameState, siteId: string, k: InfraId): Record<string, Big> {
  const n = node(siteId);
  const L = s.world.sites[siteId]?.infra[k] ?? 0;
  const ref = BUILDINGS.filter((b) => b.era === n.era)[0]!;
  const base = { grid: 14, logi: 16, area: 12 }[k];
  const out: Record<string, Big> = {};
  for (const [r, v] of Object.entries(ref.cost)) out[r] = Big.fromNumber(v).mul(Big.pow10((base + 14 * L) * Math.log10(ref.growth))).ceil();
  return out;
}

export function canInfra(s: GameState, siteId: string, k: InfraId): Check {
  const st = s.world.sites[siteId];
  if (!st) return { ok: false, why: 'Nicht erschlossen.' };
  if (st.infra[k] >= INFRA[k].max) return { ok: false, why: 'Höchststufe erreicht.' };
  if (!canAfford(s, infraCost(s, siteId, k))) return { ok: false, why: 'Nicht genug Ressourcen.' };
  return { ok: true };
}

export function buildInfra(s: GameState, siteId: string, k: InfraId): boolean {
  if (!canInfra(s, siteId, k).ok) return false;
  pay(s, infraCost(s, siteId, k));
  s.world.sites[siteId]!.infra[k]++;
  return true;
}

export function setMode(s: GameState, siteId: string, bid: string, mode: 0 | 1 | -1): void {
  const st = s.world.sites[siteId];
  if (!st) return;
  if (mode === 0) delete st.mode[bid]; else st.mode[bid] = mode;
}

export function setOff(s: GameState, siteId: string, bid: string, off: boolean): void {
  const st = s.world.sites[siteId];
  if (!st) return;
  if (off) st.off[bid] = 1; else delete st.off[bid];
}

export function setPrio(s: GameState, bid: string, p: 0 | 1 | -1): void {
  if (p === 0) delete s.world.prio[bid]; else s.world.prio[bid] = p;
}

export const SPEC_MIN_LOAD = 12;

export function canSpecialize(s: GameState, siteId: string): Check {
  if (!s.world.sites[siteId]) return { ok: false, why: 'Nicht erschlossen.' };
  if (siteLoad(s, siteId) < SPEC_MIN_LOAD) return { ok: false, why: `Ab ${SPEC_MIN_LOAD} Anlagen am Standort.` };
  return { ok: true };
}

export function setSpec(s: GameState, siteId: string, spec: string | null): boolean {
  if (spec && !canSpecialize(s, siteId).ok) return false;
  const st = s.world.sites[siteId];
  if (!st) return false;
  st.spec = spec && SPEC_BY_ID[spec] ? spec : null;
  return true;
}

/** the specialisation that fits the site's current buildings best */
export function suggestSpec(s: GameState, siteId: string): string | null {
  const st = s.world.sites[siteId];
  if (!st) return null;
  let best: string | null = null, bv = 0;
  for (const sp of SPECS) {
    let v = 0;
    for (const [bid, n] of Object.entries(st.b)) {
      const b = BLD_BY_ID[bid];
      if (b && (b.kind === 'producer' || b.kind === 'converter') && sp.branches.includes(b.branch)) v += n;
    }
    if (v > bv) { bv = v; best = sp.id; }
  }
  // a specialisation only pays off if the matching share is large (×1.3 vs ×0.9)
  return bv >= siteLoad(s, siteId) * 0.45 ? best : null;
}

// ------------------------------------------------------------------ governance

export function govUnlocked(s: GameState, level: Level): boolean {
  return s.stats.maxEra >= GOVERNANCE[level].era;
}

export function canGovern(s: GameState, nodeId: string): Check {
  const n = node(nodeId);
  if (!govUnlocked(s, n.level)) return { ok: false, why: `${GOVERNANCE[n.level].name} ab Zeitalter ${GOVERNANCE[n.level].era}.` };
  return { ok: true };
}

export function setGov(s: GameState, nodeId: string, on: boolean): boolean {
  if (on && !canGovern(s, nodeId).ok) return false;
  if (on) s.world.gov[nodeId] = 1; else delete s.world.gov[nodeId];
  return true;
}

/** which node (if any) governs a site */
export function governedBy(s: GameState, siteId: string): string | null {
  if (s.world.gov[siteId] && govUnlocked(s, 'site')) return siteId;
  for (const a of ancestors(siteId)) if (s.world.gov[a.id] && govUnlocked(s, a.level)) return a.id;
  if (s.world.legacy && govUnlocked(s, 'site') && node(siteId).era < s.era - 1) return 'legacy';
  return null;
}

export interface ManageOpts {
  /** fraction of each stock a manager may spend per action */
  frac: number;
  /** may explore & open new sites */
  expand: boolean;
  /** may choose specialisations */
  specialize: boolean;
}

function affordableWithin(s: GameState, cost: Record<string, Big>, frac: number): boolean {
  for (const [r, c] of Object.entries(cost)) if ((s.res[r] ?? Big.ZERO).mul(frac).lt(c)) return false;
  return true;
}

/** One management pass over a set of sites (used by governors and by attentive players/bots). */
export function manageSites(s: GameState, siteIds: string[], o: ManageOpts): number {
  let acts = 0;
  for (const id of siteIds) {
    const st = s.world.sites[id];
    if (!st) continue;
    const load = siteLoad(s, id), cap = siteCapacity(s, id);
    // area first when crowded
    if (load > cap * 0.85 && st.infra.area < INFRA.area.max && affordableWithin(s, infraCost(s, id, 'area'), o.frac)) { if (buildInfra(s, id, 'area')) acts++; continue; }
    if (o.specialize && !st.spec) { const sp = suggestSpec(s, id); if (sp && setSpec(s, id, sp)) acts++; }
    // cheapest modernisation
    let bestB: string | null = null, bestV = Infinity;
    for (const bid of Object.keys(st.b)) {
      if (!canModernize(s, id, bid).ok) continue;
      const c = modernizeCost(s, id, bid);
      if (!affordableWithin(s, c, o.frac)) continue;
      const v = Object.entries(c).reduce((a, [r, x]) => a + x.log10() - Math.log10(1 + (s.res[r]?.toNumber() ?? 0)), 0);
      if (v < bestV) { bestV = v; bestB = bid; }
    }
    if (bestB && modernize(s, id, bestB)) { acts++; continue; }
    for (const k of ['grid', 'logi'] as InfraId[]) {
      if (load < 8) break;
      if (st.infra[k] < INFRA[k].max && affordableWithin(s, infraCost(s, id, k), o.frac) && buildInfra(s, id, k)) { acts++; break; }
    }
  }
  return acts;
}

/** explore/open the next site inside a node when the current era's area runs short */
export function manageExpansion(s: GameState, rootId: string, frac: number): boolean {
  const open = SITES.filter((x) => s.world.sites[x.id] && isUnder(x.id, rootId) && x.eras && s.era >= x.eras[0] && s.era <= x.eras[1]);
  let load = 0, cap = 0;
  for (const x of open) { load += siteLoad(s, x.id); cap += siteCapacity(s, x.id); }
  const crowded = !open.length || load > cap * 0.7;
  const next = SITES.filter((x) => !s.world.sites[x.id] && isUnder(x.id, rootId) && x.era <= s.era).sort((a, b) => a.era - b.era || (a.open?.i ?? 0) - (b.open?.i ?? 0));
  for (const x of next) {
    if (s.world.known[x.id]) {
      if (!crowded && x.era < s.era) continue;
      if (affordableWithin(s, openCost(x.id), frac) && openSite(s, x.id)) return true;
    } else if (!s.world.scan && canScan(s, x.id).ok) {
      return startScan(s, x.id);
    }
  }
  return false;
}

/** governors: called once per automation cycle */
export function tickGovernors(s: GameState): void {
  if (!govUnlocked(s, 'site')) return;
  const governed: string[] = [];
  let expandRoots: string[] = [];
  for (const id of Object.keys(s.world.sites)) if (governedBy(s, id)) governed.push(id);
  for (const [id] of Object.entries(s.world.gov)) {
    const n = NODE_BY_ID[id];
    if (n && n.level !== 'site' && govUnlocked(s, n.level)) expandRoots.push(id);
  }
  // a higher governor already covers its descendants
  expandRoots = expandRoots.filter((id) => !expandRoots.some((o) => o !== id && isUnder(id, o)));
  if (governed.length) manageSites(s, governed, { frac: 0.25, expand: false, specialize: expandRoots.length > 0 });
  for (const r of expandRoots) manageExpansion(s, r, 0.3);
}

// ------------------------------------------------------------------ prestige

/** Buildings vanish on a reset: machines, modernisation and modes go; land, infrastructure and governors stay. */
export function resetWorldRun(s: GameState): void {
  for (const st of Object.values(s.world.sites)) { st.b = {}; st.lv = {}; st.mode = {}; st.off = {}; }
  s.world.scan = null;
  touchWorld(s);
}

// ------------------------------------------------------------------ queries for UI / renderer

export interface GroupInfo {
  b: BuildingDef;
  n: number;
  lv: number;
  lvMax: number;
  mode: 0 | 1 | -1;
  off: boolean;
  mul: GroupMul;
  out: Record<string, Big>;
  inp: Record<string, Big>;
  eff: number;
  share: number;
}

export function groupInfo(s: GameState, siteId: string, bid: string, rates: Rates, eff?: Effective): GroupInfo | null {
  const st = s.world.sites[siteId];
  const b = BLD_BY_ID[bid];
  if (!st || !b) return null;
  const n = st.b[bid] ?? 0;
  const E = eff ?? effective(s);
  const mul = groupMul(s, siteId, b);
  const shareP = E.p[bid] ? (n * mul.p) / E.p[bid]! : 0;
  const shareC = E.c[bid] ? (n * mul.c) / E.c[bid]! : 0;
  const out: Record<string, Big> = {}, inp: Record<string, Big> = {};
  for (const [r, v] of Object.entries(rates.bOut[bid] ?? {})) out[r] = v.mul(shareP);
  for (const [r, v] of Object.entries(rates.bCons[bid] ?? {})) inp[r] = v.mul(shareC);
  return { b, n, lv: st.lv[bid] ?? 0, lvMax: lvMax(s, b), mode: st.mode[bid] ?? 0, off: !!st.off[bid], mul, out, inp, eff: rates.eff[bid] ?? 1, share: (s.buildings[bid] ?? 0) ? n / s.buildings[bid]! : 0 };
}

/** energy-equivalent production value (log10) of a site or node, for maps */
export function nodeValueLog(s: GameState, id: string, rates: Rates, E?: Effective): number {
  const eff = E ?? effective(s);
  const sites = NODE_BY_ID[id]?.level === 'site' ? [id] : NODES.filter((n) => n.level === 'site' && isUnder(n.id, id)).map((n) => n.id);
  let v = Big.ZERO;
  for (const sid of sites) {
    const st = s.world.sites[sid];
    if (!st) continue;
    for (const [bid, n] of Object.entries(st.b)) {
      const b = BLD_BY_ID[bid];
      if (!b || !eff.p[bid]) continue;
      const m = groupMul(s, sid, b);
      const share = (n * m.p) / eff.p[bid]!;
      for (const [r, x] of Object.entries(rates.bOut[bid] ?? {})) v = v.add(x.mul(share).mul(Big.pow10(RES_BY_ID[r]?.lv ?? 0)));
    }
  }
  return v.gt(0) ? v.log10() : -Infinity;
}

export function nodeUnits(s: GameState, id: string): number {
  if (NODE_BY_ID[id]?.level === 'site') return siteLoad(s, id);
  return children(id).reduce((a, c) => a + nodeUnits(s, c.id), 0);
}

export function nodeOpenSites(s: GameState, id: string): number {
  return NODES.filter((n) => n.level === 'site' && isUnder(n.id, id) && s.world.sites[n.id]).length;
}

export { INFRA_IDS };

// ------------------------------------------------------------------ map snapshots (renderer, 2D map, UI)

export interface MapChild {
  id: string; name: string; level: Level; open: boolean; known: boolean; locked: boolean; scanning: boolean;
  units: number; value: number; color: string; pos: [number, number]; top: { id: string; kind: string; n: number }[]; scene: number;
}

/** units per building type below a node */
export function nodeBuildings(s: GameState, id: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of SITES) {
    if (!isUnder(x.id, id)) continue;
    const st = s.world.sites[x.id];
    if (!st) continue;
    for (const [b, n] of Object.entries(st.b)) out[b] = (out[b] ?? 0) + n;
  }
  return out;
}

export function mapChildren(s: GameState, id: string, rates: Rates): MapChild[] {
  const E = effective(s);
  return children(id).filter((c) => visible(s, c.id) || NODES.some((n) => n.level === 'site' && isUnder(n.id, c.id) && s.world.sites[n.id])).map((c) => {
    const sites = c.level === 'site' ? [c] : SITES.filter((x) => isUnder(x.id, c.id));
    const open = sites.some((x) => s.world.sites[x.id]);
    const known = sites.some((x) => s.world.known[x.id]);
    const minEra = Math.min(...sites.map((x) => x.era));
    const bl = nodeBuildings(s, c.id);
    const top = Object.entries(bl).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([bid, n]) => ({ id: bid, kind: BLD_BY_ID[bid]!.visual, n }));
    return {
      id: c.id, name: c.name, level: c.level, open, known, locked: minEra > s.era, scanning: !!s.world.scan && isUnder(s.world.scan.id, c.id),
      units: Object.values(bl).reduce((a, b) => a + b, 0), value: open ? nodeValueLog(s, c.id, rates, E) : -Infinity,
      color: c.color, pos: c.pos, top, scene: Math.min(...sites.map((x) => x.scene ?? 1)),
    };
  });
}

export interface SiteFlow { from: string; to: string; res: string; w: number }

/**
 * Visible material flows of a site: producers → consumers of the same
 * resource inside the site, surplus → hub (export to the network), deficits
 * ← other sites (import). Weights are relative (1–4) by log rate.
 */
export function siteFlows(s: GameState, siteId: string, rates: Rates): SiteFlow[] {
  const st = s.world.sites[siteId];
  if (!st) return [];
  const E = effective(s);
  const out: Record<string, Record<string, number>> = {}, inp: Record<string, Record<string, number>> = {};
  for (const bid of Object.keys(st.b)) {
    const g = groupInfo(s, siteId, bid, rates, E);
    if (!g || g.off) continue;
    for (const [r, v] of Object.entries(g.out)) if (v.gt(0)) (out[r] ??= {})[bid] = v.log10();
    for (const [r, v] of Object.entries(g.inp)) if (v.gt(0)) (inp[r] ??= {})[bid] = v.log10();
  }
  const flows: SiteFlow[] = [];
  const w = (l: number, top: number) => Math.max(1, Math.min(4, Math.round(4 - (top - l) / 2)));
  const resIds = new Set([...Object.keys(out), ...Object.keys(inp)]);
  for (const r of resIds) {
    const P = Object.entries(out[r] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const C = Object.entries(inp[r] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const top = Math.max(...P.map((x) => x[1]), ...C.map((x) => x[1]));
    if (P.length && C.length) {
      for (const [c, lc] of C) { const p = P.find(([id]) => id !== c) ?? P[0]!; if (p[0] !== c) flows.push({ from: p[0], to: c, res: r, w: w(Math.min(p[1], lc), top) }); }
      for (const [p, lp] of P.slice(0, 2)) if (!C.some(([c]) => c !== p)) flows.push({ from: p, to: 'hub', res: r, w: w(lp, top) });
    } else if (P.length) for (const [p, lp] of P) flows.push({ from: p, to: 'hub', res: r, w: w(lp, top) });
    else for (const [c, lc] of C) flows.push({ from: 'in', to: c, res: r, w: w(lc, top) });
  }
  return flows.slice(0, 24);
}

/** the site to show for an era (newest opened site of that era, else any site that holds it) */
export function primarySite(s: GameState, era: number): string {
  const own = SITES.filter((x) => x.era === era && s.world.sites[x.id]);
  if (own.length) return own.sort((a, b) => siteLoad(s, b.id) - siteLoad(s, a.id))[0]!.id;
  const holds = SITES.filter((x) => s.world.sites[x.id] && x.eras && era >= x.eras[0] && era <= x.eras[1]);
  if (holds.length) return holds.sort((a, b) => b.era - a.era)[0]!.id;
  return SITES.find((x) => x.era === era)?.id ?? HOME_SITE;
}

/**
 * The highest map level the player may zoom out to: the civilisation starts
 * local and its horizon grows with progress (a level is reachable once its
 * own era is at most one ahead of the best era reached).
 */
export function horizon(s: GameState): string {
  let id = HOME_SITE;
  for (;;) {
    const p = node(id).parent;
    if (!p || !visible(s, p)) return id;
    id = p;
  }
}

/** may the player look at this node (it or something below it is visible/opened, and it is under the horizon) */
export function reachable(s: GameState, id: string): boolean {
  const n = NODE_BY_ID[id];
  if (!n) return false;
  const top = horizon(s);
  if (id !== top && !isUnder(id, top) && !(n.level === 'site' && s.world.sites[id])) return false;
  return visible(s, id) || NODES.some((x) => x.level === 'site' && isUnder(x.id, id) && s.world.sites[x.id]);
}
