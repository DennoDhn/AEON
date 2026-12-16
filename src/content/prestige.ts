/**
 * Prestige layers. Each layer converts the "value produced" during the
 * relevant period into its own currency, resets a defined scope and owns an
 * upgrade shop. Formulas live here so the UI can preview gains exactly.
 */
import type { Effect } from './effects';

export type LayerId = 'rebirth' | 'ascension' | 'singularity' | 'reality' | 'infinity';

export interface PrestigeUpgrade {
  id: string;
  name: string;
  desc: string;
  /** cost of buying level (lvl -> lvl+1) */
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
  effects: (lvl: number) => Effect[];
}

export interface LayerDef {
  id: LayerId;
  name: string;
  currency: string;
  unlockEra: number;
  order: number;
  color: string;
  verb: string;
  desc: string;
  /** what is lost (human readable) */
  resets: string[];
  /** what is kept (human readable) */
  keeps: string[];
  /** log10 threshold of run value at which gain becomes >= 1 (at x = 1) */
  threshold: number;
  /** gain = x^power with x = (log10(value) − threshold) / div (polynomial in log ⇒ stable) */
  div: number;
  power: number;
  /** passive effect from holding the currency */
  passive: string;
  upgrades: PrestigeUpgrade[];
}

export const LAYERS: LayerDef[] = [
  {
    id: 'rebirth', name: 'Rebirth', currency: 'echoes', unlockEra: 3, order: 1, color: '#4fd8ff', verb: 'Wiedergeburt einleiten',
    desc: 'Löse deine Zivilisation auf und beginne neu – getragen vom Echo deiner bisherigen Errungenschaften.',
    resets: ['Alle Ressourcen (außer Meta-Währungen)', 'Alle Gebäude', 'Alle Forschungen und Doktrinen', 'Zeitalter → Genesis (bzw. Startzeitalter)', 'Megaprojekte und Expeditionen'],
    keeps: ['Echos und Echo-Upgrades', 'Errungenschaften', 'Herausforderungs-Belohnungen', 'Statistiken', 'Automatisierungsregeln (Konfiguration)'],
    threshold: 7, div: 1, power: 2,
    passive: 'Gesamte Produktion ×(1 + Echos)^0.4',
    upgrades: [
      { id: 'e_resonance', name: 'Resonanz', desc: 'Gesamte Produktion ×1.6 je Stufe.', baseCost: 3, costGrowth: 3, maxLevel: 60, effects: (l) => [{ t: 'prodMul', target: 'all', v: Math.pow(1.6, l) }] },
      { id: 'e_pulse', name: 'Ewiger Impuls', desc: 'Impulse ×3 je Stufe.', baseCost: 2, costGrowth: 3, maxLevel: 10, effects: (l) => [{ t: 'clickMul', v: Math.pow(3, l) }] },
      { id: 'e_insight', name: 'Erinnerte Einsicht', desc: 'Forschungskosten −15 % je Stufe (multiplikativ).', baseCost: 5, costGrowth: 3.2, maxLevel: 15, effects: (l) => [{ t: 'researchCost', v: Math.pow(0.85, l) }] },
      { id: 'e_seed', name: 'Ursaat', desc: 'Starte jeden Durchlauf mit Energie, Materie und Daten (×10 je Stufe).', baseCost: 4, costGrowth: 4, maxLevel: 8, effects: (l) => l ? [{ t: 'startRes', res: 'energy', v: 500 * Math.pow(10, l) }, { t: 'startRes', res: 'matter', v: 300 * Math.pow(10, l) }, { t: 'startRes', res: 'data', v: 50 * Math.pow(10, l) }] : [] },
      { id: 'e_memory', name: 'Maschinengedächtnis', desc: 'Automatisierungs-Technologien (Autokäufer, Reserven, Forschungsplanung, Logikkerne) bleiben bei Rebirth erhalten.', baseCost: 8, costGrowth: 1, maxLevel: 1, effects: (l) => l ? [{ t: 'feature', f: 'autobuyer' }, { t: 'feature', f: 'autoReserve' }, { t: 'feature', f: 'autoresearch' }] : [] },
      { id: 'e_doctrine', name: 'Doktrinengedächtnis', desc: 'Gewählte Doktrinen werden nach Rebirth automatisch erneut gewählt.', baseCost: 25, costGrowth: 1, maxLevel: 1, effects: (l) => l ? [{ t: 'feature', f: 'autoDoctrine' }] : [] },
      { id: 'e_capacity', name: 'Tiefenspeicher', desc: 'Alle Kapazitäten ×4 je Stufe.', baseCost: 6, costGrowth: 3, maxLevel: 10, effects: (l) => ['energy', 'plasma', 'antimatter', 'temporal'].map((r) => ({ t: 'capMul' as const, res: r, v: Math.pow(4, l) })) },
      { id: 'e_challenges', name: 'Prüfungen', desc: 'Schaltet Herausforderungen frei.', baseCost: 15, costGrowth: 1, maxLevel: 1, effects: (l) => l ? [{ t: 'feature', f: 'challenges' }] : [] },
      { id: 'e_autoera', name: 'Zeitalter-Automat', desc: 'Zeitalterwechsel erfolgen automatisch, sobald die Bedingungen erfüllt sind.', baseCost: 40, costGrowth: 1, maxLevel: 1, effects: (l) => l ? [{ t: 'feature', f: 'autoEra' }] : [] },
      { id: 'e_echo_gain', name: 'Verstärkter Nachhall', desc: 'Echo-Gewinn ×1.5 je Stufe.', baseCost: 20, costGrowth: 4, maxLevel: 20, effects: (l) => [{ t: 'prestigeMul', layer: 'rebirth', v: Math.pow(1.5, l) }] },
    ],
  },
  {
    id: 'ascension', name: 'Ascension', currency: 'sparks', unlockEra: 5, order: 2, color: '#ffcf6b', verb: 'Aufstieg vollziehen',
    desc: 'Transzendiere die technologische Stufe deiner Zivilisation. Echos verglühen zu Aszendenzfunken.',
    resets: ['Alles, was Rebirth zurücksetzt', 'Echos und Echo-Upgrades (außer gesicherten)', 'Rebirth-Zähler'],
    keeps: ['Aszendenzfunken und Funken-Upgrades', 'Errungenschaften', 'Herausforderungs-Belohnungen', 'Automatisierungsregeln'],
    threshold: 20, div: 2, power: 1.75,
    passive: 'Gesamte Produktion ×(1 + Funken)^0.5 · Echo-Gewinn ×(1 + Funken)^0.1',
    upgrades: [
      { id: 'a_power', name: 'Funkenkraft', desc: 'Gesamte Produktion ×2 je Stufe.', baseCost: 1, costGrowth: 4, maxLevel: 50, effects: (l) => [{ t: 'prodMul', target: 'all', v: Math.pow(2, l) }] },
      { id: 'a_autorebirth', name: 'Zyklische Wiedergeburt', desc: 'Schaltet automatischen Rebirth frei (konfigurierbar in der Automatisierung).', baseCost: 2, costGrowth: 1, maxLevel: 1, effects: (l) => l ? [{ t: 'feature', f: 'autoRebirth' }] : [] },
      { id: 'a_keep_echo', name: 'Echoanker', desc: 'Echo-Upgrades bleiben bei Ascension erhalten.', baseCost: 5, costGrowth: 1, maxLevel: 1, effects: () => [] },
      { id: 'a_head_start', name: 'Vorsprung', desc: 'Beginne jeden Durchlauf in einem späteren Zeitalter (+1 je Stufe, max. Zeitalter 4).', baseCost: 3, costGrowth: 4, maxLevel: 3, effects: (l) => [{ t: 'startEra', v: 1 + l }] },
      { id: 'a_rules', name: 'Logikgitter', desc: '+3 Regelplätze je Stufe; Regeln sind ab Spielbeginn verfügbar.', baseCost: 2, costGrowth: 2.5, maxLevel: 5, effects: (l) => l ? [{ t: 'feature', f: 'rules' }, { t: 'ruleSlots', v: 3 * l }] : [] },
      { id: 'a_expedition', name: 'Sternenkarten', desc: 'Expeditionen ×1.5 schneller je Stufe.', baseCost: 4, costGrowth: 3, maxLevel: 5, effects: (l) => [{ t: 'expSpeed', v: Math.pow(1.5, l) }] },
      { id: 'a_spark_gain', name: 'Funkenflug', desc: 'Funken-Gewinn ×1.5 je Stufe.', baseCost: 10, costGrowth: 4, maxLevel: 20, effects: (l) => [{ t: 'prestigeMul', layer: 'ascension', v: Math.pow(1.5, l) }] },
    ],
  },
  {
    id: 'singularity', name: 'Singularity', currency: 'cores', unlockEra: 9, order: 3, color: '#9b7bff', verb: 'Singularität zünden',
    desc: 'Opfere deine stellaren Strukturen. Ihre kollabierte Masse wird zu Singularitätskernen, mit denen du physikalische Konstanten verschiebst.',
    resets: ['Alles, was Ascension zurücksetzt', 'Aszendenzfunken und Funken-Upgrades (außer gesicherten)'],
    keeps: ['Singularitätskerne', 'Physikalische Konstanten', 'Errungenschaften', 'Automatisierungsregeln'],
    threshold: 60, div: 4, power: 1.5,
    passive: 'Gesamte Produktion ×(1 + Kerne)^0.6 · Funken-Gewinn ×(1 + Kerne)^0.1',
    upgrades: [
      { id: 's_alpha', name: 'Feinstrukturkonstante', desc: 'Gesamte Produktion ×2.5 je Stufe, aber Verbrauch ×1.15 je Stufe.', baseCost: 1, costGrowth: 4, maxLevel: 40, effects: (l) => [{ t: 'prodMul', target: 'all', v: Math.pow(2.5, l) }, { t: 'consMul', target: 'all', v: Math.pow(1.15, l) }] },
      { id: 's_gravity', name: 'Gravitationskonstante', desc: 'Gravitationsenergie und Dunkle Materie ×5 je Stufe; Kosten in Zeitalter 9 ×1.5 je Stufe.', baseCost: 1, costGrowth: 2.5, maxLevel: 20, effects: (l) => [{ t: 'prodMul', target: 'res:gravity', v: Math.pow(5, l) }, { t: 'prodMul', target: 'res:dark', v: Math.pow(5, l) }, { t: 'costMul', target: 'era:9', v: Math.pow(1.5, l) }] },
      { id: 's_planck', name: 'Planck-Quantum', desc: 'Forschungskosten ×0.5 je Stufe.', baseCost: 2, costGrowth: 3, maxLevel: 20, effects: (l) => [{ t: 'researchCost', v: Math.pow(0.5, l) }] },
      { id: 's_entropy', name: 'Entropiegradient', desc: 'Alle Prestige-Gewinne ×1.4 je Stufe, aber Produktion in Zeitalter 1–4 ×0.8 je Stufe.', baseCost: 3, costGrowth: 3, maxLevel: 15, effects: (l) => [{ t: 'prestigeMul', layer: 'all', v: Math.pow(1.4, l) }, ...[1, 2, 3, 4].map((e) => ({ t: 'prodMul' as const, target: `era:${e}`, v: Math.pow(0.8, l) }))] },
      { id: 's_lightspeed', name: 'Lichtgeschwindigkeit', desc: 'Expeditionen ×2 schneller, Handelsgüter ×3 je Stufe.', baseCost: 2, costGrowth: 3, maxLevel: 10, effects: (l) => [{ t: 'expSpeed', v: Math.pow(2, l) }, { t: 'prodMul', target: 'res:trade', v: Math.pow(3, l) }] },
      { id: 's_autoascend', name: 'Ereignishorizont-Automatik', desc: 'Schaltet automatische Ascension frei.', baseCost: 3, costGrowth: 1, maxLevel: 1, effects: (l) => l ? [{ t: 'feature', f: 'autoAscend' }] : [] },
      { id: 's_keep_spark', name: 'Funkenreliquiar', desc: 'Funken-Upgrades bleiben bei Singularity erhalten.', baseCost: 6, costGrowth: 1, maxLevel: 1, effects: () => [] },
    ],
  },
  {
    id: 'reality', name: 'Reality Reset', currency: 'shards', unlockEra: 10, order: 4, color: '#ff8af0', verb: 'Realität neu schreiben',
    desc: 'Verlasse diese Wirklichkeit und beginne in einer Realität mit anderen Naturgesetzen.',
    resets: ['Alles, was Singularity zurücksetzt', 'Singularitätskerne und Konstanten (außer gesicherten)'],
    keeps: ['Realitätssplitter und Splitter-Upgrades', 'Errungenschaften', 'Herausforderungs-Belohnungen', 'Automatisierungsregeln'],
    threshold: 79, div: 5, power: 1.5,
    passive: 'Gesamte Produktion ×(1 + Splitter)^0.7 · Kern-Gewinn ×(1 + Splitter)^0.1',
    upgrades: [
      { id: 'x_weave', name: 'Realitätsgewebe', desc: 'Gesamte Produktion ×4 je Stufe.', baseCost: 1, costGrowth: 5, maxLevel: 40, effects: (l) => [{ t: 'prodMul', target: 'all', v: Math.pow(4, l) }] },
      { id: 'x_keep_const', name: 'Konstantenanker', desc: 'Physikalische Konstanten bleiben beim Reality Reset erhalten.', baseCost: 3, costGrowth: 1, maxLevel: 1, effects: () => [] },
      { id: 'x_genesis', name: 'Kosmischer Vorsprung', desc: 'Startzeitalter +1 je Stufe (zusätzlich zu Vorsprung, max. Zeitalter 8).', baseCost: 2, costGrowth: 4, maxLevel: 4, effects: (l) => [{ t: 'startEra', v: 1 + l }] },
      { id: 'x_shard_gain', name: 'Splitterresonanz', desc: 'Splitter-Gewinn ×1.5 je Stufe.', baseCost: 5, costGrowth: 4, maxLevel: 20, effects: (l) => [{ t: 'prestigeMul', layer: 'reality', v: Math.pow(1.5, l) }] },
    ],
  },
  {
    id: 'infinity', name: 'Infinity', currency: 'ip', unlockEra: 12, order: 5, color: '#ffd700', verb: 'Unendlichkeit überschreiten',
    desc: 'Existenzenergie hat die Omega-Schwelle (1e40) überschritten. Falte das gesamte Multiversum in einen Punkt und beginne jenseits davon.',
    resets: ['Alles, inklusive Realitätssplitter und deren Upgrades', 'Gewählte Realität → Prime'],
    keeps: ['Infinity-Punkte und Infinity-Upgrades', 'Errungenschaften', 'Herausforderungs-Belohnungen', 'Automatisierungsregeln', 'Statistiken'],
    threshold: 154, div: 6, power: 1.25,
    passive: 'Gesamte Produktion ×(1 + IP) · alle anderen Prestige-Gewinne ×(1 + IP)^0.15',
    upgrades: [
      { id: 'i_power', name: 'Unendliche Kraft', desc: 'Gesamte Produktion ×10 je Stufe.', baseCost: 1, costGrowth: 3, maxLevel: 200, effects: (l) => [{ t: 'prodMul', target: 'all', v: Math.pow(10, l) }] },
      { id: 'i_memory', name: 'Ewiges Gedächtnis', desc: 'Alle Prestige-Upgrades unterhalb von Infinity bleiben erhalten.', baseCost: 2, costGrowth: 1, maxLevel: 1, effects: () => [] },
      { id: 'i_gain', name: 'Jenseits', desc: 'Alle Prestige-Gewinne ×1.5 je Stufe.', baseCost: 1, costGrowth: 3, maxLevel: 100, effects: (l) => [{ t: 'prestigeMul', layer: 'all', v: Math.pow(1.5, l) }] },
      { id: 'i_start', name: 'Alpha und Omega', desc: 'Startzeitalter +2 je Stufe (max. Zeitalter 10).', baseCost: 3, costGrowth: 4, maxLevel: 4, effects: (l) => [{ t: 'startEra', v: 1 + 2 * l }] },
    ],
  },
];

