import { describe, expect, it } from 'vitest';
import { Big } from '../src/core/bignum';
import { HOME_SITE, NODE_BY_ID, SITES } from '../src/content/atlas';
import { contextAction, runContext } from '../src/engine/context';
import { createState } from '../src/engine/state';
import { siteCapacity, siteLoad } from '../src/engine/world';

const rich = (s: ReturnType<typeof createState>) => { for (const k of Object.keys(s.res)) s.res[k] = Big.fromNumber(1e300); };

describe('context main action', () => {
  it('a new game suggests building at the first base, and running it builds there', () => {
    const s = createState(1);
    s.res.energy = Big.fromNumber(1e6);
    const a = contextAction(s, HOME_SITE);
    expect(a.verb).toBe('build');
    expect(a.ok).toBe(true);
    const before = siteLoad(s, HOME_SITE);
    expect(runContext(s, a).ok).toBe(true);
    expect(siteLoad(s, HOME_SITE)).toBe(before + 1);
  });

  it('without money the build is not offered as possible (falls back to manage)', () => {
    const s = createState(1);
    for (const k of Object.keys(s.res)) s.res[k] = Big.ZERO;
    const a = contextAction(s, HOME_SITE);
    expect(a.verb === 'build' && a.ok).toBe(false);
  });

  it('explore → wait → open → build: the next step is always named after exploring', () => {
    const s = createState(1);
    rich(s);
    s.era = 3;
    const site = SITES.find((x) => x.era === 2 && !s.world.sites[x.id] && !s.world.known[x.id])!;
    const a = contextAction(s, site.id);
    expect(a.verb).toBe('explore');
    expect(runContext(s, a).ok).toBe(true);
    const w = contextAction(s, site.id);
    expect(w.verb).toBe('wait');
    expect(w.progress).toBeGreaterThanOrEqual(0);
    // scan finishes
    s.world.known[site.id] = 1; s.world.scan = null;
    const o = contextAction(s, site.id);
    expect(o.verb).toBe('open');
    expect(o.ok).toBe(true);
    const r = runContext(s, o);
    expect(r.ok).toBe(true);
    expect(r.go).toBe(site.id);
    expect(s.world.sites[site.id]).toBeTruthy();
    expect(['build', 'manage', 'expand', 'modernize']).toContain(contextAction(s, site.id).verb);
  });

  it('on a map level it points at a site below (explore/open) or enters where the bases are', () => {
    const s = createState(1);
    rich(s);
    s.era = 2;
    const parent = NODE_BY_ID[HOME_SITE]!.parent!;
    const a = contextAction(s, parent);
    expect(['explore', 'open', 'enter']).toContain(a.verb);
    if (a.verb === 'explore' || a.verb === 'open') expect(NODE_BY_ID[a.target]!.level).toBe('site');
  });

  it('a full site offers expanding its area', () => {
    const s = createState(1);
    rich(s);
    const st = s.world.sites[HOME_SITE]!;
    st.b.cell = siteCapacity(s, HOME_SITE) + 5;
    const a = contextAction(s, HOME_SITE);
    expect(['expand', 'modernize']).toContain(a.verb);
    if (a.verb === 'expand') {
      const cap = siteCapacity(s, HOME_SITE);
      expect(runContext(s, a).ok).toBe(true);
      expect(siteCapacity(s, HOME_SITE)).toBeGreaterThan(cap);
    }
  });

  it('never throws for any node and any era', () => {
    for (let era = 1; era <= 12; era++) {
      const s = createState(1);
      s.era = era;
      s.stats.maxEra = era;
      for (const n of Object.values(NODE_BY_ID)) expect(() => contextAction(s, n.id)).not.toThrow();
    }
  });
});
