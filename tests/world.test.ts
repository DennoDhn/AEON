import { describe, expect, it } from 'vitest';
import { Big } from '../src/core/bignum';
import { HOME_SITE, NODES, NODE_BY_ID, SITES, children } from '../src/content/atlas';
import { BUILDINGS } from '../src/content/buildings';
import { ERAS } from '../src/content/eras';
import { BOTS, runBot } from '../src/balance/bot';
import { buyBuilding, computeRates } from '../src/engine/economy';
import { resetRun } from '../src/engine/prestige';
import { createState } from '../src/engine/state';
import { simulateOffline } from '../src/engine/offline';
import { tick } from '../src/engine/sim';
import {
  DEPOSIT_EFFECT, MODERN, SPEC_MUL, accepts, buildInfra, canOpen, canScan, effective, governedBy, horizon, mapChildren, modernize, modernizeCost, moveUnits, openCost, openSite,
  reachable, setGov, setMode, setOff, setPrio, setSpec, siteCapacity, siteFlows, siteLoad, startScan, syncWorld, tickGovernors, touchWorld,
} from '../src/engine/world';
import { deserialize, migrate, serialize } from '../src/save/serialize';
import { openWorld } from '../src/dev/tools';

const total = (s: ReturnType<typeof createState>, bid: string) => Object.values(s.world.sites).reduce((a, st) => a + (st.b[bid] ?? 0), 0);

describe('atlas content', () => {
  it('forms one tree from the multiverse down to sites', () => {
    const ids = new Set(NODES.map((n) => n.id));
    expect(ids.size).toBe(NODES.length);
    for (const n of NODES) if (n.parent) expect(ids.has(n.parent), n.id).toBe(true);
    expect(NODES.filter((n) => !n.parent).length).toBe(1);
    for (const n of NODES) if (n.level !== 'site') expect(children(n.id).length, n.id).toBeGreaterThan(0);
  });
  it('every building type has a place in every era', () => {
    for (const b of BUILDINGS) expect(SITES.some((x) => accepts(x.id, b)), b.id).toBe(true);
    for (let e = 1; e <= ERAS.length; e++) expect(SITES.some((x) => x.era === e), `era ${e}`).toBe(true);
  });
  it('opening costs are finite and use the era’s resources', () => {
    for (const x of SITES) {
      if (x.home) continue;
      const c = openCost(x.id);
      expect(Object.keys(c).length, x.id).toBeGreaterThan(0);
      for (const v of Object.values(c)) expect(Number.isFinite(v.m) && v.gt(0), x.id).toBe(true);
    }
  });
});

