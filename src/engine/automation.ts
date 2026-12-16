/**
 * Automation engine: autobuyers, research queue, rule editor execution,
 * automatic prestige, projects and era advancement.
 */
import { Big } from '../core/bignum';
import { BUILDINGS, BLD_BY_ID } from '../content/buildings';
import { TECH_BY_ID } from '../content/techs';
import { buyWithBudget, capOf, computeRates, isBuildingUnlocked, type Rates } from './economy';
import { getMods, hasFeature } from './modifiers';
import { performPrestige, prestigeGain } from './prestige';
import { advanceEra, availableTechs, canAdvanceEra, contributeProject, projectsUnlocked, research, techCost, techStatus } from './progression';
import { canAfford } from './economy';
import type { AbilityId, CondOp, GameState, Rule, RuleCond } from './state';

export interface AutoHooks {
  useAbility?: (id: AbilityId) => void;
}

export interface AutoReport {
  bought: Record<string, number>;
  researched: string[];
  prestiged: string[];
}

function cmp(a: Big | number, op: CondOp, b: Big | number): boolean {
  const A = Big.from(a);
  const c = A.cmp(b);
  switch (op) {
    case '>': return c > 0;
    case '>=': return c >= 0;
    case '<': return c < 0;
    case '<=': return c <= 0;
  }
}

export function evalCond(s: GameState, c: RuleCond, rates: Rates): boolean {
  switch (c.type) {
    case 'res': return cmp(s.res[c.res] ?? Big.ZERO, c.op, Big.parse(c.value));
    case 'rate': return cmp(rates.net[c.res] ?? Big.ZERO, c.op, Big.parse(c.value));
    case 'capPct': {
      const cap = rates.caps[c.res];
      if (!cap || cap.isZero()) return false;
      return cmp((s.res[c.res] ?? Big.ZERO).div(cap).mul(100), c.op, c.value);
    }
    case 'bld': return cmp(s.buildings[c.b] ?? 0, c.op, c.value);
    case 'era': return cmp(s.era, c.op, c.value);
    case 'gain': return cmp(prestigeGain(s, c.layer), c.op, Big.parse(c.value));
    case 'runTime': return cmp(s.time.run / 60, c.op, c.value);
  }
}

function budgetFn(s: GameState, globalFrac: number, reserve: Rule['reserve'], rates: Rates) {
  return (r: string): Big => {
    const have = s.res[r] ?? Big.ZERO;
    let b = have.mul(1 - globalFrac);
    if (reserve && reserve.res === r) {
      const ref = rates.caps[r] ?? have;
      b = b.min(have.sub(ref.mul(reserve.pct / 100)));
    }
    return b.clamp0();
  };
}

export function executeRule(s: GameState, rule: Rule, rates: Rates, hooks: AutoHooks, rep: AutoReport): boolean {
  const a = rule.action;
  switch (a.type) {
    case 'buy': {
      const n = buyWithBudget(s, a.b, a.amount, budgetFn(s, 0, rule.reserve, rates));
      if (n) rep.bought[a.b] = (rep.bought[a.b] ?? 0) + n;
      return n > 0;
    }
    case 'research': {
      const ok = research(s, a.tech, true);
      if (ok) rep.researched.push(a.tech);
      return ok;
    }
    case 'prestige': {
      const ok = performPrestige(s, a.layer);
      if (ok) rep.prestiged.push(a.layer);
      return ok;
    }
    case 'ability':
      if (hooks.useAbility) { hooks.useAbility(a.id); return true; }
      return false;
    case 'project': return contributeProject(s, a.id, rule.reserve ? 1 - rule.reserve.pct / 100 : 1);
    case 'advanceEra': return advanceEra(s);
  }
}

