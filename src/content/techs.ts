/**
 * Technology content.
 *
 * Three sources:
 *  1. Unlock technologies — one per building that has `requires`, generated
 *     from building data, arranged into per-era branch chains.
 *  2. Building refinements — three tiers per building (generated, themed per
 *     branch) that unlock at ownership milestones.
 *  3. Hand-authored key technologies and mutually exclusive doctrines.
 */
import { BUILDINGS, type Branch, type BuildingDef } from './buildings';
import { ERAS } from './eras';
import type { Effect } from './effects';
import { RES_BY_ID } from './resources';

export type TechKind = 'unlock' | 'refine' | 'key' | 'doctrine';

export interface TechDef {
  id: string;
  name: string;
  desc: string;
  branch: Branch;
  era: number;
  kind: TechKind;
  /** cost in resources (numbers; converted to Big at runtime) */
  cost: Record<string, number>;
  req: string[];
  /** building ownership requirement */
  reqBuilding?: { id: string; count: number };
  effects: Effect[];
  /** exclusive group id: only one tech of a group may be researched */
  group?: string;
}

export const BRANCH_NAMES: Record<Branch, string> = {
  energy: 'Energie', industry: 'Industrie', materials: 'Materialwissenschaft', informatics: 'Informatik',
  robotics: 'Robotik', ai: 'Künstliche Intelligenz', nano: 'Nanotechnologie', space: 'Raumfahrt',
  logistics: 'Logistik', astronomy: 'Astronomie', quantum: 'Quantenphysik', gravity: 'Gravitation',
  time: 'Zeittechnologie', dimension: 'Dimensionstechnologie', cosmology: 'Kosmologie', reality: 'Realitätstechnologie',
};

export const BRANCH_COLORS: Record<Branch, string> = {
  energy: '#4fd8ff', industry: '#ffb347', materials: '#c9ccd6', informatics: '#7cf7c4', robotics: '#9fb4ff',
  ai: '#5d9bff', nano: '#a0ffd8', space: '#d0d6ff', logistics: '#ffd27a', astronomy: '#ffe066',
  quantum: '#c58bff', gravity: '#7a8cff', time: '#6dffe7', dimension: '#b16dff', cosmology: '#ffa6f2', reality: '#ffd700',
};

const REFINE_NAMES: Record<Branch, [string, string, string]> = {
  energy: ['Verlustarme Leitungen', 'Supraleitende Wicklungen', 'Resonanzkopplung'],
  industry: ['Taktoptimierung', 'Schlanke Fertigung', 'Selbstreplizierende Linien'],
  materials: ['Reinheitsfilter', 'Gitterkontrolle', 'Metamaterialien'],
  informatics: ['Datenkompression', 'Parallelisierung', 'Prädiktive Modelle'],
  robotics: ['Servo-Kalibrierung', 'Schwarmprotokolle', 'Autonome Wartung'],
  ai: ['Gewichtsquantisierung', 'Rekursives Lernen', 'Emergente Kognition'],
  nano: ['Präzisionsassembler', 'Molekulare Fließbänder', 'Graue Disziplin'],
  space: ['Leichtbau-Rümpfe', 'Orbitalmechanik-Solver', 'Schwerelose Großfertigung'],
  logistics: ['Routenoptimierung', 'Puffermanagement', 'Nahtlose Netze'],
  astronomy: ['Spektralanalyse', 'Gravitationslinsen-Kartierung', 'Stellare Harmonik'],
  quantum: ['Dekohärenzschutz', 'Fehlerkorrektur', 'Makroskopische Überlagerung'],
  gravity: ['Krümmungsmessung', 'Gezeitenkompensation', 'Ereignishorizont-Taps'],
  time: ['Phasensynchronisation', 'Kausalitätspuffer', 'Geschlossene Zeitschleifen'],
  dimension: ['Branen-Kartografie', 'Rissstabilisierung', 'Hyperflächen-Faltung'],
  cosmology: ['Inflationssteuerung', 'Vakuumtuning', 'Kosmologische Konstante'],
  reality: ['Axiom-Editierung', 'Ontologische Kompression', 'Selbstbegründung'],
};

