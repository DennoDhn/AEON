import { describe, expect, it } from 'vitest';
import { Big } from '../src/core/bignum';
import { RARITIES, RELICS } from '../src/content/relics';
import { ARTIFACTS } from '../src/engine/artifacts';
import { getMods, markDirty } from '../src/engine/modifiers';
import { CAPS, ECON_SCALE, procRelic, relicDef, relicTotals, siteRelicPct } from '../src/engine/relicfx';
import {
  abilityOf, canReconstruct, checkSecrets, display, DRY_PITY, pool, RARITY_PITY, reconstruct, rollFind, useAbility,
} from '../src/engine/relics';
import { createState, SAVE_VERSION } from '../src/engine/state';
import { groupMul, scanTime } from '../src/engine/world';
import { BLD_BY_ID } from '../src/content/buildings';
import { HOME_SITE } from '../src/content/atlas';
import { deserialize, migrate, serialize } from '../src/save/serialize';
import { buildProfile } from '../src/dev/tools';

describe('Artefakte 2.0 – catalogue', () => {
  it('has ≥ 60 objects in 7 rarities with unique ids and a mechanic each', () => {
    expect(RELICS.length + ARTIFACTS.length).toBeGreaterThanOrEqual(60);
    expect(RARITIES.length).toBe(7);
    const ids = new Set(RELICS.map((r) => r.id));
    expect(ids.size).toBe(RELICS.length);
    for (let r = 0; r < 7; r++) expect(RELICS.some((x) => x.rarity === r)).toBe(true);
    for (const r of RELICS) {
      expect(r.fx.length).toBeGreaterThan(0);
      expect(r.story.length).toBeGreaterThan(10);
      if (r.source === 'secret') expect(r.hint).toBeTruthy();
    }
    // named objects from the spec
    for (const n of ['Genesis-Kern', 'Chronos-Kompass', 'Herz der Unendlichkeit']) expect(RELICS.some((r) => r.name === n)).toBe(true);
    // not only percentage bonuses: abilities and local effects exist
    expect(RELICS.filter((r) => r.fx.some((f) => f.k === 'ability')).length).toBeGreaterThanOrEqual(8);
    expect(RELICS.filter((r) => r.fx.some((f) => f.k === 'site')).length).toBeGreaterThanOrEqual(6);
  });
  it('procedural finds are deterministic from their id', () => {
    const a = procRelic('p0badc0de')!;
    const b = procRelic('p0badc0de')!;
    expect(a).toEqual(b);
    expect(a.rarity).toBeGreaterThanOrEqual(2);
    expect(procRelic('nope')).toBeNull();
  });
});

describe('Artefakte 2.0 – finds', () => {
  it('find pity: never more than DRY_PITY empty rolls in a row', () => {
    const s = createState(5, 0);
    let dry = 0;
    let maxDry = 0;
    for (let i = 0; i < 200; i++) {
      const f = rollFind(s, 'scan', `k${i}`, 'Test');
      if (f) dry = 0; else maxDry = Math.max(maxDry, ++dry);
    }
    expect(maxDry).toBeLessThanOrEqual(DRY_PITY);
  });
  it('rarity pity: an Episch-or-better find at least every RARITY_PITY finds', () => {
    const s = createState(6, 0);
    s.stats.maxEra = 12; s.era = 12;
    let since = 0;
    let worst = 0;
    for (let i = 0; i < 400; i++) {
      const f = rollFind(s, 'scan', `k${i}`, 'Test', true);
      if (!f) continue;
      if (relicDef(f.id)!.rarity >= 3) since = 0; else worst = Math.max(worst, ++since);
    }
    expect(worst).toBeLessThan(RARITY_PITY);
  });
  it('new artefacts first; duplicates give fragments', () => {
    const s = createState(7, 0);
    const p = pool(s, 'scan');
    for (let i = 0; i < p.length + 20; i++) rollFind(s, 'scan', `k${i}`, 'Test', true);
    expect(s.relics.frags).toBeGreaterThan(0);
    expect(s.relics.history.some((h) => h.dup)).toBe(true);
  });
  it('only artefacts up to the next era drop; secrets never drop randomly', () => {
    const s = createState(8, 0);
    for (let i = 0; i < 100; i++) rollFind(s, 'scan', `k${i}`, 'Test', true);
    for (const id of Object.keys(s.relics.owned)) {
      const d = relicDef(id)!;
      expect(d.source).not.toBe('secret');
      if (!id.startsWith('p')) expect(d.era).toBeLessThanOrEqual(2);
    }
  });
  it('rolls are deterministic per save', () => {
    const a = createState(9, 0);
    const b = createState(9, 0);
    for (let i = 0; i < 30; i++) { rollFind(a, 'expedition', `x${i}`, 'T'); rollFind(b, 'expedition', `x${i}`, 'T'); }
    expect(Object.keys(a.relics.owned)).toEqual(Object.keys(b.relics.owned));
  });
  it('secret conditions award their artefact once', () => {
    const s = createState(10, 0);
    s.time.played = 36000;
    expect(checkSecrets(s).map((f) => f.id)).toContain('r_chronos_compass');
    expect(checkSecrets(s).length).toBe(0);
  });
});

