/**
 * Developer / QA manipulation helpers. Pure functions on GameState so they are
 * usable from the dev panel, from workers and from tests. Every mutating helper
 * marks the state as a test profile – manipulated saves must never look like
 * regular progress.
 */
import { Big } from '../core/bignum';
import { ACHIEVEMENTS } from '../content/achievements';
import { BUILDINGS } from '../content/buildings';
import { CHALLENGE_BASES, CHALLENGE_GOALS } from '../content/challenges';
import { ERAS, MAX_ERA } from '../content/eras';
import { LAYERS, type LayerId } from '../content/prestige';
import { PROJECTS } from '../content/projects';
import { PRODUCIBLE, RESOURCES } from '../content/resources';
import { TECHS } from '../content/techs';
import { BOTS, runBot, type BotKind } from '../balance/bot';
import { ARTIFACTS } from '../engine/artifacts';
import { capOf } from '../engine/economy';
import { getMods, markDirty } from '../engine/modifiers';
import { resetRun } from '../engine/prestige';
import { RELICS } from '../content/relics';
import { createState, pushLog, SAVE_VERSION, type GameState } from '../engine/state';
import { serialize } from '../save/serialize';
import { SITES } from '../content/atlas';
import { emptySite, setSpec, suggestSpec, syncWorld, touchWorld } from '../engine/world';

export function markTest(s: GameState, reason: string): void {
  if (!s.meta.isTest) {
    s.meta.isTest = true;
    s.meta.testReason = reason;
  }
  pushLog(s, 'system', `[Dev] ${reason}`);
}

export type ResOp = 'add' | 'sub' | 'set' | 'mulPct' | 'fill';

export function modifyResource(s: GameState, res: string, op: ResOp, value: Big): void {
  const cur = s.res[res] ?? Big.ZERO;
  let next: Big;
  switch (op) {
    case 'add': next = cur.add(value); break;
    case 'sub': next = cur.sub(value); break;
    case 'set': next = value; break;
    case 'mulPct': next = cur.mul(value.div(100)); break;
    case 'fill': next = capOf(s, res) ?? cur.max(value); break;
  }
  s.res[res] = next.clamp0();
  markTest(s, `Ressource ${res} ${op} ${value.toString()}`);
}

export function scaleAllResources(s: GameState, factor: Big): void {
  for (const r of PRODUCIBLE) {
    if (r.era > s.era) continue;
    const v = (s.res[r.id] ?? Big.ZERO).max(1).mul(factor);
    const cap = capOf(s, r.id);
    s.res[r.id] = cap ? v.min(cap) : v;
  }
  markTest(s, `Alle Ressourcen ×${factor.toString()}`);
}

export function setEra(s: GameState, era: number): void {
  s.era = Math.max(1, Math.min(MAX_ERA, Math.round(era)));
  s.stats.maxEra = Math.max(s.stats.maxEra, s.era);
  for (let e = 1; e <= s.era; e++) if (s.stats.eraTimes[e] === undefined) s.stats.eraTimes[e] = s.time.played;
  markDirty(s);
  markTest(s, `Zeitalter gesetzt: ${s.era}`);
}

export function unlockTechs(s: GameState, maxEra = s.era, kinds: string[] = ['unlock', 'key', 'refine']): number {
  let n = 0;
  const taken = new Set(Object.keys(s.techs).map((id) => TECHS.find((t) => t.id === id)?.group).filter(Boolean));
  for (const t of TECHS) {
    if (t.era > maxEra || s.techs[t.id] || !kinds.includes(t.kind)) continue;
    if (t.group) { if (taken.has(t.group)) continue; taken.add(t.group); }
    s.techs[t.id] = 1;
    n++;
  }
  markDirty(s);
  markTest(s, `${n} Technologien freigeschaltet`);
  return n;
}

export function grantBuildings(s: GameState, count: number, maxEra = s.era): void {
  for (const b of BUILDINGS) if (b.era <= maxEra) s.buildings[b.id] = Math.max(s.buildings[b.id] ?? 0, count);
  markDirty(s);
  markTest(s, `Gebäude auf ${count} gesetzt`);
}