const DATA_LV = RES_BY_ID['data']!.lv;
export const REFINE_COUNTS = [10, 25, 60];

function costValue(b: BuildingDef): number {
  let v = 0;
  for (const [r, a] of Object.entries(b.cost)) v += a * Math.pow(10, RES_BY_ID[r]!.lv);
  return v;
}

function dataCost(value: number): Record<string, number> {
  return { data: Math.max(5, Math.round(value / Math.pow(10, DATA_LV))) };
}

function generated(): TechDef[] {
  const out: TechDef[] = [];
  // ---- unlock techs, chained per era & branch
  const byEra = new Map<number, BuildingDef[]>();
  for (const b of BUILDINGS) {
    if (!byEra.has(b.era)) byEra.set(b.era, []);
    byEra.get(b.era)!.push(b);
  }
  for (const [era, list] of byEra) {
    const sorted = [...list].sort((a, b) => a.tier - b.tier);
    const lastByBranch = new Map<string, string>();
    let lastAny: string | undefined;
    const seen = new Set<string>();
    for (const b of sorted) {
      if (!b.requires) continue;
      const tid = b.requires;
      if (seen.has(tid)) {
        // tech already generated (several buildings share one unlock)
        const t = out.find((x) => x.id === tid)!;
        t.desc += ` Ermöglicht außerdem: ${b.name}.`;
        continue;
      }
      seen.add(tid);
      const prev = lastByBranch.get(b.branch) ?? lastAny;
      const v = costValue(b) * 1.5;
      out.push({
        id: tid,
        name: unlockName(b),
        desc: `Ermöglicht den Bau von: ${b.name}.`,
        branch: b.branch,
        era,
        kind: 'unlock',
        cost: dataCost(v),
        req: prev ? [prev] : era > 1 ? [`era_gate_${era}`] : [],
        effects: [],
      });
      lastByBranch.set(b.branch, tid);
      lastAny = tid;
    }
  }
  // ---- refinements
  for (const b of BUILDINGS) {
    REFINE_COUNTS.forEach((count, i) => {
      const effects: Effect[] = [];
      let desc: string;
      if (b.kind === 'booster') {
        effects.push({ t: 'boostMul', target: `b:${b.id}`, v: i === 2 ? 1.75 : 1.4 });
        desc = `Verstärkungseffekt von ${b.name} ×${i === 2 ? '1.75' : '1.4'}.`;
      } else if (b.kind === 'storage') {
        effects.push({ t: 'storageMul', target: `b:${b.id}`, v: 2.5 });
        desc = `Speicherkapazität von ${b.name} ×2.5.`;
      } else if (b.kind === 'converter' && i === 1) {
        effects.push({ t: 'consMul', target: `b:${b.id}`, v: 0.6 }, { t: 'prodMul', target: `b:${b.id}`, v: 1.5 });
        desc = `${b.name}: Verbrauch −40 %, Produktion ×1.5.`;
      } else {
        const v = i === 2 ? 3 : 2;
        effects.push({ t: 'prodMul', target: `b:${b.id}`, v });
        desc = `Produktion von ${b.name} ×${v}.`;
      }
      const growthAt = Math.pow(b.growth, count);
      out.push({
        id: `r_${b.id}_${i + 1}`,
        name: `${REFINE_NAMES[b.branch][i]} (${b.name})`,
        desc,
        branch: b.branch,
        era: b.era,
        kind: 'refine',
        cost: dataCost(costValue(b) * growthAt * (2 + i * 2)),
        req: [i === 0 ? (b.requires ?? '') : `r_${b.id}_${i}`].filter(Boolean),
        reqBuilding: { id: b.id, count },
        effects,
      });
    });
  }
  return out;
}

function unlockName(b: BuildingDef): string {
  return b.name.replace(/^(Primitiver |Planetare[rs]? |Interstellare[rs]? )/, '') + '-Konzept';
}

