/**
 * Advisor: derives concrete, state-based recommendations. Every hint is
 * computed from the live simulation (rates, bottlenecks, capacities, era
 * requirements, affordable research, prestige yield, automation state) – no
 * canned tips. Each hint carries a reason and, where possible, an action.
 */
import { Big } from '../core/bignum';
import { BUILDINGS, type BuildingDef } from '../content/buildings';
import { ERAS } from '../content/eras';
import { LAYERS } from '../content/prestige';
import { RES_BY_ID } from '../content/resources';
import { buildingCost, canAfford, isBuildingUnlocked, type Rates } from '../engine/economy';
import { hasFeature } from '../engine/modifiers';
import { isLayerUnlocked, prestigeGain } from '../engine/prestige';
import { availableTechs, canAdvanceEra, eraRequirements, projectsUnlocked, techCost } from '../engine/progression';
import { TECH_BY_ID } from '../content/techs';
import { ABILITIES, abilityReady } from '../engine/sim';
import type { AbilityId, GameState } from '../engine/state';
import { fmt, fmtTime } from './dom';
import { GOVERNANCE, NODE_BY_ID, SITES } from '../content/atlas';
import { canOpen, canScan, govUnlocked, siteCapacity, siteLoad } from '../engine/world';

export interface Hint {
  id: string;
  /** lower = more important */
  prio: number;
  kind: 'goal' | 'problem' | 'build' | 'research' | 'prestige' | 'automation' | 'ability' | 'project' | 'world';
  title: string;
  why: string;
  res?: string;
  action?: { label: string; run: 'advance' | 'build' | 'research' | 'prestige' | 'automation' | 'expansion' | `ability:${AbilityId}` | `buy:${string}` | `place:${string}` };
}

const lv = (r: string) => RES_BY_ID[r]?.lv ?? 0;
const lg = (b: Big) => (b.gt(0) ? b.log10() : -Infinity);

/** value-normalised log cost of the next unit */
function costValueLog(s: GameState, b: BuildingDef): number {
  const c = buildingCost(s, b.id, 1);
  let tot = 0;
  for (const [r, v] of Object.entries(c)) tot += Math.pow(10, Math.min(300, lg(v) + lv(r)));
  return Math.log10(Math.max(1e-300, tot));
}

/** best building to raise resource r (by output per cost, owned ones measured, unowned estimated) */
export function bestProducer(s: GameState, rates: Rates, r: string): { b: BuildingDef; affordable: boolean; perUnit: Big | null } | null {
  let best: { b: BuildingDef; score: number; affordable: boolean; perUnit: Big | null } | null = null;
  for (const b of BUILDINGS) {
    if (!(r in b.prod) || !isBuildingUnlocked(s, b)) continue;
    const n = s.buildings[b.id] ?? 0;
    const out = rates.bOut[b.id]?.[r];
    const perUnit = n > 0 && out ? out.div(n) : null;
    const outLog = perUnit ? lg(perUnit) : Math.log10(Math.max(1e-30, b.prod[r]!)) + 0; // unowned: base rate
    const score = outLog + lv(r) - costValueLog(s, b) + (n === 0 ? 0.3 : 0);
    const affordable = canAfford(s, buildingCost(s, b.id, 1));
    if (!best || score > best.score) best = { b, score, affordable, perUnit };
  }
  return best ? { b: best.b, affordable: best.affordable, perUnit: best.perUnit } : null;
}

/** the technology that unlocks the first producer of r (if r has no unlocked producer yet) */
export function unlockTechFor(s: GameState, r: string): { tech: string; name: string; building: string; affordable: boolean } | null {
  for (const b of BUILDINGS) {
    if (!(r in b.prod) || isBuildingUnlocked(s, b) || b.era > s.era || !b.requires || s.techs[b.requires]) continue;
    const t = TECH_BY_ID[b.requires];
    if (!t) continue;
    const avail = availableTechs(s).some((x) => x.id === t.id);
    return { tech: t.id, name: t.name, building: b.name, affordable: avail && canAfford(s, techCost(s, t)) };
  }
  return null;
}

