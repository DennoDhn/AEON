import type { Effect } from '../content/effects';

/** Artifacts are rare permanent finds from expeditions (kept through every reset). */
export interface ArtifactDef {
  id: string;
  name: string;
  desc: string;
  effects: Effect[];
}

// prettier-ignore
export const ARTIFACTS: ArtifactDef[] = [
  { id: 'art_lens', name: 'Kristalllinse der Ersten', desc: 'Forschungsdaten ×2.', effects: [{ t: 'prodMul', target: 'res:data', v: 2 }] },
  { id: 'art_engine', name: 'Ewiger Motor', desc: 'Energie ×3.', effects: [{ t: 'prodMul', target: 'res:energy', v: 3 }] },
  { id: 'art_map', name: 'Sternenkarte der Vorläufer', desc: 'Expeditionen ×1.5 schneller.', effects: [{ t: 'expSpeed', v: 1.5 }] },
  { id: 'art_seed', name: 'Samen einer toten Welt', desc: 'Bevölkerung und Kolonien ×2.', effects: [{ t: 'prodMul', target: 'res:population', v: 2 }, { t: 'prodMul', target: 'res:colonies', v: 2 }] },
  { id: 'art_cube', name: 'Stiller Würfel', desc: 'Gesamte Produktion ×1.5.', effects: [{ t: 'prodMul', target: 'all', v: 1.5 }] },
  { id: 'art_compass', name: 'Kompass der Wahrscheinlichkeit', desc: 'Ereignisse ×1.5 lohnender.', effects: [{ t: 'eventLuck', v: 1.5 }] },
  { id: 'art_forge', name: 'Hammer des Architekten', desc: 'Alle Gebäudekosten −30 %.', effects: [{ t: 'costMul', target: 'all', v: 0.7 }] },
  { id: 'art_choir', name: 'Chor der Maschinen', desc: 'Verstärkergebäude ×1.5.', effects: [{ t: 'boostMul', target: 'all', v: 1.5 }] },
  { id: 'art_hourglass', name: 'Gebrochene Sanduhr', desc: 'Fähigkeiten ×1.5.', effects: [{ t: 'abilityMul', v: 1.5 }] },
  { id: 'art_crown', name: 'Krone der Leere', desc: 'Alle Prestige-Gewinne ×1.3.', effects: [{ t: 'prestigeMul', layer: 'all', v: 1.3 }] },
  { id: 'art_vessel', name: 'Gefäß aus Neutronium', desc: 'Alle Kapazitäten ×10.', effects: ['energy', 'plasma', 'antimatter', 'temporal'].map((r) => ({ t: 'capMul' as const, res: r, v: 10 })) },
  { id: 'art_mind', name: 'Fossiles Bewusstsein', desc: 'Forschungskosten −25 %.', effects: [{ t: 'researchCost', v: 0.75 }] },
];

export const ARTIFACT_BY_ID: Record<string, ArtifactDef> = Object.fromEntries(ARTIFACTS.map((a) => [a.id, a]));
