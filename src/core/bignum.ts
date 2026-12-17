/**
 * Big — an immutable arbitrary-magnitude number.
 *
 * Representation: value = m * 10^e with 1 <= |m| < 10 (or m === 0, e === 0).
 * The exponent is a JS double, so magnitudes up to roughly 10^(9e15) remain
 * exact enough for an incremental game (exponents themselves stay integral
 * until 2^53). All operations sanitize their results: NaN collapses to zero,
 * infinities clamp to Big.MAX, so a corrupt intermediate can never poison
 * a save game.
 */
export type BigLike = Big | number | string;

const MAX_EXP = 9e15;

export class Big {
  readonly m: number;
  readonly e: number;

  private constructor(m: number, e: number) {
    this.m = m;
    this.e = e;
  }

  static readonly ZERO = new Big(0, 0);
  static readonly ONE = new Big(1, 0);
  static readonly TEN = new Big(1, 1);
  static readonly MAX = new Big(9.999999, MAX_EXP);

  /** Build from mantissa/exponent pair and normalize. */
  static raw(m: number, e: number): Big {
    if (!Number.isFinite(m) || Number.isNaN(e) || m === 0) return Big.ZERO;
    if (!Number.isFinite(e)) return e > 0 ? Big.MAX : Big.ZERO;
    let mm = m;
    let ee = Math.floor(e);
    // fold fractional exponent part into mantissa
    const frac = e - ee;
    if (frac !== 0) mm *= Math.pow(10, frac);
    const abs = Math.abs(mm);
    if (abs < 1 || abs >= 10) {
      const shift = Math.floor(Math.log10(abs));
      mm = mm / Math.pow(10, shift);
      ee += shift;
      // fix floating drift
      const a2 = Math.abs(mm);
      if (a2 >= 10) { mm /= 10; ee += 1; }
      else if (a2 < 1) { mm *= 10; ee -= 1; }
    }
    if (ee > MAX_EXP) return mm > 0 ? Big.MAX : Big.MAX.neg();
    if (ee < -MAX_EXP) return Big.ZERO;
    return new Big(mm, ee);
  }

  static from(v: BigLike | null | undefined): Big {
    if (v instanceof Big) return v;
    if (v === null || v === undefined) return Big.ZERO;
    if (typeof v === 'number') return Big.fromNumber(v);
    return Big.parse(v);
  }

  static fromNumber(n: number): Big {
    if (Number.isNaN(n) || n === 0) return Big.ZERO;
    if (n === Infinity) return Big.MAX;
    if (n === -Infinity) return Big.MAX.neg();
    const e = Math.floor(Math.log10(Math.abs(n)));
    return Big.raw(n / Math.pow(10, e), e);
  }

  /** Parses "1.5e300", "1.5e1e3" is not supported; accepts plain numbers and "m|e" serial form. */
  static parse(s: string): Big {
    const str = String(s).trim().replace(/,/g, '').replace(/_/g, '');
    if (str === '') return Big.ZERO;
    if (str.includes('|')) {
      const [a, b] = str.split('|');
      return Big.raw(Number(a), Number(b));
    }
    const lower = str.toLowerCase();
    // suffix notation (K, M, B, T, Qa...)
    const suffixMatch = lower.match(/^(-?[\d.]+)\s*([a-z]+)$/);
    if (suffixMatch && !lower.includes('e')) {
      const idx = COMPACT_SUFFIXES.findIndex((x) => x.toLowerCase() === suffixMatch[2]);
      if (idx > 0) return Big.raw(Number(suffixMatch[1]), idx * 3);
    }
    const ei = lower.indexOf('e');
    if (ei >= 0) {
      const mant = ei === 0 ? 1 : Number(lower.slice(0, ei));
      const exp = Number(lower.slice(ei + 1));
      if (!Number.isFinite(mant) || !Number.isFinite(exp)) return Big.ZERO;
      return Big.raw(mant, exp);
    }
    const n = Number(str);
    return Number.isFinite(n) ? Big.fromNumber(n) : Big.ZERO;
  }

  // ---------- predicates ----------
  isZero(): boolean { return this.m === 0; }
  isNeg(): boolean { return this.m < 0; }
  isPos(): boolean { return this.m > 0; }
  sign(): number { return Math.sign(this.m); }

  cmp(o: BigLike): number {
    const b = Big.from(o);
    if (this.m === 0) return -Math.sign(b.m);
    if (b.m === 0) return Math.sign(this.m);
    if (this.m > 0 && b.m < 0) return 1;
    if (this.m < 0 && b.m > 0) return -1;
    const s = Math.sign(this.m);
    if (this.e !== b.e) return this.e > b.e ? s : -s;
    if (this.m === b.m) return 0;
    return this.m > b.m ? 1 : -1;
  }
  gt(o: BigLike): boolean { return this.cmp(o) > 0; }
  gte(o: BigLike): boolean { return this.cmp(o) >= 0; }
  lt(o: BigLike): boolean { return this.cmp(o) < 0; }
  lte(o: BigLike): boolean { return this.cmp(o) <= 0; }
  eq(o: BigLike): boolean { return this.cmp(o) === 0; }

