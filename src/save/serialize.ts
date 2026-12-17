/**
 * Save serialization, revival, validation, repair and versioned migrations.
 */
import { Big } from '../core/bignum';
import { BLD_BY_ID } from '../content/buildings';
import { MAX_ERA } from '../content/eras';
import { LAYERS } from '../content/prestige';
import { REALITY_BY_ID } from '../content/prestige';
import { RESOURCES } from '../content/resources';
import { TECH_BY_ID } from '../content/techs';
import { markDirty } from '../engine/modifiers';
import { createState, SAVE_VERSION, type GameState } from '../engine/state';
import { NODE_BY_ID, SITES } from '../content/atlas';
import { CHASSIS, COMMANDERS, DEFENSES, FORMATIONS, STARTER_DESIGNS, WEAPONS, restoreOp, reviveOrders } from '../engine/frontier';
import { emptySite, type SiteState } from '../engine/world';
import { relicExists, RELIC_MAX_LV } from '../engine/relicfx';

export const EXPORT_PREFIX = 'AEON1:';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

export function serialize(s: GameState): string {
  // the battle replay timeline is derived data (re-simulated on load): never stored
  return JSON.stringify(s, (k, v) => (k === 'frames' ? undefined : v));
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown, d = 0): number => (typeof x === 'number' && Number.isFinite(x) ? x : d);

function bigRec(raw: unknown): Record<string, Big> {
  const out: Record<string, Big> = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const b = Big.from(v as string | number);
    out[k] = b.isNeg() ? Big.ZERO : b;
  }
  return out;
}

// ---------------------------------------------------------------- migrations

type Migration = (raw: Raw) => Raw;
/** MIGRATIONS[v] upgrades a save from version v to v+1. */
export const MIGRATIONS: Record<number, Migration> = {
  1: (r) => {
    // v1: research as string array, resources as plain numbers, no layerValue
    if (Array.isArray(r.research)) {
      r.techs = Object.fromEntries((r.research as string[]).map((id) => [id, 1]));
      delete r.research;
    }
    if (r.runValue !== undefined) {
      r.layerValue = { rebirth: r.runValue, ascension: r.runValue, singularity: r.runValue, reality: r.runValue, infinity: r.runValue };
      delete r.runValue;
    }
    r.version = 2;
    return r;
  },
  2: (r) => {
    // v2: no artifacts, rules without reserve, no event streak
    r.artifacts = Array.isArray(r.artifacts) ? r.artifacts : [];
    if (isObj(r.auto) && Array.isArray(r.auto.rules)) {
      for (const rule of r.auto.rules) if (rule && rule.reserve === undefined) rule.reserve = null;
    }
    if (isObj(r.events) && r.events.streak === undefined) r.events.streak = 0;
    r.version = 3;
    return r;
  },
  3: (r) => {
    // v3: no pausable buildings, no era-goal protection
    r.paused = isObj(r.paused) ? r.paused : {};
    if (isObj(r.auto)) { r.auto.protectGoal ??= true; r.auto.goalPaused ??= []; }
    r.version = 4;
    return r;
  },
  4: (r) => {
    // v4: no spatial layer. Players keep everything: all sites of eras already
    // reached are explored and opened (free), buildings are distributed onto
    // them by the engine's placement on first use (engine/world syncWorld).
    const era = Math.max(1, Math.floor(num(r.era, 1)));
    const sites: Record<string, unknown> = {};
    const known: Record<string, 1> = {};
    for (const x of SITES) {
      if (x.home || x.era < era || (x.era === era && (x.open?.i ?? 0) === 0)) {
        sites[x.id] = { b: {}, lv: {}, mode: {}, off: {}, spec: null, infra: { grid: 0, logi: 0, area: 0 } };
        known[x.id] = 1;
      }
    }
    r.world = { sites, known, scan: null, gov: {}, legacy: true, prio: {}, view: 's_base' };
    r.version = 5;
    return r;
  },
  5: (r) => {
    // v5: no navigation memory and no campaign. Existing players start the
    // campaign with all chapters whose conditions they already meet marked
    // done by the engine on first evaluation (engine/campaign.ts).
    r.nav = { fav: [], recent: [], seen: {} };
    r.campaign = { done: {}, hidden: false, seenCh: 0, reps: {} };
    r.frontier = null; // created fresh on revive
    r.version = 6;
    return r;
  },
  6: (r) => {
    // v6: no Artefakte 2.0. Earlier artefacts stay in r.artifacts with their
    // effects; their finds are entered into the new find history.
    const arts = Array.isArray(r.artifacts) ? r.artifacts.filter((x: unknown) => typeof x === 'string') : [];
    r.relics = { owned: {}, frags: 0, history: arts.map((id: string) => ({ t: 0, id, where: 'Expedition (frühere Version)', dup: false })), pity: 0, dry: 0, display: {}, cd: {}, fresh: [] };
    r.version = 7;
    return r;
  },
};

