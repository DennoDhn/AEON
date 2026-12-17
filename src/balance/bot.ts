/**
 * Headless player bots for balancing and for generating dev test profiles.
 * Bots act only through the same public engine functions as the UI.
 */
import { REPEATS, canClaimRepeat, claimRepeat, evaluateCampaign } from '../engine/campaign';
import { Big } from '../core/bignum';
import { Rng } from '../core/rng';
import { BUILDINGS } from '../content/buildings';
import { EVENT_BY_ID } from '../content/events';
import { LAYERS, type LayerId } from '../content/prestige';
import { MAX_ERA } from '../content/eras';
import { PROJECTS } from '../content/projects';
import { TECHS } from '../content/techs';
import { buildingCost, buyBuilding, canAfford, computeRates, isBuildingUnlocked, maxBuyable, wouldStarve } from '../engine/economy';
import { launchExpedition } from '../engine/expeditions';
import { resolveEvent } from '../engine/events';
import { getMods, hasFeature } from '../engine/modifiers';
import { INFINITY_LIMIT, abandonChallenge, buyUpgrade, canEnterChallenge, enterChallenge, isLayerUnlocked, performPrestige, prestigeGain, upgradeCost } from '../engine/prestige';
import { CHALLENGE_BASES, CHALLENGE_GOALS } from '../content/challenges';
import { advanceEra, availableTechs, canAdvanceEra, contributeProject, eraRequirements, projectRemaining, research, techCost } from '../engine/progression';
import { feedsGoal, goalTargets, protectedGoalResources } from '../engine/automation';
import { abilityReady, click, tick, useAbility } from '../engine/sim';
import type { GameState } from '../engine/state';
import { manageExpansion, manageSites } from '../engine/world';
import { ROOT } from '../content/atlas';

export type BotKind = 'active' | 'casual' | 'idle' | 'researcher' | 'industrialist' | 'optimizer' | 'prestiger' | 'random';

export interface BotProfile {
  kind: BotKind;
  /** seconds between decision rounds while "present" */
  decisionEvery: number;
  /** clicks per second while present */
  cps: number;
  /** session pattern: present for `session` s, then absent for `absence` s (0 = always present) */
  session: number;
  absence: number;
  /** prestige when gain >= factor × current currency (and >= min) */
  prestigeFactor: number;
  doctrinePick: number; // 0..2 or -1 random
  eventChoice: number; // -1 random
  researchFirst: boolean;
  noPrestige?: boolean;
  noWarp?: boolean;
}

export const BOTS: Record<BotKind, BotProfile> = {
  active: { kind: 'active', decisionEvery: 2, cps: 4, session: 0, absence: 0, prestigeFactor: 1.5, doctrinePick: 0, eventChoice: 1, researchFirst: false },
  casual: { kind: 'casual', decisionEvery: 10, cps: 0.5, session: 1800, absence: 4 * 3600, prestigeFactor: 2, doctrinePick: 1, eventChoice: 0, researchFirst: false },
  idle: { kind: 'idle', decisionEvery: 30, cps: 0, session: 300, absence: 8 * 3600, prestigeFactor: 3, doctrinePick: 1, eventChoice: 0, researchFirst: false },
  researcher: { kind: 'researcher', decisionEvery: 5, cps: 1, session: 0, absence: 0, prestigeFactor: 2, doctrinePick: 2, eventChoice: 1, researchFirst: true },
  industrialist: { kind: 'industrialist', decisionEvery: 5, cps: 1, session: 0, absence: 0, prestigeFactor: 2, doctrinePick: 1, eventChoice: 0, researchFirst: false },
  optimizer: { kind: 'optimizer', decisionEvery: 2, cps: 3, session: 0, absence: 0, prestigeFactor: 1.3, doctrinePick: 2, eventChoice: 1, researchFirst: true },
  prestiger: { kind: 'prestiger', decisionEvery: 3, cps: 2, session: 0, absence: 0, prestigeFactor: 1.1, doctrinePick: 0, eventChoice: 1, researchFirst: false },
  random: { kind: 'random', decisionEvery: 7, cps: 0.5, session: 0, absence: 0, prestigeFactor: 2.5, doctrinePick: -1, eventChoice: -1, researchFirst: false },
};

export interface BotStats {
  eraReached: Record<number, number>;
  prestiges: Record<string, number>;
  purchases: Record<string, number>;
  techs: number;
  longestStall: number;
  lastProgress: number;
  errors: string[];
  peak: Record<string, number>;
  challengesStarted: number;
  challengesFailed: number;
  challengeBlocked: Record<string, number>;
  eraSeen: number;
  lastEra: number;
  lastChallenge: number;
}

