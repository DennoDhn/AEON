/**
 * Procedural star systems and expeditions. Systems are generated purely from
 * (game seed, index) so they are reproducible and need no storage.
 */
import { Big } from '../core/bignum';
import { Rng, hashSeed } from '../core/rng';
import { ARTIFACTS } from './artifacts';
import { onExpedition } from './relics';
import { relicDef } from './relicfx';
import { canAfford, computeRates, pay } from './economy';
import { getMods, hasFeature, markDirty } from './modifiers';
import { pushLog, type GameState } from './state';

export interface StarClass { id: string; name: string; color: string; temp: number; size: number; rich: number }
export const STAR_CLASSES: StarClass[] = [
  { id: 'M', name: 'Roter Zwerg', color: '#ff7a4f', temp: 3200, size: 0.5, rich: 0.8 },
  { id: 'K', name: 'Oranger Zwerg', color: '#ffb36b', temp: 4600, size: 0.75, rich: 1 },
  { id: 'G', name: 'Gelber Zwerg', color: '#fff1a8', temp: 5800, size: 1, rich: 1.1 },
  { id: 'F', name: 'Gelbweißer Stern', color: '#fffbe6', temp: 6800, size: 1.3, rich: 1.2 },
  { id: 'A', name: 'Weißer Stern', color: '#e8f0ff', temp: 8500, size: 1.7, rich: 1.4 },
  { id: 'B', name: 'Blauer Riese', color: '#9fc3ff', temp: 20000, size: 2.6, rich: 1.8 },
  { id: 'N', name: 'Neutronenstern', color: '#c5a3ff', temp: 600000, size: 0.3, rich: 2.4 },
  { id: 'X', name: 'Binärsystem', color: '#ffd6f5', temp: 7000, size: 1.5, rich: 2 },
];

export interface PlanetInfo { kind: string; size: number; orbit: number; color: string; ring: boolean }
export interface SystemInfo {
  index: number;
  name: string;
  star: StarClass;
  distance: number; // light years
  planets: PlanetInfo[];
  danger: number; // 0..1
  richness: number;
  focus: string; // resource emphasis
  colonizable: boolean;
  pos: [number, number, number];
}

const SYL_A = ['Ka', 'Ve', 'Or', 'Tal', 'Ny', 'Sel', 'Ar', 'Um', 'Ix', 'Ze', 'Lo', 'Quo', 'Ery', 'Thal', 'Vor', 'Aes', 'Kry', 'Mi'];
const SYL_B = ['ra', 'ion', 'thys', 'mar', 'ven', 'dos', 'lix', 'nara', 'pha', 'rion', 'tek', 'quis', 'mos', 'dre', 'lun'];
const SUFFIX = ['', ' Prime', ' II', ' Majoris', ' Minoris', ' IV', '-Nebel', ' Tertius'];
const PLANET_KINDS: [string, string][] = [['Gesteinswelt', '#a58c6f'], ['Ozeanwelt', '#3d7bd9'], ['Gasriese', '#d6a35c'], ['Eiswelt', '#bfe6ff'], ['Lavawelt', '#ff5a2b'], ['Dschungelwelt', '#3fae5a'], ['Kristallwelt', '#c49bff']];
const FOCUS = ['orbital', 'helium3', 'exotic', 'trade', 'data', 'stellar', 'dark'];

export function generateSystem(seed: number, index: number): SystemInfo {
  const r = new Rng(hashSeed(`${seed}:sys:${index}`));
  const name = r.pick(SYL_A) + r.pick(SYL_B) + r.pick(SUFFIX);
  const star = STAR_CLASSES[Math.min(STAR_CLASSES.length - 1, Math.floor(Math.pow(r.next(), 1.6) * STAR_CLASSES.length))]!;
  const distance = Math.round(4 + index * 3 + r.range(0, 40) * (1 + index * 0.05));
  const n = r.int(1, 8);
  const planets: PlanetInfo[] = [];
  for (let i = 0; i < n; i++) {
    const [kind, color] = r.pick(PLANET_KINDS);
    planets.push({ kind, color, size: r.range(0.3, kind === 'Gasriese' ? 2.2 : 1.2), orbit: 2 + i * r.range(1.1, 2.2), ring: kind === 'Gasriese' && r.chance(0.5) });
  }
  const danger = Math.min(1, r.range(0, 0.6) + (star.id === 'N' ? 0.3 : 0) + index * 0.004);
  const richness = star.rich * r.range(0.7, 1.5) * (1 + planets.length * 0.08);
  const colonizable = planets.some((p) => p.kind === 'Ozeanwelt' || p.kind === 'Dschungelwelt' || p.kind === 'Gesteinswelt');
  const ang = r.range(0, Math.PI * 2);
  const rad = 8 + Math.sqrt(distance) * 6;
  return { index, name, star, distance, planets, danger, richness, focus: r.pick(FOCUS), colonizable, pos: [Math.cos(ang) * rad, r.range(-3, 3), Math.sin(ang) * rad] };
}

