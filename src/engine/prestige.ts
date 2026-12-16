/**
 * Prestige engine: gain formulas, reset scopes and challenge entry.
 */
import { Big } from '../core/bignum';
import { resetWorldRun } from './world';
import { BUILDINGS } from '../content/buildings';
import { CHALLENGE_BY_ID, CHALLENGE_GOALS } from '../content/challenges';
import { ERAS, MAX_ERA } from '../content/eras';
import { LAYERS, LAYER_BY_ID, REALITY_BY_ID, type LayerId } from '../content/prestige';
import { RESOURCES } from '../content/resources';
import { TECHS } from '../content/techs';
import { getMods, markDirty } from './modifiers';
import { emptyLayerRecord, pushLog, zeroRes, type GameState } from './state';

/** Omega threshold: Existenzenergie needed to perform Infinity. */
export const INFINITY_LIMIT = Big.raw(1, 18);
/** Head-start upgrades can never skip past this era. */
const START_ERA_CAP = 10;

export function isLayerUnlocked(s: GameState, id: LayerId): boolean {
  const l = LAYER_BY_ID[id];
  if (id === 'infinity') return (s.res.existence ?? Big.ZERO).gte(INFINITY_LIMIT) || s.prestige.infinity.count > 0;
  return s.stats.maxEra >= l.unlockEra || s.prestige[id].count > 0;
}

/** Holding the next layer's currency boosts this layer's gain (log-linear). */
export const CROSS_LAYER_GAIN = 0.1;
export const IP_GAIN = 0.15;
/** Upgrade cost exponent grows super-linearly: lvl·log(g)·(1 + lvl/UPGRADE_SQ). */
export const UPGRADE_SQ = 12;

export function prestigeMultiplierLog(s: GameState, id: LayerId): number {
  const m = getMods(s);
  let L = (m.prestige.get(id) ?? 0) + (m.prestige.get('all') ?? 0);
  const ord = LAYER_BY_ID[id].order;
  for (const l of LAYERS) {
    if (l.order === ord + 1 && l.id !== 'infinity') L += CROSS_LAYER_GAIN * Big.ONE.add(s.res[l.currency] ?? Big.ZERO).log10();
  }
  if (id !== 'infinity') L += IP_GAIN * Big.ONE.add(s.res.ip ?? Big.ZERO).log10();
  const reality = REALITY_BY_ID[s.reality];
  if (id === 'reality' && reality) L += Math.log10(reality.shardMul);
  return L;
}

/** Currency gained if the layer were reset now. */
export function prestigeGain(s: GameState, id: LayerId): Big {
  const l = LAYER_BY_ID[id];
  if (s.era < l.unlockEra && id !== 'infinity') return Big.ZERO;
  if (id === 'infinity' && (s.res.existence ?? Big.ZERO).lt(INFINITY_LIMIT)) return Big.ZERO;
  const lv = s.layerValue[id].log10();
  if (!Number.isFinite(lv)) return Big.ZERO;
  const x = (lv - l.threshold) / l.div;
  if (x < 1) return Big.ZERO;
  const gainLog = l.power * Math.log10(x) + prestigeMultiplierLog(s, id);
  return Big.pow10(gainLog).floor();
}

/** Value needed for the next whole unit of currency (for UI). */
export function nextGainAt(s: GameState, id: LayerId): Big {
  const l = LAYER_BY_ID[id];
  const target = prestigeGain(s, id).add(1);
  const x = Math.pow(10, (target.log10() - prestigeMultiplierLog(s, id)) / l.power);
  return Big.pow10(l.threshold + l.div * Math.max(1, x));
}

function keepUpgrades(s: GameState, layer: LayerId): boolean {
  if ((s.prestige.infinity.upgrades.i_memory ?? 0) > 0) return true;
  if (layer === 'rebirth') return (s.prestige.ascension.upgrades.a_keep_echo ?? 0) > 0;
  if (layer === 'ascension') return (s.prestige.singularity.upgrades.s_keep_spark ?? 0) > 0;
  if (layer === 'singularity') return (s.prestige.reality.upgrades.x_keep_const ?? 0) > 0;
  return false;
}