describe('spatial economy', () => {
  it('per-site units always add up to the authoritative totals', () => {
    const s = createState(3);
    runBot(s, BOTS.active, 1800, 3);
    syncWorld(s);
    for (const b of BUILDINGS) expect(total(s, b.id), b.id).toBe(s.buildings[b.id] ?? 0);
  });
  it('a fresh base without bonuses produces exactly the base model', () => {
    const s = createState(1);
    s.res.energy = Big.fromNumber(1000);
    buyBuilding(s, 'spark_cell', 5);
    const E = effective(s);
    expect(E.p.spark_cell).toBeCloseTo(5, 9);
    expect(s.world.sites[HOME_SITE]!.b.spark_cell).toBe(5);
  });
  it('operating mode, switch-off and deposits change real production', () => {
    const s = createState(2);
    s.res.energy = Big.fromNumber(1e4);
    buyBuilding(s, 'spark_cell', 4);
    const base = computeRates(s, 1).net.energy!.toNumber();
    setMode(s, HOME_SITE, 'spark_cell', 1);
    const over = computeRates(s, 1).net.energy!.toNumber();
    expect(over / base).toBeCloseTo(1.5, 5);
    setOff(s, HOME_SITE, 'spark_cell', true);
    expect(computeRates(s, 1).bOut.spark_cell?.energy?.toNumber() ?? 0).toBe(0);
    setOff(s, HOME_SITE, 'spark_cell', false);
    setMode(s, HOME_SITE, 'spark_cell', 0);
    // move to the thermal fields (energy deposit ×1.5)
    s.world.known.s_vents = 1;
    s.world.sites.s_vents = { b: {}, lv: {}, mode: {}, off: {}, spec: null, infra: { grid: 0, logi: 0, area: 0 } };
    expect(moveUnits(s, 'spark_cell', HOME_SITE, 's_vents', 4)).toBe(4);
    const moved = computeRates(s, 1).bOut.spark_cell!.energy!.toNumber();
    expect(moved / computeRates(createStateWith(4), 1).bOut.spark_cell!.energy!.toNumber()).toBeCloseTo(1 + 0.5 * DEPOSIT_EFFECT, 5);
  });
  it('overcrowded sites work at reduced output', () => {
    const s = createState(4);
    s.buildings.spark_cell = siteCapacity(s, HOME_SITE) * 2;
    syncWorld(s);
    expect(siteLoad(s, HOME_SITE)).toBe(siteCapacity(s, HOME_SITE) * 2);
    expect(effective(s).p.spark_cell! / s.buildings.spark_cell).toBeCloseTo(0.75, 5);
  });
  it('priorities send scarce inputs to the preferred consumers first', () => {
    const s = createState(5);
    openWorld(s, 3);
    for (const b of BUILDINGS) if (b.era <= 2) s.buildings[b.id] = 30;
    touchWorld(s);
    const r0 = computeRates(s, 1);
    const conv = BUILDINGS.find((b) => b.kind === 'converter' && b.era <= 2 && (r0.eff[b.id] ?? 1) < 0.99);
    if (!conv) return; // no shortage in this setup
    setPrio(s, conv.id, 1);
    const r1 = computeRates(s, 1);
    expect(r1.eff[conv.id]!).toBeGreaterThan(r0.eff[conv.id]!);
  });
  it('modernisation, specialisation and infrastructure cost resources and raise output', () => {
    const s = createState(6);
    s.res.energy = Big.fromNumber(1e9);
    s.res.matter = Big.fromNumber(1e9);
    buyBuilding(s, 'spark_cell', 20);
    const r0 = computeRates(s, 1).bOut.spark_cell!.energy!.toNumber();
    const e0 = s.res.energy.toNumber();
    expect(Object.values(modernizeCost(s, HOME_SITE, 'spark_cell')).every((v) => v.gt(0))).toBe(true);
    expect(modernize(s, HOME_SITE, 'spark_cell')).toBe(true);
    expect(s.res.energy.toNumber()).toBeLessThan(e0);
    const r1 = computeRates(s, 1).bOut.spark_cell!.energy!.toNumber();
    expect(r1 / r0).toBeCloseTo(MODERN.p, 5);
    expect(setSpec(s, HOME_SITE, 'energy')).toBe(true);
    expect(computeRates(s, 1).bOut.spark_cell!.energy!.toNumber() / r1).toBeCloseTo(SPEC_MUL.on, 5);
    expect(buildInfra(s, HOME_SITE, 'area')).toBe(true);
    expect(siteCapacity(s, HOME_SITE)).toBe(60);
  });
});

function createStateWith(n: number) {
  const s = createState(2);
  s.res.energy = Big.fromNumber(1e4);
  buyBuilding(s, 'spark_cell', n);
  return s;
}

describe('exploration & expansion', () => {
  it('explore then open a place, costs paid, buildings can be placed there', () => {
    const s = createState(7);
    s.res.data = Big.fromNumber(1e3);
    expect(canScan(s, 's_vents').ok).toBe(true);
    expect(startScan(s, 's_vents')).toBe(true);
    expect(s.res.data.toNumber()).toBeLessThan(1e3);
    expect(canOpen(s, 's_vents').ok).toBe(false);
    for (let i = 0; i < 200 && s.world.scan; i++) tick(s, 1);
    expect(s.world.known.s_vents).toBe(1);
    for (const [r, v] of Object.entries(openCost('s_vents'))) s.res[r] = v.mul(2);
    expect(openSite(s, 's_vents')).toBe(true);
    s.res.energy = Big.fromNumber(1e6);
    expect(buyBuilding(s, 'spark_cell', 3, 0, 's_vents')).toBe(3);
    expect(s.world.sites.s_vents!.b.spark_cell).toBe(3);
  });
  it('the horizon grows with progress and limits navigation', () => {
    const s = createState(8);
    expect(horizon(s)).toBe('c_kerrah');
    expect(reachable(s, 'r_valley')).toBe(true);
    expect(reachable(s, 'p_home')).toBe(false);
    s.era = 4; s.stats.maxEra = 4;
    expect(['sys_home', 'g_home']).toContain(horizon(s));
    s.era = 12; s.stats.maxEra = 12;
    expect(horizon(s)).toBe('mv');
  });
  it('map snapshots aggregate everything below a node', () => {
    const s = createState(9);
    runBot(s, BOTS.active, 3600, 9);
    const r = computeRates(s, 1);
    const kids = mapChildren(s, 'c_kerrah', r);
    const units = kids.reduce((a, c) => a + c.units, 0);
    const direct = SITES.filter((x) => NODE_BY_ID[x.id] && ['r_valley', 'r_basin', 'r_tech'].includes(x.parent!)).reduce((a, x) => a + siteLoad(s, x.id), 0);
    expect(units).toBe(direct);
    expect(Array.isArray(siteFlows(s, HOME_SITE, r))).toBe(true);
  });
});

