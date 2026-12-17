/**
 * Artefakte 2.0 – finds, pity, secret conditions, reconstruction, display and
 * active abilities. All rolls are deterministic per save (seed + source + key),
 * so reloading cannot re-roll a find.
 *
 * Sources and chances (kept moderate, no extremely low drop rates):
 *   - exploration completed: 35 %, guaranteed after 3 empty rolls
 *   - Frontier: first clear of a sector always, repeat victories 6 %
 *   - expeditions: 18 %
 *   - secret conditions: Mythisch and Transzendent artefacts (fixed conditions)
 * Every 12th find without Episch-or-better is upgraded to at least Episch.
 * Duplicates turn into fragments that reconstruct owned artefacts (lv 1–3).
 */
import { Big } from '../core/bignum';
import { Rng, hashSeed } from '../core/rng';
import { NODE_BY_ID, SITES } from '../content/atlas';
import { RARITIES, RELICS, type Rarity, type RelicDef, type RelicSource } from '../content/relics';
import { computeRates } from './economy';
import { markDirty } from './modifiers';
import { frontierHooks } from './frontier';
import { worldHooks } from './world';
import { dupFrags, reconstructCost, relicDef, RELIC_MAX_LV, scaled } from './relicfx';
import { pushLog, type GameState } from './state';

export const FIND_CHANCE: Record<Exclude<RelicSource, 'any' | 'secret'>, number> = { scan: 0.35, frontier: 0.06, expedition: 0.18 };
export const DRY_PITY = 3;
export const RARITY_PITY = 12;
/** share of random finds that are procedural one-offs instead of catalogue entries */
export const PROC_SHARE = 0.04;

export interface FindResult { id: string; dup: boolean; frags: number }

const maxEra = (s: GameState) => Math.max(s.era, s.stats.maxEra);

/** catalogue artefacts that can drop from a source at the player's progress */
export function pool(s: GameState, source: RelicSource): RelicDef[] {
  const e = maxEra(s) + 1;
  return RELICS.filter((r) => r.source !== 'secret' && (r.source === source || r.source === 'any') && r.era <= e);
}

function award(s: GameState, id: string, where: string): FindResult {
  const R = s.relics;
  const d = relicDef(id)!;
  const own = R.owned[id];
  let res: FindResult;
  if (own) {
    const f = dupFrags(d.rarity);
    R.frags += f;
    res = { id, dup: true, frags: f };
  } else {
    R.owned[id] = { lv: 0, found: s.time.played, where };
    res = { id, dup: false, frags: 0 };
  }
  R.history.push({ t: s.time.played, id, where, dup: res.dup });
  if (R.history.length > 120) R.history.splice(0, R.history.length - 120);
  if (!res.dup) { R.fresh.push(id); if (R.fresh.length > 12) R.fresh.shift(); }
  pushLog(s, 'expedition', res.dup
    ? `Artefakt erneut gefunden: ${d.name} – ${res.frags} Fragmente`
    : `Artefakt gefunden (${RARITIES[d.rarity].name}): ${d.name} – ${where}`);
  markDirty(s);
  return res;
}

/** pick a rarity by weight among those present in the pool, honouring the rarity pity */
function pickRarity(r: Rng, present: Set<number>, forceEpic: boolean): number {
  const opts = RARITIES.filter((x) => present.has(x.id) && (!forceEpic || x.id >= 3));
  const list = opts.length ? opts : RARITIES.filter((x) => present.has(x.id));
  let tot = 0;
  for (const x of list) tot += x.weight;
  let v = r.next() * tot;
  for (const x of list) { v -= x.weight; if (v <= 0) return x.id; }
  return list[list.length - 1]!.id;
}

/**
 * One find roll. `key` makes the roll unique (site id, sector, expedition index…).
 * Returns null when nothing is found.
 */
