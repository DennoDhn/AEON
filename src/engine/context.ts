/**
 * Context main action: for the place the player is looking at, the single most
 * useful next step (Erkunden, Erschließen, Betreten, Bauen, Modernisieren,
 * Verwalten). Pure and deterministic; the UI shows it as one prominent button
 * and runs it with `runContext`, which uses the same engine calls as the panels.
 */
import { children, INFRA, isUnder, NODE_BY_ID, ROOT, SITES, type NodeDef } from '../content/atlas';
import { BUILDINGS, BLD_BY_ID } from '../content/buildings';
import { buildingCost, buyBuilding, canAfford, isBuildingUnlocked } from './economy';
import type { GameState } from './state';
import {
  accepts, buildInfra, canInfra, infraCost, canModernize, canOpen, canScan, isOpen, modernize, modernizeCost, nodeOpenSites, openCost, openSite, reachable,
  scanCost, siteCapacity, siteLoad, startScan,
} from './world';
import type { Big } from '../core/bignum';

export type CtxVerb = 'explore' | 'open' | 'enter' | 'build' | 'expand' | 'modernize' | 'manage' | 'wait';

export interface CtxAction {
  verb: CtxVerb;
  /** button label, e.g. "Erschließen" */
  label: string;
  /** node the action applies to (a site for explore/open/build/modernize, a child for enter) */
  target: string;
  /** building for build/modernize */
  bid?: string;
  ok: boolean;
  /** one short line: cost hint, progress or why it is not possible yet */
  note: string;
  cost?: Record<string, Big>;
  /** 0..1 for a running exploration */
  progress?: number;
}

export const VERB_LABEL: Record<CtxVerb, string> = {
  explore: 'Erkunden', open: 'Erschließen', enter: 'Betreten', build: 'Bauen', expand: 'Ausbauen', modernize: 'Modernisieren', manage: 'Verwalten', wait: 'Erkundung läuft',
};

const mk = (verb: CtxVerb, target: string, ok: boolean, note: string, extra: Partial<CtxAction> = {}): CtxAction =>
  ({ verb, label: VERB_LABEL[verb], target, ok, note, ...extra });

function scanAction(s: GameState): CtxAction | null {
  const sc = s.world.scan;
  if (!sc) return null;
  const p = 1 - sc.left / Math.max(1, sc.total);
  return mk('wait', sc.id, false, `${NODE_BY_ID[sc.id]?.name ?? sc.id}: noch ${Math.ceil(sc.left)} s`, { progress: p });
}

/** unopened, era-ready sites below a node, in the order the game expects them to be taken */
function candidates(s: GameState, id: string): NodeDef[] {
  return SITES.filter((x) => !s.world.sites[x.id] && isUnder(x.id, id) && x.era <= s.era && reachable(s, x.id))
    .sort((a, b) => a.era - b.era || (a.open?.i ?? 0) - (b.open?.i ?? 0));
}

/** explore / open action for one unopened site */
function siteStep(s: GameState, n: NodeDef): CtxAction {
  if (s.world.scan?.id === n.id) return scanAction(s)!;
  if (s.world.known[n.id]) {
    const c = canOpen(s, n.id);
    return mk('open', n.id, c.ok, c.ok ? n.name : `${n.name} – ${c.why}`, { cost: openCost(n.id) });
  }
  const c = canScan(s, n.id);
  return mk('explore', n.id, c.ok, c.ok ? n.name : `${n.name} – ${c.why}`, { cost: scanCost(n.id) });
}

/** the best building to add at an open site: newest affordable one that fits the site's construction era */
export function buildChoice(s: GameState, site: string): string | null {
  let best: string | null = null;
  let bestEra = -1;
  for (const b of BUILDINGS) {
    if (!isBuildingUnlocked(s, b) || !accepts(site, b)) continue;
    if (!canAfford(s, buildingCost(s, b.id, 1))) continue;
    if (b.era > bestEra || (b.era === bestEra && best && BLD_BY_ID[best]!.kind !== 'producer' && b.kind === 'producer')) { best = b.id; bestEra = b.era; }
  }
  return best;
}

function modernizeChoice(s: GameState, site: string): string | null {
  const st = s.world.sites[site];
  if (!st) return null;
  // the group with most units first: the largest effect for the price
  const ids = Object.keys(st.b).sort((a, b) => (st.b[b] ?? 0) - (st.b[a] ?? 0));
  return ids.find((b) => canModernize(s, site, b).ok) ?? null;
}

export function contextAction(s: GameState, place: string): CtxAction {
  const n = NODE_BY_ID[place];
  if (!n) return mk('manage', place, true, '');
  if (n.level === 'site') {
    if (!isOpen(s, place)) {
      if (s.era < n.era) return mk('manage', place, true, `Erst ab Zeitalter ${n.era} nutzbar`);
      // another exploration blocks this one: show the running one
      if (s.world.scan && s.world.scan.id !== place && !s.world.known[place]) return scanAction(s)!;
      return siteStep(s, n);
    }
    const load = siteLoad(s, place), cap = siteCapacity(s, place);
    if (load < cap) {
      const b = buildChoice(s, place);
      if (b) return mk('build', place, true, `${BLD_BY_ID[b]!.name} · ${cap - load} frei`, { bid: b, cost: buildingCost(s, b, 1) });
    }
    if (load >= cap && canInfra(s, place, 'area').ok) return mk('expand', place, true, `${INFRA.area.name}: +50 % Fläche`, { cost: infraCost(s, place, 'area') });
    const m = modernizeChoice(s, place);
    if (m) return mk('modernize', place, true, BLD_BY_ID[m]!.name, { bid: m, cost: modernizeCost(s, place, m) });
    if (load >= cap) {
      // full: point at the next place to grow (anywhere the player can reach)
      if (s.world.scan) return scanAction(s)!;
      const next = candidates(s, n.parent ?? place)[0] ?? candidates(s, ROOT)[0];
      if (next) return siteStep(s, next);
      const why = canInfra(s, place, 'area');
      return mk('expand', place, false, why.ok ? '' : `Standort voll – ${why.why}`, { cost: infraCost(s, place, 'area') });
    }
    return mk('manage', place, true, 'Nichts Neues bezahlbar');
  }
  // map level: explore/open the next site below, else enter where the action is
  const sc = scanAction(s);
  if (sc && isUnder(s.world.scan!.id, place)) return sc;
  const next = candidates(s, place)[0];
  if (next && !sc) {
    const st = siteStep(s, next);
    if (st.ok || !nodeOpenSites(s, place)) return st;
  }
  const kids = children(place).filter((c) => reachable(s, c.id) && nodeOpenSites(s, c.id) > 0);
  if (kids.length) {
    const best = kids.sort((a, b) => b.era - a.era)[0]!;
    return mk('enter', best.id, true, best.name);
  }
  if (next) return siteStep(s, next);
  return mk('manage', place, true, '');
}

/** perform the action; returns the node to show afterwards (or null) */
export function runContext(s: GameState, a: CtxAction): { ok: boolean; go?: string } {
  switch (a.verb) {
    case 'explore': return { ok: startScan(s, a.target) };
    case 'open': { const ok = openSite(s, a.target); return ok ? { ok, go: a.target } : { ok }; }
    case 'enter': return { ok: true, go: a.target };
    case 'expand': return { ok: buildInfra(s, a.target, 'area') };
    case 'build': return { ok: !!a.bid && buyBuilding(s, a.bid, 1, 0, a.target) > 0 };
    case 'modernize': return { ok: !!a.bid && modernize(s, a.target, a.bid) };
    default: return { ok: false };
  }
}
