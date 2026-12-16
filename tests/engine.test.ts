import { describe, expect, it } from 'vitest';
import { Big } from '../src/core/bignum';
import { BOTS, runBot } from '../src/balance/bot';
import { buildingCost, buyBuilding, computeRates, maxBuyable } from '../src/engine/economy';
import { markDirty } from '../src/engine/modifiers';
import { simulateOffline } from '../src/engine/offline';
import { performPrestige, prestigeGain, enterChallenge, abandonChallenge } from '../src/engine/prestige';
import { advanceEra, canAdvanceEra, research, techStatus } from '../src/engine/progression';
import { createState, type GameState } from '../src/engine/state';
import { tick, click } from '../src/engine/sim';
import { newRule, tickAutomation } from '../src/engine/automation';
import { TECH_BY_ID } from '../src/content/techs';
import { deserialize, serialize } from '../src/save/serialize';

function finite(s: GameState): string[] {
  return Object.entries(s.res).filter(([, v]) => !Number.isFinite(v.m) || !Number.isFinite(v.e) || v.m < 0).map(([k]) => k);
}

describe('economy', () => {
  it('starts playable: pulse → first building → production', () => {
    const s = createState(1);
    for (let i = 0; i < 20; i++) click(s);
    expect(maxBuyable(s, 'spark_cell')).toBeGreaterThan(0);
    expect(buyBuilding(s, 'spark_cell', 1)).toBe(1);
    const r = computeRates(s, 1);
    expect(r.net.energy!.gt(0)).toBe(true);
  });
  it('bulk buying 10 costs the same as 10 single purchases', () => {
    const a = createState(1), b = createState(1);
    a.res.energy = b.res.energy = Big.fromNumber(1e9);
    const cost10 = buildingCost(a, 'spark_cell', 10).energy!;
    buyBuilding(a, 'spark_cell', 10);
    for (let i = 0; i < 10; i++) buyBuilding(b, 'spark_cell', 1);
    expect(a.buildings.spark_cell).toBe(10);
    expect(b.buildings.spark_cell).toBe(10);
    expect(a.res.energy!.toNumber()).toBeCloseTo(b.res.energy!.toNumber(), 3);
    expect(Big.fromNumber(1e9).sub(a.res.energy!).toNumber()).toBeCloseTo(cost10.toNumber(), 3);
  });
  it('MAX never overspends', () => {
    const s = createState(1);
    s.res.energy = Big.fromNumber(123456);
    const n = buyBuilding(s, 'spark_cell', 'max');
    expect(n).toBeGreaterThan(0);
    expect(s.res.energy!.gte(0)).toBe(true);
    expect(maxBuyable(s, 'spark_cell')).toBe(0);
  });
  it('respects storage caps and never goes negative under heavy consumption', () => {
    const s = createState(1);
    s.buildings.spark_cell = 200;
    s.buildings.matter_siphon = 500;
    markDirty(s);
    for (let i = 0; i < 300; i++) tick(s, 1);
    const cap = computeRates(s, 1).caps.energy!;
    expect(s.res.energy!.lte(cap.mul(1.0001))).toBe(true);
    expect(finite(s)).toEqual([]);
  });
});

describe('progression', () => {
  it('research pays costs and unlocks', () => {
    const s = createState(1);
    const t = Object.values(TECH_BY_ID).find((x) => x.era === 1 && x.req.length === 0 && !x.reqBuilding)!;
    expect(techStatus(s, t)).toBe('available');
    s.res.data = Big.fromNumber(1e12); s.res.energy = Big.fromNumber(1e12); s.res.matter = Big.fromNumber(1e12);
    expect(research(s, t.id)).toBe(true);
    expect(s.techs[t.id]).toBe(1);
    expect(research(s, t.id)).toBe(false);
  });
  it('era advancement is a threshold, not a purchase', () => {
    const s = createState(1);
    s.res.energy = Big.fromNumber(1e9); s.res.matter = Big.fromNumber(1e9); s.res.data = Big.fromNumber(1e9);
    expect(canAdvanceEra(s)).toBe(true);
    const e = s.res.energy!;
    expect(advanceEra(s)).toBe(true);
    expect(s.era).toBe(2);
    expect(s.res.energy!.eq(e)).toBe(true);
  });
});

describe('prestige', () => {
  it('no gain before the layer threshold; reset keeps currency', () => {
    const s = createState(1);
    expect(prestigeGain(s, 'rebirth').isZero()).toBe(true);
    expect(performPrestige(s, 'rebirth')).toBe(false);
    s.era = 3; s.stats.maxEra = 3;
    s.layerValue.rebirth = Big.pow10(12);
    s.buildings.spark_cell = 50;
    const g = prestigeGain(s, 'rebirth');
    expect(g.gte(1)).toBe(true);
    expect(performPrestige(s, 'rebirth')).toBe(true);
    expect(s.res.echoes!.eq(g)).toBe(true);
    expect(s.buildings.spark_cell).toBeUndefined();
    expect(s.era).toBe(1);
    expect(s.prestige.rebirth.count).toBe(1);
  });
  it('gain grows monotonically with value', () => {
    const s = createState(1);
    s.era = 3; s.stats.maxEra = 3;
    let prev = Big.ZERO;
    for (let L = 8; L < 60; L += 4) {
      s.layerValue.rebirth = Big.pow10(L);
      const g = prestigeGain(s, 'rebirth');
      expect(g.gte(prev)).toBe(true);
      prev = g;
    }
  });
  it('challenge entry requires the feature', () => {
    const s = createState(1);
    expect(enterChallenge(s, 'c_blackout', 0)).toBe(false);
    s.prestige.rebirth.upgrades.e_challenges = 1;
    markDirty(s);
    expect(enterChallenge(s, 'c_blackout', 0)).toBe(true);
    expect(s.challenge.active).toBe('c_blackout');
    // a challenge can always be left, even without any echo gain
    expect(abandonChallenge(s)).toBe(true);
    expect(s.challenge.active).toBe(null);
    expect(s.challenge.completed.c_blackout ?? 0).toBe(0);
    expect(abandonChallenge(s)).toBe(false);
  });
});

