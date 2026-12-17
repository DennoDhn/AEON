/**
 * Artefakte 2.0 – the catalogue. Every object has a rarity, an origin era, a
 * short story and one or more mechanics (see engine/relics.ts). Production
 * bonuses of all new artefacts are summed and capped (no multiplier cascades);
 * many objects do something else entirely: an ability with a cooldown, a local
 * effect where they are displayed, faster exploration, Frontier support.
 *
 * The twelve artefacts of earlier versions stay as they were (their effects
 * are part of the established balance) and appear in the same catalogue.
 */
export const RARITIES = [
  { id: 0, name: 'Gewöhnlich', color: '#b8c2d0', weight: 40 },
  { id: 1, name: 'Ungewöhnlich', color: '#6fdc8c', weight: 25 },
  { id: 2, name: 'Selten', color: '#4fb4ff', weight: 16 },
  { id: 3, name: 'Episch', color: '#b77bff', weight: 10 },
  { id: 4, name: 'Legendär', color: '#ffb84f', weight: 5 },
  { id: 5, name: 'Mythisch', color: '#ff6b8a', weight: 3 },
  { id: 6, name: 'Transzendent', color: '#fff3b0', weight: 1 },
] as const;
export type Rarity = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type AbilityKind = 'harvest' | 'scan' | 'warp' | 'storm' | 'reveal';
export const ABILITY_TEXT: Record<AbilityKind, string> = {
  harvest: 'Sofortertrag',
  scan: 'Erkundung sofort abschließen',
  warp: 'Laufenden Frontier-Einsatz sofort beenden',
  storm: 'Produktionsschub',
  reveal: 'Nächsten unerforschten Standort vermessen',
};

export type RelicFx =
  /** +pct % production of one resource (summed over all artefacts, per resource at most +100 %) */
  | { k: 'prod'; res: string; pct: number }
  /** +pct % of all production (summed, at most +50 %) */
  | { k: 'all'; pct: number }
  /** building costs −pct % (summed, at most −25 %) */
  | { k: 'cost'; pct: number }
  /** exploration time −pct % (summed, at most −60 %) */
  | { k: 'scan'; pct: number }
  /** Frontier rewards +pct % (summed, at most +100 %) */
  | { k: 'frontier'; pct: number }
  /** expeditions faster by pct % */
  | { k: 'exp'; pct: number }
  /** while displayed at a site: that site's production +pct % (one displayed artefact per site) */
  | { k: 'site'; pct: number }
  /** active ability; cd in seconds; v: seconds of production (harvest), minutes (storm) */
  | { k: 'ability'; a: AbilityKind; cd: number; v?: number };

export type RelicSource = 'scan' | 'frontier' | 'expedition' | 'any' | 'secret';

export interface RelicDef {
  id: string;
  name: string;
  rarity: Rarity;
  era: number;
  source: RelicSource;
  story: string;
  fx: RelicFx[];
  /** secret condition: the hint shown in the catalogue before it is found */
  hint?: string;
  /** shape of the floating object in the archive (render/archive.ts) */
  shape: 'shard' | 'orb' | 'ring' | 'cube' | 'spire' | 'key';
}

