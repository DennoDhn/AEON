/**
 * Achievements. Most are generated from milestone tables; secrets are
 * hand-authored and triggered by hidden mechanics in the engine.
 * Every achievement grants +1 % global production (multiplicative 1.01^n).
 */
import { BUILDINGS } from './buildings';
import { ERAS } from './eras';
import { LAYERS } from './prestige';
import { PRODUCIBLE } from './resources';

export type AchCond =
  | { k: 'total'; res: string; amount: number }
  | { k: 'owned'; b: string; count: number }
  | { k: 'eraBuildings'; era: number; count: number }
  | { k: 'era'; era: number }
  | { k: 'prestige'; layer: string; count: number }
  | { k: 'challenges'; count: number }
  | { k: 'techs'; count: number }
  | { k: 'clicks'; count: number }
  | { k: 'projects'; count: number }
  | { k: 'expeditions'; count: number }
  | { k: 'events'; count: number }
  | { k: 'secret'; id: string };

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  cond: AchCond;
  hidden?: boolean;
  group: string;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

function gen(): AchievementDef[] {
  const out: AchievementDef[] = [];
  for (const e of ERAS) {
    out.push({ id: `a_era_${e.id}`, name: e.name, desc: `Erreiche Zeitalter ${e.id}: ${e.name}.`, cond: { k: 'era', era: e.id }, group: 'Zeitalter' });
  }
  for (const r of PRODUCIBLE) {
    const era = ERAS[r.era - 1]!;
    for (let j = 0; j < 4; j++) {
      const amount = Math.pow(10, Math.max(2, Math.round(era.scale - r.lv + 2 + j * 4)));
      out.push({ id: `a_res_${r.id}_${j}`, name: `${r.name} ${ROMAN[j]}`, desc: `Produziere insgesamt ${amount.toExponential(0).replace('+', '')} ${r.name}.`, cond: { k: 'total', res: r.id, amount }, group: 'Ressourcen' });
    }
  }
  for (const b of BUILDINGS) {
    out.push({ id: `a_b_${b.id}`, name: `Meister: ${b.name}`, desc: `Besitze 50 × ${b.name} gleichzeitig.`, cond: { k: 'owned', b: b.id, count: 50 }, group: 'Gebäude' });
  }
  for (const e of ERAS) {
    [25, 150].forEach((c, j) => out.push({ id: `a_eb_${e.id}_${j}`, name: `${e.name}: Infrastruktur ${ROMAN[j]}`, desc: `Besitze ${c} Gebäude aus Zeitalter ${e.id}.`, cond: { k: 'eraBuildings', era: e.id, count: c }, group: 'Infrastruktur' }));
  }
  for (const l of LAYERS) {
    [1, 10, 100].forEach((c, j) => out.push({ id: `a_p_${l.id}_${j}`, name: `${l.name} ${ROMAN[j]}`, desc: `Führe ${c}× ${l.name} durch.`, cond: { k: 'prestige', layer: l.id, count: c }, group: 'Prestige' }));
  }
  [1, 5, 15, 30, 54].forEach((c, j) => out.push({ id: `a_ch_${j}`, name: `Bewährung ${ROMAN[j]}`, desc: `Schließe ${c} Herausforderungsstufen ab.`, cond: { k: 'challenges', count: c }, group: 'Herausforderungen' }));
  [10, 50, 150, 300, 450].forEach((c, j) => out.push({ id: `a_t_${j}`, name: `Wissensdurst ${ROMAN[j]}`, desc: `Erforsche ${c} Technologien in einem Durchlauf.`, cond: { k: 'techs', count: c }, group: 'Forschung' }));
  [100, 1000, 10000].forEach((c, j) => out.push({ id: `a_c_${j}`, name: `Impulsgeber ${ROMAN[j]}`, desc: `Löse ${c} manuelle Impulse aus.`, cond: { k: 'clicks', count: c }, group: 'Aktiv' }));
  [1, 10, 40, 70].forEach((c, j) => out.push({ id: `a_pr_${j}`, name: `Baumeister ${ROMAN[j]}`, desc: `Schließe ${c} Megaprojekt-Stufen ab.`, cond: { k: 'projects', count: c }, group: 'Megaprojekte' }));
  [1, 10, 50, 200].forEach((c, j) => out.push({ id: `a_ex_${j}`, name: `Entdecker ${ROMAN[j]}`, desc: `Schließe ${c} Expeditionen ab.`, cond: { k: 'expeditions', count: c }, group: 'Expeditionen' }));
  [1, 25, 100].forEach((c, j) => out.push({ id: `a_ev_${j}`, name: `Krisenmanager ${ROMAN[j]}`, desc: `Entscheide ${c} Ereignisse selbst.`, cond: { k: 'events', count: c }, group: 'Ereignisse' }));
  // secrets
  const secrets: [string, string, string][] = [
    ['origin', 'Ursprung', 'Berühre das Aeon-Symbol siebenmal.'],
    ['answer', 'Die Antwort', 'Besitze genau 42 Funkenzellen.'],
    ['night', 'Nachtschicht', 'Spiele zwischen 3 und 4 Uhr nachts.'],
    ['patience', 'Geduld', 'Kehre nach mindestens 24 Stunden Abwesenheit zurück.'],
    ['void_stare', 'Blick ins Nichts', 'Habe 0 Energie, während 20 Gebäude stehen.'],
    ['minimalist', 'Minimalist', 'Erreiche Zeitalter 2 mit höchstens 30 Gebäuden.'],
    ['zoom', 'Kosmischer Tourist', 'Besuche alle Darstellungsebenen der Welt.'],
    ['risk', 'Hasardeur', 'Gewinne 5 riskante Ereignisentscheidungen in Folge.'],
    ['architect', 'Architekt', 'Erstelle 5 aktive Automatisierungsregeln.'],
    ['loyal', 'Treue', 'Spiele insgesamt 100 Stunden.'],
  ];
  for (const [id, name, desc] of secrets) out.push({ id: `s_${id}`, name, desc, cond: { k: 'secret', id }, hidden: true, group: 'Geheimnisse' });
  return out;
}

export const ACHIEVEMENTS: AchievementDef[] = gen();
export const ACH_BY_ID = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));