export function tickAutomation(s: GameState, hooks: AutoHooks = {}, rep: AutoReport = { bought: {}, researched: [], prestiged: [] }): AutoReport {
  if (!s.auto.master) return rep;
  const m = getMods(s);
  // era advancement
  if (s.auto.autoEra && m.features.has('autoEra') && canAdvanceEra(s)) advanceEra(s);
  // doctrine memory
  if (m.features.has('autoDoctrine')) {
    for (const tid of Object.values(s.doctrineMemory)) {
      const t = TECH_BY_ID[tid];
      if (t && techStatus(s, t) === 'available' && research(s, tid, true)) rep.researched.push(tid);
    }
  }
  // research queue
  if (m.features.has('autoresearch') && s.auto.autoResearch) {
    s.auto.queue = s.auto.queue.filter((id) => TECH_BY_ID[id] && !s.techs[id] && techStatus(s, TECH_BY_ID[id]!) !== 'excluded');
    for (const id of s.auto.queue) {
      const st = techStatus(s, TECH_BY_ID[id]!);
      if (st !== 'available') continue;
      if (research(s, id, true)) { rep.researched.push(id); continue; }
      break; // strict order: wait for the first affordable item
    }
    if (s.auto.researchCheapest && s.auto.queue.length === 0) {
      for (let k = 0; k < 5; k++) {
        const list = availableTechs(s).filter((t) => t.kind !== 'doctrine' && canAfford(s, techCost(s, t)));
        if (!list.length) break;
        list.sort((a, b) => (techCost(s, a).data ?? Big.ZERO).cmp(techCost(s, b).data ?? Big.ZERO));
        if (research(s, list[0]!.id, true)) rep.researched.push(list[0]!.id);
      }
    }
  }
  const rates = computeRates(s, 1);
  // rules
  if (m.features.has('rules')) {
    let slots = m.ruleSlots;
    for (const rule of s.auto.rules) {
      if (slots <= 0) break;
      slots--;
      if (!rule.enabled || !rule.conds.length && rule.action.type !== 'buy') continue;
      const results = rule.conds.map((c) => evalCond(s, c, rates));
      const pass = rule.conds.length === 0 || (rule.mode === 'all' ? results.every(Boolean) : results.some(Boolean));
      if (pass && executeRule(s, rule, rates, hooks, rep)) rule.fired++;
    }
  }
  // autobuyers
  if (m.features.has('autobuyer')) {
    const frac = m.features.has('autoReserve') ? Math.max(0, Math.min(0.99, s.auto.reserve / 100)) : 0;
    const list = BUILDINGS.filter((b) => s.auto.autobuy[b.id] && isBuildingUnlocked(s, b));
    // smart mode: producers of currently bottlenecked resources jump the queue
    const relieves = (id: string) => (s.auto.smart && Object.keys(BLD_BY_ID[id]!.prod).some((r) => rates.bottlenecks.includes(r)) ? 10 : 0);
    list.sort((a, b) => (s.auto.priority[b.id] ?? 1) + relieves(b.id) - (s.auto.priority[a.id] ?? 1) - relieves(a.id) || b.era - a.era || b.tier - a.tier);
    const bf = budgetFn(s, frac, null, rates);
    for (const b of list) {
      if (s.auto.smart && b.kind === 'converter') {
        // avoid deepening bottlenecks: skip if any consumed resource is already short
        let short = false;
        for (const r of Object.keys(b.cons)) {
          if (rates.bottlenecks.includes(r) || (rates.net[r] ?? Big.ZERO).lte(0)) short = true;
        }
        // still allowed if it produces a bottlenecked resource itself
        if (short && !relieves(b.id)) continue;
      }
      if (s.auto.smart && b.kind === 'storage') {
        const r = Object.keys(b.storage)[0]!;
        const cap = capOf(s, r, m);
        if (cap && (s.res[r] ?? Big.ZERO).lt(cap.mul(0.8))) continue; // only expand storage when nearly full
      }
      const n = buyWithBudget(s, b.id, 'max', bf);
      if (n) rep.bought[b.id] = (rep.bought[b.id] ?? 0) + n;
    }
  }
  // projects
  if (m.features.has('autoProjects') && s.auto.autoProjects) {
    for (const p of projectsUnlocked(s)) contributeProject(s, p.id, 0.05, true);
  }
  // automatic prestige
  if (m.features.has('autoAscend') && s.auto.autoAscend.enabled) {
    const gain = prestigeGain(s, 'ascension');
    if (gain.gte(Big.parse(s.auto.autoAscend.minGain).max(1)) && performPrestige(s, 'ascension')) rep.prestiged.push('ascension');
  }
  if (m.features.has('autoRebirth') && s.auto.autoRebirth.enabled) {
    const gain = prestigeGain(s, 'rebirth');
    if (gain.gte(Big.parse(s.auto.autoRebirth.minGain).max(1)) && performPrestige(s, 'rebirth')) rep.prestiged.push('rebirth');
  }
  return rep;
}

export function ruleSlotsUsed(s: GameState): number {
  return s.auto.rules.length;
}

export function newRule(s: GameState): Rule {
  const firstB = BUILDINGS.find((b) => isBuildingUnlocked(s, b)) ?? BLD_BY_ID.spark_cell!;
  return {
    id: `rule_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4)}`,
    name: 'Neue Regel',
    enabled: true,
    mode: 'all',
    conds: [{ type: 'res', res: 'energy', op: '>', value: '1000' }],
    action: { type: 'buy', b: firstB.id, amount: 1 },
    reserve: { res: 'energy', pct: 20 },
    fired: 0,
  };
}

export { hasFeature };