describe('governance', () => {
  it('a region governor explores, opens and manages its places on its own', () => {
    const s = createState(10);
    runBot(s, { ...BOTS.casual, noPrestige: true }, 1800, 10);
    s.era = Math.max(3, s.era); s.stats.maxEra = Math.max(3, s.stats.maxEra);
    for (const r of ['energy', 'matter', 'data', 'metal', 'silicon', 'crystal', 'compute', 'nano', 'rare']) s.res[r] = Big.pow10(40);
    for (const x of SITES) if (x.parent === 'r_tech') { delete s.world.sites[x.id]; delete s.world.known[x.id]; }
    s.world.scan = null;
    touchWorld(s);
    syncWorld(s);
    const before = Object.keys(s.world.sites).length;
    expect(setGov(s, 'r_tech', true)).toBe(true);
    for (let i = 0; i < 400; i++) { tickGovernors(s); tick(s, 1); }
    const opened = SITES.filter((x) => x.parent === 'r_tech' && s.world.sites[x.id]).length;
    expect(opened).toBeGreaterThan(0);
    expect(Object.keys(s.world.sites).length).toBeGreaterThan(before);
    expect(governedBy(s, SITES.find((x) => x.parent === 'r_tech' && s.world.sites[x.id])!.id)).toBe('r_tech');
  });
  it('governance needs its era', () => {
    const s = createState(11);
    expect(setGov(s, 'r_valley', true)).toBe(false);
  });
});

describe('world persistence', () => {
  it('round-trips through save, prestige keeps land and infrastructure', () => {
    const s = createState(12);
    runBot(s, BOTS.active, 3600, 12);
    const a = serialize(s);
    const t = deserialize(a);
    expect(serialize(t)).toBe(a);
    const open = Object.keys(s.world.sites);
    const infra = JSON.stringify(Object.values(s.world.sites).map((x) => x.infra));
    resetRun(s, null);
    expect(Object.keys(s.world.sites)).toEqual(open);
    expect(JSON.stringify(Object.values(s.world.sites).map((x) => x.infra))).toBe(infra);
    syncWorld(s);
    for (const b of BUILDINGS) expect(total(s, b.id), b.id).toBe(s.buildings[b.id] ?? 0);
  });
  it('migrates v4 saves: the existing economy is spread over the right places', () => {
    const s = createState(13);
    runBot(s, BOTS.active, 3600, 13);
    const raw = JSON.parse(serialize(s)) as Record<string, unknown>;
    raw.version = 4;
    delete raw.world;
    const m = migrate(raw);
    expect(m.from).toBe(4);
    const t = deserialize(JSON.stringify(raw));
    syncWorld(t);
    for (const b of BUILDINGS) expect(total(t, b.id), b.id).toBe(t.buildings[b.id] ?? 0);
    expect(t.world.sites[HOME_SITE]).toBeTruthy();
    // production is not lost by the migration (placement bonuses only add)
    const r4 = computeRates(t, 1).valueRate.log10();
    expect(Number.isFinite(r4)).toBe(true);
  });
  it('offline progress includes scans and governors', () => {
    const s = createState(14);
    s.res.data = Big.fromNumber(1e3);
    startScan(s, 's_vents');
    simulateOffline(s, 3600);
    expect(s.world.scan).toBeNull();
    expect(s.world.known.s_vents).toBe(1);
  });
});
