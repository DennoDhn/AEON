/**
 * Progression: research, era advancement, megaprojects.
 */
import { Big } from '../core/bignum';
import { ERAS, MAX_ERA } from '../content/eras';
import { PROJECTS, PROJECT_BY_ID, projectStageCost } from '../content/projects';
import { TECHS, TECH_BY_ID, type TechDef } from '../content/techs';
import { canAfford, pay } from './economy';
import { getMods, markDirty } from './modifiers';
import { pushLog, type GameState } from './state';

// ---------------------------------------------------------------- research

export function techCost(s: GameState, t: TechDef): Record<string, Big> {
  const m = getMods(s);
  const mul = Big.pow10(m.researchLog);
  const out: Record<string, Big> = {};
  for (const [r, a] of Object.entries(t.cost)) out[r] = Big.fromNumber(a).mul(mul).max(1);
  return out;
}

export type TechStatus = 'done' | 'available' | 'locked' | 'excluded' | 'blocked';

export function techStatus(s: GameState, t: TechDef): TechStatus {
  if (s.techs[t.id]) return 'done';
  if (s.era < t.era) return 'locked';
  const m = getMods(s);
  if (t.group) {
    if (m.rules.noDoctrine && t.kind === 'doctrine') return 'blocked';
    for (const id in s.techs) if (TECH_BY_ID[id]?.group === t.group) return 'excluded';
  }
  if (t.kind === 'refine' && m.rules.noRefine) return 'blocked';
  if (m.rules.maxTechs !== undefined && Object.keys(s.techs).length >= m.rules.maxTechs) return 'blocked';
  for (const r of t.req) if (!s.techs[r]) return 'locked';
  if (t.reqBuilding && (s.buildings[t.reqBuilding.id] ?? 0) < t.reqBuilding.count) return 'locked';
  return 'available';
}

export function canResearch(s: GameState, id: string): boolean {
  const t = TECH_BY_ID[id];
  if (!t || techStatus(s, t) !== 'available') return false;
  return canAfford(s, techCost(s, t));
}

export function research(s: GameState, id: string, silent = false): boolean {
  if (!canResearch(s, id)) return false;
  const t = TECH_BY_ID[id]!;
  pay(s, techCost(s, t));
  s.techs[id] = 1;
  s.stats.researched++;
  if (t.kind === 'doctrine' && t.group) s.doctrineMemory[t.group] = t.id;
  s.auto.queue = s.auto.queue.filter((q) => q !== id);
  markDirty(s);
  if (!silent) pushLog(s, 'research', `Erforscht: ${t.name}`);
  return true;
}

export function availableTechs(s: GameState): TechDef[] {
  return TECHS.filter((t) => techStatus(s, t) === 'available');
}

// ---------------------------------------------------------------- eras

export function eraRequirements(s: GameState): Record<string, Big> | null {
  if (s.era >= MAX_ERA) return null;
  const adv = ERAS[s.era - 1]!.advance;
  const out: Record<string, Big> = {};
  for (const [r, a] of Object.entries(adv)) out[r] = Big.fromNumber(a);
  return out;
}

export function eraProgress(s: GameState): number {
  const req = eraRequirements(s);
  if (!req) return 1;
  let p = 1;
  for (const [r, a] of Object.entries(req)) {
    const have = s.res[r] ?? Big.ZERO;
    const frac = have.gte(a) ? 1 : Math.max(0, have.add(1).log10() / Math.max(1e-9, a.add(1).log10()));
    p = Math.min(p, frac);
  }
  return p;
}

export function canAdvanceEra(s: GameState): boolean {
  const req = eraRequirements(s);
  return !!req && canAfford(s, req);
}

/** Era advancement does not consume resources: it is a threshold milestone. */
export function advanceEra(s: GameState): boolean {
  if (!canAdvanceEra(s)) return false;
  s.era++;
  if (s.era > s.stats.maxEra) {
    s.stats.maxEra = s.era;
  }
  if (s.stats.eraTimes[s.era] === undefined) s.stats.eraTimes[s.era] = s.time.played;
  markDirty(s);
  pushLog(s, 'era', `Neues Zeitalter: ${ERAS[s.era - 1]!.name}`);
  return true;
}

// ---------------------------------------------------------------- projects

export function projectState(s: GameState, id: string) {
  if (!s.projects[id]) s.projects[id] = { stage: 0, progress: {} };
  return s.projects[id]!;
}

export function projectRemaining(s: GameState, id: string): Record<string, Big> | null {
  const p = PROJECT_BY_ID[id]!;
  const st = projectState(s, id);
  if (st.stage >= p.stages) return null;
  const cost = projectStageCost(p, st.stage);
  const out: Record<string, Big> = {};
  for (const [r, a] of Object.entries(cost)) out[r] = Big.fromNumber(a).sub(st.progress[r] ?? Big.ZERO).clamp0();
  return out;
}

/** Contribute up to `fraction` of current stock of every needed resource. */
export function contributeProject(s: GameState, id: string, fraction = 1, silent = false): boolean {
  const p = PROJECT_BY_ID[id];
  if (!p || s.era < p.era) return false;
  const rem = projectRemaining(s, id);
  if (!rem) return false;
  const st = projectState(s, id);
  let any = false;
  for (const [r, need] of Object.entries(rem)) {
    if (need.isZero()) continue;
    const give = (s.res[r] ?? Big.ZERO).mul(fraction).min(need);
    if (give.lte(0)) continue;
    s.res[r] = (s.res[r] ?? Big.ZERO).sub(give).clamp0();
    st.progress[r] = (st.progress[r] ?? Big.ZERO).add(give);
    any = true;
  }
  const after = projectRemaining(s, id)!;
  if (Object.values(after).every((v) => v.lte(0) || v.lt(v.add(1).mul(1e-12)))) {
    st.stage++;
    st.progress = {};
    s.stats.projectStages++;
    markDirty(s);
    if (!silent) pushLog(s, 'project', `${p.name}: Stufe ${st.stage}/${p.stages} abgeschlossen`);
  }
  return any;
}

export function projectsUnlocked(s: GameState) {
  return PROJECTS.filter((p) => s.era >= p.era);
}