/** dev: explore and open every place up to an era and spread the buildings over them again */
export function openWorld(s: GameState, maxEra = s.era, redistribute = true): number {
  let n = 0;
  for (const x of SITES) {
    if (x.era > maxEra) continue;
    s.world.known[x.id] = 1;
    if (!s.world.sites[x.id]) { s.world.sites[x.id] = emptySite(); n++; }
  }
  if (s.world.scan && s.world.known[s.world.scan.id]) s.world.scan = null;
  if (redistribute) {
    for (const st of Object.values(s.world.sites)) { st.b = {}; st.lv = {}; st.mode = {}; st.off = {}; }
    touchWorld(s);
    syncWorld(s);
    for (const id of Object.keys(s.world.sites)) { const sp = suggestSpec(s, id); if (sp) setSpec(s, id, sp); }
  }
  markDirty(s);
  markTest(s, `Welt bis Zeitalter ${maxEra} erschlossen`);
  return n;
}

/** dev: explore every visible place (no opening) */
export function exploreWorld(s: GameState): number {
  let n = 0;
  for (const x of SITES) if (x.era <= s.era && !s.world.known[x.id]) { s.world.known[x.id] = 1; n++; }
  s.world.scan = null;
  markTest(s, `${n} Gebiete erkundet`);
  return n;
}

export function unlockAchievements(s: GameState): void {
  for (const a of ACHIEVEMENTS) s.achievements[a.id] ??= Date.now();
  markDirty(s);
  markTest(s, 'Alle Errungenschaften');
}

export function grantPrestige(s: GameState, layer: LayerId, amount: Big): void {
  const l = LAYERS.find((x) => x.id === layer)!;
  s.res[l.currency] = (s.res[l.currency] ?? Big.ZERO).add(amount);
  s.prestige[layer].count = Math.max(1, s.prestige[layer].count);
  s.prestige[layer].total = s.prestige[layer].total.add(amount);
  if (layer !== 'infinity') s.stats.maxEra = Math.max(s.stats.maxEra, l.unlockEra);
  markDirty(s);
  markTest(s, `${l.name}: +${amount.toString()}`);
}

export function completeChallenges(s: GameState): void {
  for (const c of CHALLENGE_BASES) s.challenge.completed[c.id] = CHALLENGE_GOALS.length;
  markDirty(s);
  markTest(s, 'Alle Herausforderungen abgeschlossen');
}

export function completeProjects(s: GameState): void {
  for (const p of PROJECTS) if (p.era <= s.era) s.projects[p.id] = { stage: p.stages, progress: {} };
  markDirty(s);
  markTest(s, 'Megaprojekte vollendet');
}

export function grantArtifacts(s: GameState): void {
  s.artifacts = ARTIFACTS.map((a) => a.id);
  for (const r of RELICS) if (!s.relics.owned[r.id]) {
    s.relics.owned[r.id] = { lv: 0, found: s.time.played, where: 'Entwicklerwerkzeug' };
    s.relics.history.push({ t: s.time.played, id: r.id, where: 'Entwicklerwerkzeug', dup: false });
  }
  s.relics.frags += 40;
  markDirty(s);
  markTest(s, 'Alle Artefakte');
}

export type Subsystem = 'resources' | 'buildings' | 'techs' | 'automation' | 'achievements' | 'prestige' | 'challenges' | 'projects' | 'expeditions' | 'events' | 'run';

export function resetSubsystem(s: GameState, sys: Subsystem): void {
  const fresh = createState(s.seed);
  switch (sys) {
    case 'resources': for (const r of RESOURCES) s.res[r.id] = fresh.res[r.id] ?? Big.ZERO; break;
    case 'buildings': s.buildings = {}; s.paused = {}; break;
    case 'techs': s.techs = {}; s.doctrineMemory = {}; break;
    case 'automation': s.auto = fresh.auto; break;
    case 'achievements': s.achievements = {}; s.secrets = {}; break;
    case 'prestige': s.prestige = fresh.prestige; for (const l of LAYERS) s.res[l.currency] = Big.ZERO; s.reality = 'prime'; break;
    case 'challenges': s.challenge = fresh.challenge; break;
    case 'projects': s.projects = {}; break;
    case 'expeditions': s.exp = fresh.exp; s.artifacts = []; break;
    case 'events': s.events = fresh.events; s.temps = []; break;
    case 'run': resetRun(s, null); break;
  }
  markDirty(s);
  markTest(s, `Subsystem zurückgesetzt: ${sys}`);
}

