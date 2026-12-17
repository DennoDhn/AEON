import { describe, expect, it } from 'vitest';
import { Big, bulkCost, formatBig, formatStable, maxAffordable } from '../src/core/bignum';

describe('Big', () => {
  it('normalizes and compares', () => {
    expect(Big.fromNumber(1234).m).toBeCloseTo(1.234);
    expect(Big.fromNumber(1234).e).toBe(3);
    expect(Big.fromNumber(5).gt(4)).toBe(true);
    expect(Big.fromNumber(-5).lt(0)).toBe(true);
    expect(Big.raw(1, 400).gt(Big.raw(9, 399))).toBe(true);
  });
  it('arithmetic beyond double range', () => {
    const a = Big.raw(5, 1000);
    expect(a.mul(a).e).toBe(2001);
    expect(a.mul(a).m).toBeCloseTo(2.5);
    expect(a.div(Big.raw(5, 998)).toNumber()).toBeCloseTo(100);
    expect(a.add(1).eq(a)).toBe(true);
    expect(Big.raw(1, 1e6).pow(2).e).toBe(2e6);
    expect(Big.pow10(1e12).log10()).toBe(1e12);
  });
  it('never produces NaN, Infinity or negative zero artefacts', () => {
    expect(Big.fromNumber(NaN).isZero()).toBe(true);
    expect(Big.fromNumber(Infinity).eq(Big.MAX)).toBe(true);
    expect(Big.ONE.div(0).isZero() || Big.ONE.div(0).eq(Big.MAX)).toBe(true);
    expect(Big.fromNumber(3).sub(5).clamp0().isZero()).toBe(true);
    const x = Big.raw(NaN, 5);
    expect(Number.isFinite(x.m) && Number.isFinite(x.e)).toBe(true);
  });
  it('parses all supported notations', () => {
    expect(Big.parse('1e30').e).toBe(30);
    expect(Big.parse('2.5|1000').e).toBe(1000);
    expect(Big.parse('3K').toNumber()).toBe(3000);
    expect(Big.parse('1.5M').toNumber()).toBe(1.5e6);
    expect(Big.parse('kaputt').isZero()).toBe(true);
    for (const v of [Big.raw(1.23, 45), Big.raw(9.99, 1e7), Big.fromNumber(0.5)]) expect(Big.parse(v.toJSON()).eq(v)).toBe(true);
  });
  it('formats in every notation', () => {
    expect(formatBig(1234, 'compact')).toBe('1.23K');
    expect(formatBig(Big.raw(1.5, 9), 'scientific')).toBe('1.50e9');
    expect(formatBig(Big.raw(1.5, 10), 'engineering')).toMatch(/^15(\.0+)?e9$/);
    expect(formatBig(Big.raw(1, 1e7), 'compact')).toMatch(/e/);
    expect(formatBig(0, 'compact')).toBe('0');
    expect(formatBig(Big.raw(1, 3000), 'letters')).not.toMatch(/NaN|undefined/);
  });
  it('bulk cost and MAX purchase are consistent', () => {
    const base = Big.fromNumber(10);
    const r = 1.15;
    const c10 = bulkCost(base, r, 5, 10);
    let sum = 0;
    for (let i = 5; i < 15; i++) sum += 10 * Math.pow(r, i);
    expect(c10.toNumber()).toBeCloseTo(sum, 6);
    const n = maxAffordable(base, r, 5, c10);
    expect(n).toBe(10);
    expect(maxAffordable(base, r, 5, c10.mul(0.999))).toBe(9);
    expect(maxAffordable(base, r, 0, Big.raw(1, 500))).toBeGreaterThan(7000);
  });
});

describe('formatStable (UI display)', () => {
  it('keeps three significant digits incl. trailing zeros', () => {
    expect(formatStable(1200)).toBe('1.20K');
    expect(formatStable(12000)).toBe('12.0K');
    expect(formatStable(120000)).toBe('120K');
    expect(formatStable(5)).toBe('5.00');
    expect(formatStable(0)).toBe('0');
    expect(formatStable(-1500)).toBe('\u22121.50K');
  });
  it('never rounds up into a 4-digit mantissa', () => {
    expect(formatStable(999_999)).toBe('1.00M');
    expect(formatStable(999.6)).toBe('1.00K');
    expect(formatStable(Big.raw(9.999, 40))).toBe('1.00e41');
  });
  it('has a bounded, mostly constant width over 300 orders of magnitude', () => {
    const lens = new Set<number>();
    for (let e = 0; e < 300; e += 0.37) {
      const s = formatStable(Big.pow10(e));
      expect(s).not.toMatch(/NaN|undefined|Infinity/);
      lens.add(s.length);
      expect(s.length).toBeLessThanOrEqual(8);
    }
    expect(lens.size).toBeLessThanOrEqual(6);
  });
  it('width does not depend on the digits within one magnitude', () => {
    const w = (x: number) => formatStable(x).length;
    for (const base of [1e3, 1e6, 1e12, 1e30]) {
      const ws = [1.01, 2.5, 3.33, 7.77, 9.9].map((f) => w(base * f));
      expect(new Set(ws).size).toBe(1);
    }
    expect(formatStable(Big.raw(1.5, 45))).toBe('1.50e45');
    expect(formatStable(Big.raw(1.5, 2e6))).toMatch(/^e2\.00e6$/);
  });
});