describe('automation', () => {
  it('rules fire only when conditions hold and respect reserves', () => {
    const s = createState(1);
    s.techs.t_logic = 1;
    s.auto.rules.push({ ...newRule(s), conds: [{ type: 'res', res: 'energy', op: '>', value: '100' }], action: { type: 'buy', b: 'spark_cell', amount: 'max' }, reserve: { res: 'energy', pct: 50 } });
    markDirty(s);
    s.res.energy = Big.fromNumber(50);
    tickAutomation(s);
    expect(s.buildings.spark_cell ?? 0).toBe(0);
    // reserve is relative to the storage cap (2000 energy): keep >= 1000
    s.res.energy = Big.fromNumber(1900);
    tickAutomation(s);
    expect(s.buildings.spark_cell ?? 0).toBeGreaterThan(0);
    expect(s.res.energy!.toNumber()).toBeGreaterThanOrEqual(999);
  });
});

describe('simulation', () => {
  it('is deterministic for the same seed', () => {
    const a = createState(99), b = createState(99);
    runBot(a, BOTS.active, 1800, 5);
    runBot(b, BOTS.active, 1800, 5);
    expect(serialize(a)).toBe(serialize(b));
  });
  it('offline simulation ≈ online simulation (same rules, coarser steps)', () => {
    const base = createState(7);
    runBot(base, { ...BOTS.active, noPrestige: true }, 1200, 7);
    base.auto.autobuy = {};
    const online = deserialize(serialize(base));
    const offline = deserialize(serialize(base));
    for (let i = 0; i < 3600; i++) tick(online, 1);
    const sum = simulateOffline(offline, 3600);
    expect(sum.seconds).toBe(3600);
    for (const r of ['energy', 'matter', 'data']) {
      const a = online.runTotal[r]!.log10(), b = offline.runTotal[r]!.log10();
      if (Number.isFinite(a)) expect(Math.abs(a - b), r).toBeLessThan(0.1);
    }
  });
  it('offline ≈ online with active autobuyer: capacity metrics agree (regression)', () => {
    // Stock of a resource the autobuyer keeps spending (energy) is a sawtooth and
    // depends on when the last purchase happened; production capacity must agree.
    const base = createState(9, 0);
    runBot(base, BOTS.active, 1800, 3);
    const online = deserialize(serialize(base));
    const offline = deserialize(serialize(base));
    for (let i = 0; i < 3600; i++) simulateOffline(online, 1, { maxSteps: 2 });
    simulateOffline(offline, 3600);
    const count = (s: typeof base) => Object.values(s.buildings).reduce((a, b) => a + b, 0);
    expect(Math.abs(count(online) - count(offline)) / count(online)).toBeLessThan(0.01);
    expect(Object.keys(online.techs).length).toBe(Object.keys(offline.techs).length);
    expect(online.era).toBe(offline.era);
    const v1 = computeRates(online, 1).valueRate.log10(), v2 = computeRates(offline, 1).valueRate.log10();
    expect(Math.abs(v1 - v2)).toBeLessThan(0.02);
    for (const r of ['energy', 'matter', 'data', 'metal']) {
      expect(Math.abs(online.allTotal[r]!.log10() - offline.allTotal[r]!.log10()), r).toBeLessThan(0.02);
    }
  });
  it('automation runs at a 1 s cadence independent of the step size', () => {
    const count = (dt: number) => {
      const s = createState(5, 0);
      let runs = 0;
      for (let t = 0; t < 60; t += dt) { const before = s.stats.automationRuns ?? 0; tick(s, dt); runs += (s.stats.automationRuns ?? 0) - before; }
      return runs;
    };
    expect(count(0.5)).toBe(60);
    expect(Math.abs(count(0.7) - 60)).toBeLessThanOrEqual(1);
    expect(Math.abs(count(0.3) - 60)).toBeLessThanOrEqual(1);
  });
  it('long offline (30 days) stays finite and fast', () => {
    const s = createState(3);
    runBot(s, BOTS.active, 3600, 3);
    const t0 = Date.now();
    const sum = simulateOffline(s, 30 * 86400);
    expect(Date.now() - t0).toBeLessThan(20000);
    expect(sum.steps).toBeLessThanOrEqual(2400);
    expect(finite(s)).toEqual([]);
  });
});