export function rollFind(s: GameState, source: Exclude<RelicSource, 'any' | 'secret'>, key: string, where: string, guaranteed = false): FindResult | null {
  const R = s.relics;
  const r = new Rng(hashSeed(`${s.seed}:relic:${source}:${key}:${R.history.length}`));
  const hit = guaranteed || R.dry >= DRY_PITY || r.chance(FIND_CHANCE[source]);
  if (!hit) { R.dry++; return null; }
  R.dry = 0;
  const p = pool(s, source);
  if (!p.length) return null;
  const forceEpic = R.pity >= RARITY_PITY - 1;
  // procedural one-off
  if (!forceEpic && maxEra(s) >= 3 && r.chance(PROC_SHARE)) {
    const id = 'p' + (hashSeed(`${s.seed}:proc:${key}:${R.history.length}`) >>> 0).toString(16).padStart(8, '0');
    const d = relicDef(id)!;
    R.pity = d.rarity >= 3 ? 0 : R.pity + 1;
    return award(s, id, where);
  }
  const rar = pickRarity(r, new Set(p.map((x) => x.rarity)), forceEpic);
  const same = p.filter((x) => x.rarity === rar);
  const fresh = same.filter((x) => !R.owned[x.id]);
  // prefer new artefacts; duplicates only once all of a rarity are owned
  const d = r.pick(fresh.length ? fresh : same);
  R.pity = rar >= 3 ? 0 : R.pity + 1;
  return award(s, d.id, where);
}

// ------------------------------------------------------------------ hooks

export function onScanDone(s: GameState, siteId: string): FindResult | null {
  return rollFind(s, 'scan', siteId, `Erkundung: ${NODE_BY_ID[siteId]?.name ?? siteId}`);
}

export function onFrontierWin(s: GameState, sector: number, first: boolean, kind: string): FindResult | null {
  return rollFind(s, 'frontier', `${kind}:${sector}:${first ? 'first' : s.frontier.wins}`, `Frontier, Sektor ${sector}`, first && kind === 'battle');
}

export function onExpedition(s: GameState, index: number, system: string): FindResult | null {
  return rollFind(s, 'expedition', `exp:${index}`, `Expedition: ${system}`);
}

worldHooks.onScanDone = (s, id) => { onScanDone(s, id); };
frontierHooks.onWin = (s, sector, first, kind) => {
  const f = onFrontierWin(s, sector, first, kind);
  if (!f) return null;
  const d = relicDef(f.id)!;
  return f.dup ? `${d.name} (${f.frags} Fragmente)` : `Artefakt: ${d.name}`;
};

// ------------------------------------------------------------------ secrets

export const SECRET_CHECKS: Record<string, (s: GameState) => boolean> = {
  r_genesis_core: (s) => Object.values(s.world.sites).some((st) => (st.b.spark_cell ?? 0) >= 100),
  r_chronos_compass: (s) => s.time.played >= 36000,
  r_cartographer: (s) => !!s.secrets.zoom,
  r_frontier_standard: (s) => s.frontier.cleared >= 10,
  r_infinity_heart: (s) => s.prestige.infinity.count >= 1,
  r_twelve_crown: (s) => s.stats.maxEra >= 12,
};

export function checkSecrets(s: GameState): FindResult[] {
  const out: FindResult[] = [];
  for (const [id, f] of Object.entries(SECRET_CHECKS)) {
    if (s.relics.owned[id]) continue;
    if (f(s)) out.push(award(s, id, 'Geheime Bedingung erfüllt'));
  }
  return out;
}

// ------------------------------------------------------------------ tick

let secretAcc = new WeakMap<GameState, number>();
export function tickRelics(s: GameState, dt: number): void {
  const cd = s.relics.cd;
  for (const k of Object.keys(cd)) {
    cd[k] = cd[k]! - dt;
    if (cd[k]! <= 0) delete cd[k];
  }
  const a = (secretAcc.get(s) ?? 0) + dt;
  if (a >= 5) { secretAcc.set(s, 0); checkSecrets(s); } else secretAcc.set(s, a);
}
/** test helper */
export function resetRelicTimers(): void { secretAcc = new WeakMap(); }

// ------------------------------------------------------------------ reconstruction & display

export function canReconstruct(s: GameState, id: string): { ok: boolean; cost: number; why?: string } {
  const o = s.relics.owned[id];
  const d = relicDef(id);
  if (!o || !d) return { ok: false, cost: 0, why: 'Nicht im Besitz.' };
  if (o.lv >= RELIC_MAX_LV) return { ok: false, cost: 0, why: 'Vollständig rekonstruiert.' };
  const cost = reconstructCost(d.rarity, o.lv);
  if (s.relics.frags < cost) return { ok: false, cost, why: `Benötigt ${cost} Fragmente.` };
  return { ok: true, cost };
}