export function migrate(raw: Raw): { raw: Raw; from: number; steps: number } {
  const from = num(raw.version, 1);
  let v = from;
  let steps = 0;
  while (v < SAVE_VERSION) {
    const mg = MIGRATIONS[v];
    if (!mg) throw new Error(`Keine Migration von Version ${v}`);
    raw = mg(raw);
    v = num(raw.version, v + 1);
    steps++;
  }
  return { raw, from, steps };
}

// ---------------------------------------------------------------- revive

export function revive(rawIn: Raw): GameState {
  if (!isObj(rawIn)) throw new Error('Spielstand ist kein Objekt');
  if (num(rawIn.version, 1) > SAVE_VERSION) throw new Error('Spielstand stammt aus einer neueren Version');
  const { raw } = migrate(structuredCloneSafe(rawIn));
  const d = createState(num(raw.seed, 12345), num(raw.meta?.created, Date.now()));
  const s: GameState = {
    ...d,
    version: SAVE_VERSION,
    seed: num(raw.seed, d.seed),
    rng: num(raw.rng, d.rng),
    meta: { ...d.meta, ...(isObj(raw.meta) ? raw.meta : {}) },
    time: { ...d.time, ...(isObj(raw.time) ? raw.time : {}), layer: { ...d.time.layer, ...(isObj(raw.time?.layer) ? raw.time.layer : {}) } },
    era: Math.max(1, Math.min(MAX_ERA, Math.floor(num(raw.era, 1)))),
    res: { ...d.res, ...bigRec(raw.res) },
    runTotal: { ...d.runTotal, ...bigRec(raw.runTotal) },
    allTotal: { ...d.allTotal, ...bigRec(raw.allTotal) },
    layerValue: { ...d.layerValue, ...(bigRec(raw.layerValue) as GameState['layerValue']) },
    buildings: {},
    paused: {},
    techs: {},
    doctrineMemory: isObj(raw.doctrineMemory) ? (raw.doctrineMemory as Record<string, string>) : {},
    prestige: d.prestige,
    reality: REALITY_BY_ID[raw.reality] ? raw.reality : 'prime',
    projects: {},
    challenge: { ...d.challenge, ...(isObj(raw.challenge) ? raw.challenge : {}) },
    achievements: isObj(raw.achievements) ? (raw.achievements as Record<string, number>) : {},
    secrets: isObj(raw.secrets) ? (raw.secrets as Record<string, 1>) : {},
    artifacts: Array.isArray(raw.artifacts) ? raw.artifacts.filter((x: unknown) => typeof x === 'string') : [],
    auto: { ...d.auto, ...(isObj(raw.auto) ? raw.auto : {}) },
    abilities: { ...d.abilities, ...(isObj(raw.abilities) ? raw.abilities : {}) },
    temps: Array.isArray(raw.temps) ? raw.temps : [],
    events: { ...d.events, ...(isObj(raw.events) ? raw.events : {}) },
    exp: { ...d.exp, ...(isObj(raw.exp) ? raw.exp : {}) },
    stats: { ...d.stats, ...(isObj(raw.stats) ? raw.stats : {}), bestRun: { ...d.stats.bestRun, ...(isObj(raw.stats?.bestRun) ? raw.stats.bestRun : {}) } },
    log: Array.isArray(raw.log) ? raw.log.slice(-200) : [],
  };
  if (isObj(raw.buildings)) for (const [k, v] of Object.entries(raw.buildings)) if (BLD_BY_ID[k]) s.buildings[k] = Math.max(0, Math.floor(num(v)));
  if (isObj(raw.paused)) for (const k of Object.keys(raw.paused)) if (BLD_BY_ID[k]) s.paused[k] = 1;
  if (isObj(raw.techs)) for (const k of Object.keys(raw.techs)) if (TECH_BY_ID[k]) s.techs[k] = 1;
  for (const l of LAYERS) {
    const p = isObj(raw.prestige) ? raw.prestige[l.id] : undefined;
    if (isObj(p)) {
      s.prestige[l.id] = {
        count: Math.max(0, Math.floor(num(p.count))),
        upgrades: isObj(p.upgrades) ? Object.fromEntries(Object.entries(p.upgrades).map(([k, v]) => [k, Math.max(0, Math.floor(num(v)))])) : {},
        best: Big.from(p.best as string),
        total: Big.from(p.total as string),
        lastTime: num(p.lastTime),
      };
    }
  }
  if (isObj(raw.projects)) {
    for (const [k, v] of Object.entries(raw.projects)) {
      if (!isObj(v)) continue;
      s.projects[k] = { stage: Math.max(0, Math.floor(num(v.stage))), progress: bigRec(v.progress) };
    }
  }
  if (!Array.isArray(s.auto.rules)) s.auto.rules = [];
  if (!Array.isArray(s.auto.queue)) s.auto.queue = [];
  if (!Array.isArray(s.auto.goalPaused)) s.auto.goalPaused = [];
  if (!Array.isArray(s.exp.discovered) || !s.exp.discovered.length) s.exp.discovered = [...d.exp.discovered];
  if (!Array.isArray(s.exp.active)) s.exp.active = [];
  if (!Array.isArray(s.exp.colonized)) s.exp.colonized = [];
  s.world = reviveWorld(raw.world, s.world);
  s.nav = reviveNav(raw.nav, s.nav);
  s.campaign = reviveCampaign(raw.campaign, s.campaign);
  s.frontier = reviveFrontier(raw.frontier, s.frontier, s.seed);
  s.relics = reviveRelics(raw.relics, s.relics, s);
  markDirty(s);
  return s;
}