  // ---------- arithmetic ----------
  neg(): Big { return this.m === 0 ? this : new Big(-this.m, this.e); }
  abs(): Big { return this.m < 0 ? new Big(-this.m, this.e) : this; }

  add(o: BigLike): Big {
    const b = Big.from(o);
    if (this.m === 0) return b;
    if (b.m === 0) return this;
    const [hi, lo] = this.e >= b.e ? [this, b] : [b, this];
    const d = hi.e - lo.e;
    if (d > 17) return hi;
    return Big.raw(hi.m + lo.m / Math.pow(10, d), hi.e);
  }
  sub(o: BigLike): Big { return this.add(Big.from(o).neg()); }

  mul(o: BigLike): Big {
    const b = Big.from(o);
    if (this.m === 0 || b.m === 0) return Big.ZERO;
    return Big.raw(this.m * b.m, this.e + b.e);
  }

  div(o: BigLike): Big {
    const b = Big.from(o);
    if (b.m === 0) return this.m === 0 ? Big.ZERO : (this.m > 0 ? Big.MAX : Big.MAX.neg());
    if (this.m === 0) return Big.ZERO;
    return Big.raw(this.m / b.m, this.e - b.e);
  }

  /** this ^ p for real p. Negative bases only for integer p. */
  pow(p: number): Big {
    if (!Number.isFinite(p)) return Big.ZERO;
    if (p === 0) return Big.ONE;
    if (this.m === 0) return Big.ZERO;
    if (this.m < 0) {
      if (!Number.isInteger(p)) return Big.ZERO;
      const r = this.abs().pow(p);
      return p % 2 === 0 ? r : r.neg();
    }
    const l = this.log10() * p;
    return Big.pow10(l);
  }

  /** 10 ^ x for a JS number x (can be huge). */
  static pow10(x: number): Big {
    if (!Number.isFinite(x)) return x > 0 ? Big.MAX : Big.ZERO;
    const e = Math.floor(x);
    return Big.raw(Math.pow(10, x - e), e);
  }

  sqrt(): Big { return this.pow(0.5); }

  log10(): number {
    if (this.m <= 0) return -Infinity;
    return this.e + Math.log10(this.m);
  }
  ln(): number { return this.log10() * Math.LN10; }
  /** log base b of this */
  logb(b: number): number { return this.log10() / Math.log10(b); }

  floor(): Big {
    if (this.e >= 16) return this;
    if (this.e < 0) return this.m < 0 ? Big.ONE.neg() : Big.ZERO;
    return Big.fromNumber(Math.floor(this.toNumber()));
  }
  ceil(): Big {
    if (this.e >= 16) return this;
    if (this.e < 0) return this.m > 0 ? Big.ONE : Big.ZERO;
    return Big.fromNumber(Math.ceil(this.toNumber()));
  }

  max(o: BigLike): Big { const b = Big.from(o); return this.gte(b) ? this : b; }
  min(o: BigLike): Big { const b = Big.from(o); return this.lte(b) ? this : b; }
  /** Clamp to >= 0. */
  clamp0(): Big { return this.m < 0 ? Big.ZERO : this; }

  toNumber(): number {
    if (this.m === 0) return 0;
    if (this.e > 308) return this.m > 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
    if (this.e < -324) return 0;
    return this.m * Math.pow(10, this.e);
  }

  /** Compact serial form used in save games: "mantissa|exponent". */
  toJSON(): string {
    return `${this.m}|${this.e}`;
  }
  toString(): string {
    return this.e < 21 && this.e > -7 ? String(this.toNumber()) : `${this.m}e${this.e}`;
  }
}

export const big = (v: BigLike): Big => Big.from(v);

// ------------------------------------------------------------------
// Formatting
// ------------------------------------------------------------------
export type Notation = 'compact' | 'scientific' | 'engineering' | 'letters';

export const COMPACT_SUFFIXES = [
  '', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No',
  'Dc', 'UDc', 'DDc', 'TDc', 'QaDc', 'QiDc', 'SxDc', 'SpDc', 'OcDc', 'NoDc',
  'Vg', 'UVg', 'DVg', 'TVg', 'QaVg', 'QiVg', 'SxVg', 'SpVg', 'OcVg', 'NoVg',
  'Tg', 'UTg', 'DTg', 'TTg', 'QaTg', 'QiTg', 'SxTg', 'SpTg', 'OcTg', 'NoTg',
  'Qd', 'UQd', 'DQd', 'TQd', 'QaQd', 'QiQd', 'SxQd', 'SpQd', 'OcQd', 'NoQd',
];

function trimNum(n: number, digits: number): string {
  const s = n.toFixed(digits);
  return digits > 0 ? s.replace(/\.?0+$/, '') : s;
}

