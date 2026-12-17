import { Big } from '../core/bignum';
import { createFrontier, type FrontierState } from './frontier';
import type { Effect } from '../content/effects';
import type { LayerId } from '../content/prestige';
import { LAYERS } from '../content/prestige';
import { RESOURCES } from '../content/resources';
import { createWorld, type WorldState } from './world';

export const SAVE_VERSION = 7;

export type CondOp = '>' | '>=' | '<' | '<=';
export type RuleCond =
  | { type: 'res'; res: string; op: CondOp; value: string }
  | { type: 'rate'; res: string; op: CondOp; value: string }
  | { type: 'capPct'; res: string; op: CondOp; value: number }
  | { type: 'bld'; b: string; op: CondOp; value: number }
  | { type: 'era'; op: CondOp; value: number }
  | { type: 'gain'; layer: LayerId; op: CondOp; value: string }
  | { type: 'runTime'; op: CondOp; value: number };

export type RuleAction =
  | { type: 'buy'; b: string; amount: number | 'max' }
  | { type: 'research'; tech: string }
  | { type: 'prestige'; layer: LayerId }
  | { type: 'ability'; id: AbilityId }
  | { type: 'project'; id: string }
  | { type: 'advanceEra' };

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  mode: 'all' | 'any';
  conds: RuleCond[];
  action: RuleAction;
  /** keep at least pct % of this resource after acting */
  reserve: { res: string; pct: number } | null;
  fired: number;
}

export type AbilityId = 'overdrive' | 'surge' | 'timewarp';

export interface TempMod {
  id: string;
  label: string;
  effects: Effect[];
  remaining: number;
}

/** Artefakte 2.0 (engine/relics.ts) */
export interface RelicFind { t: number; id: string; where: string; dup: boolean }
export interface RelicState {
  /** owned artefacts: reconstruction level 0–3, found at played-seconds, where */
  owned: Record<string, { lv: number; found: number; where: string }>;
  /** fragments from duplicates, spent on reconstruction */
  frags: number;
  history: RelicFind[];
  /** finds since the last Episch-or-better find (rarity pity) */
  pity: number;
  /** eligible find rolls in a row without a find (find pity) */
  dry: number;
  /** displayed artefacts: site id -> artefact id */
  display: Record<string, string>;
  /** ability cooldowns (seconds left) */
  cd: Record<string, number>;
  /** found but not yet presented (find sequence) */
  fresh: string[];
}

export interface ActiveEvent {
  id: string;
  ttl: number;
}

export interface ExpeditionRun {
  sys: number;
  remaining: number;
  total: number;
}

export interface LogEntry {
  t: number;
  kind: 'event' | 'research' | 'era' | 'prestige' | 'achievement' | 'expedition' | 'project' | 'system' | 'challenge';
  text: string;
}

export interface PrestigeState {
  count: number;
  upgrades: Record<string, number>;
  best: Big;
  total: Big;
  lastTime: number;
}

export interface GameState {
  version: number;
  seed: number;
  rng: number;
  meta: { created: number; lastTick: number; isTest: boolean; testReason: string; name: string };
  time: { played: number; run: number; layer: Record<LayerId, number> };
  era: number;
  res: Record<string, Big>;
  runTotal: Record<string, Big>;
  allTotal: Record<string, Big>;
  /** energy-equivalent value produced since each layer's last reset */
  layerValue: Record<LayerId, Big>;
  buildings: Record<string, number>;
  /** buildings whose operation is paused (no production, no consumption) */
  paused: Record<string, 1>;
  techs: Record<string, 1>;
  doctrineMemory: Record<string, string>;
  prestige: Record<LayerId, PrestigeState>;
  reality: string;
  projects: Record<string, { stage: number; progress: Record<string, Big> }>;
  challenge: { active: string | null; tier: number; completed: Record<string, number> };
  achievements: Record<string, number>;
  secrets: Record<string, 1>;
  artifacts: string[];
  auto: {
    master: boolean;
    autobuy: Record<string, boolean>;
    priority: Record<string, number>;
    reserve: number;
    smart: boolean;
    queue: string[];
    autoResearch: boolean;
    researchCheapest: boolean;
    rules: Rule[];
    autoRebirth: { enabled: boolean; minGain: string };
    autoAscend: { enabled: boolean; minGain: string };
    autoExpedition: boolean;
    autoProjects: boolean;
    autoEra: boolean;
    eventPolicy: 'default' | 'manual';
    /** automatically pause converters that drain an era-goal resource */
    protectGoal: boolean;
    goalPaused: string[];
  };
  abilities: Record<AbilityId, { active: number; cd: number }>;
  temps: TempMod[];
  events: { active: ActiveEvent | null; next: number; decided: number; streak: number };
  exp: { discovered: number[]; nextIndex: number; active: ExpeditionRun[]; done: number; colonized: number[] };
  stats: {
    clicks: number;
    /** automation cycles executed (diagnostics) */
    automationRuns?: number;
    bought: number;
    researched: number;
    maxEra: number;
    eraTimes: Record<number, number>;
    bestRun: Record<LayerId, number>;
    eventsSeen: number;
    projectStages: number;
  };
  /** spatial layer: sites, infrastructure, governors (engine/world.ts) */
  world: WorldState;
  /** navigation memory: favourites, recently visited, unlocks the player has seen */
  nav: { fav: string[]; recent: string[]; seen: Record<string, 1> };
  /** campaign: completed missions (id -> played seconds), claimed side goals, UI prefs */
  campaign: { done: Record<string, number>; hidden: boolean; seenCh: number; reps: Record<string, number> };
  /** Frontier Operations (optional PvE mode, engine/frontier.ts) */
  frontier: FrontierState;
  relics: RelicState;
  log: LogEntry[];
}

