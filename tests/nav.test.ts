import { SAVE_VERSION } from '../src/engine/state';
import { describe, expect, it } from 'vitest';
import { HOME_SITE, NODE_BY_ID } from '../src/content/atlas';
import { FAV_MAX, RECENT_MAX, freshUnlocks, ladder, markSeen, search, toggleFav, unlocks, visit } from '../src/engine/nav';
import { createState } from '../src/engine/state';
import { buildProfile } from '../src/dev/tools';
import { deserialize, migrate, serialize } from '../src/save/serialize';

describe('navigation memory', () => {
  it('recent: newest first, unique, capped', () => {
    const s = createState(1, 0);
    for (const id of ['s_base', 'r_valley', 's_base', 'c_kerrah', 'p_home', 'sys_home', 'g_home', 'u_prime', 'mv']) visit(s, id);
    expect(s.nav.recent[0]).toBe('mv');
    expect(s.nav.recent.length).toBe(RECENT_MAX);
    expect(new Set(s.nav.recent).size).toBe(s.nav.recent.length);
    visit(s, 'nonsense');
    expect(s.nav.recent).not.toContain('nonsense');
  });
  it('favourites toggle and are capped', () => {
    const s = createState(1, 0);
    expect(toggleFav(s, HOME_SITE)).toBe(true);
    expect(toggleFav(s, HOME_SITE)).toBe(false);
    expect(s.nav.fav).toEqual([]);
    const ids = Object.keys(NODE_BY_ID).slice(0, FAV_MAX + 3);
    for (const id of ids) toggleFav(s, id);
    expect(s.nav.fav.length).toBe(FAV_MAX);
  });
  it('fresh unlocks appear when the world grows and disappear once seen', () => {
    const s = createState(1, 0);
    markSeen(s);
    expect(freshUnlocks(s)).toEqual([]);
    s.era = 3; s.stats.maxEra = 3;
    const fresh = freshUnlocks(s);
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.some((u) => u.key === 'g:site')).toBe(true); // Komplexsteuerung from era 2
    markSeen(s, [fresh[0]!.key]);
    expect(freshUnlocks(s).length).toBe(fresh.length - 1);
    expect(unlocks(s).length).toBeGreaterThanOrEqual(fresh.length);
  });
  it('ladder: current level marked, unreachable levels locked with a condition', () => {
    const s = createState(1, 0);
    const l = ladder(s, HOME_SITE);
    expect(l[0]!.level).toBe('site');
    expect(l[0]!.state).toBe('here');
    const mv = l.find((x) => x.level === 'multiverse')!;
    expect(mv.state).toBe('locked');
    expect(mv.node).toBeNull();
    expect(mv.note).toMatch(/Zeitalter 10/);
  });
  it('search finds places and owned facilities, hides far-future places', () => {
    const s = deserialize(buildProfile('advanced', 7));
    const hits = search(s, 'basis');
    expect(hits.some((x) => x.id === HOME_SITE)).toBe(true);
    expect(search(createState(1, 0), 'multiversum').length).toBe(0);
    expect(search(s, '').length).toBe(0);
  });
});

describe('save v6', () => {
  it('migrates v5 saves (navigation + campaign defaults) and round-trips', () => {
    const s = createState(3, 0);
    s.nav.fav = ['s_base']; s.nav.recent = ['r_valley']; s.campaign.done = { c1: 12 };
    const back = deserialize(serialize(s));
    expect(back.nav.fav).toEqual(['s_base']);
    expect(back.campaign.done.c1).toBe(12);
    const raw = JSON.parse(serialize(s));
    raw.version = 5; delete raw.nav; delete raw.campaign;
    const { raw: m, steps } = migrate(raw);
    expect(steps).toBe(SAVE_VERSION - 5);
    expect(m.nav).toEqual({ fav: [], recent: [], seen: {} });
    expect(deserialize(JSON.stringify(m)).campaign.done).toEqual({});
  });
});
