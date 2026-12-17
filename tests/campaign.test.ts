import { describe, expect, it } from 'vitest';
import { BLD_BY_ID } from '../src/content/buildings';
import { TECH_BY_ID } from '../src/content/techs';
import { BOTS, runBot } from '../src/balance/bot';
import { BOOST_ID, CHAPTERS, MISSION_BY_ID, REPEATS, claimRepeat, currentChapter, currentMission, evaluateCampaign, nextTechStep, progressOf, skipChapter } from '../src/engine/campaign';
import { createState } from '../src/engine/state';
import { buildProfile } from '../src/dev/tools';
import { deserialize } from '../src/save/serialize';

describe('campaign content', () => {
  it('15 chapters from "Der erste Funke" to "Beyond Infinity", 3 main missions each, unique ids', () => {
    expect(CHAPTERS.length).toBe(15);
    expect(CHAPTERS[0]!.title).toBe('Der erste Funke');
    expect(CHAPTERS[14]!.title).toBe('Beyond Infinity');
    const ids = CHAPTERS.flatMap((c) => [...c.missions, ...c.side].map((m) => m.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CHAPTERS) expect(c.missions.length).toBe(3);
  });
  it('every highlighted building exists, every goal is evaluable on a fresh state', () => {
    const s = createState(1, 0);
    for (const m of Object.values(MISSION_BY_ID)) {
      const sel = m.go?.sel?.match(/data-bid="([a-z_0-9]+)"/);
      if (sel) expect(BLD_BY_ID[sel[1]!], m.id).toBeTruthy();
      const p = m.goal(s);
      expect(Number.isFinite(p.have) && p.need > 0, m.id).toBe(true);
    }
  });
});

describe('campaign progress', () => {
  it('fresh game: chapter 1 is current; nothing is done', () => {
    const s = createState(1, 0);
    expect(evaluateCampaign(s)).toEqual([]);
    expect(currentChapter(s)!.n).toBe(1);
    expect(currentMission(s)!.id).toBe('c1a');
  });
  it('a real (bot) playthrough completes the first chapters; boosts never stack', () => {
    const s = createState(7, 0);
    let maxBoost = 1;
    for (let i = 0; i < 120; i++) {
      runBot(s, BOTS.active, 30, i + 1);
      evaluateCampaign(s);
      const camp = s.temps.filter((t) => t.id === BOOST_ID);
      expect(camp.length).toBeLessThanOrEqual(1);
      for (const t of camp) for (const e of t.effects) if (e.t === 'prodMul') maxBoost = Math.max(maxBoost, e.v);
    }
    expect(currentChapter(s)!.n).toBeGreaterThanOrEqual(3);
    expect(maxBoost).toBeLessThanOrEqual(3);
    for (const id of ['c1a', 'c1b', 'c1c', 'c2a', 'c2b', 'c2c']) expect(s.campaign.done[id], id).toBeGreaterThanOrEqual(0);
  });
  it('older saves catch up silently (no rewards, no boosts)', () => {
    const s = deserialize(buildProfile('advanced', 3));
    const before = JSON.stringify(s.res);
    const temps = s.temps.length;
    const ev = evaluateCampaign(s, true);
    expect(ev.length).toBeGreaterThan(10);
    expect(JSON.stringify(s.res)).toBe(before);
    expect(s.temps.length).toBe(temps);
    expect(currentChapter(s)!.n).toBeGreaterThanOrEqual(6);
  });
  it('skipping a chapter moves on without rewards', () => {
    const s = createState(1, 0);
    const c = skipChapter(s)!;
    expect(c.n).toBe(1);
    expect(currentChapter(s)!.n).toBe(2);
    expect(s.campaign.done.c1a).toBe(-1);
    expect(progressOf(s, MISSION_BY_ID.c1a!)).toBe(0); // real progress is unaffected
  });
  it('repeatable tasks double their target', () => {
    const s = createState(1, 0);
    const r = REPEATS.find((x) => x.id === 'r_pulse')!;
    s.stats.clicks = r.base;
    expect(claimRepeat(s, 'r_pulse')).toBe(true);
    expect(claimRepeat(s, 'r_pulse')).toBe(false);
    s.stats.clicks = r.base * 2;
    expect(claimRepeat(s, 'r_pulse')).toBe(true);
    expect(s.campaign.reps.r_pulse).toBe(2);
  });
});

describe('missions that need a research first', () => {
  it('lead to the next researchable step of the chain, then to the control itself', () => {
    const s = createState(3, 0);
    const req = TECH_BY_ID.t_autobuild!.req;
    expect(req.length).toBeGreaterThan(0);
    // without its prerequisite the chain starts at the first missing requirement
    expect(nextTechStep(s, 't_autobuild')).not.toBe('t_autobuild');
    for (const r of req) s.techs[r] = true;
    expect(nextTechStep(s, 't_autobuild')).toBe('t_autobuild');
    s.techs.t_autobuild = true;
    expect(nextTechStep(s, 't_autobuild')).toBeNull();
  });
  it('every mission that points at a gated panel names its research', () => {
    const m = MISSION_BY_ID.c4a!;
    expect(m.go?.tech).toBe('t_autobuild');
    for (const id of ['c5s', 'c9c']) expect(MISSION_BY_ID[id]!.go?.tech).toBe('t_logic');
    for (const id of ['c7s', 'c11c']) expect(MISSION_BY_ID[id]!.go?.tech).toBe('t_megaprojects');
    for (const id of ['c8s', 'c10c']) expect(MISSION_BY_ID[id]!.go?.tech).toBe('t_expeditions');
    for (const id of ['c11s', 'c13s']) expect(MISSION_BY_ID[id]!.go?.panel).toBe('relics');
  });
});
