/**
 * The effect DSL shared by techs, prestige upgrades, projects, challenges,
 * achievements, realities and events. Every bonus in the game is expressed
 * with these primitives and folded by engine/modifiers.ts.
 */
export type Target = string; // 'all' | 'era:N' | 'res:ID' | 'b:ID' | 'branch:X'

export type Effect =
  | { t: 'prodMul'; target: Target; v: number }
  | { t: 'consMul'; target: Target; v: number }
  | { t: 'costMul'; target: Target; v: number }
  | { t: 'boostMul'; target: Target; v: number }
  | { t: 'storageMul'; target: Target; v: number }
  | { t: 'capMul'; res: string; v: number }
  | { t: 'clickMul'; v: number }
  | { t: 'clickPct'; v: number }
  | { t: 'researchCost'; v: number }
  | { t: 'prestigeMul'; layer: string; v: number }
  | { t: 'eventLuck'; v: number }
  | { t: 'expSpeed'; v: number }
  | { t: 'ruleSlots'; v: number }
  | { t: 'feature'; f: Feature }
  | { t: 'startRes'; res: string; v: number }
  | { t: 'keepTechs'; era: number }
  | { t: 'startEra'; v: number }
  | { t: 'passiveMul'; res: string; v: number }
  | { t: 'abilityMul'; v: number };

export type Feature =
  | 'autobuyer' | 'autoReserve' | 'autoresearch' | 'rules' | 'overdrive' | 'surge' | 'timewarp'
  | 'projects' | 'expeditions' | 'autoExpedition' | 'autoRebirth' | 'autoAscend' | 'autoProjects'
  | 'challenges' | 'autoDoctrine' | 'autoEra';

export const FEATURE_NAMES: Record<Feature, string> = {
  autobuyer: 'Gebäude-Autokäufer',
  autoReserve: 'Ressourcenreserven für Automatik',
  autoresearch: 'Forschungswarteschlange',
  rules: 'Regel-Editor',
  overdrive: 'Fähigkeit: Overdrive',
  surge: 'Fähigkeit: Erkenntnisschub',
  timewarp: 'Fähigkeit: Zeitsprung',
  projects: 'Megaprojekte',
  expeditions: 'Expeditionen',
  autoExpedition: 'Automatische Expeditionen',
  autoRebirth: 'Automatischer Rebirth',
  autoAscend: 'Automatische Ascension',
  autoProjects: 'Automatische Megaprojekt-Beiträge',
  challenges: 'Herausforderungen',
  autoDoctrine: 'Doktrinen bleiben erhalten',
  autoEra: 'Automatischer Zeitalterwechsel',
};

export function describeTarget(t: Target, names: (kind: string, id: string) => string): string {
  if (t === 'all') return 'gesamte Produktion';
  const [k, id] = t.split(':') as [string, string];
  return names(k, id);
}