export interface PrestigeOpts {
  challenge?: { id: string; tier: number };
  reality?: string;
  force?: boolean;
}

export function performPrestige(s: GameState, id: LayerId, opts: PrestigeOpts = {}): boolean {
  const l = LAYER_BY_ID[id];
  const gain = prestigeGain(s, id);
  if (!opts.force && !opts.challenge && gain.lt(1)) return false;
  if (!isLayerUnlocked(s, id) && !opts.force) return false;
  // challenge bookkeeping: leaving an active challenge ends it
  if (s.challenge.active && !opts.challenge) {
    pushLog(s, 'challenge', `Herausforderung verlassen: ${CHALLENGE_BY_ID[s.challenge.active]?.name ?? ''}`);
    s.challenge.active = null;
  }
  const ps = s.prestige[id];
  s.res[l.currency] = (s.res[l.currency] ?? Big.ZERO).add(gain);
  ps.total = ps.total.add(gain);
  ps.best = ps.best.max(gain);
  ps.count++;
  const runTime = s.time.layer[id];
  if (gain.gte(1) && (s.stats.bestRun[id] === 0 || runTime < s.stats.bestRun[id])) s.stats.bestRun[id] = runTime;
  ps.lastTime = s.time.played;
  // deeper resets
  for (const lower of LAYERS) {
    if (lower.order >= l.order) continue;
    const keep = keepUpgrades(s, lower.id);
    s.res[lower.currency] = Big.ZERO;
    if (!keep) s.prestige[lower.id].upgrades = {};
  }
  for (const other of LAYERS) {
    if (other.order <= l.order) {
      s.layerValue[other.id] = Big.ZERO;
      s.time.layer[other.id] = 0;
    }
  }
  if (id === 'reality') s.reality = opts.reality && REALITY_BY_ID[opts.reality] ? opts.reality : 'prime';
  if (id === 'infinity') s.reality = 'prime';
  resetRun(s, opts.challenge ?? null);
  pushLog(s, 'prestige', `${l.name}: +${gain.toString()} ${RESOURCES.find((r) => r.id === l.currency)!.name}`);
  return true;
}

/** Reset the current run and apply all starting bonuses. */
export function resetRun(s: GameState, challenge: { id: string; tier: number } | null): void {
  const meta = new Set(RESOURCES.filter((r) => r.meta).map((r) => r.id));
  const keepMeta: Record<string, Big> = {};
  for (const id of meta) keepMeta[id] = s.res[id] ?? Big.ZERO;
  s.res = { ...zeroRes(), ...keepMeta };
  s.runTotal = zeroRes();
  s.buildings = {};
  s.paused = {};
  resetWorldRun(s);
  s.auto.goalPaused = [];
  s.techs = {};
  s.projects = {};
  s.temps = [];
  s.events.active = null;
  s.events.next = 120;
  s.exp.active = [];
  s.exp.colonized = [];
  s.abilities = { overdrive: { active: 0, cd: 0 }, surge: { active: 0, cd: 0 }, timewarp: { active: 0, cd: 0 } };
  s.time.run = 0;
  s.challenge.active = challenge ? challenge.id : null;
  s.challenge.tier = challenge ? challenge.tier : 0;
  s.era = 1;
  markDirty(s);
  const m = getMods(s);
  // starting era (head start)
  let startEra = Math.round(m.startEra);
  startEra = Math.max(1, Math.min(startEra, START_ERA_CAP, MAX_ERA - 1));
  if (challenge) startEra = 1;
  s.res.energy = Big.fromNumber(10);
  for (const [r, v] of m.startRes) s.res[r] = (s.res[r] ?? Big.ZERO).add(v);
  if (startEra > 1) applyHeadStart(s, startEra);
  markDirty(s);
}

