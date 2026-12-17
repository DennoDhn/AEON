import { describe, expect, it } from 'vitest';
import { Big } from '../src/core/bignum';
import { buildProfile } from '../src/dev/tools';
import { createState } from '../src/engine/state';

import {
  STARTER_DESIGNS, buildUnits, frontierRes, canLaunch, finish, frontierUnlocked, hangarCap, launch, predict, resolve, rewardSeconds, sector, secondsOf, simulate, type Design,
} from '../src/engine/frontier';
import { deserialize, serialize } from '../src/save/serialize';

const adv = () => deserialize(buildProfile('advanced'));
const D = (c: Design['chassis'], w: Design['weapon'], d: Design['defense']): Design => ({ id: `${c}${w}${d}`, name: 'x', chassis: c, weapon: w, defense: d });

describe('frontier mechanics', () => {
  it('locked before era 5, never required', () => {
    const s = createState(1, 0);
    expect(frontierUnlocked(s)).toBe(false);
    expect(canLaunch(s, 1).ok).toBe(false);
    expect(buildUnits(s, 'd_lance', 5)).toBe(0);
  });
  it('battles are deterministic for the same seed', () => {
    const mine = [{ design: STARTER_DESIGNS[0]!, n: 8, tier: 1 }, { design: STARTER_DESIGNS[1]!, n: 4, tier: 1 }];
    const foe = sector(42, 2).stacks;
    const a = simulate(mine, foe, 'line', 7), b = simulate(mine, foe, 'line', 7);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.frames.length).toBe(a.ticks);
  });
  it('counters matter: lasers do better against armour than shields, railguns the other way round', () => {
    const fight = (atk: Design, def: Design) => {
      const r = simulate([{ design: atk, n: 10, tier: 1 }], [{ design: def, n: 10, tier: 1 }], 'line', 3);
      return r.stacks[0]!.n / 10 - r.stacks[1]!.n / 10;
    };
    const rail = D('frigate', 'railgun', 'armor'), laser = D('frigate', 'laser', 'armor');
    const shieldFoe = D('frigate', 'missiles', 'shield'), armorFoe = D('frigate', 'missiles', 'armor');
    expect(fight(laser, armorFoe)).toBeGreaterThan(fight(laser, shieldFoe));
    expect(fight(rail, shieldFoe)).toBeGreaterThan(fight(rail, armorFoe));
    // point defence blunts missiles
    const msl = D('frigate', 'missiles', 'armor');
    expect(fight(msl, D('frigate', 'missiles', 'pd'))).toBeLessThan(fight(msl, armorFoe));
  });
  it('sector difficulty rises steadily', () => {
    for (let seed = 1; seed <= 40; seed++) for (let n = 1; n < 12; n++) expect(sector(seed * 7919, n + 1).threat, `seed ${seed} n ${n}`).toBeGreaterThan(sector(seed * 7919, n).threat);
  });
});

describe('frontier operations', () => {
  it('build → launch → resolve: rewards are modest seconds of production, first clears unlock the next sector', () => {
    const s = adv();
    expect(frontierUnlocked(s)).toBe(true);
    const res = frontierRes(s).res;
    s.res[res] = secondsOf(s, 3600).amt;
    expect(buildUnits(s, 'd_lance', 10)).toBe(10);
    expect(buildUnits(s, 'd_warden', 6)).toBe(6);
    expect(buildUnits(s, 'd_hammer', 999)).toBeLessThanOrEqual(hangarCap(s) - 16);
    const p = predict(s, 1);
    expect(p.chance).toBeGreaterThan(0.5);
    const op = launch(s, 'battle', 1)!;
    expect(op).toBeTruthy();
    expect(op.end - op.start).toBeGreaterThanOrEqual(120);
    expect(op.end - op.start).toBeLessThanOrEqual(600);
    expect(canLaunch(s, 1).ok).toBe(false); // one op at a time
    expect(resolve(s, op.start + 1)).toBeNull();
    const before = s.res[res]!;
    const sec = rewardSeconds(s, op);
    expect(sec).toBeLessThanOrEqual(15 * 60);
    const rep = resolve(s, op.end)!;
    expect(rep.won).toBe(true);
    expect(s.frontier.cleared).toBe(1);
    const gained = s.res[res]!.sub(before);
    expect(gained.div(secondsOf(s, 1).amt).toNumber()).toBeLessThanOrEqual(sec * 1.01);
    expect(Object.values(s.frontier.units).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
  it('a defeat costs units only – never resources, buildings or era', () => {
    const s = adv();
    s.res[frontierRes(s).res] = secondsOf(s, 600).amt;
    buildUnits(s, 'd_lance', 2);
    s.frontier.cleared = 11;
    const snap = { era: s.era, res: JSON.stringify(s.res), bld: JSON.stringify(s.buildings) };
    expect(predict(s, 12).chance).toBeLessThan(0.5);
    launch(s, 'battle', 12);
    const rep = finish(s)!;
    expect(rep.won).toBe(false);
    expect(s.era).toBe(snap.era);
    expect(JSON.stringify(s.res)).toBe(snap.res);
    expect(JSON.stringify(s.buildings)).toBe(snap.bld);
    expect(s.frontier.cleared).toBe(11);
    expect(s.frontier.losses).toBe(1);
  });
  it('repeating a cleared sector pays at most ~half the income of the time spent', () => {
    const s = adv();
    s.res[frontierRes(s).res] = secondsOf(s, 3600).amt;
    buildUnits(s, 'd_lance', 10);
    buildUnits(s, 'd_warden', 6);
    s.frontier.cleared = 3;
    for (const n of [1, 2, 3]) {
      s.frontier.units = { d_lance: 10, d_warden: 6 };
      const op = launch(s, 'battle', n)!;
      expect(rewardSeconds(s, op) / (op.end - op.start)).toBeLessThanOrEqual(0.66);
      finish(s);
    }
  });
  it('expeditions run for the chosen time and pay little per minute', () => {
    const s = adv();
    s.res[frontierRes(s).res] = secondsOf(s, 3600).amt;
    buildUnits(s, 'd_warden', 10);
    const op = launch(s, 'expedition', 1, 1800)!;
    expect(op.end - op.start).toBe(1800);
    expect(rewardSeconds(s, op) / 1800).toBeLessThan(0.2);
  });
  it('a running operation survives save/load without storing the replay timeline', () => {
    const s = adv();
    s.res[frontierRes(s).res] = secondsOf(s, 3600).amt;
    buildUnits(s, 'd_lance', 8);
    buildUnits(s, 'd_warden', 4);
    const op = launch(s, 'battle', 1)!;
    const raw = serialize(s);
    expect(raw).not.toContain('"frames"');
    const t = deserialize(raw);
    expect(t.frontier.op).toBeTruthy();
    expect(t.frontier.op!.result.won).toBe(op.result.won);
    expect(t.frontier.op!.result.ticks).toBe(op.result.ticks);
    expect(t.frontier.op!.result.frames.length).toBe(op.result.frames.length);
    // corrupt frontier data falls back safely
    const bad = JSON.parse(raw);
    bad.frontier = { designs: 'x', units: { d_lance: -5 }, op: { squads: [{ design: 'nope', n: 3 }], seed: 1 } };
    const u = deserialize(JSON.stringify(bad));
    expect(u.frontier.designs.length).toBe(3);
    expect(u.frontier.op).toBeNull();
    expect(Big.ZERO).toBeTruthy();
  });
});
