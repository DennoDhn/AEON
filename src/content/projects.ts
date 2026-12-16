/**
 * Megaprojects: multi-stage constructions. Each stage requires contributing
 * resources (scaled by era); each completed stage grants permanent run bonuses.
 */
import type { Effect } from './effects';
import { ERAS } from './eras';
import { RES_BY_ID } from './resources';

export interface ProjectDef {
  id: string;
  name: string;
  era: number;
  desc: string;
  stages: number;
  /** resource weights; actual cost per stage generated from era scale */
  weights: Record<string, number>;
  /** effects per completed stage count */
  effects: (stages: number) => Effect[];
  reward: string;
}

// prettier-ignore
export const PROJECTS: ProjectDef[] = [
  { id: 'p_grid', name: 'Kontinentales Stromnetz', era: 2, stages: 5, weights: { metal: 0.6, energy: 0.4 }, desc: 'Ein zusammenhängendes Netz über alle Kontinente.', reward: 'Je Stufe: Produktion in Zeitalter 1–2 ×1.5, Energiekapazität ×3', effects: (s) => [{ t: 'prodMul', target: 'era:1', v: Math.pow(1.5, s) }, { t: 'prodMul', target: 'era:2', v: Math.pow(1.5, s) }, { t: 'capMul', res: 'energy', v: Math.pow(3, s) }] },
  { id: 'p_archive', name: 'Archiv der Menschheit', era: 3, stages: 5, weights: { compute: 0.5, crystal: 0.5 }, desc: 'Ein Kristallspeicher für jede je gemessene Information.', reward: 'Je Stufe: Forschungsdaten ×1.6, Forschungskosten −10 %', effects: (s) => [{ t: 'prodMul', target: 'res:data', v: Math.pow(1.6, s) }, { t: 'researchCost', v: Math.pow(0.9, s) }] },
  { id: 'p_weather', name: 'Globale Wetterkontrolle', era: 4, stages: 5, weights: { fusion: 0.5, plasma: 0.5 }, desc: 'Ein Netz aus Atmosphärenprozessoren steuert das Klima.', reward: 'Je Stufe: Produktion in Zeitalter 4 ×1.8', effects: (s) => [{ t: 'prodMul', target: 'era:4', v: Math.pow(1.8, s) }] },
  { id: 'p_ring', name: 'Orbitalring', era: 5, stages: 6, weights: { orbital: 0.6, helium3: 0.4 }, desc: 'Ein geschlossener Ring um den gesamten Planeten.', reward: 'Je Stufe: Produktion in Zeitalter 3–5 ×1.6', effects: (s) => [3, 4, 5].map((e) => ({ t: 'prodMul' as const, target: `era:${e}`, v: Math.pow(1.6, s) })) },
  { id: 'p_beacon', name: 'Galaktisches Leuchtfeuer', era: 6, stages: 6, weights: { exotic: 0.5, trade: 0.5 }, desc: 'Ein Signal, das jede Zivilisation der Galaxis erreicht.', reward: 'Je Stufe: Expeditionen ×1.3 schneller, Kolonien ×1.5', effects: (s) => [{ t: 'expSpeed', v: Math.pow(1.3, s) }, { t: 'prodMul', target: 'res:colonies', v: Math.pow(1.5, s) }] },
  { id: 'p_dyson', name: 'Dyson-Sphäre', era: 7, stages: 8, weights: { stellar: 0.6, dark: 0.4 }, desc: 'Eine vollständige Hülle um den Heimatstern.', reward: 'Je Stufe: Stellare Energie ×2, gesamte Produktion ×1.2', effects: (s) => [{ t: 'prodMul', target: 'res:stellar', v: Math.pow(2, s) }, { t: 'prodMul', target: 'all', v: Math.pow(1.2, s) }] },
  { id: 'p_qnet', name: 'Quanteninternet', era: 8, stages: 6, weights: { qubits: 0.6, antimatter: 0.4 }, desc: 'Verschränkte Verbindungen zwischen allen Welten.', reward: 'Je Stufe: Produktion in Zeitalter 6–8 ×1.7', effects: (s) => [6, 7, 8].map((e) => ({ t: 'prodMul' as const, target: `era:${e}`, v: Math.pow(1.7, s) })) },
  { id: 'p_chronos', name: 'Chronos-Anker', era: 9, stages: 6, weights: { temporal: 0.5, gravity: 0.5 }, desc: 'Ein fixer Punkt in der Zeit, um den sich alles dreht.', reward: 'Je Stufe: Temporale Kapazität ×4, Zeitsprung ×1.5', effects: (s) => [{ t: 'capMul', res: 'temporal', v: Math.pow(4, s) }, { t: 'abilityMul', v: Math.pow(1.5, s) }] },
  { id: 'p_nexus', name: 'Dimensionsnexus', era: 10, stages: 6, weights: { fragments: 0.5, void: 0.5 }, desc: 'Ein Knotenpunkt aller zugänglichen Ebenen.', reward: 'Je Stufe: Gesamte Produktion ×2', effects: (s) => [{ t: 'prodMul', target: 'all', v: Math.pow(2, s) }] },
  { id: 'p_cradle', name: 'Wiege der Universen', era: 11, stages: 7, weights: { essence: 0.5, seeds: 0.5 }, desc: 'Ein Ort, an dem Universen geboren werden.', reward: 'Je Stufe: Alle Prestige-Gewinne ×1.5', effects: (s) => [{ t: 'prestigeMul', layer: 'all', v: Math.pow(1.5, s) }] },
  { id: 'p_aeon', name: 'Das Aeon', era: 12, stages: 10, weights: { existence: 0.5, reality: 0.5 }, desc: 'Ein Werk, das alles enthält, was je war und sein wird.', reward: 'Je Stufe: Gesamte Produktion ×5', effects: (s) => [{ t: 'prodMul', target: 'all', v: Math.pow(5, s) }] },
];

export const PROJECT_BY_ID = Object.fromEntries(PROJECTS.map((p) => [p.id, p]));

/** Cost (resource -> amount) of the given stage (0-based). */
export function projectStageCost(p: ProjectDef, stage: number): Record<string, number> {
  const era = ERAS[p.era - 1]!;
  const next = ERAS[p.era] ? ERAS[p.era]!.scale : era.scale + 11;
  const span = next - era.scale;
  const log = era.scale + span * (0.45 + 0.12 * stage);
  const out: Record<string, number> = {};
  for (const [r, w] of Object.entries(p.weights)) out[r] = (Math.pow(10, log) * w) / Math.pow(10, RES_BY_ID[r]!.lv);
  return out;
}