const strList = (x: unknown, max: number): string[] =>
  Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && v.length < 64).slice(0, max) : [];
const numRec = (x: unknown): Record<string, number> => {
  const o: Record<string, number> = {};
  if (isObj(x)) for (const [k, v] of Object.entries(x)) { const n = Number(v); if (Number.isFinite(n) && n >= -1) o[k] = n; }
  return o;
};

function reviveRelics(raw: Raw, d: GameState['relics'], s: GameState): GameState['relics'] {
  if (!isObj(raw)) return d;
  const owned: GameState['relics']['owned'] = {};
  if (isObj(raw.owned)) for (const [k, v] of Object.entries(raw.owned)) {
    if (!isObj(v) || !relicExists(k)) continue;
    owned[k] = { lv: Math.max(0, Math.min(RELIC_MAX_LV, Math.floor(num(v.lv)))), found: num(v.found), where: String(v.where ?? '').slice(0, 80) };
  }
  const display: Record<string, string> = {};
  if (isObj(raw.display)) for (const [site, id] of Object.entries(raw.display)) if (typeof id === 'string' && owned[id] && s.world.sites[site]) display[site] = id;
  const history = (Array.isArray(raw.history) ? raw.history : []).filter((h: unknown) => isObj(h) && typeof h.id === 'string').slice(-120)
    .map((h: Raw) => ({ t: num(h.t), id: String(h.id), where: String(h.where ?? '').slice(0, 80), dup: h.dup === true }));
  const cd = numRec(raw.cd);
  // same key order as createRelics() (lossless round trip)
  return {
    owned,
    frags: Math.max(0, Math.floor(num(raw.frags))),
    history,
    pity: Math.max(0, Math.floor(num(raw.pity))),
    dry: Math.max(0, Math.floor(num(raw.dry))),
    display,
    cd,
    fresh: strList(raw.fresh, 12).filter((id) => owned[id] || s.artifacts.includes(id)),
  };
}

