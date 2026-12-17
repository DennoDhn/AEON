/**
 * Navigation memory and orientation queries (pure, testable):
 *  - recently visited places, favourites,
 *  - "new unlocks": things that became reachable/usable since the player last looked,
 *  - search over places and built facilities,
 *  - the scale ladder (Standort … Multiversum) with lock conditions.
 */
import { ancestors, GOVERNANCE, LEVEL_NAMES, LEVELS, NODE_BY_ID, NODES, type Level } from '../content/atlas';
import { BLD_BY_ID } from '../content/buildings';
import { ERAS } from '../content/eras';
import type { GameState } from './state';
import { horizon, isOpen, reachable } from './world';

export const RECENT_MAX = 6;
export const FAV_MAX = 12;

export function visit(s: GameState, id: string): void {
  if (!NODE_BY_ID[id]) return;
  const r = s.nav.recent.filter((x) => x !== id);
  r.unshift(id);
  s.nav.recent = r.slice(0, RECENT_MAX);
}

export function isFav(s: GameState, id: string): boolean { return s.nav.fav.includes(id); }

/** toggles; returns the new state (false if the list is full) */
export function toggleFav(s: GameState, id: string): boolean {
  if (isFav(s, id)) { s.nav.fav = s.nav.fav.filter((x) => x !== id); return false; }
  if (s.nav.fav.length >= FAV_MAX || !NODE_BY_ID[id]) return false;
  s.nav.fav = [...s.nav.fav, id];
  return true;
}

/** short, German era reference: "Zeitalter 4 (Planetary Ascension)" */
export function eraRef(era: number): string {
  const e = ERAS[era - 1];
  return e ? `Zeitalter ${era} (${e.name})` : `Zeitalter ${era}`;
}

export interface Unlock { key: string; kind: 'place' | 'site' | 'gov'; node: string; title: string; text: string }

/** everything currently unlocked that the navigator reports (keys are stable) */
export function unlocks(s: GameState): Unlock[] {
  const out: Unlock[] = [];
  for (const n of NODES) {
    if (!reachable(s, n.id)) continue;
    if (n.level === 'site') {
      if (isOpen(s, n.id)) out.push({ key: `o:${n.id}`, kind: 'site', node: n.id, title: n.name, text: 'Standort erschlossen' });
      else out.push({ key: `n:${n.id}`, kind: 'place', node: n.id, title: n.name, text: 'Neuer Standort sichtbar – erkunden und erschließen' });
    } else {
      out.push({ key: `n:${n.id}`, kind: 'place', node: n.id, title: n.name, text: `${LEVEL_NAMES[n.level]} erreichbar` });
    }
  }
  const top = horizon(s);
  for (const lv of LEVELS) {
    const g = GOVERNANCE[lv];
    if (s.era < g.era) continue;
    const at = ancestors(top).concat(NODE_BY_ID[top] ? [NODE_BY_ID[top]!] : []).find((a) => a.level === lv)
      ?? NODES.find((x) => x.level === lv && reachable(s, x.id));
    if (!at) continue;
    out.push({ key: `g:${lv}`, kind: 'gov', node: at.id, title: g.name, text: `Verwaltung für ${LEVEL_NAMES[lv]} verfügbar` });
  }
  return out;
}

export function freshUnlocks(s: GameState): Unlock[] {
  return unlocks(s).filter((u) => !s.nav.seen[u.key]);
}

export function markSeen(s: GameState, keys?: string[]): void {
  for (const k of keys ?? unlocks(s).map((u) => u.key)) s.nav.seen[k] = 1;
}

export interface LadderStep {
  level: Level;
  name: string;
  /** node of this level on the path of the current place (null while locked) */
  node: string | null;
  state: 'here' | 'open' | 'locked';
  /** why locked, or what is managed here */
  note: string;
}

/** the eight scales, with the node the player would go to and the unlock condition */
export function ladder(s: GameState, place: string): LadderStep[] {
  const chain = [NODE_BY_ID[place]!, ...ancestors(place)].filter(Boolean);
  const here = NODE_BY_ID[place]?.level;
  const out: LadderStep[] = [];
  for (const lv of LEVELS) {
    const n = chain.find((x) => x.level === lv);
    if (!n) continue; // this branch of the atlas has no such level (e.g. a star system without planets)
    const ok = reachable(s, n.id);
    let note: string;
    if (ok) note = s.era >= GOVERNANCE[lv].era ? GOVERNANCE[lv].name : `${GOVERNANCE[lv].name} ab ${eraRef(GOVERNANCE[lv].era)}`;
    else note = `Sichtbar ab ${eraRef(Math.max(1, n.era - 1))}`;
    out.push({ level: lv, name: n.name, node: ok ? n.id : null, state: lv === here ? 'here' : ok ? 'open' : 'locked', note });
  }
  return out;
}

export interface SearchHit { kind: 'place' | 'facility'; id: string; site?: string; title: string; sub: string; locked: boolean }

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** places (reachable or with a known name) and facilities the player owns */
export function search(s: GameState, q: string, max = 12): SearchHit[] {
  const t = norm(q.trim());
  if (!t) return [];
  const hits: SearchHit[] = [];
  for (const n of NODES) {
    if (!norm(n.name).includes(t) && !norm(LEVEL_NAMES[n.level]).startsWith(t)) continue;
    const ok = reachable(s, n.id);
    if (!ok && n.era > s.era + 1) continue; // spoiler guard: nothing beyond the next era
    hits.push({ kind: 'place', id: n.id, title: n.name, sub: ok ? LEVEL_NAMES[n.level] : `${LEVEL_NAMES[n.level]} · gesperrt bis ${eraRef(n.era)}`, locked: !ok });
  }
  for (const [siteId, st] of Object.entries(s.world.sites)) {
    for (const [bid, cnt] of Object.entries(st.b)) {
      const b = BLD_BY_ID[bid];
      if (!b || !cnt || !norm(b.name).includes(t)) continue;
      hits.push({ kind: 'facility', id: bid, site: siteId, title: b.name, sub: `×${cnt} · ${NODE_BY_ID[siteId]?.name ?? siteId}`, locked: false });
    }
  }
  const starts = (h: SearchHit) => (norm(h.title).startsWith(t) ? 0 : 1);
  return hits.sort((a, b) => Number(a.locked) - Number(b.locked) || starts(a) - starts(b) || a.title.localeCompare(b.title)).slice(0, max);
}

/** counts for the overview: explored / opened places per level */
export function exploredSummary(s: GameState): { sites: number; open: number; known: number; total: number } {
  const sites = NODES.filter((n) => n.level === 'site');
  return {
    sites: sites.length,
    open: sites.filter((n) => isOpen(s, n.id)).length,
    known: sites.filter((n) => s.world.known[n.id]).length,
    total: sites.filter((n) => reachable(s, n.id)).length,
  };
}