export function reconstruct(s: GameState, id: string): boolean {
  const c = canReconstruct(s, id);
  if (!c.ok) return false;
  s.relics.frags -= c.cost;
  s.relics.owned[id]!.lv++;
  pushLog(s, 'system', `Artefakt rekonstruiert: ${relicDef(id)!.name} (Stufe ${s.relics.owned[id]!.lv})`);
  markDirty(s);
  return true;
}

export function hasSiteFx(id: string): boolean {
  return !!relicDef(id)?.fx.some((f) => f.k === 'site');
}

/** display an artefact at an opened site (one per site; moving it frees the old place) */
export function display(s: GameState, id: string, siteId: string | null): boolean {
  const R = s.relics;
  if (!R.owned[id]) return false;
  for (const [k, v] of Object.entries(R.display)) if (v === id) delete R.display[k];
  if (siteId) {
    if (!s.world.sites[siteId]) return false;
    R.display[siteId] = id;
  }
  markDirty(s);
  return true;
}

export function displayedAt(s: GameState, id: string): string | null {
  for (const [k, v] of Object.entries(s.relics.display)) if (v === id) return k;
  return null;
}

// ------------------------------------------------------------------ abilities

export interface AbilityInfo { a: string; cd: number; v?: number; left: number; usable: boolean; why?: string }

export function abilityOf(s: GameState, id: string): AbilityInfo | null {
  const d = relicDef(id);
  const o = s.relics.owned[id];
  const f0 = d?.fx.find((f) => f.k === 'ability');
  if (!d || !f0 || f0.k !== 'ability') return null;
  const f = scaled(f0, o?.lv ?? 0) as typeof f0;
  const left = s.relics.cd[id] ?? 0;
  let why: string | undefined;
  if (!o) why = 'Nicht im Besitz.';
  else if (left > 0) why = 'Lädt auf.';
  else if (f.a === 'scan' && !s.world.scan) why = 'Keine Erkundung läuft.';
  else if (f.a === 'warp' && !s.frontier.op) why = 'Kein Frontier-Einsatz läuft.';
  else if (f.a === 'reveal' && !revealTarget(s)) why = 'Kein unerforschter Standort in Reichweite.';
  return { a: f.a, cd: f.cd, v: f.v, left, usable: !why, why };
}

function revealTarget(s: GameState): string | null {
  const scanning = s.world.scan?.id;
  const t = SITES.filter((n) => !s.world.known[n.id] && n.id !== scanning && n.era <= s.era).sort((a, b) => a.era - b.era || (a.open?.i ?? 0) - (b.open?.i ?? 0));
  return t[0]?.id ?? null;
}

/** use an artefact's ability; returns a short description of the effect, or null */
export function useAbility(s: GameState, id: string): string | null {
  const info = abilityOf(s, id);
  if (!info || !info.usable) return null;
  let text = '';
  switch (info.a) {
    case 'harvest': {
      const rates = computeRates(s, 1);
      const sec = info.v ?? 600;
      let n = 0;
      for (const [r, v] of Object.entries(rates.net)) {
        if (!v.gt(0)) continue;
        const cap = rates.caps[r];
        let nv = (s.res[r] ?? Big.ZERO).add(v.mul(sec));
        if (cap && nv.gt(cap)) nv = cap;
        s.res[r] = nv;
        n++;
      }
      text = `${Math.round(sec / 60)} min Produktion sofort erhalten (${n} Ressourcen)`;
      break;
    }
    case 'scan':
      s.world.scan!.left = 0;
      text = 'Erkundung abgeschlossen';
      break;
    case 'warp':
      s.frontier.op!.end = s.time.played;
      text = 'Frontier-Einsatz sofort beendet';
      break;
    case 'storm': {
      const min = info.v ?? 10;
      s.temps = s.temps.filter((t) => t.id !== 'relic_storm');
      s.temps.push({ id: 'relic_storm', label: `Artefakt: ${relicDef(id)!.name}`, effects: [{ t: 'prodMul', target: 'all', v: 1.5 }], remaining: min * 60 });
      text = `Produktion +50 % für ${min} min`;
      break;
    }
    case 'reveal': {
      const t = revealTarget(s)!;
      s.world.known[t] = 1;
      text = `Standort vermessen: ${NODE_BY_ID[t]?.name ?? t}`;
      break;
    }
  }
  s.relics.cd[id] = info.cd;
  pushLog(s, 'system', `${relicDef(id)!.name}: ${text}`);
  markDirty(s);
  return text;
}

export function rarityName(r: Rarity | number): string { return RARITIES[r]?.name ?? '?'; }