export const LAYER_BY_ID = Object.fromEntries(LAYERS.map((l) => [l.id, l])) as Record<LayerId, LayerDef>;

/** Alternative realities for Reality Reset. */
export interface RealityDef {
  id: string;
  name: string;
  desc: string;
  effects: Effect[];
  shardMul: number;
}

export const REALITIES: RealityDef[] = [
  { id: 'prime', name: 'Prime', desc: 'Die Realität, in der alles begann. Keine Abweichungen.', effects: [], shardMul: 1 },
  { id: 'entropic', name: 'Entropische Realität', desc: 'Alles zerfällt schneller: Produktion ×0.3, aber alle Prestige-Gewinne ×4.', effects: [{ t: 'prodMul', target: 'all', v: 0.3 }, { t: 'prestigeMul', layer: 'all', v: 4 }], shardMul: 1.5 },
  { id: 'crystalline', name: 'Kristalline Realität', desc: 'Kein Verbrauch – Ketten laufen verlustfrei. Dafür kosten alle Gebäude ×100.', effects: [{ t: 'consMul', target: 'all', v: 0 }, { t: 'costMul', target: 'all', v: 100 }], shardMul: 1.25 },
  { id: 'resonant', name: 'Resonante Realität', desc: 'Verstärkergebäude ×4, direkte Produktion ×0.4.', effects: [{ t: 'boostMul', target: 'all', v: 4 }, { t: 'prodMul', target: 'all', v: 0.4 }], shardMul: 1.25 },
  { id: 'scholastic', name: 'Scholastische Realität', desc: 'Forschung kostet nur 1 %, aber Produktion ×0.2.', effects: [{ t: 'researchCost', v: 0.01 }, { t: 'prodMul', target: 'all', v: 0.2 }], shardMul: 1.4 },
  { id: 'kinetic', name: 'Kinetische Realität', desc: 'Impulse und Fähigkeiten ×100, passive Produktion ×0.5.', effects: [{ t: 'clickMul', v: 100 }, { t: 'abilityMul', v: 3 }, { t: 'prodMul', target: 'all', v: 0.5 }], shardMul: 1.2 },
];
export const REALITY_BY_ID = Object.fromEntries(REALITIES.map((r) => [r.id, r]));