export function newStats(): BotStats {
  return { eraReached: { 1: 0 }, prestiges: {}, purchases: {}, techs: 0, longestStall: 0, lastProgress: 0, errors: [], peak: {}, challengesStarted: 0, challengesFailed: 0, challengeBlocked: {}, eraSeen: 0, lastEra: 0, lastChallenge: -Infinity };
}

function valueOf(s: GameState, cost: Record<string, Big>): number {
  // compare costs in log space against current stock: fraction of stock needed (max over resources)
  let worst = -Infinity;
  for (const [r, c] of Object.entries(cost)) {
    const have = s.res[r] ?? Big.ZERO;
    worst = Math.max(worst, c.log10() - have.add(1).log10());
  }
  return worst;
}

/** One decision round. Returns true if something meaningful happened. */
export function botAct(s: GameState, p: BotProfile, rng: Rng, st: BotStats): boolean {
  let progressed = false;
  // events
  if (s.events.active) {
    const def = EVENT_BY_ID[s.events.active.id];
    const n = def ? def.choices.length : 1;
    resolveEvent(s, p.eventChoice < 0 ? rng.int(0, n - 1) : Math.min(p.eventChoice, n - 1));
  }
  // abilities
  if (p.cps > 0) {
    for (const a of ['overdrive', 'surge'] as const) if (abilityReady(s, a)) useAbility(s, a);
  }
  if (!p.noWarp && abilityReady(s, 'timewarp')) {
    useAbility(s, 'timewarp', (secs) => {
      const steps = Math.ceil(secs / 30);
      for (let i = 0; i < steps; i++) tick(s, secs / steps);
    });
  }
  if (s.era !== st.eraSeen) { st.eraSeen = s.era; st.lastEra = s.time.played; }
  // era advance
  while (canAdvanceEra(s)) {
    advanceEra(s);
    if (st.eraReached[s.era] === undefined) st.eraReached[s.era] = s.time.played;
    progressed = true;
  }
  // spatial play (what a player does in the world view): explore and open
  // areas, expand crowded sites, modernise, build infrastructure, specialise
  if (manageExpansion(s, ROOT, 0.35)) progressed = true;
  if (manageSites(s, Object.keys(s.world.sites), { frac: 0.3, expand: true, specialize: p.kind !== 'random' }) > 0) progressed = true;
  // research
  const doResearch = () => {
    for (let guard = 0; guard < 40; guard++) {
      let list = availableTechs(s).filter((t) => canAfford(s, techCost(s, t)));
      if (!list.length) break;
      // doctrines: choose according to profile
      const docs = list.filter((t) => t.kind === 'doctrine');
      if (docs.length) {
        const byGroup = new Map<string, typeof docs>();
        for (const d of docs) { if (!byGroup.has(d.group!)) byGroup.set(d.group!, []); byGroup.get(d.group!)!.push(d); }
        for (const [, opts] of byGroup) {
          const all = TECHS.filter((t) => t.group === opts[0]!.group);
          const want = p.doctrinePick < 0 ? rng.int(0, all.length - 1) : p.doctrinePick;
          const pick = all[want];
          if (pick && opts.includes(pick)) research(s, pick.id, true);
        }
        list = list.filter((t) => t.kind !== 'doctrine');
      }
      list.sort((a, b) => (techCost(s, a).data ?? Big.ZERO).cmp(techCost(s, b).data ?? Big.ZERO));
      const t = list[0];
      if (!t) break;
      // keep data for unlocks if not research-focused: skip refines costing > 50% of data
      if (!p.researchFirst && t.kind === 'refine' && (techCost(s, t).data ?? Big.ZERO).gt((s.res.data ?? Big.ZERO).mul(0.5)) && list.some((x) => x.kind !== 'refine')) {
        const alt = list.find((x) => x.kind !== 'refine')!;
        if (research(s, alt.id, true)) { st.techs++; progressed = true; continue; }
        break;
      }
      if (research(s, t.id, true)) { st.techs++; progressed = true; } else break;
    }
  };
  if (p.researchFirst) doResearch();
  // buildings: repeatedly buy the cheapest (relative to stock) unlocked building
  const rates = computeRates(s, 1);
  const candidates = BUILDINGS.filter((b) => isBuildingUnlocked(s, b));
  // resolve bottlenecks first: buy producers of short resources (cheapest first)
  if (p.kind !== 'random') {
    for (const r of rates.bottlenecks) {
      const prods = candidates.filter((b) => b.prod[r] !== undefined).sort((a, b) => valueOf(s, buildingCost(s, a.id, 1)) - valueOf(s, buildingCost(s, b.id, 1)));
      for (const b of prods) {
        const n = buyBuilding(s, b.id, Math.max(1, Math.floor(maxBuyable(s, b.id) / 2)));
        if (n) { st.purchases[b.id] = (st.purchases[b.id] ?? 0) + n; progressed = true; break; }
      }
    }
  }
  const prot = new Set(p.kind === 'random' ? [] : protectedGoalResources(s, rates));
  const targets = goalTargets(s, rates);
  for (let guard = 0; guard < 400; guard++) {
    let best: string | null = null;
    let bestV = Infinity;
    for (const b of candidates) {
      if (maxBuyable(s, b.id) < 1) continue;
      if (p.kind === 'industrialist' && b.kind === 'storage' && guard > 0) continue;
      // avoid converters whose inputs are bottlenecked (unless random bot)
      const goal = b.kind === 'converter' && feedsGoal(s, b, rates);
      if (p.kind !== 'random' && b.kind === 'converter' && !goal && Object.keys(b.cons).some((r) => rates.bottlenecks.includes(r)) && !Object.keys(b.prod).some((r) => rates.bottlenecks.includes(r))) continue;
      if (s.paused[b.id]) continue;
      if (p.kind !== 'random' && !goal && wouldStarve(s, b, rates)) continue;
      if (b.kind === 'converter' && Object.keys(b.cons).some((r) => prot.has(r) && !Object.keys(b.prod).some((x) => x !== r && targets[x] !== undefined && (s.res[x] ?? Big.ZERO).lt(targets[x]!)))) continue;
      if (b.kind === 'storage') {
        const r = Object.keys(b.storage)[0]!;
        const cap = rates.caps[r];
        const need = eraRequirements(s)?.[r];
        const capBlocksGoal = !!cap && !!need && cap.lt(need);
        if (cap && !capBlocksGoal && (s.res[r] ?? Big.ZERO).lt(cap.mul(0.7))) continue;
      }
      let v = valueOf(s, buildingCost(s, b.id, 1));
      v -= b.era * 0.3 + b.tier * 0.05; // prefer newer content slightly
      if (p.kind === 'random') v = rng.next();
      if (v < bestV) { bestV = v; best = b.id; }
    }
    if (!best) break;
    if (buyBuilding(s, best, 1)) { st.purchases[best] = (st.purchases[best] ?? 0) + 1; progressed = true; } else break;
  }
  if (!p.researchFirst) doResearch();
  // projects
  if (hasFeature(s, 'projects')) {
    for (const pr of PROJECTS) {
      if (s.era < pr.era) continue;
      const rem = projectRemaining(s, pr.id);
      if (rem && canAfford(s, Object.fromEntries(Object.entries(rem).map(([k, v]) => [k, v.mul(3)])))) {
        contributeProject(s, pr.id, 1, true);
        progressed = true;
      }
    }
  }
  // expeditions
  if (hasFeature(s, 'expeditions')) for (const i of [...s.exp.discovered]) launchExpedition(s, i);
  // enable automation conveniences once unlocked
  const m = getMods(s);
  if (m.features.has('autobuyer') && p.kind !== 'random') {
    for (const b of BUILDINGS) if (s.auto.autobuy[b.id] === undefined) s.auto.autobuy[b.id] = true;
  }
  if (m.features.has('autoresearch')) { s.auto.autoResearch = true; s.auto.researchCheapest = true; }
  if (m.features.has('autoProjects')) s.auto.autoProjects = true;
  // prestige: deepest layer first. Policy: track gain-per-second of the current
  // layer run and reset once it falls clearly below its peak (classic optimum).
  for (const l of [...LAYERS].sort((a, b) => b.order - a.order)) {
    if (p.noPrestige || s.challenge.active || !isLayerUnlocked(s, l.id)) continue;
    const gain = prestigeGain(s, l.id);
    const have = s.res[l.currency] ?? Big.ZERO;
    const t = Math.max(1, s.time.layer[l.id]);
    const rate = gain.log10() - Math.log10(t);
    const peak = st.peak[l.id] ?? -Infinity;
    if (rate > peak) st.peak[l.id] = rate;
    const minRun = 120 * Math.pow(4, l.order - 1);
    // a run that has not reached a new era for 12 h is stuck: take the deepest reset available
    const stuck = s.time.played - st.lastEra > 12 * 3600;
    const enough = gain.gte(have.mul(stuck ? 0.25 : p.prestigeFactor * 0.5).max(1));
    const declining = Number.isFinite(peak) && rate < peak - Math.log10(1 / 0.8);
    // in the final era, work towards the Omega threshold instead of cycling lower layers
    const omegaHold = l.id !== 'infinity' && s.era >= MAX_ERA && (s.res.existence ?? Big.ZERO).lt(INFINITY_LIMIT);
    if (gain.gte(1) && t >= minRun && enough && (omegaHold ? stuck : declining || stuck)) {
      if (performPrestige(s, l.id)) {
        st.prestiges[l.id] = (st.prestiges[l.id] ?? 0) + 1;
        for (const k of Object.keys(st.peak)) {
          const kl = LAYERS.find((x) => x.id === k)!;
          if (kl.order <= l.order) delete st.peak[k];
        }
        spendPrestige(s, l.id);
        progressed = true;
        break;
      }
    }
  }
  // challenges: committed bots attempt the easiest open tier once their best
  // era clearly exceeds its goal; they give up after an hour and do not retry
  // that tier for a day.
  if (!p.noPrestige && p.kind !== 'idle' && p.kind !== 'random' && hasFeature(s, 'challenges')) {
    if (s.challenge.active) {
      if (s.time.run > 3600) {
        st.challengeBlocked[`${s.challenge.active}:${s.challenge.tier}`] = s.time.played + 86400;
        if (abandonChallenge(s)) st.challengesFailed++;
      }
    } else if (s.time.played - st.lastChallenge > 3600) {
      for (const tier of CHALLENGE_GOALS.keys()) {
        if (s.stats.maxEra < CHALLENGE_GOALS[tier]! + 2) break;
        const c = CHALLENGE_BASES.find((x) => (s.challenge.completed[x.id] ?? 0) === tier && canEnterChallenge(s, x.id, tier)
          && (st.challengeBlocked[`${x.id}:${tier}`] ?? 0) < s.time.played);
        if (c && enterChallenge(s, c.id, tier)) { st.lastChallenge = s.time.played; st.challengesStarted++; progressed = true; break; }
      }
    }
  }
  // spend prestige currencies on upgrades
  for (const l of LAYERS) spendPrestige(s, l.id);
  // clicking
  if (p.cps > 0) {
    const n = Math.round(p.cps * p.decisionEvery);
    for (let i = 0; i < Math.min(n, 50); i++) click(s);
  }
  if (progressed) {
    st.longestStall = Math.max(st.longestStall, s.time.played - st.lastProgress);
    st.lastProgress = s.time.played;
  }
  return progressed;
}