// prettier-ignore
export const RELICS: RelicDef[] = [
  // ---------------------------------------------------------------- Gewöhnlich (12)
  { id: 'r_spark_jar', name: 'Funkenglas', rarity: 0, era: 1, source: 'scan', shape: 'orb', story: 'Ein verschlossenes Glas, in dem seit Jahrtausenden ein einzelner Funke kreist.', fx: [{ k: 'prod', res: 'energy', pct: 8 }] },
  { id: 'r_ore_tablet', name: 'Erztafel', rarity: 0, era: 1, source: 'scan', shape: 'cube', story: 'Eingeritzte Lagerstätten – manche davon gibt es noch.', fx: [{ k: 'prod', res: 'matter', pct: 8 }] },
  { id: 'r_counting_beads', name: 'Rechenperlen', rarity: 0, era: 1, source: 'scan', shape: 'ring', story: 'Eine Kette aus Glasperlen, nach einem unbekannten Zahlensystem geordnet.', fx: [{ k: 'prod', res: 'data', pct: 8 }] },
  { id: 'r_rusted_gear', name: 'Rostiges Zahnrad', rarity: 0, era: 2, source: 'scan', shape: 'ring', story: 'Es passt in keine bekannte Maschine – und doch greift es in jede.', fx: [{ k: 'prod', res: 'metal', pct: 8 }] },
  { id: 'r_glass_wafer', name: 'Getrübter Wafer', rarity: 0, era: 2, source: 'scan', shape: 'shard', story: 'Siliziumscheibe einer Fabrik, die vor der Ersten Basis stand.', fx: [{ k: 'prod', res: 'silicon', pct: 8 }] },
  { id: 'r_survey_flag', name: 'Vermesserwimpel', rarity: 0, era: 1, source: 'scan', shape: 'spire', story: 'Wer ihn mitführt, findet die Grenzen eines Gebiets schneller.', fx: [{ k: 'scan', pct: 8 }] },
  { id: 'r_worn_badge', name: 'Abgegriffenes Abzeichen', rarity: 0, era: 5, source: 'frontier', shape: 'key', story: 'Das Abzeichen einer Staffel, deren Name nicht überliefert ist.', fx: [{ k: 'frontier', pct: 8 }] },
  { id: 'r_coolant_vial', name: 'Kühlmittelampulle', rarity: 0, era: 3, source: 'scan', shape: 'orb', story: 'Bleibt kalt, egal wie heiß der Raum ist.', fx: [{ k: 'prod', res: 'compute', pct: 8 }] },
  { id: 'r_plasma_lens', name: 'Plasmalinse', rarity: 0, era: 4, source: 'scan', shape: 'orb', story: 'Bündelt Licht so, dass es fast fest wird.', fx: [{ k: 'prod', res: 'plasma', pct: 8 }] },
  { id: 'r_star_chart', name: 'Zerknitterte Sternkarte', rarity: 0, era: 5, source: 'expedition', shape: 'shard', story: 'Die Hälfte der Sterne darauf ist inzwischen erloschen.', fx: [{ k: 'exp', pct: 8 }] },
  { id: 'r_hull_plate', name: 'Rumpfplatte', rarity: 0, era: 5, source: 'frontier', shape: 'cube', story: 'Ein Stück Panzerung mit einem sauberen Loch in der Mitte.', fx: [{ k: 'prod', res: 'ships', pct: 8 }] },
  { id: 'r_seed_pod', name: 'Samenkapsel', rarity: 0, era: 4, source: 'scan', shape: 'orb', story: 'Keimt nur, wenn Menschen in der Nähe sind.', fx: [{ k: 'prod', res: 'population', pct: 8 }] },

  // ---------------------------------------------------------------- Ungewöhnlich (10)
  { id: 'r_dynamo_heart', name: 'Dynamoherz', rarity: 1, era: 1, source: 'scan', shape: 'orb', story: 'Schlägt im Takt der Netzfrequenz – bei jeder Basis eine andere.', fx: [{ k: 'site', pct: 10 }, { k: 'prod', res: 'energy', pct: 6 }] },
  { id: 'r_foundry_seal', name: 'Gießersiegel', rarity: 1, era: 2, source: 'scan', shape: 'cube', story: 'Wo es liegt, wird jede Form sauberer gegossen.', fx: [{ k: 'site', pct: 10 }, { k: 'prod', res: 'metal', pct: 6 }] },
  { id: 'r_crystal_tuning', name: 'Stimmgabel aus Kristall', rarity: 1, era: 2, source: 'scan', shape: 'spire', story: 'Ihr Ton lässt Kristalle entlang ihrer Gitter wachsen.', fx: [{ k: 'prod', res: 'crystal', pct: 12 }] },
  { id: 'r_pathfinder', name: 'Pfadfinderkompass', rarity: 1, era: 1, source: 'scan', shape: 'ring', story: 'Die Nadel zeigt nicht nach Norden, sondern ins Unerforschte.', fx: [{ k: 'scan', pct: 12 }] },
  { id: 'r_nano_hive', name: 'Ruhender Nanostock', rarity: 1, era: 3, source: 'scan', shape: 'cube', story: 'Er wacht auf, wenn man ihm Arbeit gibt.', fx: [{ k: 'prod', res: 'nano', pct: 12 }] },
  { id: 'r_rare_geode', name: 'Hohle Geode', rarity: 1, era: 3, source: 'scan', shape: 'orb', story: 'Innen: seltene Erden, geordnet wie in einem Setzkasten.', fx: [{ k: 'prod', res: 'rare', pct: 12 }] },
  { id: 'r_fusion_spark', name: 'Gefangene Fusionsflamme', rarity: 1, era: 4, source: 'scan', shape: 'orb', story: 'Eine Flamme ohne Brennstoff. Niemand weiß, wie lange noch.', fx: [{ k: 'prod', res: 'fusion', pct: 12 }] },
  { id: 'r_salvage_drone', name: 'Bergungsdrohne', rarity: 1, era: 5, source: 'frontier', shape: 'cube', story: 'Kehrt nach jedem Gefecht mit etwas zurück.', fx: [{ k: 'frontier', pct: 15 }] },
  { id: 'r_helium_flask', name: 'Helium-Flasche', rarity: 1, era: 5, source: 'expedition', shape: 'orb', story: 'Abgefüllt in einer Wolke, die es nicht mehr gibt.', fx: [{ k: 'prod', res: 'helium3', pct: 12 }] },
  { id: 'r_trade_token', name: 'Handelsmünze', rarity: 1, era: 6, source: 'expedition', shape: 'ring', story: 'Wird in elf Sternsystemen angenommen – und in keinem gefälscht.', fx: [{ k: 'prod', res: 'trade', pct: 12 }] },

  // ---------------------------------------------------------------- Selten (9)
  { id: 'r_harvest_horn', name: 'Erntehorn', rarity: 2, era: 1, source: 'scan', shape: 'spire', story: 'Ein Stoß in das Horn, und die Lager füllen sich – einmal pro Saison.', fx: [{ k: 'ability', a: 'harvest', cd: 4 * 3600, v: 600 }] },
  { id: 'r_scout_eye', name: 'Späherauge', rarity: 2, era: 2, source: 'scan', shape: 'orb', story: 'Wer hindurchsieht, kennt das Gelände, bevor er es betritt.', fx: [{ k: 'ability', a: 'reveal', cd: 3 * 3600 }, { k: 'scan', pct: 6 }] },
  { id: 'r_blueprint_roll', name: 'Bauplanrolle', rarity: 2, era: 2, source: 'scan', shape: 'shard', story: 'Pläne für Gebäude, die es schon gibt – nur einfacher.', fx: [{ k: 'cost', pct: 5 }] },
  { id: 'r_quiet_core', name: 'Stiller Rechenkern', rarity: 2, era: 3, source: 'scan', shape: 'cube', story: 'Er rechnet ohne Strom. Er rechnet immer.', fx: [{ k: 'site', pct: 15 }, { k: 'prod', res: 'compute', pct: 8 }] },
  { id: 'r_orbit_beacon', name: 'Orbitalbake', rarity: 2, era: 5, source: 'expedition', shape: 'spire', story: 'Sendet ein Signal, das Schiffe nach Hause führt.', fx: [{ k: 'exp', pct: 15 }, { k: 'prod', res: 'orbital', pct: 8 }] },
  { id: 'r_flak_crown', name: 'Krone der Abwehr', rarity: 2, era: 5, source: 'frontier', shape: 'ring', story: 'Getragen von einer Kommandantin, die nie ein Schiff verlor.', fx: [{ k: 'frontier', pct: 20 }] },
  { id: 'r_colony_charter', name: 'Kolonialcharta', rarity: 2, era: 6, source: 'expedition', shape: 'shard', story: 'Unterzeichnet von Siedlern, die nie ankamen.', fx: [{ k: 'prod', res: 'colonies', pct: 15 }] },
  { id: 'r_dark_ember', name: 'Dunkle Glut', rarity: 2, era: 7, source: 'any', shape: 'orb', story: 'Wärme ohne Licht.', fx: [{ k: 'prod', res: 'dark', pct: 15 }] },
  { id: 'r_exotic_prism', name: 'Exotisches Prisma', rarity: 2, era: 6, source: 'any', shape: 'shard', story: 'Zerlegt Licht in Farben, die keinen Namen haben.', fx: [{ k: 'prod', res: 'exotic', pct: 15 }] },

  // ---------------------------------------------------------------- Episch (8)
  { id: 'r_storm_bell', name: 'Sturmglocke', rarity: 3, era: 2, source: 'scan', shape: 'spire', story: 'Ihr Läuten treibt jede Maschine eine Weile über ihre Grenzen.', fx: [{ k: 'ability', a: 'storm', cd: 6 * 3600, v: 10 }] },
  { id: 'r_architect_rule', name: 'Lineal des Architekten', rarity: 3, era: 3, source: 'scan', shape: 'spire', story: 'Mit ihm gezeichnet, braucht ein Bau weniger von allem.', fx: [{ k: 'cost', pct: 8 }] },
  { id: 'r_warp_key', name: 'Faltungsschlüssel', rarity: 3, era: 5, source: 'frontier', shape: 'key', story: 'Öffnet eine Abkürzung – einmal, dann muss er sich erholen.', fx: [{ k: 'ability', a: 'warp', cd: 2 * 3600 }, { k: 'frontier', pct: 10 }] },
  { id: 'r_stellar_anvil', name: 'Sternenamboss', rarity: 3, era: 7, source: 'any', shape: 'cube', story: 'Geschmiedet auf der Oberfläche einer Sonne.', fx: [{ k: 'site', pct: 20 }, { k: 'prod', res: 'stellar', pct: 12 }] },
  { id: 'r_qubit_loom', name: 'Qubit-Spindel', rarity: 3, era: 8, source: 'any', shape: 'ring', story: 'Spinnt Fäden aus Möglichkeiten.', fx: [{ k: 'prod', res: 'qubits', pct: 20 }] },
  { id: 'r_survey_array', name: 'Vermessungsfeld', rarity: 3, era: 4, source: 'scan', shape: 'ring', story: 'Ein Ring aus Sensoren, der sich von selbst auslegt.', fx: [{ k: 'scan', pct: 20 }, { k: 'ability', a: 'scan', cd: 2 * 3600 }] },
  { id: 'r_admiral_log', name: 'Logbuch der Admiralin', rarity: 3, era: 6, source: 'frontier', shape: 'shard', story: 'Jede Seite beschreibt ein Gefecht, das noch stattfinden wird.', fx: [{ k: 'frontier', pct: 25 }] },
  { id: 'r_antimatter_tear', name: 'Antimaterieträne', rarity: 3, era: 8, source: 'any', shape: 'orb', story: 'Schwebt in einem Feld, das niemand gebaut hat.', fx: [{ k: 'prod', res: 'antimatter', pct: 20 }] },

  // ---------------------------------------------------------------- Legendär (5)
  { id: 'r_gravity_pearl', name: 'Gravitationsperle', rarity: 4, era: 9, source: 'any', shape: 'orb', story: 'Schwer wie ein Mond, klein wie eine Murmel.', fx: [{ k: 'site', pct: 25 }, { k: 'prod', res: 'gravity', pct: 20 }] },
  { id: 'r_first_hammer', name: 'Hammer der ersten Werft', rarity: 4, era: 5, source: 'frontier', shape: 'key', story: 'Mit ihm wurde der erste Kiel gelegt.', fx: [{ k: 'frontier', pct: 30 }, { k: 'prod', res: 'ships', pct: 20 }] },
  { id: 'r_long_harvest', name: 'Sichel der langen Ernte', rarity: 4, era: 6, source: 'expedition', shape: 'key', story: 'Erntet, was in Jahrzehnten gewachsen ist, in einem Augenblick.', fx: [{ k: 'ability', a: 'harvest', cd: 3 * 3600, v: 1800 }] },
  { id: 'r_void_lantern', name: 'Laterne der Leere', rarity: 4, era: 10, source: 'any', shape: 'spire', story: 'Ihr Licht fällt nur auf Dinge, die es noch nicht gibt.', fx: [{ k: 'prod', res: 'void', pct: 25 }, { k: 'scan', pct: 10 }] },
  { id: 'r_essence_chalice', name: 'Kelch der Essenz', rarity: 4, era: 11, source: 'any', shape: 'orb', story: 'Was man hineingießt, kommt reiner zurück.', fx: [{ k: 'prod', res: 'essence', pct: 25 }, { k: 'all', pct: 4 }] },

  // ---------------------------------------------------------------- Mythisch (4) – also secrets
  { id: 'r_genesis_core', name: 'Genesis-Kern', rarity: 5, era: 1, source: 'secret', shape: 'orb', hint: 'Hundert Funkenzellen an einem einzigen Standort.', story: 'Der Kern, aus dem die Erste Basis wuchs. Er erinnert sich an jede Zelle.', fx: [{ k: 'site', pct: 30 }, { k: 'prod', res: 'energy', pct: 25 }, { k: 'all', pct: 5 }] },
  { id: 'r_chronos_compass', name: 'Chronos-Kompass', rarity: 5, era: 9, source: 'secret', shape: 'ring', hint: 'Zehn Stunden Geduld.', story: 'Er zeigt nicht wohin, sondern wann.', fx: [{ k: 'ability', a: 'storm', cd: 4 * 3600, v: 20 }, { k: 'prod', res: 'temporal', pct: 25 }] },
  { id: 'r_cartographer', name: 'Feder des Kartografen', rarity: 5, era: 4, source: 'secret', shape: 'shard', hint: 'Sieh dir die Welt auf jeder Ebene an.', story: 'Was sie zeichnet, wird wahr – zumindest auf der Karte.', fx: [{ k: 'scan', pct: 25 }, { k: 'ability', a: 'reveal', cd: 3600 }] },
  { id: 'r_frontier_standard', name: 'Banner der Frontier', rarity: 5, era: 5, source: 'secret', shape: 'spire', hint: 'Zehn Sektoren gesichert.', story: 'Unter ihm hat keine Flotte je den Rückzug angetreten.', fx: [{ k: 'frontier', pct: 40 }, { k: 'ability', a: 'warp', cd: 3600 }] },

  // ---------------------------------------------------------------- Transzendent (2) – secrets
  { id: 'r_infinity_heart', name: 'Herz der Unendlichkeit', rarity: 6, era: 12, source: 'secret', shape: 'orb', hint: 'Überschreite die Unendlichkeit.', story: 'Es schlägt einmal pro Universum.', fx: [{ k: 'all', pct: 15 }, { k: 'site', pct: 40 }, { k: 'ability', a: 'harvest', cd: 2 * 3600, v: 3600 }] },
  { id: 'r_twelve_crown', name: 'Krone der zwölf Zeitalter', rarity: 6, era: 12, source: 'secret', shape: 'ring', hint: 'Erreiche jedes Zeitalter.', story: 'Zwölf Zacken, jede aus dem Material ihres Zeitalters.', fx: [{ k: 'all', pct: 12 }, { k: 'cost', pct: 10 }] },
];

export const RELIC_BY_ID: Record<string, RelicDef> = Object.fromEntries(RELICS.map((r) => [r.id, r]));

/** rarity of the twelve original artefacts in the shared catalogue */
export const LEGACY_RARITY: Record<string, Rarity> = {
  art_lens: 4, art_engine: 4, art_map: 3, art_seed: 4, art_cube: 5, art_compass: 3,
  art_forge: 5, art_choir: 4, art_hourglass: 3, art_crown: 5, art_vessel: 4, art_mind: 4,
};