export function advise(s: GameState, rates: Rates): Hint[] {
  const out: Hint[] = [];
  const name = (r: string) => RES_BY_ID[r]?.name ?? r;

  // 1 – evolution ready
  if (canAdvanceEra(s)) {
    const next = ERAS[s.era]!;
    out.push({ id: 'advance', prio: 0, kind: 'goal', title: `Evolution bereit: ${next.name}`, why: 'Alle Voraussetzungen sind erfüllt. Der Wechsel kostet nichts und schaltet neue Ressourcen, Bauwerke und Forschung frei.', action: { label: 'Evolution starten', run: 'advance' } });
  }

  // 2 – bottlenecks: consumers are throttled
  for (const r of rates.bottlenecks.slice(0, 2)) {
    const bp = bestProducer(s, rates, r);
    out.push({ id: `bn-${r}`, prio: 1, kind: 'problem', res: r, title: `Engpass bei ${name(r)}`,
      why: `Verbraucher von ${name(r)} laufen gedrosselt (Netto ${fmt(rates.net[r] ?? Big.ZERO)}/s), dadurch sinkt die Produktion nachgelagerter Ketten.${bp ? ` Wirksamster Erzeuger: ${bp.b.name}${bp.affordable ? ' – jetzt bezahlbar.' : '.'}` : ''}`,
      action: bp ? { label: `${bp.b.name} bauen`, run: `buy:${bp.b.id}` } : { label: 'Bauen öffnen', run: 'build' } });
  }

  // 3 – full storage wastes production
  for (const [r, cap] of Object.entries(rates.caps)) {
    if (!cap || !(RES_BY_ID[r] && !RES_BY_ID[r]!.meta)) continue;
    const have = s.res[r] ?? Big.ZERO;
    if (have.gte(cap.mul(0.995)) && (rates.prod[r] ?? Big.ZERO).gt(0)) {
      const store = BUILDINGS.find((b) => b.storage[r] && isBuildingUnlocked(s, b));
      out.push({ id: `cap-${r}`, prio: 2, kind: 'problem', res: r, title: `${name(r)}-Speicher voll`,
        why: `Der Bestand steht an der Kapazitätsgrenze (${fmt(cap)}); jede weitere Produktion geht verloren. Ausgeben oder Kapazität erhöhen${store ? ` – z. B. mit ${store.name}` : ''}.`,
        action: store ? { label: `${store.name} bauen`, run: `buy:${store.id}` } : { label: 'Bauen öffnen', run: 'build' } });
    }
  }

  // 4 – next era goal: weakest requirement and the best lever for it
  const req = eraRequirements(s);
  if (req && !canAdvanceEra(s)) {
    let worst = '', wf = 2;
    for (const [r, a] of Object.entries(req)) {
      const have = s.res[r] ?? Big.ZERO;
      const f = have.gte(a) ? 1 : Math.max(0, have.add(1).log10() / Math.max(1e-9, a.add(1).log10()));
      if (f < wf) { wf = f; worst = r; }
    }
    if (worst) {
      const a = req[worst]!;
      const net = rates.net[worst] ?? Big.ZERO;
      const eta = net.gt(0) ? a.sub(s.res[worst] ?? Big.ZERO).div(net).toNumber() : Infinity;
      const bp = bestProducer(s, rates, worst);
      const ut = bp ? null : unlockTechFor(s, worst);
      const stalled = !net.gt(0);
      out.push({ id: 'goal', prio: stalled ? 1.5 : 3, kind: 'goal', res: worst, title: `Ziel Zeitalter ${s.era + 1}: ${name(worst)} ${fmt(s.res[worst] ?? Big.ZERO)} / ${fmt(a)}`,
        why: stalled
          ? `${name(worst)} wächst derzeit nicht (Netto ${fmt(net)}/s)${(rates.prod[worst] ?? Big.ZERO).isZero() ? ' – es gibt noch keinen Erzeuger' : ' – der Verbrauch frisst die Produktion auf'}.${bp ? ` Baue ${bp.b.name}.` : ut ? ` Erforsche „${ut.name}“ – das schaltet ${ut.building} frei${ut.affordable ? ' (jetzt bezahlbar)' : ''}.` : ''}`
          : `Bei aktuellem Tempo noch ~${fmtTime(eta)}. ${bp ? `Stärkster Hebel: ${bp.b.name}${bp.perUnit ? ` (+${fmt(bp.perUnit)}/s je Stück)` : ''}.` : ''}`,
        action: bp ? { label: `${bp.b.name} bauen`, run: `buy:${bp.b.id}` } : ut ? { label: 'Forschung öffnen', run: 'research' } : undefined });
    }
  }

  // 5 – research that is affordable right now
  const techs = availableTechs(s).filter((t) => canAfford(s, techCost(s, t)));
  if (techs.length) {
    const pick = techs.find((t) => t.kind === 'key') ?? techs.find((t) => t.kind === 'unlock') ?? techs[0]!;
    out.push({ id: 'research', prio: pick.kind === 'key' ? 2.5 : 4, kind: 'research', title: `${techs.length} Technologie${techs.length > 1 ? 'n' : ''} sofort erforschbar`,
      why: `Empfehlung: ${pick.name} – ${pick.desc}`, action: { label: 'Forschung öffnen', run: 'research' } });
  }

  // 6 – prestige: worth it when the gain at least doubles the currency and the run is mature
  for (const l of LAYERS) {
    if (!isLayerUnlocked(s, l.id)) continue;
    const g = prestigeGain(s, l.id);
    if (!g.gte(1)) continue;
    const have = s.res[l.currency] ?? Big.ZERO;
    const run = s.time.layer[l.id];
    if (g.gte(have.mul(1).add(1)) && run > 600) {
      out.push({ id: `pr-${l.id}`, prio: 3.5, kind: 'prestige', title: `${l.name} lohnt sich`, res: l.currency,
        why: `+${fmt(g)} ${RES_BY_ID[l.currency]?.name ?? ''} – mindestens eine Verdopplung deines Guthabens (${fmt(have)}). Laufzeit ${fmtTime(run)}.`,
        action: { label: 'Prestige öffnen', run: 'prestige' } });
      break;
    }
  }

  // 7 – automation available but idle
  if (hasFeature(s, 'autobuyer') && (!s.auto.master || !Object.values(s.auto.autobuy).some(Boolean))) {
    out.push({ id: 'auto', prio: 3, kind: 'automation', title: 'Autokäufer ungenutzt', why: 'Die Automatisierung ist erforscht, aber für kein Gebäude aktiv. Aktiviere sie, damit dein Netz auch ohne dich wächst.', action: { label: 'Automatik öffnen', run: 'automation' } });
  }

  // 7b – the world: crowded sites, places to explore / open, governance
  const open = Object.keys(s.world.sites);
  let load = 0, cap = 0, worst: string | null = null, wr = 0;
  for (const id of open) {
    const n = NODE_BY_ID[id];
    if (!n?.eras || s.era > n.eras[1]) continue;
    const l = siteLoad(s, id), c = siteCapacity(s, id);
    load += l; cap += c;
    if (c > 0 && l / c > wr) { wr = l / c; worst = id; }
  }
  const openable = SITES.find((x) => canOpen(s, x.id).ok);
  const scannable = SITES.find((x) => canScan(s, x.id).ok);
  if (openable) {
    out.push({ id: `open-${openable.id}`, prio: cap && load > cap ? 1.8 : 3.2, kind: 'world', title: `Gebiet erschließbar: ${openable.name}`, why: `${openable.desc} Mehr Fläche${openable.deposits ? ' und ergiebige Vorkommen' : ''} für neue Anlagen.`, action: { label: 'Gebiet öffnen', run: `place:${openable.id}` } });
  } else if (scannable && !s.world.scan) {
    out.push({ id: `scan-${scannable.id}`, prio: cap && load > cap * 0.85 ? 2 : 3.8, kind: 'world', title: `Unerforschtes Gebiet: ${scannable.name}`, why: 'Eine Expedition vermisst neue Standorte. Erst danach können sie erschlossen werden.', action: { label: 'Erkunden', run: `place:${scannable.id}` } });
  }
  if (worst && wr > 1) {
    out.push({ id: 'crowded', prio: 1.6, kind: 'problem', title: `${NODE_BY_ID[worst]!.name} überbelegt – Platz schaffen`, why: `${siteLoad(s, worst)} Anlagen auf ${siteCapacity(s, worst)} Plätzen – die überzähligen arbeiten nur mit halber Leistung. Fläche ausbauen, Anlagen verlagern oder neue Gebiete erschließen.`, action: { label: 'Standort verwalten', run: `place:${worst}` } });
  }
  if (govUnlocked(s, 'region') && !Object.keys(s.world.gov).length && open.length >= 4) {
    out.push({ id: 'gov', prio: 4, kind: 'automation', title: `${GOVERNANCE.region.name} verfügbar`, why: 'Lass ganze Regionen selbst verwalten: Modernisierung, Infrastruktur, Spezialisierung, Erkundung und Erschließung.', action: { label: 'Region öffnen', run: `place:${NODE_BY_ID[open[open.length - 1]!]!.parent}` } });
  }

  // 8 – megaproject waiting
  const proj = projectsUnlocked(s).find((p) => (s.projects[p.id]?.stage ?? 0) === 0);
  if (proj) out.push({ id: `proj-${proj.id}`, prio: 4.5, kind: 'project', title: `Megaprojekt bereit: ${proj.name}`, why: proj.reward, action: { label: 'Expansion öffnen', run: 'expansion' } });

  // 9 – idle ability
  for (const id of ['overdrive', 'surge'] as AbilityId[]) {
    if (hasFeature(s, ABILITIES[id].feature) && abilityReady(s, id)) {
      out.push({ id: `ab-${id}`, prio: 5, kind: 'ability', title: `${ABILITIES[id].name} bereit`, why: ABILITIES[id].desc, action: { label: 'Aktivieren', run: `ability:${id}` } });
      break;
    }
  }

  // nothing pressing: explain the long arc
  if (!out.length && s.era < 12) out.push({ id: 'arc', prio: 9, kind: 'goal', title: 'Alles läuft', why: `Deine Produktion wächst ohne Engpässe. Nächster Meilenstein: ${ERAS[s.era]!.name}.` });
  return out.sort((a, b) => a.prio - b.prio);
}
