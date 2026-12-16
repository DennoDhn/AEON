/**
 * Challenges: optional runs under special rules. A challenge is entered via a
 * Rebirth-style reset; reaching the tier's goal era completes it and grants a
 * permanent reward. Each base challenge has three tiers of rising intensity.
 */
import type { Effect } from './effects';

export interface ChallengeRules {
  prodMul?: number;
  energyMul?: number;
  consMul?: number;
  costMul?: number;
  researchMul?: number;
  capMul?: number;
  growthAdd?: number;
  noAutomation?: boolean;
  noBoosters?: boolean;
  noClick?: boolean;
  noRefine?: boolean;
  noDoctrine?: boolean;
  maxPerBuilding?: number;
  maxTechs?: number;
  timeLimit?: number; // seconds
  oscillate?: boolean;
  newestOnly?: boolean;
}

export interface ChallengeBase {
  id: string;
  name: string;
  desc: string;
  rules: (tier: number) => ChallengeRules;
  reward: (tiers: number) => Effect[];
  rewardText: string;
}

export const CHALLENGE_GOALS = [4, 6, 8];

// prettier-ignore
export const CHALLENGE_BASES: ChallengeBase[] = [
  { id: 'c_blackout', name: 'Stromausfall', desc: 'Energieproduktion ×{0.5|0.25|0.1}.', rules: (t) => ({ energyMul: [0.5, 0.25, 0.1][t] }), reward: (n) => [{ t: 'prodMul', target: 'res:energy', v: Math.pow(3, n) }], rewardText: 'Energie ×3 je Stufe' },
  { id: 'c_bureaucracy', name: 'Bürokratie', desc: 'Forschungskosten ×{10|100|1000}.', rules: (t) => ({ researchMul: Math.pow(10, t + 1) }), reward: (n) => [{ t: 'researchCost', v: Math.pow(0.7, n) }], rewardText: 'Forschungskosten −30 % je Stufe' },
  { id: 'c_manual', name: 'Handarbeit', desc: 'Keine Automatisierung. Produktion ×{1|0.7|0.5}.', rules: (t) => ({ noAutomation: true, prodMul: [1, 0.7, 0.5][t] }), reward: (n) => [{ t: 'ruleSlots', v: 2 * n }, { t: 'prodMul', target: 'all', v: Math.pow(1.25, n) }], rewardText: '+2 Regelplätze, Produktion ×1.25 je Stufe' },
  { id: 'c_steep', name: 'Steile Kurve', desc: 'Kostenwachstum aller Gebäude +{0.04|0.08|0.12}.', rules: (t) => ({ growthAdd: 0.04 * (t + 1) }), reward: (n) => [{ t: 'costMul', target: 'all', v: Math.pow(0.75, n) }], rewardText: 'Alle Gebäudekosten −25 % je Stufe' },
  { id: 'c_entropy', name: 'Wärmetod', desc: 'Gesamte Produktion ×{0.2|0.05|0.01}.', rules: (t) => ({ prodMul: [0.2, 0.05, 0.01][t] }), reward: (n) => [{ t: 'prodMul', target: 'all', v: Math.pow(1.6, n) }], rewardText: 'Gesamte Produktion ×1.6 je Stufe' },
  { id: 'c_greed', name: 'Gier', desc: 'Verbrauch ×{3|6|12}.', rules: (t) => ({ consMul: 3 * Math.pow(2, t) }), reward: (n) => [{ t: 'consMul', target: 'all', v: Math.pow(0.8, n) }], rewardText: 'Gesamter Verbrauch −20 % je Stufe' },
  { id: 'c_isolation', name: 'Isolation', desc: 'Verstärkergebäude wirken nicht. Produktion ×{1|0.5|0.25}.', rules: (t) => ({ noBoosters: true, prodMul: [1, 0.5, 0.25][t] }), reward: (n) => [{ t: 'boostMul', target: 'all', v: Math.pow(1.5, n) }], rewardText: 'Verstärker ×1.5 je Stufe' },
  { id: 'c_silence', name: 'Stille', desc: 'Keine Impulse und keine Fähigkeiten. Produktion ×{1|0.6|0.3}.', rules: (t) => ({ noClick: true, prodMul: [1, 0.6, 0.3][t] }), reward: (n) => [{ t: 'abilityMul', v: Math.pow(2, n) }, { t: 'clickMul', v: Math.pow(10, n) }], rewardText: 'Fähigkeiten ×2, Impulse ×10 je Stufe' },
  { id: 'c_haste', name: 'Zeitdruck', desc: 'Erreiche das Ziel in {60|90|150} Minuten Spielzeit.', rules: (t) => ({ timeLimit: [3600, 5400, 9000][t] }), reward: (n) => [{ t: 'prestigeMul', layer: 'rebirth', v: Math.pow(1.5, n) }], rewardText: 'Echo-Gewinn ×1.5 je Stufe' },
  { id: 'c_minimal', name: 'Minimalismus', desc: 'Höchstens {60|40|25} Einheiten je Gebäudetyp.', rules: (t) => ({ maxPerBuilding: [60, 40, 25][t] }), reward: (n) => [{ t: 'prodMul', target: 'all', v: Math.pow(1.5, n) }], rewardText: 'Gesamte Produktion ×1.5 je Stufe' },
  { id: 'c_darkage', name: 'Dunkles Zeitalter', desc: 'Keine Gebäudeverfeinerungen erforschbar. Produktion ×{1|0.5|0.2}.', rules: (t) => ({ noRefine: true, prodMul: [1, 0.5, 0.2][t] }), reward: (n) => [{ t: 'researchCost', v: Math.pow(0.6, n) }], rewardText: 'Forschungskosten −40 % je Stufe' },
  { id: 'c_headwind', name: 'Gegenwind', desc: 'Alle Gebäudekosten ×{10|1000|1e6}.', rules: (t) => ({ costMul: Math.pow(10, [1, 3, 6][t]!) }), reward: (n) => [{ t: 'costMul', target: 'all', v: Math.pow(0.7, n) }], rewardText: 'Alle Gebäudekosten −30 % je Stufe' },
  { id: 'c_nodoctrine', name: 'Ohne Doktrin', desc: 'Doktrinen sind gesperrt. Produktion ×{1|0.5|0.25}.', rules: (t) => ({ noDoctrine: true, prodMul: [1, 0.5, 0.25][t] }), reward: (n) => [{ t: 'prodMul', target: 'all', v: Math.pow(1.4, n) }], rewardText: 'Gesamte Produktion ×1.4 je Stufe' },
  { id: 'c_unstable', name: 'Instabiles Netz', desc: 'Die Produktion schwankt periodisch zwischen 10 % und 190 %. Verbrauch ×{1|2|4}.', rules: (t) => ({ oscillate: true, consMul: Math.pow(2, t) }), reward: (n) => [{ t: 'capMul', res: 'energy', v: Math.pow(100, n) }, { t: 'prodMul', target: 'res:energy', v: Math.pow(2, n) }], rewardText: 'Energiekapazität ×100, Energie ×2 je Stufe' },
  { id: 'c_narrow', name: 'Lagerenge', desc: 'Alle Kapazitäten ×{0.1|0.01|0.001}.', rules: (t) => ({ capMul: Math.pow(10, -(t + 1)) }), reward: (n) => ['energy', 'plasma', 'antimatter', 'temporal'].map((r) => ({ t: 'capMul' as const, res: r, v: Math.pow(10, n) })), rewardText: 'Alle Kapazitäten ×10 je Stufe' },
  { id: 'c_reversal', name: 'Umkehr', desc: 'Nur das jeweils aktuelle Zeitalter produziert mit voller Kraft; ältere Zeitalter ×{0.3|0.1|0.03}.', rules: (t) => ({ newestOnly: true, prodMul: [0.3, 0.1, 0.03][t] }), reward: (n) => [{ t: 'prodMul', target: 'all', v: Math.pow(1.5, n) }], rewardText: 'Gesamte Produktion ×1.5 je Stufe' },
  { id: 'c_lean', name: 'Schlanke Forschung', desc: 'Höchstens {120|90|60} Technologien.', rules: (t) => ({ maxTechs: [120, 90, 60][t] }), reward: (n) => [{ t: 'researchCost', v: Math.pow(0.5, n) }], rewardText: 'Forschungskosten −50 % je Stufe' },
  { id: 'c_glass', name: 'Glaskanone', desc: 'Produktion ×{3|5|10}, aber Verbrauch ×{6|15|40} und Kosten ×{10|100|1000}.', rules: (t) => ({ prodMul: [3, 5, 10][t], consMul: [6, 15, 40][t], costMul: Math.pow(10, t + 1) }), reward: (n) => [{ t: 'prestigeMul', layer: 'all', v: Math.pow(1.25, n) }], rewardText: 'Alle Prestige-Gewinne ×1.25 je Stufe' },
];

export const CHALLENGE_BY_ID = Object.fromEntries(CHALLENGE_BASES.map((c) => [c.id, c]));
export const CHALLENGE_COUNT = CHALLENGE_BASES.length * CHALLENGE_GOALS.length;

export function challengeDesc(c: ChallengeBase, tier: number): string {
  return c.desc.replace(/\{([^}]+)\}/g, (_m, g: string) => g.split('|')[tier] ?? g);
}
