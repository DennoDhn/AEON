import { describe, expect, it } from 'vitest';
import { Big } from '../src/core/bignum';
import { BUILDINGS } from '../src/content/buildings';
import { computeRates } from '../src/engine/economy';
import { markDirty } from '../src/engine/modifiers';
import { createState } from '../src/engine/state';
import { advise, unlockTechFor } from '../src/ui/advisor';

/** The advisor must only say things that are true for the given state. */
describe('advisor (state-based hints)', () => {
  it('fresh start: era goal with a concrete, affordable building to buy', () => {
    const s = createState();
    const hints = advise(s, computeRates(s, 1));
    const goal = hints.find((h) => h.id === 'goal');
    expect(goal).toBeTruthy();
    expect(goal!.action?.run.startsWith('buy:')).toBe(true);
    const bid = goal!.action!.run.slice(4);
    expect(BUILDINGS.find((b) => b.id === bid)).toBeTruthy();
  });

  it('goal title names the next era by number in German (no English era name)', () => {
    const s = createState();
    const goal = advise(s, computeRates(s, 1)).find((h) => h.id === 'goal')!;
    expect(goal.title.startsWith('Ziel Zeitalter 2:')).toBe(true);
    expect(goal.title).not.toMatch(/Industrial|Awakening/);
  });

  it('full storage is reported only when the stock is really at capacity', () => {
    const s = createState();
    s.buildings.spark_cell = 5;
    markDirty(s);
    let r = computeRates(s, 1);
    expect(advise(s, r).some((h) => h.id === 'cap-energy')).toBe(false);
    s.res.energy = r.caps.energy!;
    r = computeRates(s, 1);
    expect(advise(s, r).some((h) => h.id === 'cap-energy')).toBe(true);
  });

  it('evolution hint appears exactly when the era can be advanced', () => {
    const s = createState();
    expect(advise(s, computeRates(s, 1)).some((h) => h.id === 'advance')).toBe(false);
    for (const k of ['energy', 'matter', 'data']) s.res[k] = Big.fromNumber(1e9);
    const hints = advise(s, computeRates(s, 1));
    expect(hints[0]!.id).toBe('advance');
  });

  it('a resource without unlocked producer points to the unlocking technology', () => {
    const s = createState();
    s.era = 2;
    const ut = unlockTechFor(s, 'crystal');
    // either crystal producers are free in era 2, or the advisor names the exact tech
    const locked = BUILDINGS.filter((b) => 'crystal' in b.prod && b.era <= 2 && b.requires);
    if (locked.length) expect(ut?.tech).toBe(locked[0]!.requires);
  });

  it('never recommends prestige when the gain would not at least double the currency', () => {
    const s = createState();
    expect(advise(s, computeRates(s, 1)).some((h) => h.kind === 'prestige')).toBe(false);
  });
});
