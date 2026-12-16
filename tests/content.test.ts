import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '../src/content/achievements';
import { BUILDINGS, BLD_BY_ID } from '../src/content/buildings';
import { CHALLENGE_COUNT } from '../src/content/challenges';
import { FEATURE_NAMES, type Feature } from '../src/content/effects';
import { ERAS } from '../src/content/eras';
import { EVENTS } from '../src/content/events';
import { LAYERS } from '../src/content/prestige';
import { PROJECTS } from '../src/content/projects';
import { RES_BY_ID, RESOURCES } from '../src/content/resources';
import { TECHS, TECH_BY_ID } from '../src/content/techs';

describe('content volume (spec minimums)', () => {
  it('meets required counts', () => {
    expect(ERAS.length).toBeGreaterThanOrEqual(12);
    expect(RESOURCES.length).toBeGreaterThan(30);
    expect(BUILDINGS.length).toBeGreaterThanOrEqual(100);
    expect(TECHS.length).toBeGreaterThanOrEqual(300);
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(200);
    expect(CHALLENGE_COUNT).toBeGreaterThanOrEqual(50);
    expect(LAYERS.length).toBe(5);
    expect(PROJECTS.length).toBeGreaterThan(5);
  });
});

describe('content integrity', () => {
  it('unique ids', () => {
    for (const list of [BUILDINGS, TECHS, ACHIEVEMENTS, RESOURCES, EVENTS, PROJECTS] as { id: string }[][]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    }
  });
  it('all references resolve', () => {
    for (const b of BUILDINGS) {
      for (const r of [...Object.keys(b.prod), ...Object.keys(b.cons), ...Object.keys(b.cost)]) expect(RES_BY_ID[r], `${b.id}:${r}`).toBeDefined();
      if (b.requires) expect(TECH_BY_ID[b.requires], `${b.id} requires ${b.requires}`).toBeDefined();
    }
    for (const t of TECHS) {
      for (const r of t.req) expect(TECH_BY_ID[r], `${t.id} req ${r}`).toBeDefined();
      if (t.reqBuilding) expect(BLD_BY_ID[t.reqBuilding.id]).toBeDefined();
      for (const r of Object.keys(t.cost)) expect(RES_BY_ID[r], `${t.id} cost ${r}`).toBeDefined();
      for (const r of t.req) expect(TECH_BY_ID[r]!.era).toBeLessThanOrEqual(t.era);
    }
    for (const e of ERAS) for (const r of Object.keys(e.advance)) expect(RES_BY_ID[r]!.era).toBeLessThanOrEqual(e.id);
  });
  it('every era has producers and every producible resource has a producer', () => {
    for (const e of ERAS) expect(BUILDINGS.some((b) => b.era === e.id && Object.keys(b.prod).some((r) => RES_BY_ID[r]!.era === e.id)), `era ${e.id}`).toBe(true);
    for (const r of RESOURCES.filter((x) => !x.meta)) expect(BUILDINGS.some((b) => b.prod[r.id]), r.id).toBe(true);
  });
  it('no fake features: every feature is obtainable', () => {
    const granted = new Set<Feature>();
    for (const t of TECHS) for (const e of t.effects) if (e.t === 'feature') granted.add(e.f);
    for (const l of LAYERS) for (const u of l.upgrades) for (const e of u.effects(1)) if (e.t === 'feature') granted.add(e.f);
    for (const f of Object.keys(FEATURE_NAMES) as Feature[]) expect(granted.has(f), f).toBe(true);
  });
  it('tech requirements are acyclic', () => {
    const seen = new Map<string, number>();
    const visit = (id: string, stack: Set<string>): void => {
      if (stack.has(id)) throw new Error(`cycle at ${id}`);
      if (seen.has(id)) return;
      stack.add(id);
      for (const r of TECH_BY_ID[id]!.req) visit(r, stack);
      stack.delete(id);
      seen.set(id, 1);
    };
    for (const t of TECHS) visit(t.id, new Set());
  });
});