/** Data cost helper for hand-authored techs relative to era scale. */
function eraCost(era: number, offset: number, extra: Record<string, number> = {}): Record<string, number> {
  const v = Math.pow(10, ERAS[era - 1]!.scale + offset);
  return { ...dataCost(v), ...extra };
}

// prettier-ignore
const KEY: Omit<TechDef, 'kind'>[] = [
  // ---- Era 1
  { id: 't_pulse_amp', name: 'Pulsverstärker', desc: 'Manuelle Energieimpulse ×4.', branch: 'energy', era: 1, cost: eraCost(1, 0.2), req: [], effects: [{ t: 'clickMul', v: 4 }] },
  { id: 't_autobuild', name: 'Erste Automatisierung', desc: 'Schaltet Gebäude-Autokäufer frei. Die Maschinen bauen Maschinen.', branch: 'robotics', era: 1, cost: eraCost(1, 1.4), req: ['t_assembly'], effects: [{ t: 'feature', f: 'autobuyer' }] },
  { id: 't_overdrive', name: 'Overdrive-Protokoll', desc: 'Aktive Fähigkeit: Overdrive verdreifacht 30 s lang die gesamte Produktion.', branch: 'energy', era: 1, cost: eraCost(1, 1.2), req: ['t_thermal'], effects: [{ t: 'feature', f: 'overdrive' }] },
  { id: 't_genesis_eff', name: 'Genesis-Kalibrierung', desc: 'Produktion in Zeitalter 1 ×1.5.', branch: 'industry', era: 1, cost: eraCost(1, 1.8), req: ['t_assembly'], effects: [{ t: 'prodMul', target: 'era:1', v: 1.5 }] },
  { id: 't_pulse_feedback', name: 'Impulsrückkopplung', desc: 'Jeder Impuls liefert zusätzlich 3 s deiner Energieproduktion.', branch: 'energy', era: 1, cost: eraCost(1, 2.2), req: ['t_pulse_amp'], effects: [{ t: 'clickPct', v: 3 }] },
  // ---- Era 2
  { id: 'era_gate_2', name: 'Industrielle Revolution', desc: 'Grundlage aller Technologien des Industriezeitalters. Produktion in Zeitalter 1 ×2.', branch: 'industry', era: 2, cost: eraCost(2, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:1', v: 2 }] },
  { id: 't_reserves', name: 'Bestandsmanagement', desc: 'Autokäufer respektieren konfigurierbare Ressourcenreserven.', branch: 'logistics', era: 2, cost: eraCost(2, 0.3), req: ['era_gate_2'], effects: [{ t: 'feature', f: 'autoReserve' }] },
  { id: 't_autoresearch', name: 'Forschungsplanung', desc: 'Schaltet die Forschungswarteschlange frei: Technologien werden automatisch in deiner Reihenfolge erforscht.', branch: 'informatics', era: 2, cost: eraCost(2, 1), req: ['t_silicon'], effects: [{ t: 'feature', f: 'autoresearch' }] },
  { id: 't_massprod', name: 'Massenproduktion', desc: 'Produktion in Zeitalter 2 ×2.', branch: 'industry', era: 2, cost: eraCost(2, 2), req: ['t_factory'], effects: [{ t: 'prodMul', target: 'era:2', v: 2 }] },
  { id: 't_megaprojects', name: 'Großprojektplanung', desc: 'Schaltet Megaprojekte frei – gewaltige mehrstufige Bauvorhaben mit dauerhaften Boni.', branch: 'logistics', era: 2, cost: eraCost(2, 1.5), req: ['t_logistics'], effects: [{ t: 'feature', f: 'projects' }] },
  // ---- Era 3
  { id: 'era_gate_3', name: 'Digitale Transformation', desc: 'Grundlage des Singularitätszeitalters. Produktion in Zeitalter 2 ×2.', branch: 'informatics', era: 3, cost: eraCost(3, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:2', v: 2 }] },
  { id: 't_logic', name: 'Logikkerne', desc: 'Schaltet den Regel-Editor mit 3 Regelplätzen frei.', branch: 'ai', era: 3, cost: eraCost(3, 0.8), req: ['t_ai'], effects: [{ t: 'feature', f: 'rules' }, { t: 'ruleSlots', v: 3 }] },
  { id: 't_research_ai', name: 'Forschungs-KI', desc: 'Alle Forschungskosten −25 %.', branch: 'ai', era: 3, cost: eraCost(3, 1.5), req: ['t_ai'], effects: [{ t: 'researchCost', v: 0.75 }] },
  { id: 't_surge', name: 'Erkenntnisschub', desc: 'Aktive Fähigkeit: Erkenntnisschub gewährt sofort 120 s Forschungsdatenproduktion.', branch: 'informatics', era: 3, cost: eraCost(3, 1.2), req: ['t_ai'], effects: [{ t: 'feature', f: 'surge' }] },
  { id: 't_neural_click', name: 'Neuronale Impulse', desc: 'Jeder Impuls liefert zusätzlich 10 s Energieproduktion.', branch: 'ai', era: 3, cost: eraCost(3, 2), req: ['t_selfopt'], effects: [{ t: 'clickPct', v: 10 }] },
  { id: 't_logic2', name: 'Verteilte Logik', desc: '+4 Regelplätze.', branch: 'ai', era: 3, cost: eraCost(3, 3), req: ['t_logic', 't_mesh'], effects: [{ t: 'ruleSlots', v: 4 }] },
  // ---- Era 4
  { id: 'era_gate_4', name: 'Planetare Verwaltung', desc: 'Grundlage des planetaren Zeitalters. Produktion in Zeitalter 3 ×2.', branch: 'industry', era: 4, cost: eraCost(4, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:3', v: 2 }] },
  { id: 't_planet_net', name: 'Planetares Leitsystem', desc: 'Produktion in Zeitalter 1–3 ×3.', branch: 'logistics', era: 4, cost: eraCost(4, 1.5), req: ['t_arcology'], effects: [{ t: 'prodMul', target: 'era:1', v: 3 }, { t: 'prodMul', target: 'era:2', v: 3 }, { t: 'prodMul', target: 'era:3', v: 3 }] },
  { id: 't_civic', name: 'Zivilgesellschaft', desc: 'Der passive Bevölkerungsbonus wirkt doppelt so stark.', branch: 'informatics', era: 4, cost: eraCost(4, 2.2), req: ['t_academy'], effects: [{ t: 'passiveMul', res: 'population', v: 2 }] },
  { id: 't_fusion_grid', name: 'Fusionsnetz', desc: 'Energiekapazität ×10, Plasmakapazität ×5.', branch: 'energy', era: 4, cost: eraCost(4, 1), req: ['t_fusion'], effects: [{ t: 'capMul', res: 'energy', v: 10 }, { t: 'capMul', res: 'plasma', v: 5 }] },
  // ---- Era 5
  { id: 'era_gate_5', name: 'Raumfahrtprogramm', desc: 'Grundlage des orbitalen Zeitalters. Produktion in Zeitalter 4 ×2.', branch: 'space', era: 5, cost: eraCost(5, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:4', v: 2 }] },
  { id: 't_orbital_log', name: 'Orbitale Logistik', desc: 'Produktion in Zeitalter 5 ×2. Alle Kosten in Zeitalter 4 −50 %.', branch: 'logistics', era: 5, cost: eraCost(5, 1.6), req: ['t_shipyard'], effects: [{ t: 'prodMul', target: 'era:5', v: 2 }, { t: 'costMul', target: 'era:4', v: 0.5 }] },
  { id: 't_logic3', name: 'Orbitale Rechenzentren', desc: '+5 Regelplätze. Forschungskosten −20 %.', branch: 'informatics', era: 5, cost: eraCost(5, 2.4), req: ['t_station'], effects: [{ t: 'ruleSlots', v: 5 }, { t: 'researchCost', v: 0.8 }] },
  { id: 't_early_warning', name: 'Frühwarnsystem', desc: 'Ereignisse treten häufiger auf und sind lohnender (+50 %).', branch: 'space', era: 5, cost: eraCost(5, 1.2), req: ['t_satellites'], effects: [{ t: 'eventLuck', v: 1.5 }] },
  // ---- Era 6
  { id: 'era_gate_6', name: 'Warptheorie', desc: 'Grundlage des interstellaren Zeitalters. Produktion in Zeitalter 5 ×2.', branch: 'space', era: 6, cost: eraCost(6, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:5', v: 2 }] },
  { id: 't_expeditions', name: 'Expeditionskommando', desc: 'Schaltet Expeditionen zu prozedural generierten Sternensystemen frei.', branch: 'astronomy', era: 6, cost: eraCost(6, 0.3), req: ['era_gate_6'], effects: [{ t: 'feature', f: 'expeditions' }] },
  { id: 't_fleet_ai', name: 'Flotten-KI', desc: 'Expeditionen werden automatisch neu gestartet. Expeditionen 25 % schneller.', branch: 'ai', era: 6, cost: eraCost(6, 2), req: ['t_expeditions', 't_scanner'], effects: [{ t: 'feature', f: 'autoExpedition' }, { t: 'expSpeed', v: 1.25 }] },
  { id: 't_colonial_admin', name: 'Kolonialverwaltung', desc: 'Der passive Kolonienbonus wirkt 50 % stärker.', branch: 'logistics', era: 6, cost: eraCost(6, 2.5), req: ['t_ark'], effects: [{ t: 'passiveMul', res: 'colonies', v: 1.5 }] },
  // ---- Era 7
  { id: 'era_gate_7', name: 'Galaktische Charta', desc: 'Grundlage des galaktischen Zeitalters. Produktion in Zeitalter 6 ×2.', branch: 'astronomy', era: 7, cost: eraCost(7, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:6', v: 2 }] },
  { id: 't_galactic_auto', name: 'Galaktische Autonomie', desc: '+6 Regelplätze. Megaprojekte erhalten automatisch Beiträge.', branch: 'ai', era: 7, cost: eraCost(7, 1.5), req: ['t_hub'], effects: [{ t: 'ruleSlots', v: 6 }, { t: 'feature', f: 'autoProjects' }] },
  { id: 't_stellar_eng', name: 'Stellartechnik', desc: 'Produktion in Zeitalter 4–6 ×4.', branch: 'energy', era: 7, cost: eraCost(7, 2.5), req: ['t_starforge'], effects: [{ t: 'prodMul', target: 'era:4', v: 4 }, { t: 'prodMul', target: 'era:5', v: 4 }, { t: 'prodMul', target: 'era:6', v: 4 }] },
  // ---- Era 8
  { id: 'era_gate_8', name: 'Quantenfeldtheorie', desc: 'Grundlage des Quantenzeitalters. Produktion in Zeitalter 7 ×2.', branch: 'quantum', era: 8, cost: eraCost(8, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:7', v: 2 }] },
  { id: 't_qopt', name: 'Quantenoptimierte Forschung', desc: 'Alle Forschungskosten −40 %.', branch: 'quantum', era: 8, cost: eraCost(8, 1.5), req: ['t_qcomp'], effects: [{ t: 'researchCost', v: 0.6 }] },
  { id: 't_q_luck', name: 'Glücksamplitude', desc: 'Ereignisse +60 % lohnender. Fähigkeiten wirken 50 % stärker.', branch: 'quantum', era: 8, cost: eraCost(8, 2.5), req: ['t_probability'], effects: [{ t: 'eventLuck', v: 1.6 }, { t: 'abilityMul', v: 1.5 }] },
  // ---- Era 9
  { id: 'era_gate_9', name: 'Allgemeine Relativität II', desc: 'Grundlage des Zeitalters von Gravitation und Zeit. Produktion in Zeitalter 8 ×2.', branch: 'gravity', era: 9, cost: eraCost(9, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:8', v: 2 }] },
  { id: 't_timewarp', name: 'Zeitsprung', desc: 'Aktive Fähigkeit: Wandle temporale Energie in sofort simulierte Produktionszeit um.', branch: 'time', era: 9, cost: eraCost(9, 0.8), req: ['t_chrono'], effects: [{ t: 'feature', f: 'timewarp' }] },
  { id: 't_spacetime_eng', name: 'Raumzeit-Ingenieurwesen', desc: 'Produktion in Zeitalter 7–8 ×5.', branch: 'gravity', era: 9, cost: eraCost(9, 2.5), req: ['t_framedrag'], effects: [{ t: 'prodMul', target: 'era:7', v: 5 }, { t: 'prodMul', target: 'era:8', v: 5 }] },
  // ---- Era 10
  { id: 'era_gate_10', name: 'Branentheorie', desc: 'Grundlage des dimensionalen Zeitalters. Produktion in Zeitalter 9 ×2.', branch: 'dimension', era: 10, cost: eraCost(10, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:9', v: 2 }] },
  { id: 't_dim_insight', name: 'Dimensionale Einsicht', desc: 'Forschungskosten −50 %. Produktion in Zeitalter 10 ×2.', branch: 'dimension', era: 10, cost: eraCost(10, 2), req: ['t_tesseract'], effects: [{ t: 'researchCost', v: 0.5 }, { t: 'prodMul', target: 'era:10', v: 2 }] },
  // ---- Era 11
  { id: 'era_gate_11', name: 'Multiversale Topologie', desc: 'Grundlage des Multiversum-Zeitalters. Produktion in Zeitalter 10 ×2.', branch: 'cosmology', era: 11, cost: eraCost(11, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:10', v: 2 }] },
  { id: 't_multi_auto', name: 'Multiversale Verwaltung', desc: '+10 Regelplätze. Produktion in Zeitalter 9–10 ×5.', branch: 'cosmology', era: 11, cost: eraCost(11, 2), req: ['t_merge'], effects: [{ t: 'ruleSlots', v: 10 }, { t: 'prodMul', target: 'era:9', v: 5 }, { t: 'prodMul', target: 'era:10', v: 5 }] },
  // ---- Era 12
  { id: 'era_gate_12', name: 'Transzendenz', desc: 'Grundlage des letzten Zeitalters. Produktion in Zeitalter 11 ×2.', branch: 'reality', era: 12, cost: eraCost(12, -0.5), req: [], effects: [{ t: 'prodMul', target: 'era:11', v: 2 }] },
  { id: 't_self_reference', name: 'Selbstreferenz', desc: 'Gesamte Produktion ×3.', branch: 'reality', era: 12, cost: eraCost(12, 2), req: ['t_spire'], effects: [{ t: 'prodMul', target: 'all', v: 3 }] },
];

// prettier-ignore
const DOCTRINES: [number, string, [string, string, string, Effect[]][]][] = [
  [1, 'Ursprungsprinzip', [
    ['d1_kinetic', 'Kinetische Doktrin', 'Impulse ×10. Wer aktiv spielt, wird belohnt.', [{ t: 'clickMul', v: 10 }]],
    ['d1_constancy', 'Doktrin der Konstanz', 'Produktion in Zeitalter 1 ×1.75.', [{ t: 'prodMul', target: 'era:1', v: 1.75 }]],
    ['d1_curiosity', 'Doktrin der Neugier', 'Forschungsdaten ×2, aber Gebäudekosten in Zeitalter 1 ×1.3.', [{ t: 'prodMul', target: 'res:data', v: 2 }, { t: 'costMul', target: 'era:1', v: 1.3 }]],
  ]],
  [2, 'Industriedoktrin', [
    ['d2_efficiency', 'Effizienz', 'Verbrauch in Zeitalter 1–2 −45 %.', [{ t: 'consMul', target: 'era:1', v: 0.55 }, { t: 'consMul', target: 'era:2', v: 0.55 }]],
    ['d2_throughput', 'Durchsatz', 'Produktion in Zeitalter 2 ×2.5, Verbrauch in Zeitalter 2 ×2.', [{ t: 'prodMul', target: 'era:2', v: 2.5 }, { t: 'consMul', target: 'era:2', v: 2 }]],
    ['d2_expansion', 'Expansion', 'Gebäudekosten in Zeitalter 1–2 −50 %.', [{ t: 'costMul', target: 'era:1', v: 0.5 }, { t: 'costMul', target: 'era:2', v: 0.5 }]],
  ]],
  [3, 'Maschinenethik', [
    ['d3_symbiosis', 'Symbiose', 'Forschungsdaten ×3.', [{ t: 'prodMul', target: 'res:data', v: 3 }]],
    ['d3_autonomy', 'Autonomie', 'Verstärkergebäude aller Zeitalter wirken doppelt.', [{ t: 'boostMul', target: 'all', v: 2 }]],
    ['d3_control', 'Kontrolle', 'Gesamte Produktion ×1.4.', [{ t: 'prodMul', target: 'all', v: 1.4 }]],
  ]],
  [4, 'Planetare Vision', [
    ['d4_ecumenopolis', 'Ökumenopolis', 'Bevölkerung ×3.', [{ t: 'prodMul', target: 'res:population', v: 3 }]],
    ['d4_fusion', 'Reine Fusion', 'Fusionsenergie ×2.5.', [{ t: 'prodMul', target: 'res:fusion', v: 2.5 }]],
    ['d4_gaia', 'Gaia-Pakt', 'Verbrauch in Zeitalter 3–4 −50 %.', [{ t: 'consMul', target: 'era:3', v: 0.5 }, { t: 'consMul', target: 'era:4', v: 0.5 }]],
  ]],
  [5, 'Orbitale Strategie', [
    ['d5_shipyards', 'Werftmonopol', 'Raumschiffe ×3.', [{ t: 'prodMul', target: 'res:ships', v: 3 }]],
    ['d5_industry', 'Orbitalindustrie', 'Orbitalerz und Helium-3 ×2.', [{ t: 'prodMul', target: 'res:orbital', v: 2 }, { t: 'prodMul', target: 'res:helium3', v: 2 }]],
    ['d5_science', 'Wissenschaftsorbit', 'Forschungsdaten ×4.', [{ t: 'prodMul', target: 'res:data', v: 4 }]],
  ]],
  [6, 'Expansionspolitik', [
    ['d6_merchants', 'Händlergilden', 'Handelsgüter ×3.', [{ t: 'prodMul', target: 'res:trade', v: 3 }]],
    ['d6_pioneers', 'Pioniergeist', 'Kolonien ×2, Expeditionen 50 % schneller.', [{ t: 'prodMul', target: 'res:colonies', v: 2 }, { t: 'expSpeed', v: 1.5 }]],
    ['d6_warp', 'Warp-Puristen', 'Exotische Materie ×2.5.', [{ t: 'prodMul', target: 'res:exotic', v: 2.5 }]],
  ]],
  [7, 'Imperiale Ordnung', [
    ['d7_swarm', 'Schwarmimperium', 'Stellare Energie ×2.5.', [{ t: 'prodMul', target: 'res:stellar', v: 2.5 }]],
    ['d7_shadow', 'Schattenimperium', 'Dunkle Materie ×3.', [{ t: 'prodMul', target: 'res:dark', v: 3 }]],
    ['d7_federation', 'Föderation', 'Verstärkergebäude in Zeitalter 5–7 wirken doppelt.', [{ t: 'boostMul', target: 'era:5', v: 2 }, { t: 'boostMul', target: 'era:6', v: 2 }, { t: 'boostMul', target: 'era:7', v: 2 }]],
  ]],
  [8, 'Quanteninterpretation', [
    ['d8_determinism', 'Determinismus', 'Quanteninformation ×3.', [{ t: 'prodMul', target: 'res:qubits', v: 3 }]],
    ['d8_chaos', 'Chaos-Interpretation', 'Ereignisse doppelt so lohnend, Fähigkeiten ×2.', [{ t: 'eventLuck', v: 2 }, { t: 'abilityMul', v: 2 }]],
    ['d8_annihilation', 'Annihilation', 'Antimaterie ×2.5, Antimateriekapazität ×5.', [{ t: 'prodMul', target: 'res:antimatter', v: 2.5 }, { t: 'capMul', res: 'antimatter', v: 5 }]],
  ]],
  [9, 'Zeitphilosophie', [
    ['d9_chronarchy', 'Chronarchie', 'Temporale Energie ×3, Kapazität ×5.', [{ t: 'prodMul', target: 'res:temporal', v: 3 }, { t: 'capMul', res: 'temporal', v: 5 }]],
    ['d9_gravitarian', 'Gravitarier', 'Gravitationsenergie ×2.5.', [{ t: 'prodMul', target: 'res:gravity', v: 2.5 }]],
    ['d9_eternity', 'Ewigkeit', 'Gesamte Produktion ×1.6.', [{ t: 'prodMul', target: 'all', v: 1.6 }]],
  ]],
  [10, 'Dimensionsdiplomatie', [
    ['d10_bridges', 'Brückenbauer', 'Dimensionsfragmente ×2.5.', [{ t: 'prodMul', target: 'res:fragments', v: 2.5 }]],
    ['d10_void', 'Leerenkult', 'Leerenessenz ×3.', [{ t: 'prodMul', target: 'res:void', v: 3 }]],
    ['d10_mirror', 'Spiegelpakt', 'Parallelzivilisationen wirken doppelt.', [{ t: 'boostMul', target: 'b:parallel_civ', v: 2 }]],
  ]],
  [11, 'Kosmogonie', [
    ['d11_genesis', 'Weltensaat', 'Universumssamen ×3.', [{ t: 'prodMul', target: 'res:seeds', v: 3 }]],
    ['d11_distill', 'Destillation', 'Kosmische Essenz ×2.5.', [{ t: 'prodMul', target: 'res:essence', v: 2.5 }]],
    ['d11_lawgiver', 'Gesetzgeber', 'Gesetzespressen wirken doppelt, Kosten in Zeitalter 11 −50 %.', [{ t: 'boostMul', target: 'b:law_press', v: 2 }, { t: 'costMul', target: 'era:11', v: 0.5 }]],
  ]],
  [12, 'Letzte Frage', [
    ['d12_creator', 'Schöpfer', 'Realitätsfragmente ×2.5.', [{ t: 'prodMul', target: 'res:reality', v: 2.5 }]],
    ['d12_existential', 'Existenzialist', 'Existenzenergie ×2.5.', [{ t: 'prodMul', target: 'res:existence', v: 2.5 }]],
    ['d12_cycle', 'Ewiger Kreis', 'Alle Prestige-Gewinne ×2.', [{ t: 'prestigeMul', layer: 'all', v: 2 }]],
  ]],
];

function doctrineTechs(): TechDef[] {
  const out: TechDef[] = [];
  for (const [era, groupName, opts] of DOCTRINES) {
    for (const [id, name, desc, effects] of opts) {
      out.push({
        id, name: `${groupName}: ${name}`, desc: desc + ' (Doktrin – nur eine Wahl je Zeitalter; Neuwahl nach Rebirth.)',
        branch: effects.some((e) => e.t === 'prodMul' && e.target === 'res:data') ? 'informatics' : 'industry',
        era, kind: 'doctrine', cost: eraCost(era, 0.6), req: era === 1 ? ['t_assembly'] : [`era_gate_${era}`],
        effects, group: `doctrine_${era}`,
      });
    }
  }
  return out;
}

export const TECHS: TechDef[] = [
  ...KEY.map((k) => ({ ...k, kind: 'key' as const })),
  ...generated(),
  ...doctrineTechs(),
];
export const TECH_BY_ID: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.id, t]));