function letterSuffix(group: number): string {
  // group >= 1 ; a, b, ... z, aa, ab ...
  let g = group - 1;
  let out = '';
  do {
    out = String.fromCharCode(97 + (g % 26)) + out;
    g = Math.floor(g / 26) - 1;
  } while (g >= 0);
  return out;
}

export function formatBig(v: BigLike, notation: Notation = 'compact', digits = 2): string {
  const b = Big.from(v);
  if (b.isZero()) return '0';
  if (b.isNeg()) return '-' + formatBig(b.neg(), notation, digits);
  if (b.e < -3) return b.m.toFixed(digits) + 'e' + b.e;
  if (b.e < 3) {
    const n = b.toNumber();
    return n < 10 && !Number.isInteger(n) ? trimNum(n, digits) : trimNum(n, n < 100 ? 1 : 0);
  }
  if (b.e >= 1e6) {
    // double exponent: e1.23e9
    return 'e' + formatBig(Big.fromNumber(b.e), 'scientific', digits);
  }
  switch (notation) {
    case 'scientific':
      return `${b.m.toFixed(digits)}e${b.e}`;
    case 'engineering': {
      const e3 = Math.floor(b.e / 3) * 3;
      return `${(b.m * Math.pow(10, b.e - e3)).toFixed(digits)}e${e3}`;
    }
    case 'letters': {
      const group = Math.floor(b.e / 3);
      const mm = b.m * Math.pow(10, b.e - group * 3);
      return `${trimNum(mm, digits)}${letterSuffix(group)}`;
    }
    case 'compact':
    default: {
      const group = Math.floor(b.e / 3);
      if (group < COMPACT_SUFFIXES.length) {
        const mm = b.m * Math.pow(10, b.e - group * 3);
        return `${trimNum(mm, mm >= 100 ? 0 : digits)}${COMPACT_SUFFIXES[group]}`;
      }
      return `${b.m.toFixed(digits)}e${b.e}`;
    }
  }
}

/**
 * Display formatting with a stable shape: always three significant digits
 * (trailing zeros kept: 1.20K, 12.0K, 120K), compact suffixes up to Dc and
 * scientific notation beyond, so a value's text width only changes at rare
 * magnitude thresholds – never from tick to tick. The simulation keeps full
 * precision; only the presentation is fixed.
 */
export const STABLE_SUFFIX_MAX = 12; // '', K … Dc  (e0 … e35)
function sig3(mm: number): string {
  return mm < 10 ? mm.toFixed(2) : mm < 100 ? mm.toFixed(1) : mm.toFixed(0);
}
export function formatStable(v: BigLike, notation: Notation = 'compact'): string {
  const b = Big.from(v);
  if (b.isZero()) return '0';
  if (b.isNeg()) return '\u2212' + formatStable(b.neg(), notation);
  // renormalise so that rounding to 3 digits never produces "1000K"
  let m = Number(b.m.toPrecision(3));
  let e = b.e;
  if (m >= 10) { m /= 10; e += 1; }
  if (e >= 1e6) return 'e' + formatStable(Big.fromNumber(e), 'scientific');
  if (e < -2) return `${m.toFixed(2)}e${e}`;
  if (e < 3) return sig3(m * Math.pow(10, e));
  switch (notation) {
    case 'scientific':
      return `${m.toFixed(2)}e${e}`;
    case 'engineering': {
      const e3 = Math.floor(e / 3) * 3;
      return `${sig3(m * Math.pow(10, e - e3))}e${e3}`;
    }
    case 'letters': {
      const group = Math.floor(e / 3);
      return `${sig3(m * Math.pow(10, e - group * 3))}${letterSuffix(group)}`;
    }
    case 'compact':
    default: {
      const group = Math.floor(e / 3);
      if (group < STABLE_SUFFIX_MAX) return `${sig3(m * Math.pow(10, e - group * 3))}${COMPACT_SUFFIXES[group]}`;
      return `${m.toFixed(2)}e${e}`;
    }
  }
}

/** Geometric bulk cost: base * r^owned * (r^n - 1)/(r - 1). */
export function bulkCost(base: Big, r: number, owned: number, n: number): Big {
  if (n <= 0) return Big.ZERO;
  const start = base.mul(Big.pow10(owned * Math.log10(r)));
  if (r === 1) return start.mul(n);
  const factor = Big.pow10(n * Math.log10(r)).sub(1).div(r - 1);
  return start.mul(factor);
}

/** Max count affordable with `budget` for geometric cost. */
export function maxAffordable(base: Big, r: number, owned: number, budget: Big): number {
  if (budget.lte(0) || base.lte(0)) return 0;
  const start = base.mul(Big.pow10(owned * Math.log10(r)));
  if (budget.lt(start)) return 0;
  if (r === 1) return Math.floor(budget.div(start).toNumber());
  // n = floor(log_r(budget*(r-1)/start + 1))
  const inner = budget.mul(r - 1).div(start).add(1);
  let n = Math.floor(inner.log10() / Math.log10(r) + 1e-9);
  // guard rounding
  while (n > 0 && bulkCost(base, r, owned, n).gt(budget)) n--;
  return Math.max(0, n);
}
