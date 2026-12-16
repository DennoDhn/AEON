/**
 * Dynamic events. Each event offers a tactical choice; outcomes are
 * expressed relative to current production ("seconds of output"), so events
 * remain relevant in every era. Choice 0 is the safe default used when the
 * player is away or the event times out.
 */
import type { Effect } from './effects';

export type Outcome =
  | { k: 'grant'; res: string; seconds: number }
  | { k: 'pay'; res: string; seconds: number }
  | { k: 'temp'; effects: Effect[]; duration: number; label: string }
  | { k: 'chance'; p: number; win: Outcome[]; lose: Outcome[] };

export interface EventChoice {
  label: string;
  hint: string;
  outcomes: Outcome[];
}

export interface EventDef {
  id: string;
  name: string;
  text: string;
  minEra: number;
  maxEra?: number;
  weight: number;
  choices: EventChoice[];
}

/** 'main' resolves to the primary resource of the current era at runtime. */
// prettier-ignore
export const EVENTS: EventDef[] = [
  { id: 'ev_deposit', name: 'Seltenes Rohstoffvorkommen', text: 'Sensoren melden eine ungewöhnlich dichte Materieader unter der Oberfläche.', minEra: 1, weight: 10, choices: [
    { label: 'Sofort abbauen', hint: '+5 min Materieproduktion', outcomes: [{ k: 'grant', res: 'matter', seconds: 300 }] },
    { label: 'Erst kartieren', hint: 'Kostet 1 min Daten, dafür Materie ×4 für 5 min', outcomes: [{ k: 'pay', res: 'data', seconds: 60 }, { k: 'temp', effects: [{ t: 'prodMul', target: 'res:matter', v: 4 }], duration: 300, label: 'Kartierte Ader' }] },
  ] },
  { id: 'ev_flare', name: 'Sonneneruption', text: 'Eine gewaltige Eruption rast auf deine Anlagen zu. Abschirmen – oder die Welle einfangen?', minEra: 1, weight: 8, choices: [
    { label: 'Abschirmen', hint: 'Kostet 30 s Energie. Sicher.', outcomes: [{ k: 'pay', res: 'energy', seconds: 30 }] },
    { label: 'Energie einfangen', hint: '70 %: +15 min Energie · 30 %: Energie ×0.3 für 2 min', outcomes: [{ k: 'chance', p: 0.7, win: [{ k: 'grant', res: 'energy', seconds: 900 }], lose: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'res:energy', v: 0.3 }], duration: 120, label: 'Überlastete Netze' }] }] },
  ] },
  { id: 'ev_breakthrough', name: 'Technologischer Durchbruch', text: 'Ein Team meldet einen unerwarteten Durchbruch. Veröffentlichen oder vertraulich weiterentwickeln?', minEra: 2, weight: 8, choices: [
    { label: 'Veröffentlichen', hint: '+10 min Forschungsdaten', outcomes: [{ k: 'grant', res: 'data', seconds: 600 }] },
    { label: 'Weiterentwickeln', hint: 'Gesamte Produktion ×2 für 3 min', outcomes: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'all', v: 2 }], duration: 180, label: 'Geheimer Durchbruch' }] },
  ] },
  { id: 'ev_result', name: 'Unerwartetes Forschungsresultat', text: 'Ein Experiment liefert Daten, die keiner Theorie entsprechen.', minEra: 2, weight: 6, choices: [
    { label: 'Anwenden', hint: '+5 min Produktion der Hauptressource', outcomes: [{ k: 'grant', res: 'main', seconds: 300 }] },
    { label: 'Weiterverfolgen', hint: 'Forschungsdaten ×6 für 2 min', outcomes: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'res:data', v: 6 }], duration: 120, label: 'Neue Theorie' }] },
  ] },
  { id: 'ev_meteor', name: 'Meteoritenschauer', text: 'Ein Schwarm metallreicher Meteoriten kreuzt deine Umlaufbahn.', minEra: 2, maxEra: 6, weight: 6, choices: [
    { label: 'Ausweichen', hint: 'Kein Risiko', outcomes: [] },
    { label: 'Einsammeln', hint: '80 %: +8 min Metall · 20 %: kostet 1 min Metall', outcomes: [{ k: 'chance', p: 0.8, win: [{ k: 'grant', res: 'metal', seconds: 480 }], lose: [{ k: 'pay', res: 'metal', seconds: 60 }] }] },
  ] },
  { id: 'ev_crystal', name: 'Kristallresonanz', text: 'Die Kristallbecken schwingen in einer seltenen Eigenfrequenz.', minEra: 2, weight: 5, choices: [
    { label: 'Ernten', hint: '+6 min Kristalle', outcomes: [{ k: 'grant', res: 'crystal', seconds: 360 }] },
    { label: 'Verstärken', hint: 'Kristalle ×5 für 3 min', outcomes: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'res:crystal', v: 5 }], duration: 180, label: 'Resonanz' }] },
  ] },
  { id: 'ev_signal', name: 'Unbekanntes Signal', text: 'Aus dem Rauschen schält sich ein strukturiertes Signal. Es wiederholt sich.', minEra: 3, weight: 7, choices: [
    { label: 'Archivieren', hint: '+3 min Forschungsdaten', outcomes: [{ k: 'grant', res: 'data', seconds: 180 }] },
    { label: 'Entschlüsseln', hint: 'Kostet 2 min Rechenleistung · 55 %: +30 min Daten, sonst +5 min', outcomes: [{ k: 'pay', res: 'compute', seconds: 120 }, { k: 'chance', p: 0.55, win: [{ k: 'grant', res: 'data', seconds: 1800 }], lose: [{ k: 'grant', res: 'data', seconds: 300 }] }] },
  ] },
  { id: 'ev_ghost', name: 'Geist in der Maschine', text: 'Deine KI-Kerne beginnen, sich ohne Anweisung gegenseitig zu optimieren.', minEra: 3, weight: 5, choices: [
    { label: 'Eindämmen', hint: '+10 min Rechenleistung', outcomes: [{ k: 'grant', res: 'compute', seconds: 600 }] },
    { label: 'Gewähren lassen', hint: 'Verstärker ×2.5 für 5 min', outcomes: [{ k: 'temp', effects: [{ t: 'boostMul', target: 'all', v: 2.5 }], duration: 300, label: 'Emergenz' }] },
  ] },
  { id: 'ev_census', name: 'Kollektives Gedächtnis', text: 'Milliarden Bewohner teilen spontan ihr Wissen in einem globalen Netz.', minEra: 4, weight: 5, choices: [
    { label: 'Kuratieren', hint: '+10 min Forschungsdaten', outcomes: [{ k: 'grant', res: 'data', seconds: 600 }] },
    { label: 'Freigeben', hint: 'Bevölkerung und Daten ×3 für 5 min', outcomes: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'res:population', v: 3 }, { t: 'prodMul', target: 'res:data', v: 3 }], duration: 300, label: 'Schwarmwissen' }] },
  ] },
  { id: 'ev_anomaly', name: 'Kosmische Anomalie', text: 'Eine Region nahe deines Orbits krümmt Licht auf unmögliche Weise.', minEra: 5, weight: 6, choices: [
    { label: 'Beobachten', hint: '+10 min Forschungsdaten', outcomes: [{ k: 'grant', res: 'data', seconds: 600 }] },
    { label: 'Sonde entsenden', hint: 'Kostet 2 min Orbitalerz · gesamte Produktion ×2.5 für 5 min', outcomes: [{ k: 'pay', res: 'orbital', seconds: 120 }, { k: 'temp', effects: [{ t: 'prodMul', target: 'all', v: 2.5 }], duration: 300, label: 'Anomaliedaten' }] },
  ] },
  { id: 'ev_derelict', name: 'Verlassene Megastruktur', text: 'Am Rand eines Systems treibt ein Bauwerk, älter als jede bekannte Zivilisation.', minEra: 6, weight: 5, choices: [
    { label: 'Bergen', hint: '+20 min Hauptressource', outcomes: [{ k: 'grant', res: 'main', seconds: 1200 }] },
    { label: 'Studieren', hint: 'Produktion des aktuellen Zeitalters ×5 für 5 min', outcomes: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'era:current', v: 5 }], duration: 300, label: 'Fremdtechnologie' }] },
  ] },
  { id: 'ev_boom', name: 'Interstellarer Marktboom', text: 'Die Nachfrage nach deinen Gütern explodiert in drei Sektoren gleichzeitig.', minEra: 6, weight: 5, choices: [
    { label: 'Verkaufen', hint: '+15 min Handelsgüter', outcomes: [{ k: 'grant', res: 'trade', seconds: 900 }] },
    { label: 'Spekulieren', hint: '50 %: Handelsgüter ×8 für 5 min · 50 %: kostet 3 min Handelsgüter', outcomes: [{ k: 'chance', p: 0.5, win: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'res:trade', v: 8 }], duration: 300, label: 'Hausse' }], lose: [{ k: 'pay', res: 'trade', seconds: 180 }] }] },
  ] },
  { id: 'ev_pulsar', name: 'Pulsar-Synchronisation', text: 'Ein naher Pulsar schwingt im Takt deiner Dyson-Kollektoren.', minEra: 7, weight: 5, choices: [
    { label: 'Ernten', hint: '+15 min stellare Energie', outcomes: [{ k: 'grant', res: 'stellar', seconds: 900 }] },
    { label: 'Koppeln', hint: 'Stellare Energie ×4 für 5 min', outcomes: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'res:stellar', v: 4 }], duration: 300, label: 'Pulsarkopplung' }] },
  ] },
  { id: 'ev_superposition', name: 'Makroskopische Überlagerung', text: 'Ein ganzer Sektor existiert gleichzeitig in zwei Zuständen.', minEra: 8, weight: 5, choices: [
    { label: 'Messen', hint: '+15 min Quanteninformation', outcomes: [{ k: 'grant', res: 'qubits', seconds: 900 }] },
    { label: 'Offen lassen', hint: '50 %: gesamte Produktion ×6 für 3 min · 50 %: ×0.5 für 3 min', outcomes: [{ k: 'chance', p: 0.5, win: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'all', v: 6 }], duration: 180, label: 'Günstiger Kollaps' }], lose: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'all', v: 0.5 }], duration: 180, label: 'Ungünstiger Kollaps' }] }] },
  ] },
  { id: 'ev_unstable', name: 'Instabile Singularität', text: 'Eine künstliche Singularität beginnt zu oszillieren.', minEra: 9, weight: 6, choices: [
    { label: 'Stabilisieren', hint: 'Kostet 1 min Gravitationsenergie', outcomes: [{ k: 'pay', res: 'gravity', seconds: 60 }] },
    { label: 'Anzapfen', hint: '60 %: +30 min Gravitationsenergie · 40 %: Gravitation ×0.2 für 5 min', outcomes: [{ k: 'chance', p: 0.6, win: [{ k: 'grant', res: 'gravity', seconds: 1800 }], lose: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'res:gravity', v: 0.2 }], duration: 300, label: 'Gravitationskollaps' }] }] },
  ] },
  { id: 'ev_timeecho', name: 'Zeitecho', text: 'Deine eigene Zivilisation aus einer möglichen Zukunft sendet Daten zurück.', minEra: 9, weight: 4, choices: [
    { label: 'Empfangen', hint: '+20 min temporale Energie', outcomes: [{ k: 'grant', res: 'temporal', seconds: 1200 }] },
    { label: 'Antworten', hint: 'Forschungsdaten ×10 für 3 min', outcomes: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'res:data', v: 10 }], duration: 180, label: 'Kausalschleife' }] },
  ] },
  { id: 'ev_altreality', name: 'Alternative Realität entdeckt', text: 'Hinter einem Portal liegt eine Welt, in der deine Zivilisation anders entschied.', minEra: 10, weight: 6, choices: [
    { label: 'Handeln', hint: '+15 min Dimensionsfragmente', outcomes: [{ k: 'grant', res: 'fragments', seconds: 900 }] },
    { label: 'Bündnis schließen', hint: 'Verstärker ×3 für 10 min', outcomes: [{ k: 'temp', effects: [{ t: 'boostMul', target: 'all', v: 3 }], duration: 600, label: 'Interdimensionales Bündnis' }] },
  ] },
  { id: 'ev_collision', name: 'Universenkollision', text: 'Zwei deiner Babyuniversen driften aufeinander zu.', minEra: 11, weight: 5, choices: [
    { label: 'Trennen', hint: '+15 min Universumssamen', outcomes: [{ k: 'grant', res: 'seeds', seconds: 900 }] },
    { label: 'Verschmelzen lassen', hint: 'Kosmische Essenz ×6 für 5 min', outcomes: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'res:essence', v: 6 }], duration: 300, label: 'Kosmische Fusion' }] },
  ] },
  { id: 'ev_paradox', name: 'Ontologisches Paradoxon', text: 'Etwas existiert, weil du es beobachtest – und du beobachtest es, weil es existiert.', minEra: 12, weight: 5, choices: [
    { label: 'Auflösen', hint: '+15 min Realitätsfragmente', outcomes: [{ k: 'grant', res: 'reality', seconds: 900 }] },
    { label: 'Umarmen', hint: 'Gesamte Produktion ×10 für 2 min', outcomes: [{ k: 'temp', effects: [{ t: 'prodMul', target: 'all', v: 10 }], duration: 120, label: 'Paradoxe Kraft' }] },
  ] },
];
export const EVENT_BY_ID = Object.fromEntries(EVENTS.map((e) => [e.id, e]));