function spendPrestige(s: GameState, layer: LayerId): void {
  const l = LAYERS.find((x) => x.id === layer)!;
  for (let guard = 0; guard < 200; guard++) {
    let best: string | null = null;
    let bestCost: Big | null = null;
    for (const u of l.upgrades) {
      const lvl = s.prestige[layer].upgrades[u.id] ?? 0;
      if (lvl >= u.maxLevel) continue;
      const c = upgradeCost(layer, u.id, lvl);
      if ((s.res[l.currency] ?? Big.ZERO).lt(c)) continue;
      if (!bestCost || c.lt(bestCost)) { bestCost = c; best = u.id; }
    }
    if (!best || !buyUpgrade(s, layer, best)) break;
  }
}

/** Run a bot for `seconds` of game time. dt grows for long runs to keep it fast. */
/** balancing comparison: let the bot play the campaign too (rewards, repeatable tasks) */
export const BOT_OPTS = { campaign: false };

export function runBot(s: GameState, p: BotProfile, seconds: number, seed = 1, onProgress?: (f: number) => void): BotStats {
  const rng = new Rng(seed);
  const st = newStats();
  st.lastProgress = s.time.played;
  const start = s.time.played;
  const end = start + seconds;
  let nextDecision = s.time.played;
  let presentUntil = p.session > 0 ? s.time.played + p.session : Infinity;
  let lastReport = 0;
  while (s.time.played < end) {
    const elapsed = s.time.played - start;
    const present = s.time.played < presentUntil;
    if (!present) {
      // absent: simulate the absence with coarse steps (automation only)
      const absent = Math.min(p.absence, end - s.time.played);
      const steps = Math.max(1, Math.min(600, Math.ceil(absent / 30)));
      for (let i = 0; i < steps; i++) tick(s, absent / steps);
      presentUntil = s.time.played + p.session;
      nextDecision = s.time.played;
      continue;
    }
    const dt = elapsed < 3600 ? 1 : elapsed < 86400 ? 5 : 30;
    tick(s, dt);
    if (s.time.played >= nextDecision) {
      botAct(s, p, rng, st);
      if (BOT_OPTS.campaign) {
        evaluateCampaign(s);
        for (const r of REPEATS) if (canClaimRepeat(s, r)) claimRepeat(s, r.id);
      }
      nextDecision = s.time.played + Math.max(p.decisionEvery, dt);
    }
    if (onProgress && elapsed - lastReport > seconds / 50) { lastReport = elapsed; onProgress(elapsed / seconds); }
  }
  for (const [e, t] of Object.entries(s.stats.eraTimes)) if (st.eraReached[Number(e)] === undefined) st.eraReached[Number(e)] = t;
  return st;
}
