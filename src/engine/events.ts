/**
 * Event system: schedules events using the deterministic state RNG and
 * resolves player decisions into concrete outcomes.
 */
import { Big } from '../core/bignum';
import { Rng } from '../core/rng';
import { EVENTS, EVENT_BY_ID, type Outcome } from '../content/events';
import { RES_BY_ID } from '../content/resources';
import type { Effect } from '../content/effects';
import { computeRates, mainResource } from './economy';
import { getMods, markDirty } from './modifiers';
import { pushLog, type GameState } from './state';

export const EVENT_TTL = 150;

export function withRng<T>(s: GameState, f: (r: Rng) => T): T {
  const r = new Rng(s.rng);
  const out = f(r);
  s.rng = r.state;
  return out;
}

export function eventLuck(s: GameState): number {
  const m = getMods(s);
  const prob = Math.min(1.5, (s.buildings.probability_engine ?? 0) * 0.03);
  return m.eventLuck * (1 + prob);
}

export function tickEvents(s: GameState, dt: number): void {
  const ev = s.events;
  if (ev.active) {
    ev.active.ttl -= dt;
    if (ev.active.ttl <= 0) resolveEvent(s, 0, true);
    return;
  }
  ev.next -= dt * Math.min(3, Math.sqrt(eventLuck(s)));
  if (ev.next > 0) return;
  const pool = EVENTS.filter((e) => s.era >= e.minEra && (e.maxEra === undefined || s.era <= e.maxEra));
  if (!pool.length) return;
  withRng(s, (r) => {
    const total = pool.reduce((a, e) => a + e.weight, 0);
    let x = r.next() * total;
    let pick = pool[0]!;
    for (const e of pool) {
      x -= e.weight;
      if (x <= 0) { pick = e; break; }
    }
    ev.active = { id: pick.id, ttl: EVENT_TTL };
    ev.next = r.range(240, 480);
  });
  s.stats.eventsSeen++;
}

function resolveRes(s: GameState, res: string): string {
  const id = res === 'main' ? mainResource(s.era) : res;
  return RES_BY_ID[id] && RES_BY_ID[id]!.era <= s.era ? id : mainResource(s.era);
}

export interface EventResult { text: string[]; won: boolean | null }

function applyOutcomes(s: GameState, outs: Outcome[], result: EventResult): void {
  const luck = eventLuck(s);
  for (const o of outs) {
    if (o.k === 'grant' || o.k === 'pay') {
      const res = resolveRes(s, o.res);
      const rates = computeRates(s, 1);
      let rate = (rates.prod[res] ?? Big.ZERO).max(rates.net[res] ?? Big.ZERO);
      if (rate.lte(0)) rate = (s.res[res] ?? Big.ZERO).mul(0.01).max(1);
      if (o.k === 'grant') {
        const amt = rate.mul(o.seconds * luck);
        s.res[res] = (s.res[res] ?? Big.ZERO).add(amt);
        result.text.push(`+${amt.toString().slice(0, 10)} ${RES_BY_ID[res]!.name}`);
      } else {
        const amt = rate.mul(o.seconds).min(s.res[res] ?? Big.ZERO);
        s.res[res] = (s.res[res] ?? Big.ZERO).sub(amt).clamp0();
        result.text.push(`−${RES_BY_ID[res]!.name}`);
      }
    } else if (o.k === 'temp') {
      const effects: Effect[] = o.effects.map((e) => (e.t === 'prodMul' && e.target === 'era:current' ? { ...e, target: `era:${s.era}` } : e));
      s.temps.push({ id: `${o.label}-${s.time.played}`, label: o.label, effects, remaining: o.duration * Math.sqrt(luck) });
      markDirty(s);
      result.text.push(o.label);
    } else if (o.k === 'chance') {
      const p = Math.min(0.95, o.p * (1 + (luck - 1) * 0.15));
      const win = withRng(s, (r) => r.next() < p);
      result.won = win;
      applyOutcomes(s, win ? o.win : o.lose, result);
    }
  }
}

export function resolveEvent(s: GameState, choice: number, auto = false): EventResult | null {
  const act = s.events.active;
  if (!act) return null;
  const def = EVENT_BY_ID[act.id];
  s.events.active = null;
  if (!def) return null;
  const c = def.choices[Math.max(0, Math.min(def.choices.length - 1, choice))]!;
  const result: EventResult = { text: [], won: null };
  applyOutcomes(s, c.outcomes, result);
  if (!auto) {
    s.events.decided++;
    if (result.won === true) s.events.streak++;
    else if (result.won === false) s.events.streak = 0;
    if (s.events.streak >= 5) s.secrets.risk = 1;
  }
  pushLog(s, 'event', `${def.name}: ${c.label}${auto ? ' (automatisch)' : ''}${result.won === null ? '' : result.won ? ' – Erfolg' : ' – Fehlschlag'}`);
  return result;
}

export function tickTemps(s: GameState, dt: number): void {
  if (!s.temps.length) return;
  let changed = false;
  for (const t of s.temps) t.remaining -= dt;
  const before = s.temps.length;
  s.temps = s.temps.filter((t) => t.remaining > 0);
  if (s.temps.length !== before) changed = true;
  if (changed) markDirty(s);
}
