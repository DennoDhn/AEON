/**
 * Offline engine: replays absence time with the full simulation (production,
 * bottlenecks, caps, automation, research queue, expeditions, events with
 * default decisions) in adaptive steps. Not a simple rate × time multiply.
 */
import { Big } from '../core/bignum';
import { PRODUCIBLE, RESOURCES } from '../content/resources';
import type { AutoReport } from './automation';
import type { ExpeditionReport } from './expeditions';
import { tick } from './sim';
import type { GameState } from './state';

export interface OfflineSummary {
  seconds: number;
  steps: number;
  gained: Record<string, Big>;
  researched: string[];
  bought: Record<string, number>;
  expeditions: ExpeditionReport[];
  events: string[];
  achievements: string[];
  prestiged: string[];
  eraBefore: number;
  eraAfter: number;
  wallMs: number;
}

export interface OfflineOptions {
  maxSteps?: number;
  onProgress?: (fraction: number) => void;
  now?: number;
}

/** Step plan: fine resolution first (where state changes fastest), then coarser. */
export function stepPlan(seconds: number, maxSteps = 2400): number[] {
  if (seconds <= 0) return [];
  if (seconds <= maxSteps * 0.5) {
    const n = Math.max(1, Math.ceil(seconds / 0.5));
    return new Array(n).fill(seconds / n);
  }
  // geometric growth of step sizes: sum = seconds, n = maxSteps
  const n = maxSteps;
  let lo = 1, hi = 1.01;
  const sumFor = (r: number) => (Math.abs(r - 1) < 1e-12 ? n * 0.5 : (0.5 * (Math.pow(r, n) - 1)) / (r - 1));
  while (sumFor(hi) < seconds) hi = 1 + (hi - 1) * 2;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (sumFor(mid) < seconds) lo = mid; else hi = mid;
  }
  const out: number[] = [];
  let st = 0.5;
  let total = 0;
  for (let i = 0; i < n; i++) {
    out.push(st);
    total += st;
    st *= hi;
  }
  const scale = seconds / total;
  return out.map((x) => x * scale);
}

export function simulateOffline(s: GameState, seconds: number, opts: OfflineOptions = {}): OfflineSummary {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const before: Record<string, Big> = {};
  for (const r of RESOURCES) before[r.id] = s.res[r.id] ?? Big.ZERO;
  const logStart = s.log.length;
  const eraBefore = s.era;
  const reports = { expeditions: [] as ExpeditionReport[], auto: { bought: {}, researched: [], prestiged: [] } as AutoReport, achievements: [] as string[] };
  const plan = stepPlan(Math.max(0, seconds), opts.maxSteps);
  for (let i = 0; i < plan.length; i++) {
    tick(s, plan[i]!, { reports, now: opts.now });
    if (opts.onProgress && i % 100 === 0) opts.onProgress(i / plan.length);
  }
  const gained: Record<string, Big> = {};
  for (const r of RESOURCES) {
    const d = (s.res[r.id] ?? Big.ZERO).sub(before[r.id]!);
    if (!d.isZero()) gained[r.id] = d;
  }
  void PRODUCIBLE;
  const events = s.log.slice(logStart).filter((l) => l.kind === 'event').map((l) => l.text);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    seconds, steps: plan.length, gained, researched: reports.auto.researched, bought: reports.auto.bought,
    expeditions: reports.expeditions, events, achievements: reports.achievements, prestiged: reports.auto.prestiged,
    eraBefore, eraAfter: s.era, wallMs: t1 - t0,
  };
}