export function expeditionDuration(s: GameState, sys: SystemInfo): number {
  const m = getMods(s);
  const scanners = 1 + (s.buildings.deep_scanner ?? 0) * 0.02;
  return Math.max(20, (90 + sys.distance * 6) / (m.expSpeed * scanners));
}

export function expeditionCost(s: GameState, sys: SystemInfo): Record<string, Big> {
  const ships = Math.ceil(3 + sys.distance / 8 + sys.danger * 10) * Math.pow(1.2, s.exp.done / 10);
  const exotic = Math.pow(10, 3 + sys.distance / 60) * (1 + s.exp.done * 0.1);
  return { ships: Big.fromNumber(Math.ceil(ships)), exotic: Big.fromNumber(exotic) };
}

export function maxExpeditions(s: GameState): number {
  return Math.min(6, 1 + Math.floor((s.buildings.deep_scanner ?? 0) / 10) + Math.floor((s.buildings.colony_yard ?? 0) / 25));
}

export function launchExpedition(s: GameState, index: number): boolean {
  if (!hasFeature(s, 'expeditions')) return false;
  if (!s.exp.discovered.includes(index)) return false;
  if (s.exp.active.some((a) => a.sys === index)) return false;
  if (s.exp.active.length >= maxExpeditions(s)) return false;
  const sys = generateSystem(s.seed, index);
  const cost = expeditionCost(s, sys);
  if (!canAfford(s, cost)) return false;
  pay(s, cost);
  const d = expeditionDuration(s, sys);
  s.exp.active.push({ sys: index, remaining: d, total: d });
  return true;
}

export interface ExpeditionReport { system: string; rewards: string[]; colony: boolean; artifact: string | null; lost: boolean }

function complete(s: GameState, index: number): ExpeditionReport {
  const sys = generateSystem(s.seed, index);
  const r = new Rng(hashSeed(`${s.seed}:exp:${index}:${s.exp.done}`));
  const rep: ExpeditionReport = { system: sys.name, rewards: [], colony: false, artifact: null, lost: false };
  s.exp.done++;
  if (r.chance(sys.danger * 0.25)) {
    rep.lost = true;
    pushLog(s, 'expedition', `Expedition nach ${sys.name} verschollen.`);
  } else {
    const rates = computeRates(s, 1);
    const focus = (s.res[sys.focus] !== undefined && (rates.prod[sys.focus]?.gt(0) ?? false)) ? sys.focus : 'exotic';
    const secs = 300 * sys.richness;
    for (const res of [focus, 'data']) {
      const rate = (rates.prod[res] ?? Big.ZERO).max(1);
      const amt = rate.mul(secs);
      s.res[res] = (s.res[res] ?? Big.ZERO).add(amt);
      rep.rewards.push(res);
    }
    if (sys.colonizable && !s.exp.colonized.includes(index) && r.chance(0.55)) {
      s.exp.colonized.push(index);
      s.res.colonies = (s.res.colonies ?? Big.ZERO).add(Math.max(1, Math.round(sys.planets.length * sys.richness)));
      rep.colony = true;
    }
    const missing = ARTIFACTS.filter((a) => !s.artifacts.includes(a.id));
    if (missing.length && r.chance(0.04 + sys.danger * 0.08)) {
      const a = r.pick(missing);
      s.artifacts.push(a.id);
      rep.artifact = a.name;
      s.relics.history.push({ t: s.time.played, id: a.id, where: `Expedition: ${sys.name}`, dup: false });
      s.relics.fresh.push(a.id);
      markDirty(s);
    } else {
      const f = onExpedition(s, index, sys.name);
      if (f && !f.dup) rep.artifact = relicDef(f.id)!.name;
    }
    pushLog(s, 'expedition', `Expedition nach ${sys.name} zurück${rep.colony ? ' – Kolonie gegründet' : ''}${rep.artifact ? ` – Artefakt: ${rep.artifact}` : ''}`);
  }
  // replace discovered system with a fresh one
  s.exp.discovered = s.exp.discovered.filter((i) => i !== index);
  s.exp.discovered.push(s.exp.nextIndex++);
  return rep;
}

export function tickExpeditions(s: GameState, dt: number, reports?: ExpeditionReport[]): void {
  if (!s.exp.active.length) {
    if (s.auto.autoExpedition && hasFeature(s, 'autoExpedition')) autoLaunch(s);
    return;
  }
  const done: number[] = [];
  for (const a of s.exp.active) {
    a.remaining -= dt;
    if (a.remaining <= 0) done.push(a.sys);
  }
  if (done.length) {
    s.exp.active = s.exp.active.filter((a) => a.remaining > 0);
    for (const d of done) {
      const rep = complete(s, d);
      reports?.push(rep);
    }
  }
  if (s.auto.autoExpedition && hasFeature(s, 'autoExpedition')) autoLaunch(s);
}

function autoLaunch(s: GameState): void {
  for (const idx of [...s.exp.discovered]) {
    if (s.exp.active.length >= maxExpeditions(s)) break;
    launchExpedition(s, idx);
  }
}