// ---------------------------------------------------------------- test profiles

export type ProfileId = 'fresh' | 'bot10m' | 'bot1h' | 'bot1d' | 'bot1w' | 'advanced' | 'allEras' | 'endgame' | 'extreme' | 'corrupt' | 'oldV1';

export const PROFILES: { id: ProfileId; name: string; desc: string; slow?: boolean }[] = [
  { id: 'fresh', name: 'Neues Spiel', desc: 'Leerer Startzustand.' },
  { id: 'bot10m', name: '10 Minuten', desc: 'Aktiver Simulationsspieler, 10 Minuten.' },
  { id: 'bot1h', name: '1 Stunde', desc: 'Aktiver Simulationsspieler, 1 Stunde.' },
  { id: 'bot1d', name: '1 Tag', desc: 'Aktiver Simulationsspieler mit Prestige, 24 Stunden.', slow: true },
  { id: 'bot1w', name: '1 Woche', desc: 'Gelegenheitsspieler, 7 Tage (dauert etwas).', slow: true },
  { id: 'advanced', name: 'Fortgeschritten', desc: 'Zeitalter 6, Forschung und Gebäude gesetzt, erste Prestige-Ebenen.' },
  { id: 'allEras', name: 'Alle Zeitalter', desc: 'Zeitalter 12 mit allen Freischaltungen.' },
  { id: 'endgame', name: 'Endgame', desc: 'Alle Ebenen, Herausforderungen, Projekte und Artefakte.' },
  { id: 'extreme', name: 'Extremwerte', desc: 'Ressourcen jenseits von 1e1000, Grenzfälle der Zahlenformatierung.' },
  { id: 'corrupt', name: 'Beschädigter Stand', desc: 'Absichtlich defekte Werte (NaN, negative Zahlen, fehlende Felder) – prüft die Reparatur.' },
  { id: 'oldV1', name: 'Alter Stand (v1)', desc: 'Speicherformat Version 1 – prüft die Migration.' },
];

function synthetic(era: number, count: number, seed: number): GameState {
  const s = createState(seed);
  setEra(s, era);
  unlockTechs(s, era);
  grantBuildings(s, count, era);
  openWorld(s, era);
  for (const r of PRODUCIBLE) {
    if (r.era > era) continue;
    const scale = ERAS[era - 1]!.scale;
    s.res[r.id] = Big.pow10(Math.max(1, scale - r.lv + 1));
    s.runTotal[r.id] = s.res[r.id]!.mul(10);
    s.allTotal[r.id] = s.res[r.id]!.mul(100);
  }
  for (const l of LAYERS) s.layerValue[l.id] = Big.pow10(ERAS[era - 1]!.scale + 2);
  s.time.played = era * 3 * 3600;
  s.time.run = 1800;
  s.stats.clicks = 500 * era;
  return s;
}

/**
 * Builds a test profile and returns the serialized save (JSON string). Corrupt
 * and old-version profiles deliberately produce raw data for the loader.
 */