function reviveNav(raw: Raw, d: GameState['nav']): GameState['nav'] {
  if (!isObj(raw)) return d;
  const seen: Record<string, 1> = {};
  if (isObj(raw.seen)) for (const k of Object.keys(raw.seen)) seen[k] = 1;
  return { fav: strList(raw.fav, 24), recent: strList(raw.recent, 8), seen };
}

function reviveCampaign(raw: Raw, d: GameState['campaign']): GameState['campaign'] {
  if (!isObj(raw)) return d;
  return { done: numRec(raw.done), hidden: raw.hidden === true, seenCh: Math.max(0, Math.floor(num(raw.seenCh, 0))), reps: numRec(raw.reps) };
}

function reviveFrontier(raw: Raw, d: GameState['frontier'], seed: number): GameState['frontier'] {
  if (!isObj(raw)) return d;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const R = raw as Record<string, any>;
  const designs = Array.isArray(R.designs) ? R.designs.filter((x) => isObj(x) && typeof x.id === 'string' && String(x.chassis) in CHASSIS && String(x.weapon) in WEAPONS && String(x.defense) in DEFENSES)
    .slice(0, 6).map((x) => ({ id: String(x.id), name: String(x.name ?? x.id).slice(0, 24), chassis: x.chassis, weapon: x.weapon, defense: x.defense })) : [];
  const f: GameState['frontier'] = {
    ...d,
    designs: designs.length ? designs : d.designs,
    units: numRec(R.units),
    tier: numRec(R.tier),
    formation: String(R.formation) in FORMATIONS ? R.formation : 'line',
    cleared: Math.max(0, Math.floor(num(R.cleared, 0))),
    wins: Math.max(0, Math.floor(num(R.wins, 0))),
    losses: Math.max(0, Math.floor(num(R.losses, 0))),
    reports: (Array.isArray(R.reports) ? R.reports.filter(isObj).slice(0, 6) : []) as unknown as GameState['frontier']['reports'],
    op: null,
    orders: reviveOrders(R.orders),
    commander: String(R.commander) in COMMANDERS ? R.commander : 'vey',
    patrol: Math.max(0, Math.floor(num(R.patrol, 0))),
  };
  // Frontier 2.0: older saves get the drone design (if there is room)
  if (!f.designs.some((x) => x.chassis === 'drone') && f.designs.length < 6) f.designs.unshift({ ...STARTER_DESIGNS[0]! });
  for (const k of Object.keys(f.units)) f.units[k] = Math.max(0, Math.floor(f.units[k]!));
  // a running operation is saved without its replay timeline: re-simulated (deterministic)
  if (isObj(R.op) && Array.isArray(R.op.squads) && typeof R.op.seed === 'number') {
    try { f.op = restoreOp(f, R.op, seed); } catch { f.op = null; }
  }
  return f;
}

function reviveWorld(raw: Raw, d: GameState['world']): GameState['world'] {
  if (!isObj(raw)) return d;
  const w: GameState['world'] = { ...d, sites: {}, known: {}, gov: {}, prio: {}, scan: null };
  const intRec = (x: unknown, max = 1e12): Record<string, number> => {
    const o: Record<string, number> = {};
    if (isObj(x)) for (const [k, v] of Object.entries(x)) { const n = Math.max(0, Math.min(max, Math.floor(num(v)))); if (n > 0 && BLD_BY_ID[k]) o[k] = n; }
    return o;
  };
  if (isObj(raw.sites)) for (const [id, v] of Object.entries(raw.sites)) {
    if (NODE_BY_ID[id]?.level !== 'site' || !isObj(v)) continue;
    const st: SiteState = emptySite();
    st.b = intRec(v.b);
    st.lv = intRec(v.lv, 5);
    if (isObj(v.mode)) for (const [k, m] of Object.entries(v.mode)) if (BLD_BY_ID[k] && (m === 1 || m === -1)) st.mode[k] = m;
    if (isObj(v.off)) for (const k of Object.keys(v.off)) if (BLD_BY_ID[k]) st.off[k] = 1;
    st.spec = typeof v.spec === 'string' ? v.spec : null;
    if (isObj(v.infra)) for (const k of ['grid', 'logi', 'area'] as const) st.infra[k] = Math.max(0, Math.min(10, Math.floor(num(v.infra[k]))));
    w.sites[id] = st;
  }
  for (const x of SITES) if (x.home && !w.sites[x.id]) w.sites[x.id] = emptySite();
  if (isObj(raw.known)) for (const k of Object.keys(raw.known)) if (NODE_BY_ID[k]) w.known[k] = 1;
  for (const k of Object.keys(w.sites)) w.known[k] = 1;
  if (isObj(raw.gov)) for (const k of Object.keys(raw.gov)) if (NODE_BY_ID[k]) w.gov[k] = 1;
  if (isObj(raw.prio)) for (const [k, v] of Object.entries(raw.prio)) if (BLD_BY_ID[k] && (v === 1 || v === -1)) w.prio[k] = v;
  if (isObj(raw.scan) && NODE_BY_ID[raw.scan.id as string] && !w.known[raw.scan.id as string]) w.scan = { id: raw.scan.id as string, left: Math.max(0, num(raw.scan.left)), total: Math.max(1, num(raw.scan.total, 1)) };
  w.legacy = raw.legacy !== false;
  w.view = typeof raw.view === 'string' && NODE_BY_ID[raw.view] ? raw.view : d.view;
  return w;
}

