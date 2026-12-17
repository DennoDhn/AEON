/**
 * Core simulation step. Deterministic for a given state + dt sequence
 * (all randomness flows through state.rng). Independent of rendering.
 */
import { Big } from '../core/bignum';
import { LAYERS } from '../content/prestige';
import { PRODUCIBLE } from '../content/resources';
import { checkAchievements } from './achievements';
import { tickAutomation, type AutoReport } from './automation';
import { computeRates } from './economy';
import { tickEvents, tickTemps } from './events';
import { tickExpeditions, type ExpeditionReport } from './expeditions';
import { finish, reportText } from './frontier';
import { getMods, hasFeature, markDirty } from './modifiers';
import { checkChallenge } from './prestige';
import { pushLog, type AbilityId, type GameState } from './state';
import { tickWorld } from './world';
import { tickRelics } from './relics';

/** Runtime-only accumulators (not saved). */
const acc = new WeakMap<GameState, { auto: number; ach: number }>();

export interface TickOptions {
  automation?: boolean;
  reports?: { expeditions: ExpeditionReport[]; auto: AutoReport; achievements: string[] };
  now?: number;
}

export function tick(s: GameState, dt: number, opts: TickOptions = {}): void {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  const m = getMods(s);
  const rates = computeRates(s, dt, m);
  for (const r of PRODUCIBLE) {
    const p = rates.prod[r.id];
    const c = rates.cons[r.id];
    if (!p && !c) continue;
    let v = s.res[r.id] ?? Big.ZERO;
    if (p) {
      const gained = p.mul(dt);
      v = v.add(gained);
      s.runTotal[r.id] = (s.runTotal[r.id] ?? Big.ZERO).add(gained);
      s.allTotal[r.id] = (s.allTotal[r.id] ?? Big.ZERO).add(gained);
    }
    if (c) v = v.sub(c.mul(dt));
    v = v.clamp0();
    const cap = rates.caps[r.id];
    if (cap && v.gt(cap)) v = cap;
    s.res[r.id] = v;
  }
  const value = rates.valueRate.mul(dt);
  for (const l of LAYERS) {
    s.layerValue[l.id] = s.layerValue[l.id].add(value);
    s.time.layer[l.id] += dt;
  }
  s.time.played += dt;
  s.time.run += dt;
  // abilities
  for (const a of Object.values(s.abilities)) {
    if (a.active > 0) {
      a.active = Math.max(0, a.active - dt);
    }
    if (a.cd > 0) a.cd = Math.max(0, a.cd - dt);
  }
  tickTemps(s, dt);
  tickEvents(s, dt);
  tickExpeditions(s, dt, opts.reports?.expeditions);
  // Frontier: an operation ends by game time (also during offline catch-up)
  if (s.frontier.op && s.time.played >= s.frontier.op.end) {
    const r = finish(s);
    if (r) pushLog(s, 'expedition', reportText(r));
  }
  tickWorld(s, dt);
  tickRelics(s, dt);
  checkChallenge(s);
  let a = acc.get(s);
  if (!a) { a = { auto: 0, ach: 0 }; acc.set(s, a); }
  a.auto += dt;
  a.ach += dt;
  // fixed 1 s cadence independent of the step size (carry the remainder;
  // steps longer than 1 s run automation once per step)
  if (opts.automation !== false && a.auto >= 1) {
    a.auto = a.auto >= 2 ? 0 : a.auto - 1;
    s.stats.automationRuns = (s.stats.automationRuns ?? 0) + 1;
    tickAutomation(s, { useAbility: (id) => useAbility(s, id) }, opts.reports?.auto);
  }
  if (a.ach >= 2) {
    a.ach = a.ach >= 4 ? 0 : a.ach - 2;
    const fresh = checkAchievements(s, opts.now);
    opts.reports?.achievements.push(...fresh);
  }
}

// ---------------------------------------------------------------- actions

export function clickValue(s: GameState): Big {
  const m = getMods(s);
  if (m.rules.noClick) return Big.ZERO;
  const rates = computeRates(s, 1, m);
  const base = Big.pow10(m.clickLog);
  const pct = (rates.prod.energy ?? Big.ZERO).mul(m.clickPct);
  return base.add(pct);
}

export function click(s: GameState): Big {
  const v = clickValue(s);
  if (v.isZero()) return v;
  s.res.energy = (s.res.energy ?? Big.ZERO).add(v);
  s.allTotal.energy = (s.allTotal.energy ?? Big.ZERO).add(v);
  s.runTotal.energy = (s.runTotal.energy ?? Big.ZERO).add(v);
  s.stats.clicks++;
  return v;
}

export const ABILITIES: Record<AbilityId, { name: string; desc: string; cd: number; duration: number; feature: 'overdrive' | 'surge' | 'timewarp' }> = {
  overdrive: { name: 'Overdrive', desc: 'Gesamte Produktion ×3 für 30 s.', cd: 300, duration: 30, feature: 'overdrive' },
  surge: { name: 'Erkenntnisschub', desc: 'Sofort 120 s Forschungsdatenproduktion.', cd: 600, duration: 0, feature: 'surge' },
  timewarp: { name: 'Zeitsprung', desc: 'Verbraucht 50 % der temporalen Energie und simuliert bis zu 15 min (mit Verbesserungen mehr) Produktion sofort.', cd: 1800, duration: 0, feature: 'timewarp' },
};

export function abilityReady(s: GameState, id: AbilityId): boolean {
  const m = getMods(s);
  if (m.rules.noClick) return false;
  if (!hasFeature(s, ABILITIES[id].feature)) return false;
  if (s.abilities[id].cd > 0) return false;
  if (id === 'timewarp') {
    const t = s.res.temporal ?? Big.ZERO;
    return t.gt(0);
  }
  return true;
}

/** Returns number of warped seconds for timewarp, else 0. */
export function useAbility(s: GameState, id: AbilityId, simulate?: (seconds: number) => void): number {
  if (!abilityReady(s, id)) return 0;
  const m = getMods(s);
  const def = ABILITIES[id];
  s.abilities[id].cd = def.cd;
  if (id === 'overdrive') {
    s.abilities.overdrive.active = def.duration;
    markDirty(s);
    return 0;
  }
  if (id === 'surge') {
    const rates = computeRates(s, 1, m);
    const g = (rates.prod.data ?? Big.ZERO).mul(120 * m.ability);
    s.res.data = (s.res.data ?? Big.ZERO).add(g);
    return 0;
  }
  // timewarp
  const temporal = s.res.temporal ?? Big.ZERO;
  const cap = computeRates(s, 1, m).caps.temporal ?? temporal;
  const spend = temporal.mul(0.5);
  const frac = cap.isZero() ? 0 : Math.min(1, spend.div(cap).toNumber() * 2);
  s.res.temporal = temporal.sub(spend);
  const seconds = Math.min(2 * 3600, 900 * frac * Math.sqrt(m.ability));
  if (simulate && seconds > 0) simulate(seconds);
  return seconds;
}
