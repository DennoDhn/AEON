/**
 * Folds every effect source into one Mods object. All multipliers are stored
 * as log10 sums so that stacking thousands of upgrades can never overflow.
 * Results are cached per state and invalidated with markDirty().
 */
import { ACHIEVEMENTS } from '../content/achievements';
import { CHALLENGE_BASES, CHALLENGE_BY_ID, type ChallengeRules } from '../content/challenges';
import type { Effect, Feature } from '../content/effects';
import { LAYERS, REALITY_BY_ID } from '../content/prestige';
import { PROJECTS } from '../content/projects';
import { TECH_BY_ID } from '../content/techs';
import { ARTIFACT_BY_ID } from './artifacts';
import { relicTotals } from './relicfx';
import type { GameState } from './state';

export interface Mods {
  prod: Map<string, number>;
  cons: Map<string, number>;
  cost: Map<string, number>;
  boost: Map<string, number>;
  storage: Map<string, number>;
  cap: Map<string, number>;
  prestige: Map<string, number>;
  passive: Map<string, number>;
  clickLog: number;
  clickPct: number;
  researchLog: number;
  eventLuck: number;
  expSpeed: number;
  ability: number;
  ruleSlots: number;
  features: Set<Feature>;
  startRes: Map<string, number>;
  startEra: number;
  achCount: number;
  rules: ChallengeRules;
  /** tags describing where the biggest bonuses come from (for diagnostics) */
  sources: { label: string; log: number }[];
}

const cache = new WeakMap<GameState, Mods>();

export function markDirty(s: GameState): void {
  cache.delete(s);
}

const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
const lg = (v: number) => (v > 0 ? Math.log10(v) : -300);

function apply(m: Mods, e: Effect): void {
  switch (e.t) {
    case 'prodMul': add(m.prod, e.target, lg(e.v)); break;
    case 'consMul': add(m.cons, e.target, lg(e.v)); break;
    case 'costMul': add(m.cost, e.target, lg(e.v)); break;
    case 'boostMul': add(m.boost, e.target, lg(e.v)); break;
    case 'storageMul': add(m.storage, e.target, lg(e.v)); break;
    case 'capMul': add(m.cap, e.res, lg(e.v)); break;
    case 'clickMul': m.clickLog += lg(e.v); break;
    case 'clickPct': m.clickPct += e.v; break;
    case 'researchCost': m.researchLog += lg(e.v); break;
    case 'prestigeMul': add(m.prestige, e.layer, lg(e.v)); break;
    case 'eventLuck': m.eventLuck *= e.v; break;
    case 'expSpeed': m.expSpeed *= e.v; break;
    case 'ruleSlots': m.ruleSlots += e.v; break;
    case 'feature': m.features.add(e.f); break;
    case 'startRes': m.startRes.set(e.res, Math.max(m.startRes.get(e.res) ?? 0, e.v)); break;
    case 'startEra': m.startEra += e.v - 1; break;
    case 'passiveMul': m.passive.set(e.res, (m.passive.get(e.res) ?? 1) * e.v); break;
    case 'abilityMul': m.ability *= e.v; break;
    case 'keepTechs': break;
  }
}

export function emptyMods(): Mods {
  return {
    prod: new Map(), cons: new Map(), cost: new Map(), boost: new Map(), storage: new Map(), cap: new Map(),
    prestige: new Map(), passive: new Map(), clickLog: 0, clickPct: 0, researchLog: 0, eventLuck: 1, expSpeed: 1,
    ability: 1, ruleSlots: 0, features: new Set(), startRes: new Map(), startEra: 1, achCount: 0, rules: {}, sources: [],
  };
}