function structuredCloneSafe<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

export function deserialize(json: string): GameState {
  return revive(JSON.parse(json));
}

// ---------------------------------------------------------------- validation

export interface ValidationIssue { path: string; problem: string; fixed: boolean }

/** Validates invariants and repairs what it can. */
export function validateState(s: GameState): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const r of RESOURCES) {
    const v = s.res[r.id];
    if (!(v instanceof Big)) {
      issues.push({ path: `res.${r.id}`, problem: 'kein Big-Wert', fixed: true });
      s.res[r.id] = Big.ZERO;
    } else if (!Number.isFinite(v.m) || !Number.isFinite(v.e)) {
      issues.push({ path: `res.${r.id}`, problem: 'NaN/Infinity', fixed: true });
      s.res[r.id] = Big.ZERO;
    } else if (v.isNeg()) {
      issues.push({ path: `res.${r.id}`, problem: 'negativ', fixed: true });
      s.res[r.id] = Big.ZERO;
    }
  }
  for (const [k, v] of Object.entries(s.buildings)) {
    if (!BLD_BY_ID[k]) { delete s.buildings[k]; issues.push({ path: `buildings.${k}`, problem: 'unbekanntes Gebäude', fixed: true }); }
    else if (!Number.isInteger(v) || v < 0) { s.buildings[k] = Math.max(0, Math.floor(num(v))); issues.push({ path: `buildings.${k}`, problem: 'ungültige Anzahl', fixed: true }); }
  }
  for (const k of Object.keys(s.techs)) if (!TECH_BY_ID[k]) { delete s.techs[k]; issues.push({ path: `techs.${k}`, problem: 'unbekannte Technologie', fixed: true }); }
  if (s.era < 1 || s.era > MAX_ERA || !Number.isInteger(s.era)) { s.era = Math.max(1, Math.min(MAX_ERA, Math.floor(num(s.era, 1)))); issues.push({ path: 'era', problem: 'außerhalb des Bereichs', fixed: true }); }
  for (const k of ['played', 'run'] as const) if (!Number.isFinite(s.time[k]) || s.time[k] < 0) { s.time[k] = 0; issues.push({ path: `time.${k}`, problem: 'ungültig', fixed: true }); }
  if (issues.length) markDirty(s);
  return issues;
}

// ---------------------------------------------------------------- export / import

function checksum(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

function b64encode(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function exportSave(s: GameState): string {
  const json = serialize(s);
  return `${EXPORT_PREFIX}${checksum(json)}:${b64encode(json)}`;
}

export function importSave(text: string): GameState {
  const t = text.trim();
  if (t.startsWith('{')) return deserialize(t);
  if (!t.startsWith(EXPORT_PREFIX)) throw new Error('Unbekanntes Exportformat');
  const rest = t.slice(EXPORT_PREFIX.length);
  const i = rest.indexOf(':');
  const sum = rest.slice(0, i);
  const json = b64decode(rest.slice(i + 1));
  if (checksum(json) !== sum) throw new Error('Prüfsumme stimmt nicht – Export beschädigt');
  return deserialize(json);
}