describe('Artefakte 2.0 – effects', () => {
  it('bonuses are summed and capped (no cascades)', () => {
    const s = createState(11, 0);
    for (const r of RELICS) s.relics.owned[r.id] = { lv: 3, found: 0, where: '' };
    const t = relicTotals(s);
    expect(t.all).toBeLessThanOrEqual(CAPS.all);
    expect(t.cost).toBeLessThanOrEqual(CAPS.cost);
    expect(t.scan).toBeLessThanOrEqual(CAPS.scan);
    for (const v of Object.values(t.prod)) expect(v).toBeLessThanOrEqual(CAPS.prodRes);
    markDirty(s);
    // the whole collection adds at most +50 % to "all" production
    expect(getMods(s).prod.get('all') ?? 0).toBeLessThanOrEqual(Math.log10(1 + CAPS.all / 100) + 1e-9);
  });
  it('production bonus reaches the economy', () => {
    const s = createState(12, 0);
    const before = getMods(s).prod.get('res:energy') ?? 0;
    s.relics.owned.r_spark_jar = { lv: 0, found: 0, where: '' };
    markDirty(s);
    expect((getMods(s).prod.get('res:energy') ?? 0) - before).toBeCloseTo(Math.log10(1 + Math.round(8 * ECON_SCALE) / 100), 6);
  });
  it('a displayed artefact raises that site\'s production only', () => {
    const s = createState(13, 0);
    s.relics.owned.r_dynamo_heart = { lv: 0, found: 0, where: '' };
    const b = BLD_BY_ID.spark_cell!;
    const p0 = groupMul(s, HOME_SITE, b).p;
    expect(display(s, 'r_dynamo_heart', HOME_SITE)).toBe(true);
    expect(siteRelicPct(s, HOME_SITE)).toBe(10);
    expect(groupMul(s, HOME_SITE, b).p).toBeCloseTo(p0 * 1.1, 9);
    expect(display(s, 'r_spark_jar', HOME_SITE)).toBe(false); // not owned
  });
  it('exploration gets faster with survey artefacts', () => {
    const s = createState(14, 0);
    const t0 = scanTime('s_vents', s);
    s.relics.owned.r_pathfinder = { lv: 0, found: 0, where: '' };
    expect(scanTime('s_vents', s)).toBeLessThan(t0);
  });
  it('reconstruction spends fragments and scales the effect', () => {
    const s = createState(15, 0);
    s.relics.owned.r_spark_jar = { lv: 0, found: 0, where: '' };
    expect(canReconstruct(s, 'r_spark_jar').ok).toBe(false);
    s.relics.frags = 100;
    expect(reconstruct(s, 'r_spark_jar')).toBe(true);
    expect(s.relics.owned.r_spark_jar!.lv).toBe(1);
    expect(relicTotals(s).prod.energy).toBe(Math.round(8 * 1.5 * ECON_SCALE));
    reconstruct(s, 'r_spark_jar'); reconstruct(s, 'r_spark_jar');
    expect(reconstruct(s, 'r_spark_jar')).toBe(false); // max 3
  });
});

describe('Artefakte 2.0 – abilities', () => {
  it('harvest grants production and goes on cooldown', () => {
    const s = deserialize(buildProfile('bot10m'));
    s.relics.owned.r_harvest_horn = { lv: 0, found: 0, where: '' };
    const e0 = s.res.energy!;
    expect(useAbility(s, 'r_harvest_horn')).toBeTruthy();
    expect(s.res.energy!.gte(e0)).toBe(true);
    expect(abilityOf(s, 'r_harvest_horn')!.usable).toBe(false);
    expect(useAbility(s, 'r_harvest_horn')).toBeNull();
  });
  it('scan/warp need something running; storm adds a timed modifier', () => {
    const s = createState(16, 0);
    s.relics.owned.r_survey_array = { lv: 0, found: 0, where: '' };
    s.relics.owned.r_storm_bell = { lv: 0, found: 0, where: '' };
    expect(abilityOf(s, 'r_survey_array')!.usable).toBe(false);
    s.world.scan = { id: 's_vents', left: 50, total: 50 };
    expect(useAbility(s, 'r_survey_array')).toBeTruthy();
    expect(s.world.scan!.left).toBe(0);
    expect(useAbility(s, 'r_storm_bell')).toBeTruthy();
    expect(s.temps.some((t) => t.id === 'relic_storm')).toBe(true);
  });
});

describe('Artefakte 2.0 – saves', () => {
  it('v6 saves migrate: old artefacts keep their effects and enter the history', () => {
    const s = createState(17, 0);
    s.artifacts = ['art_engine'];
    s.res.energy = Big.fromNumber(5);
    const raw = JSON.parse(serialize(s));
    raw.version = 6; delete raw.relics;
    const { raw: m } = migrate(raw);
    expect(m.version).toBe(SAVE_VERSION);
    const back = deserialize(JSON.stringify(m));
    expect(back.artifacts).toEqual(['art_engine']);
    expect(back.relics.history[0]!.id).toBe('art_engine');
    expect(getMods(back).prod.get('res:energy')).toBeCloseTo(Math.log10(3), 6);
  });
  it('round-trips relic state and drops invalid entries', () => {
    const s = createState(18, 0);
    rollFind(s, 'scan', 'a', 'T', true);
    s.relics.owned.p0badc0de = { lv: 1, found: 3, where: 'X' };
    const raw = JSON.parse(serialize(s));
    raw.relics.owned.bogus = { lv: 9 };
    raw.relics.display.nowhere = 'p0badc0de';
    const back = deserialize(JSON.stringify(raw));
    expect(back.relics.owned.bogus).toBeUndefined();
    expect(back.relics.owned.p0badc0de!.lv).toBe(1);
    expect(back.relics.display.nowhere).toBeUndefined();
  });
});