export function buildProfile(id: ProfileId, seed = 12345, onProgress?: (f: number) => void): string {
  let s: GameState;
  const bot = (kind: BotKind, secs: number, prestige: boolean) => {
    s = createState(seed);
    runBot(s, { ...BOTS[kind], noPrestige: !prestige }, secs, seed, onProgress);
    markTest(s, `Testprofil: ${PROFILES.find((p) => p.id === id)!.name}`);
    return serialize(s);
  };
  switch (id) {
    case 'fresh': s = createState(seed); markTest(s, 'Testprofil: Neues Spiel'); return serialize(s);
    case 'bot10m': return bot('active', 600, false);
    case 'bot1h': return bot('active', 3600, false);
    case 'bot1d': return bot('active', 86400, true);
    case 'bot1w': return bot('casual', 7 * 86400, true);
    case 'advanced': {
      s = synthetic(6, 40, seed);
      grantPrestige(s, 'rebirth', Big.fromNumber(500));
      grantPrestige(s, 'ascension', Big.fromNumber(20));
      return serialize(s);
    }
    case 'allEras': s = synthetic(12, 80, seed); return serialize(s);
    case 'endgame': {
      s = synthetic(12, 200, seed);
      for (const l of LAYERS) grantPrestige(s, l.id, Big.pow10(6 - l.order));
      completeChallenges(s);
      completeProjects(s);
      grantArtifacts(s);
      unlockAchievements(s);
      for (const l of LAYERS) for (const u of l.upgrades) s.prestige[l.id].upgrades[u.id] = Math.min(u.maxLevel, 5);
      markDirty(s);
      void getMods(s);
      return serialize(s);
    }
    case 'extreme': {
      s = synthetic(12, 5000, seed);
      s.res.energy = Big.raw(9.99, 1e6);
      s.res.matter = Big.raw(1, 1e15);
      s.res.data = Big.raw(5, 308);
      s.res.existence = Big.raw(1, 1e9);
      s.res.echoes = Big.raw(1, 1e5);
      s.layerValue.rebirth = Big.raw(1, 1e7);
      markTest(s, 'Testprofil: Extremwerte');
      return serialize(s);
    }
    case 'corrupt': {
      s = synthetic(4, 20, seed);
      markTest(s, 'Testprofil: Beschädigt');
      const raw = JSON.parse(serialize(s)) as Record<string, unknown> & { res: Record<string, unknown>; buildings: Record<string, unknown> };
      raw.res.energy = 'NaN|NaN';
      raw.res.matter = '-5|3';
      raw.res.data = null;
      raw.buildings.spark_cell = -7;
      raw.buildings.unknown_building = 99;
      raw.era = 99;
      delete raw.auto;
      raw.techs = 'kaputt';
      return JSON.stringify(raw);
    }
    case 'oldV1': {
      const raw = {
        version: 1, seed, rng: seed,
        meta: { created: Date.now() - 86400000, lastTick: Date.now(), isTest: true, testReason: 'Testprofil: Alter Stand (v1)', name: 'Alt' },
        time: { played: 7200, run: 3600, layer: { rebirth: 3600 } },
        era: 3,
        res: { energy: '5|6', matter: '2|5', data: '1|4', echoes: '3|0' },
        runTotal: {}, allTotal: {},
        runValue: '1|9',
        buildings: { spark_cell: 40, dynamo: 25 },
        research: ['t_autobuild'],
        prestige: { rebirth: { count: 2, upgrades: {}, best: '3|0', total: '3|0', lastTime: 0 } },
        auto: { master: true, autobuy: {}, priority: {}, reserve: 0, smart: true, queue: [], autoResearch: false, researchCheapest: false, rules: [{ id: 'r1', name: 'Alt', enabled: true, mode: 'all', conds: [], action: { type: 'advanceEra' }, fired: 0 }] },
        stats: { clicks: 10, bought: 65, researched: 1, maxEra: 3, eraTimes: { 1: 0, 2: 1000, 3: 5000 }, eventsSeen: 0, projectStages: 0 },
        log: [],
      };
      return JSON.stringify(raw);
    }
  }
}

export { SAVE_VERSION };

// ------------------------------------------------------------------ UI stress

/**
 * "Ressourcen-Sturm": every `ms` each resource jumps to another order of
 * magnitude (1 … 1e150, occasionally 0) – the worst case for UI layout
 * stability. Marks the save as a test. Returns a stop function.
 */
export function startResourceStorm(getState: () => GameState, ms = 120, onTick?: () => void): () => void {
  markTest(getState(), 'UI-Stresstest: Ressourcen-Sturm');
  const EXP = [0, 1, 3, 7, 12, 33, 64, 150, 2, 0.5, -1];
  let k = 0;
  const id = setInterval(() => {
    const s = getState();
    k++;
    for (const r of Object.keys(s.res)) {
      const e = EXP[(k + r.length) % EXP.length]!;
      s.res[r] = e < 0 ? Big.ZERO : Big.pow10(e).mul(1 + (k % 7) * 1.1);
    }
    onTick?.();
  }, ms);
  return () => clearInterval(id);
}