export function getMods(s: GameState): Mods {
  const hit = cache.get(s);
  if (hit) return hit;
  const m = emptyMods();
  const src = (label: string, effects: Effect[]) => {
    const before = m.prod.get('all') ?? 0;
    for (const e of effects) apply(m, e);
    const after = m.prod.get('all') ?? 0;
    if (after - before > 0.01) m.sources.push({ label, log: after - before });
  };
  for (const id in s.techs) {
    const t = TECH_BY_ID[id];
    if (t) src(t.name, t.effects);
  }
  for (const l of LAYERS) {
    const ups = s.prestige[l.id].upgrades;
    for (const u of l.upgrades) {
      const lvl = ups[u.id] ?? 0;
      if (lvl > 0) src(`${l.name}: ${u.name}`, u.effects(lvl));
    }
  }
  for (const p of PROJECTS) {
    const st = s.projects[p.id]?.stage ?? 0;
    if (st > 0) src(p.name, p.effects(st));
  }
  for (const [cid, tiers] of Object.entries(s.challenge.completed)) {
    const c = CHALLENGE_BY_ID[cid];
    if (c && tiers > 0) src(`Herausforderung: ${c.name}`, c.reward(tiers));
  }
  const reality = REALITY_BY_ID[s.reality];
  if (reality) src(`Realität: ${reality.name}`, reality.effects);
  for (const a of s.artifacts) {
    const art = ARTIFACT_BY_ID[a];
    if (art) src(`Artefakt: ${art.name}`, art.effects);
  }
  // Artefakte 2.0: summed and capped percentages (engine/relicfx.ts)
  if (s.relics && Object.keys(s.relics.owned).length) {
    const rt = relicTotals(s);
    const fx: Effect[] = [];
    for (const [r, pct] of Object.entries(rt.prod)) fx.push({ t: 'prodMul', target: `res:${r}`, v: 1 + pct / 100 });
    if (rt.all) fx.push({ t: 'prodMul', target: 'all', v: 1 + rt.all / 100 });
    if (rt.cost) fx.push({ t: 'costMul', target: 'all', v: 1 - rt.cost / 100 });
    if (rt.exp) fx.push({ t: 'expSpeed', v: 1 + rt.exp / 100 });
    if (fx.length) src('Artefaktsammlung', fx);
  }
  for (const t of s.temps) src(t.label, t.effects);
  // achievements: +1 % each, multiplicative
  let ach = 0;
  for (const a of ACHIEVEMENTS) if (s.achievements[a.id]) ach++;
  m.achCount = ach;
  if (ach) {
    add(m.prod, 'all', ach * Math.log10(1.01));
    m.sources.push({ label: `Errungenschaften (${ach})`, log: ach * Math.log10(1.01) });
  }
  // active challenge rules
  if (s.challenge.active) {
    const base = CHALLENGE_BASES.find((c) => c.id === s.challenge.active);
    if (base) m.rules = base.rules(s.challenge.tier);
  }
  const r = m.rules;
  if (r.prodMul) add(m.prod, 'all', lg(r.prodMul));
  if (r.energyMul) add(m.prod, 'res:energy', lg(r.energyMul));
  if (r.consMul) add(m.cons, 'all', lg(r.consMul));
  if (r.costMul) add(m.cost, 'all', lg(r.costMul));
  if (r.researchMul) m.researchLog += lg(r.researchMul);
  if (r.capMul) for (const res of ['energy', 'plasma', 'antimatter', 'temporal']) add(m.cap, res, lg(r.capMul));
  if (r.noAutomation) {
    for (const f of ['autobuyer', 'autoresearch', 'rules', 'autoRebirth', 'autoAscend', 'autoProjects', 'autoExpedition', 'autoEra'] as Feature[]) m.features.delete(f);
  }
  m.sources.sort((a, b) => b.log - a.log);
  cache.set(s, m);
  return m;
}

export function hasFeature(s: GameState, f: Feature): boolean {
  return getMods(s).features.has(f);
}

export function milestoneCount(count: number): number {
  let n = 0;
  if (count >= 25) n++;
  if (count >= 50) n++;
  if (count >= 100) n++;
  if (count >= 200) n += 1 + Math.floor((count - 200) / 100);
  return n;
}

/** log10 of the milestone multiplier: ×2 at 25/50/100/200, then ×1.5 per further 100. */
export function milestoneLog(count: number): number {
  const n = milestoneCount(count);
  const doubles = Math.min(n, 4);
  return doubles * Math.log10(2) + (n - doubles) * Math.log10(1.5);
}

export function nextMilestone(count: number): number {
  if (count < 25) return 25;
  if (count < 50) return 50;
  if (count < 100) return 100;
  if (count < 200) return 200;
  return 200 + (Math.floor((count - 200) / 100) + 1) * 100;
}
