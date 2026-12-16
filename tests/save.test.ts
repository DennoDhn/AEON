import { describe, expect, it } from 'vitest';
import { Big } from '../src/core/bignum';
import { buildProfile, PROFILES } from '../src/dev/tools';
import { createState } from '../src/engine/state';
import { BOTS, runBot } from '../src/balance/bot';
import { deserialize, exportSave, importSave, migrate, serialize, validateState } from '../src/save/serialize';

describe('saves', () => {
  it('serialize → deserialize is lossless', () => {
    const s = createState(11);
    runBot(s, BOTS.active, 3600, 11);
    const a = serialize(s);
    expect(serialize(deserialize(a))).toBe(a);
  });
  it('export/import roundtrip and checksum protection', () => {
    const s = createState(12);
    s.res.energy = Big.raw(1.5, 1e6);
    const text = exportSave(s);
    expect(text.startsWith('AEON1:')).toBe(true);
    expect(importSave(text).res.energy!.eq(s.res.energy)).toBe(true);
    const tampered = text.slice(0, -6) + 'AAAAAA';
    expect(() => importSave(tampered)).toThrow();
    expect(() => importSave('garbage')).toThrow();
  });
  it('migrates v1 saves to the current version', () => {
    const raw = JSON.parse(buildProfile('oldV1', 5));
    const m = migrate(raw);
    expect(m.from).toBe(1);
    const s = deserialize(buildProfile('oldV1', 5));
    expect(s.version).toBe(createState().version);
    expect(s.techs.t_autobuild).toBe(1);
    expect(s.layerValue.rebirth.gt(0)).toBe(true);
    expect(s.auto.rules[0]!.reserve).toBeNull();
  });
  it('repairs corrupt saves', () => {
    const s = deserialize(buildProfile('corrupt', 6));
    validateState(s);
    for (const [k, v] of Object.entries(s.res)) {
      expect(Number.isFinite(v.m) && Number.isFinite(v.e), k).toBe(true);
      expect(v.isNeg(), k).toBe(false);
    }
    expect(s.era).toBeGreaterThanOrEqual(1);
    expect(s.era).toBeLessThanOrEqual(12);
    expect(s.buildings.unknown_building).toBeUndefined();
    expect(s.auto).toBeDefined();
    expect(validateState(s)).toEqual([]);
  });
  it('all quick test profiles load and are marked as test', () => {
    for (const p of PROFILES.filter((x) => !x.slow)) {
      const s = deserialize(buildProfile(p.id, 7));
      validateState(s);
      if (p.id !== 'oldV1') expect(s.meta.isTest, p.id).toBe(true);
      expect(validateState(s), p.id).toEqual([]);
    }
  });
});