export function zeroRes(includeMeta = false): Record<string, Big> {
  const out: Record<string, Big> = {};
  for (const r of RESOURCES) if (includeMeta || !r.meta) out[r.id] = Big.ZERO;
  return out;
}

export function emptyLayerRecord<T>(f: () => T): Record<LayerId, T> {
  const out = {} as Record<LayerId, T>;
  for (const l of LAYERS) out[l.id] = f();
  return out;
}

export function createState(seed = Math.floor(Math.random() * 2 ** 31), now = Date.now()): GameState {
  return {
    version: SAVE_VERSION,
    seed,
    rng: seed,
    meta: { created: now, lastTick: now, isTest: false, testReason: '', name: 'Aeon' },
    time: { played: 0, run: 0, layer: emptyLayerRecord(() => 0) },
    era: 1,
    res: { ...zeroRes(true), energy: Big.fromNumber(10) },
    runTotal: zeroRes(),
    allTotal: zeroRes(),
    layerValue: emptyLayerRecord(() => Big.ZERO),
    buildings: {},
    paused: {},
    techs: {},
    doctrineMemory: {},
    prestige: emptyLayerRecord(() => ({ count: 0, upgrades: {}, best: Big.ZERO, total: Big.ZERO, lastTime: 0 })),
    reality: 'prime',
    projects: {},
    challenge: { active: null, tier: 0, completed: {} },
    achievements: {},
    secrets: {},
    artifacts: [],
    auto: {
      master: true,
      autobuy: {},
      priority: {},
      reserve: 0,
      smart: true,
      queue: [],
      autoResearch: false,
      researchCheapest: false,
      rules: [],
      autoRebirth: { enabled: false, minGain: '10' },
      autoAscend: { enabled: false, minGain: '5' },
      autoExpedition: true,
      autoProjects: false,
      autoEra: true,
      eventPolicy: 'manual',
      protectGoal: true,
      goalPaused: [],
    },
    abilities: { overdrive: { active: 0, cd: 0 }, surge: { active: 0, cd: 0 }, timewarp: { active: 0, cd: 0 } },
    temps: [],
    events: { active: null, next: 150, decided: 0, streak: 0 },
    exp: { discovered: [0, 1, 2, 3], nextIndex: 4, active: [], done: 0, colonized: [] },
    stats: { clicks: 0, bought: 0, researched: 0, maxEra: 1, eraTimes: { 1: 0 }, bestRun: emptyLayerRecord(() => 0), eventsSeen: 0, projectStages: 0 },
    world: createWorld(),
    nav: { fav: [], recent: [], seen: {} },
    campaign: { done: {}, hidden: false, seenCh: 0, reps: {} },
    frontier: createFrontier(),
    relics: createRelics(),
    log: [],
  };
}

export function createRelics(): RelicState {
  return { owned: {}, frags: 0, history: [], pity: 0, dry: 0, display: {}, cd: {}, fresh: [] };
}

export function pushLog(s: GameState, kind: LogEntry['kind'], text: string): void {
  s.log.push({ t: s.time.played, kind, text });
  if (s.log.length > 200) s.log.splice(0, s.log.length - 200);
}