function applyHeadStart(s: GameState, era: number): void {
  for (const t of TECHS) {
    if (t.era < era && (t.kind === 'unlock' || t.id.startsWith('era_gate'))) s.techs[t.id] = 1;
    if (t.id === `era_gate_${era}`) s.techs[t.id] = 1;
  }
  for (const b of BUILDINGS) if (b.era < era && (b.kind === 'producer' || b.kind === 'converter')) s.buildings[b.id] = 15;
  for (let e = 1; e < era; e++) {
    for (const [r, a] of Object.entries(ERAS[e - 1]!.advance)) s.res[r] = (s.res[r] ?? Big.ZERO).add(a * 3);
  }
  s.era = era;
  if (era > s.stats.maxEra) s.stats.maxEra = era;
}

// ---------------------------------------------------------------- challenges

export function canEnterChallenge(s: GameState, id: string, tier: number): boolean {
  if (!getMods(s).features.has('challenges')) return false;
  if (!CHALLENGE_BY_ID[id]) return false;
  if (tier < 0 || tier >= CHALLENGE_GOALS.length) return false;
  return (s.challenge.completed[id] ?? 0) >= tier;
}

export function enterChallenge(s: GameState, id: string, tier: number): boolean {
  if (!canEnterChallenge(s, id, tier)) return false;
  performPrestige(s, 'rebirth', { challenge: { id, tier }, force: true });
  pushLog(s, 'challenge', `Herausforderung begonnen: ${CHALLENGE_BY_ID[id]!.name} (Stufe ${tier + 1})`);
  return true;
}

/** Leave the active challenge: resets the run like a rebirth (any echo gain is still granted). */
export function abandonChallenge(s: GameState): boolean {
  if (!s.challenge.active) return false;
  return performPrestige(s, 'rebirth', { force: true });
}

export function checkChallenge(s: GameState): void {
  const id = s.challenge.active;
  if (!id) return;
  const c = CHALLENGE_BY_ID[id];
  if (!c) {
    s.challenge.active = null;
    return;
  }
  const tier = s.challenge.tier;
  const rules = c.rules(tier);
  if (s.era >= CHALLENGE_GOALS[tier]!) {
    s.challenge.completed[id] = Math.max(s.challenge.completed[id] ?? 0, tier + 1);
    s.challenge.active = null;
    markDirty(s);
    pushLog(s, 'challenge', `Herausforderung gemeistert: ${c.name} (Stufe ${tier + 1}) – ${c.rewardText}`);
  } else if (rules.timeLimit && s.time.run > rules.timeLimit) {
    s.challenge.active = null;
    markDirty(s);
    pushLog(s, 'challenge', `Herausforderung gescheitert (Zeitlimit): ${c.name}`);
  }
}

export function challengeTiersDone(s: GameState): number {
  return Object.values(s.challenge.completed).reduce((a, b) => a + b, 0);
}

export function emptyPrestige() {
  return emptyLayerRecord(() => ({ count: 0, upgrades: {} as Record<string, number>, best: Big.ZERO, total: Big.ZERO, lastTime: 0 }));
}

// ---------------------------------------------------------------- shop

export function upgradeCost(layer: LayerId, upId: string, lvl: number): Big {
  const u = LAYER_BY_ID[layer].upgrades.find((x) => x.id === upId)!;
  return Big.fromNumber(u.baseCost).mul(Big.pow10(lvl * Math.log10(Math.max(1.01, u.costGrowth)) * (1 + lvl / UPGRADE_SQ))).floor().max(1);
}

export function buyUpgrade(s: GameState, layer: LayerId, upId: string): boolean {
  const l = LAYER_BY_ID[layer];
  const u = l.upgrades.find((x) => x.id === upId);
  if (!u) return false;
  const lvl = s.prestige[layer].upgrades[upId] ?? 0;
  if (lvl >= u.maxLevel) return false;
  const cost = upgradeCost(layer, upId, lvl);
  const have = s.res[l.currency] ?? Big.ZERO;
  if (have.lt(cost)) return false;
  s.res[l.currency] = have.sub(cost);
  s.prestige[layer].upgrades[upId] = lvl + 1;
  markDirty(s);
  return true;
}
