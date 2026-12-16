/**
 * Building content. Buildings are described compactly by *relative* values;
 * `buildBuildingDefs()` converts them into concrete costs, outputs and
 * consumptions using each era's value scale and each resource's `lv`.
 *
 * Adding a building = adding one line to SPECS. No engine code changes needed.
 */
import { ERAS } from './eras';
import { RES_BY_ID } from './resources';

export type Branch =
  | 'energy' | 'industry' | 'materials' | 'informatics' | 'robotics' | 'ai' | 'nano' | 'space'
  | 'logistics' | 'astronomy' | 'quantum' | 'gravity' | 'time' | 'dimension' | 'cosmology' | 'reality';

export type Visual =
  | 'cell' | 'extractor' | 'capacitor' | 'vent' | 'lab' | 'assembler' | 'drone' | 'dynamo'
  | 'furnace' | 'refinery' | 'powerplant' | 'conveyor' | 'crystal' | 'factory' | 'pylon' | 'excavator'
  | 'server' | 'core' | 'robot' | 'tower' | 'dome' | 'city' | 'reactor' | 'drill'
  | 'satellite' | 'station' | 'shipyard' | 'elevator' | 'mirror' | 'ship' | 'relay' | 'ark'
  | 'swarm' | 'lifter' | 'collector' | 'brain' | 'ring' | 'qcomp' | 'singularity' | 'clock'
  | 'portal' | 'tesseract' | 'bubble' | 'spire' | 'loom' | 'mirrorInf';

export type BoostTarget = { kind: 'era'; era: number } | { kind: 'all' } | { kind: 'res'; res: string } | { kind: 'eraRange'; from: number; to: number };

export interface BuildingDef {
  id: string;
  name: string;
  era: number;
  desc: string;
  branch: Branch;
  visual: Visual;
  tier: number;
  cost: Record<string, number>;
  growth: number;
  prod: Record<string, number>;
  cons: Record<string, number>;
  storage: Record<string, number>;
  boost?: { target: BoostTarget; perUnit: number };
  /** Tech id required to build (undefined = available when era reached). */
  requires?: string;
  kind: 'producer' | 'converter' | 'booster' | 'storage';
}

interface Spec {
  id: string; name: string; desc: string; branch: Branch; visual: Visual;
  t: number;
  cost: string; prod?: string; cons?: string;
  storage?: string; // res:seconds-of-value multiplier
  boost?: [BoostTarget, number];
  growth?: number;
  free?: boolean; // available without tech
  requires?: string;
}

const E = (era: number): BoostTarget => ({ kind: 'era', era });

// prettier-ignore
const SPECS: Record<number, Spec[]> = {
  1: [
    { id: 'spark_cell', name: 'Funkenzelle', desc: 'Zwingt einzelnen Elektronen eine Richtung auf. Die erste Energiequelle.', branch: 'energy', visual: 'cell', t: 0, cost: 'energy:1', prod: 'energy:1', free: true, growth: 1.14 },
    { id: 'matter_siphon', name: 'Materiesauger', desc: 'Kondensiert Staub und Gas zu verwertbarer Materie.', branch: 'industry', visual: 'extractor', t: 0.6, cost: 'energy:1', prod: 'matter:1', cons: 'energy:0.35', free: true },
    { id: 'capacitor', name: 'Kondensatorbank', desc: 'Speichert überschüssige Energie. Erhöht die Energiekapazität.', branch: 'energy', visual: 'capacitor', t: 1, cost: 'energy:0.6,matter:0.4', storage: 'energy:40', free: true, growth: 1.2 },
    { id: 'analyzer', name: 'Analyse-Einheit', desc: 'Misst, vergleicht, lernt. Erzeugt Forschungsdaten.', branch: 'informatics', visual: 'lab', t: 1.5, cost: 'energy:0.5,matter:0.5', prod: 'data:1', cons: 'energy:0.4', free: true },
    { id: 'thermal_vent', name: 'Thermalschlot', desc: 'Zapft Wärmegradienten tief im Gestein an.', branch: 'energy', visual: 'vent', t: 2.4, cost: 'energy:0.5,matter:0.5', prod: 'energy:1', requires: 't_thermal' },
    { id: 'assembler', name: 'Primitiver Assembler', desc: 'Formt Materie in Serie. Langsam, aber unermüdlich.', branch: 'industry', visual: 'assembler', t: 3.2, cost: 'matter:0.6,energy:0.4', prod: 'matter:1', cons: 'energy:0.3', requires: 't_assembly' },
    { id: 'drone_bay', name: 'Wartungsdrohnen', desc: 'Schwärme kleiner Drohnen warten alle Genesis-Anlagen. +3 % Produktion je Einheit.', branch: 'robotics', visual: 'drone', t: 4, cost: 'matter:0.6,data:0.4', boost: [E(1), 0.03], requires: 't_drones' },
    { id: 'dynamo', name: 'Kinetikdynamo', desc: 'Massive Schwungräder, die Bewegung in Strom verwandeln.', branch: 'energy', visual: 'dynamo', t: 4.6, cost: 'energy:0.5,matter:0.5', prod: 'energy:1', requires: 't_dynamo' },
    { id: 'archive_node', name: 'Datenkristall-Archiv', desc: 'Strukturiert Messdaten. Erzeugt viele Forschungsdaten.', branch: 'informatics', visual: 'lab', t: 5.2, cost: 'energy:0.4,matter:0.6', prod: 'data:1', cons: 'energy:0.3', requires: 't_archive' },
  ],
  2: [
    { id: 'smelter', name: 'Schmelzofen', desc: 'Schmilzt Materie zu reinem Metall.', branch: 'industry', visual: 'furnace', t: 0, cost: 'matter:0.6,energy:0.4', prod: 'metal:1', cons: 'matter:0.35,energy:0.2', free: true },
    { id: 'combustion_plant', name: 'Verbrennungskraftwerk', desc: 'Grob, laut, effektiv. Verbrennt Materie zu Energie.', branch: 'energy', visual: 'powerplant', t: 0.6, cost: 'metal:0.6,matter:0.4', prod: 'energy:1', cons: 'matter:0.25', free: true },
    { id: 'silicon_refinery', name: 'Siliziumraffinerie', desc: 'Zieht hochreines Silizium aus Sand und Schlacke.', branch: 'materials', visual: 'refinery', t: 1.2, cost: 'metal:0.7,energy:0.3', prod: 'silicon:1', cons: 'matter:0.3,energy:0.2', requires: 't_silicon' },
    { id: 'conveyor_net', name: 'Förderband-Netz', desc: 'Logistik verbindet alle Industrieanlagen. +3 % Produktion im Zeitalter 2 je Einheit.', branch: 'logistics', visual: 'conveyor', t: 1.8, cost: 'metal:1', boost: [E(2), 0.03], requires: 't_logistics' },
    { id: 'industrial_lab', name: 'Industrielabor', desc: 'Angewandte Forschung im großen Maßstab.', branch: 'informatics', visual: 'lab', t: 2.2, cost: 'metal:0.6,silicon:0.4', prod: 'data:1', cons: 'energy:0.3', requires: 't_silicon' },
    { id: 'crystal_vat', name: 'Kristallzuchtbecken', desc: 'Lässt Kristallgitter in übersättigten Lösungen wachsen.', branch: 'materials', visual: 'crystal', t: 2.8, cost: 'silicon:0.6,metal:0.4', prod: 'crystal:1', cons: 'silicon:0.25,energy:0.25', requires: 't_crystal' },
    { id: 'grid_node', name: 'Umspannknoten', desc: 'Stromnetz-Infrastruktur. Erhöht die Energiekapazität massiv.', branch: 'energy', visual: 'pylon', t: 3, cost: 'metal:0.7,silicon:0.3', storage: 'energy:60', requires: 't_grid', growth: 1.2 },
    { id: 'factory', name: 'Fertigungshalle', desc: 'Vollautomatische Produktionsstraße für Metall und Silizium.', branch: 'industry', visual: 'factory', t: 3.8, cost: 'metal:0.5,silicon:0.5', prod: 'metal:0.6,silicon:0.4', cons: 'matter:0.3,energy:0.25', requires: 't_factory' },
    { id: 'excavator', name: 'Schaufelradbagger', desc: 'Bewegt ganze Landschaften. Liefert Materie in Massen.', branch: 'industry', visual: 'excavator', t: 4.4, cost: 'metal:1', prod: 'matter:1', cons: 'energy:0.25', requires: 't_excavation' },
    { id: 'turbine_hall', name: 'Turbinenhalle', desc: 'Dampfturbinen im Gigawatt-Bereich.', branch: 'energy', visual: 'powerplant', t: 5, cost: 'metal:0.6,crystal:0.4', prod: 'energy:1', requires: 't_turbine' },
  ],
  3: [
    { id: 'server_farm', name: 'Serverfarm', desc: 'Tausende Prozessoren, die rund um die Uhr rechnen.', branch: 'informatics', visual: 'server', t: 0, cost: 'silicon:0.6,metal:0.4', prod: 'compute:1', cons: 'energy:0.3', free: true },
    { id: 'ai_core', name: 'KI-Kern', desc: 'Eine lernende Intelligenz, die Forschungsdaten synthetisiert.', branch: 'ai', visual: 'core', t: 0.8, cost: 'compute:0.5,silicon:0.5', prod: 'data:1', cons: 'compute:0.2,energy:0.2', requires: 't_ai' },
    { id: 'nanoforge', name: 'Nanoschmiede', desc: 'Assembliert Materie Atom für Atom.', branch: 'nano', visual: 'assembler', t: 1.4, cost: 'crystal:0.5,compute:0.5', prod: 'nano:1', cons: 'metal:0.2,crystal:0.15,energy:0.2', requires: 't_nano' },
    { id: 'robot_works', name: 'Robotikwerk', desc: 'Autonome Roboter übernehmen Industrie und Logistik. +5 % Produktion in Zeitalter 1–2 je Einheit.', branch: 'robotics', visual: 'robot', t: 2, cost: 'metal:0.6,compute:0.4', boost: [{ kind: 'eraRange', from: 1, to: 2 }, 0.05], requires: 't_robotics' },
    { id: 'rare_extractor', name: 'Seltenerd-Extraktor', desc: 'Filtert seltene Elemente aus riesigen Materiemengen.', branch: 'materials', visual: 'drill', t: 2.4, cost: 'nano:0.4,metal:0.6', prod: 'rare:1', cons: 'matter:0.2,energy:0.3', requires: 't_rare' },
    { id: 'quantum_battery', name: 'Supraleiterspeicher', desc: 'Fortschrittliche Energiespeicher in supraleitenden Ringen.', branch: 'energy', visual: 'capacitor', t: 2.8, cost: 'crystal:0.5,nano:0.5', storage: 'energy:80', requires: 't_supercond', growth: 1.2 },
    { id: 'geothermal_deep', name: 'Tiefen-Geothermie', desc: 'Bohrungen bis an den Mantel des Planeten.', branch: 'energy', visual: 'vent', t: 3.2, cost: 'nano:0.4,metal:0.6', prod: 'energy:1', requires: 't_deepgeo' },
    { id: 'self_optimizer', name: 'Selbstoptimierer', desc: 'Systeme, die ihre eigene Architektur umschreiben. +4 % Produktion in Zeitalter 3 je Einheit.', branch: 'ai', visual: 'core', t: 3.8, cost: 'compute:0.6,nano:0.4', boost: [E(3), 0.04], requires: 't_selfopt' },
    { id: 'neural_mesh', name: 'Neuronales Netzgewebe', desc: 'Ein planetenweites Rechennetz aus Nanofasern.', branch: 'ai', visual: 'server', t: 4.4, cost: 'nano:0.5,rare:0.5', prod: 'compute:0.6,data:0.4', cons: 'energy:0.3', requires: 't_mesh' },
  ],
  4: [
    { id: 'plasma_injector', name: 'Plasmainjektor', desc: 'Ionisiert Materie zu Plasma.', branch: 'energy', visual: 'reactor', t: 0, cost: 'rare:0.4,nano:0.6', prod: 'plasma:1', cons: 'matter:0.15,energy:0.25', free: true },
    { id: 'fusion_reactor', name: 'Fusionsreaktor', desc: 'Ein künstlicher Stern im magnetischen Käfig.', branch: 'energy', visual: 'reactor', t: 0.8, cost: 'rare:0.5,nano:0.5', prod: 'fusion:0.7,energy:0.3', cons: 'plasma:0.35', requires: 't_fusion' },
    { id: 'arcology', name: 'Arkologie', desc: 'Eine Megastadt in einem einzigen Bauwerk.', branch: 'industry', visual: 'city', t: 1.4, cost: 'metal:0.5,nano:0.5', prod: 'population:1', cons: 'energy:0.2,matter:0.2', requires: 't_arcology' },
    { id: 'plasma_tank', name: 'Magnetflasche', desc: 'Magnetischer Plasmaspeicher. Erhöht die Plasmakapazität.', branch: 'energy', visual: 'capacitor', t: 1.6, cost: 'rare:0.5,metal:0.5', storage: 'plasma:60', requires: 't_fusion', growth: 1.2 },
    { id: 'planet_drill', name: 'Planetarer Kernbohrer', desc: 'Zapft den Planetenkern an. Liefert Metall und seltene Elemente.', branch: 'materials', visual: 'drill', t: 2.2, cost: 'fusion:0.5,nano:0.5', prod: 'metal:0.5,rare:0.5', cons: 'fusion:0.2', requires: 't_coredrill' },
    { id: 'terraformer', name: 'Terraformer', desc: 'Schreibt Klima und Atmosphäre um. +4 % Produktion in Zeitalter 4 je Einheit.', branch: 'materials', visual: 'tower', t: 2.8, cost: 'fusion:0.5,plasma:0.5', boost: [E(4), 0.04], requires: 't_terraform' },
    { id: 'atmo_processor', name: 'Atmosphärenprozessor', desc: 'Filtert Materie aus der Hochatmosphäre.', branch: 'materials', visual: 'tower', t: 3.2, cost: 'fusion:0.6,rare:0.4', prod: 'matter:0.5,silicon:0.5', cons: 'energy:0.2', requires: 't_atmo' },
    { id: 'academy', name: 'Planetare Akademie', desc: 'Eine Universität für Milliarden.', branch: 'informatics', visual: 'dome', t: 3.6, cost: 'population:0.5,fusion:0.5', prod: 'data:0.7,compute:0.3', cons: 'energy:0.2', requires: 't_academy' },
    { id: 'resource_grid', name: 'Planetares Rohstoffnetz', desc: 'Kontinentale Pipelines verbinden alle Anlagen. +6 % Produktion in Zeitalter 1–3 je Einheit.', branch: 'logistics', visual: 'conveyor', t: 4.2, cost: 'fusion:0.5,metal:0.5', boost: [{ kind: 'eraRange', from: 1, to: 3 }, 0.06], requires: 't_pipeline' },
  ],
  5: [
    { id: 'launch_complex', name: 'Startkomplex', desc: 'Schwerlastraketen bringen Material in den Orbit.', branch: 'space', visual: 'tower', t: 0, cost: 'fusion:0.5,metal:0.5', prod: 'orbital:1', cons: 'fusion:0.2', free: true },
    { id: 'satellite_net', name: 'Satellitennetz', desc: 'Tausende Satelliten erfassen jeden Quadratmeter. Erzeugt Forschungsdaten.', branch: 'space', visual: 'satellite', t: 0.6, cost: 'orbital:0.5,silicon:0.5', prod: 'data:0.6,compute:0.4', cons: 'energy:0.2', requires: 't_satellites' },
    { id: 'lunar_colony', name: 'Mondkolonie', desc: 'Siedlungen im Regolith. Fördern Helium-3.', branch: 'space', visual: 'dome', t: 1.2, cost: 'orbital:0.6,population:0.4', prod: 'helium3:1', cons: 'energy:0.2', requires: 't_lunar' },
    { id: 'orbital_shipyard', name: 'Orbitalwerft', desc: 'Baut Raumschiffrümpfe in Schwerelosigkeit.', branch: 'space', visual: 'shipyard', t: 1.8, cost: 'orbital:0.6,rare:0.4', prod: 'ships:1', cons: 'orbital:0.25,fusion:0.15', requires: 't_shipyard' },
    { id: 'he3_reactor', name: 'Helium-3-Reaktor', desc: 'Aneutronische Fusion mit extremer Ausbeute.', branch: 'energy', visual: 'reactor', t: 2.2, cost: 'helium3:0.5,orbital:0.5', prod: 'fusion:0.7,energy:0.3', cons: 'helium3:0.3', requires: 't_he3' },
    { id: 'asteroid_miner', name: 'Asteroidenbergbau', desc: 'Fängt Asteroiden ein und zerlegt sie.', branch: 'space', visual: 'ship', t: 2.8, cost: 'ships:0.3,orbital:0.7', prod: 'orbital:0.6,rare:0.4', cons: 'fusion:0.2', requires: 't_asteroid' },
    { id: 'space_elevator', name: 'Weltraumaufzug', desc: 'Ein Kabel bis in den geostationären Orbit. +5 % Produktion in Zeitalter 4–5 je Einheit.', branch: 'logistics', visual: 'elevator', t: 3.2, cost: 'orbital:0.5,nano:0.5', boost: [{ kind: 'eraRange', from: 4, to: 5 }, 0.05], requires: 't_elevator' },
    { id: 'orbital_mirror', name: 'Orbitalspiegel', desc: 'Kilometergroße Spiegel bündeln Sonnenlicht.', branch: 'energy', visual: 'mirror', t: 3.6, cost: 'orbital:0.5,crystal:0.5', prod: 'energy:0.5,plasma:0.5', requires: 't_mirror' },
    { id: 'orbital_station', name: 'Forschungsstation', desc: 'Schwerelose Labore für Grundlagenforschung.', branch: 'space', visual: 'station', t: 4.2, cost: 'orbital:0.5,helium3:0.5', prod: 'data:1', cons: 'fusion:0.2', requires: 't_station' },
  ],
  6: [
    { id: 'warp_foundry', name: 'Warpgießerei', desc: 'Erzeugt exotische Materie in Kasimir-Kavitäten.', branch: 'space', visual: 'reactor', t: 0, cost: 'ships:0.4,helium3:0.6', prod: 'exotic:1', cons: 'fusion:0.25', free: true },
    { id: 'colony_yard', name: 'Interstellare Werft', desc: 'Baut Kolonieschiffe mit Warpantrieb.', branch: 'space', visual: 'shipyard', t: 0.6, cost: 'exotic:0.5,orbital:0.5', prod: 'ships:1', cons: 'exotic:0.1,orbital:0.2', requires: 't_warp' },
    { id: 'trade_nexus', name: 'Handelsnexus', desc: 'Ein Marktplatz zwischen Sternen.', branch: 'logistics', visual: 'station', t: 1.2, cost: 'exotic:0.5,ships:0.5', prod: 'trade:1', cons: 'orbital:0.2,population:0.1', requires: 't_trade' },
    { id: 'deep_scanner', name: 'Tiefraumscanner', desc: 'Lauscht in die Dunkelheit. Erzeugt Daten und beschleunigt Expeditionen um 2 % je Einheit.', branch: 'astronomy', visual: 'satellite', t: 1.8, cost: 'exotic:0.6,compute:0.4', prod: 'data:1', cons: 'energy:0.2', requires: 't_scanner' },
    { id: 'interstellar_relay', name: 'Interstellares Relais', desc: 'Überlichtschnelle Kommunikation. +5 % Produktion in Zeitalter 5–6 je Einheit.', branch: 'logistics', visual: 'relay', t: 2.2, cost: 'exotic:0.5,trade:0.5', boost: [{ kind: 'eraRange', from: 5, to: 6 }, 0.05], requires: 't_relay' },
    { id: 'exo_plantation', name: 'Exoplanetare Plantage', desc: 'Ganze Welten als Lebensraum.', branch: 'materials', visual: 'dome', t: 2.6, cost: 'trade:0.5,exotic:0.5', prod: 'population:0.6,matter:0.4', cons: 'energy:0.2', requires: 't_exoplanet' },
    { id: 'ark', name: 'Generationenarche', desc: 'Langsame, aber unaufhaltsame Besiedlung. Erzeugt Kolonien.', branch: 'space', visual: 'ark', t: 3.2, cost: 'ships:0.5,trade:0.5', prod: 'colonies:1', cons: 'population:0.2,exotic:0.1', requires: 't_ark' },
    { id: 'stellar_refinery', name: 'Interstellare Raffinerie', desc: 'Verarbeitet Erze ganzer Sternensysteme.', branch: 'industry', visual: 'factory', t: 3.8, cost: 'trade:0.6,exotic:0.4', prod: 'orbital:0.5,helium3:0.5', cons: 'fusion:0.2', requires: 't_srefine' },
  ],
  7: [
    { id: 'dyson_segment', name: 'Dyson-Schwarm-Segment', desc: 'Kollektoren auf Sternenumlaufbahnen.', branch: 'energy', visual: 'swarm', t: 0, cost: 'exotic:0.5,orbital:0.5', prod: 'stellar:1', free: true },
    { id: 'star_lifter', name: 'Sternenheber', desc: 'Hebt Material aus der Sternenoberfläche.', branch: 'astronomy', visual: 'lifter', t: 0.8, cost: 'stellar:0.6,exotic:0.4', prod: 'plasma:0.4,helium3:0.6', cons: 'stellar:0.3', requires: 't_starlift' },
    { id: 'dark_collector', name: 'Dunkelmaterie-Kollektor', desc: 'Gravitationsnetze, die dunkle Materie einfangen.', branch: 'astronomy', visual: 'collector', t: 1.4, cost: 'stellar:0.5,exotic:0.5', prod: 'dark:1', cons: 'stellar:0.25', requires: 't_darkmatter' },
    { id: 'galactic_hub', name: 'Galaktischer Knoten', desc: 'Koordiniert das Imperium. +5 % Produktion in Zeitalter 6–7 je Einheit.', branch: 'logistics', visual: 'station', t: 2, cost: 'stellar:0.5,trade:0.5', boost: [{ kind: 'eraRange', from: 6, to: 7 }, 0.05], requires: 't_hub' },
    { id: 'matrioshka', name: 'Matrjoschka-Gehirn', desc: 'Verschachtelte Rechenschalen um einen Stern.', branch: 'ai', visual: 'brain', t: 2.6, cost: 'stellar:0.5,compute:0.5', prod: 'compute:0.5,data:0.5', cons: 'stellar:0.2', requires: 't_matrioshka' },
    { id: 'star_forge', name: 'Sternenschmiede', desc: 'Schmiedet exotische Materie im Sternenkern.', branch: 'materials', visual: 'reactor', t: 3.2, cost: 'dark:0.4,stellar:0.6', prod: 'exotic:0.6,ships:0.4', cons: 'stellar:0.2', requires: 't_starforge' },
    { id: 'hyperlane', name: 'Hyperraumstraße', desc: 'Permanente Warpkorridore. Erzeugt Handelsgüter und Kolonien.', branch: 'logistics', visual: 'relay', t: 3.8, cost: 'dark:0.5,exotic:0.5', prod: 'trade:0.8,colonies:0.2', cons: 'stellar:0.2', requires: 't_hyperlane' },
    { id: 'nova_harvester', name: 'Nova-Ernter', desc: 'Erntet die Energie kollabierender Sterne.', branch: 'energy', visual: 'swarm', t: 4.4, cost: 'dark:0.5,stellar:0.5', prod: 'stellar:0.7,energy:0.3', requires: 't_nova' },
  ],
  8: [
    { id: 'antimatter_factory', name: 'Antimateriefabrik', desc: 'Paarbildung in Teilchenbeschleunigern von Lichtjahrgröße.', branch: 'quantum', visual: 'ring', t: 0, cost: 'dark:0.5,stellar:0.5', prod: 'antimatter:1', cons: 'stellar:0.3', free: true },
    { id: 'containment_ring', name: 'Eindämmungsring', desc: 'Magnetische Fallen für Antimaterie. Erhöht die Antimateriekapazität.', branch: 'quantum', visual: 'ring', t: 0.5, cost: 'dark:0.6,exotic:0.4', storage: 'antimatter:80', requires: 't_containment', growth: 1.2 },
    { id: 'quantum_computer', name: 'Quantenrechner', desc: 'Rechnet in Überlagerung aller Zustände.', branch: 'quantum', visual: 'qcomp', t: 1, cost: 'antimatter:0.4,compute:0.6', prod: 'qubits:1', cons: 'energy:0.2,antimatter:0.05', requires: 't_qcomp' },
    { id: 'matter_converter', name: 'Materiewandler', desc: 'Wandelt Antimaterie in jede gewünschte Materieform.', branch: 'quantum', visual: 'reactor', t: 1.6, cost: 'qubits:0.5,antimatter:0.5', prod: 'dark:0.5,exotic:0.5', cons: 'antimatter:0.2', requires: 't_convert' },
    { id: 'entangler', name: 'Verschränkungsnetz', desc: 'Instantane Kopplung aller Anlagen. +5 % Produktion in Zeitalter 7–8 je Einheit.', branch: 'quantum', visual: 'relay', t: 2.2, cost: 'qubits:0.6,dark:0.4', boost: [{ kind: 'eraRange', from: 7, to: 8 }, 0.05], requires: 't_entangle' },
    { id: 'probability_engine', name: 'Wahrscheinlichkeitsmaschine', desc: 'Verschiebt Zufall zu deinen Gunsten. Ereignisse werden häufiger und lohnender (+3 % je Einheit, max. +150 %).', branch: 'quantum', visual: 'qcomp', t: 2.8, cost: 'qubits:0.7,antimatter:0.3', boost: [{ kind: 'res', res: 'qubits' }, 0.02], requires: 't_probability' },
    { id: 'foam_tap', name: 'Quantenschaum-Zapfer', desc: 'Entnimmt Energie aus Vakuumfluktuationen.', branch: 'energy', visual: 'singularity', t: 3.4, cost: 'qubits:0.5,antimatter:0.5', prod: 'energy:0.4,stellar:0.6', requires: 't_foam' },
    { id: 'qlab', name: 'Quantenlabor', desc: 'Experimente jenseits klassischer Kausalität.', branch: 'quantum', visual: 'lab', t: 4, cost: 'qubits:0.6,dark:0.4', prod: 'data:0.6,qubits:0.4', cons: 'antimatter:0.1', requires: 't_qlab' },
  ],
  9: [
    { id: 'grav_well', name: 'Gravitationsbrunnen', desc: 'Gewinnt Energie aus gekrümmter Raumzeit.', branch: 'gravity', visual: 'singularity', t: 0, cost: 'antimatter:0.5,dark:0.5', prod: 'gravity:1', cons: 'dark:0.2', free: true },
    { id: 'chrono_accel', name: 'Chronobeschleuniger', desc: 'Speichert Zeit in kristallinen Schleifen.', branch: 'time', visual: 'clock', t: 0.7, cost: 'gravity:0.5,qubits:0.5', prod: 'temporal:1', cons: 'gravity:0.2', requires: 't_chrono' },
    { id: 'time_crystal', name: 'Zeitkristall-Array', desc: 'Erhöht die Kapazität temporaler Energie.', branch: 'time', visual: 'crystal', t: 1, cost: 'gravity:0.6,antimatter:0.4', storage: 'temporal:80', requires: 't_chrono', growth: 1.2 },
    { id: 'artificial_singularity', name: 'Künstliche Singularität', desc: 'Ein kontrolliertes schwarzes Loch. Gewaltige Gravitationsenergie.', branch: 'gravity', visual: 'singularity', t: 1.6, cost: 'gravity:0.5,dark:0.5', prod: 'gravity:0.8,energy:0.2', cons: 'dark:0.25,antimatter:0.05', requires: 't_artsing' },
    { id: 'frame_dragger', name: 'Raumzeit-Verdreher', desc: 'Rotierende Massen ziehen Raumzeit mit. +5 % Produktion in Zeitalter 8–9 je Einheit.', branch: 'gravity', visual: 'ring', t: 2.2, cost: 'gravity:0.6,temporal:0.4', boost: [{ kind: 'eraRange', from: 8, to: 9 }, 0.05], requires: 't_framedrag' },
    { id: 'temporal_loom', name: 'Temporale Webstube', desc: 'Forschung in Zeitblasen, die schneller laufen.', branch: 'time', visual: 'loom', t: 2.8, cost: 'temporal:0.5,gravity:0.5', prod: 'data:0.6,qubits:0.4', cons: 'temporal:0.1', requires: 't_loom' },
    { id: 'hawking_harvester', name: 'Hawking-Ernter', desc: 'Fängt die Strahlung verdampfender Mikrolöcher.', branch: 'gravity', visual: 'collector', t: 3.4, cost: 'gravity:0.5,temporal:0.5', prod: 'antimatter:0.5,stellar:0.5', requires: 't_hawking' },
    { id: 'graviton_lens', name: 'Gravitonlinse', desc: 'Bündelt Gravitationswellen. +6 % Produktion in Zeitalter 5–7 je Einheit.', branch: 'gravity', visual: 'mirror', t: 4, cost: 'gravity:0.5,dark:0.5', boost: [{ kind: 'eraRange', from: 5, to: 7 }, 0.06], requires: 't_lens' },
  ],
  10: [
    { id: 'rift_gate', name: 'Dimensionsportal', desc: 'Öffnet Risse in benachbarte Ebenen.', branch: 'dimension', visual: 'portal', t: 0, cost: 'gravity:0.5,temporal:0.5', prod: 'fragments:1', cons: 'gravity:0.2', free: true },
    { id: 'void_siphon', name: 'Leerensauger', desc: 'Zieht Essenz aus dem Nichts zwischen den Welten.', branch: 'dimension', visual: 'collector', t: 0.7, cost: 'fragments:0.6,dark:0.4', prod: 'void:1', cons: 'fragments:0.15', requires: 't_void' },
    { id: 'parallel_civ', name: 'Parallelzivilisation', desc: 'Ein Bündnis mit dir selbst aus einer anderen Ebene. +3 % Produktion in Zeitalter 1–9 je Einheit.', branch: 'dimension', visual: 'portal', t: 1.4, cost: 'fragments:0.5,void:0.5', boost: [{ kind: 'eraRange', from: 1, to: 9 }, 0.03], requires: 't_parallel' },
    { id: 'tesseract_forge', name: 'Tesseraktschmiede', desc: 'Faltet Materie durch die vierte Dimension.', branch: 'dimension', visual: 'tesseract', t: 2, cost: 'void:0.5,fragments:0.5', prod: 'fragments:0.6,exotic:0.4', cons: 'void:0.2', requires: 't_tesseract' },
    { id: 'brane_anchor', name: 'Branen-Anker', desc: 'Stabilisiert Dimensionsrisse. Zusätzlich +4 % Produktion in Zeitalter 10 je Einheit.', branch: 'dimension', visual: 'spire', t: 2.6, cost: 'void:0.6,gravity:0.4', boost: [E(10), 0.04], requires: 't_brane' },
    { id: 'echo_chamber', name: 'Echokammer', desc: 'Sammelt Wissen paralleler Realitäten.', branch: 'dimension', visual: 'dome', t: 3.2, cost: 'fragments:0.5,qubits:0.5', prod: 'data:0.7,temporal:0.3', cons: 'void:0.1', requires: 't_echo' },
    { id: 'fold_engine', name: 'Faltungsmaschine', desc: 'Komprimiert Raum zu Energie.', branch: 'dimension', visual: 'tesseract', t: 3.8, cost: 'void:0.5,temporal:0.5', prod: 'gravity:0.5,void:0.5', cons: 'fragments:0.1', requires: 't_fold' },
    { id: 'brane_lattice', name: 'Branen-Gitter', desc: 'Ein Netz aus Dimensionsankern, das Fragmente aus allen angrenzenden Ebenen einsammelt.', branch: 'dimension', visual: 'portal', t: 4.4, cost: 'fragments:0.5,void:0.5', prod: 'fragments:0.7,void:0.3', cons: 'gravity:0.1', requires: 't_lattice' },
  ],
  11: [
    { id: 'universe_seeder', name: 'Universumssäer', desc: 'Kondensiert Startbedingungen neuer Universen.', branch: 'cosmology', visual: 'bubble', t: 0, cost: 'void:0.5,fragments:0.5', prod: 'seeds:1', cons: 'void:0.2', free: true },
    { id: 'cosmic_well', name: 'Kosmischer Brunnen', desc: 'Destilliert Essenz aus jungen Universen.', branch: 'cosmology', visual: 'singularity', t: 0.6, cost: 'seeds:0.5,void:0.5', prod: 'essence:1', cons: 'seeds:0.1,fragments:0.1', requires: 't_cosmicwell' },
    { id: 'law_press', name: 'Gesetzespresse', desc: 'Stanzt Naturgesetze nach Maß. +5 % Produktion in Zeitalter 9–11 je Einheit.', branch: 'cosmology', visual: 'spire', t: 1.2, cost: 'essence:0.5,seeds:0.5', boost: [{ kind: 'eraRange', from: 9, to: 11 }, 0.05], requires: 't_lawpress' },
    { id: 'universe_merger', name: 'Universumsverschmelzer', desc: 'Verschmilzt Universen zu dichterer Essenz.', branch: 'cosmology', visual: 'bubble', t: 1.8, cost: 'essence:0.5,seeds:0.5', prod: 'essence:0.8,fragments:0.2', cons: 'seeds:0.2', requires: 't_merge' },
    { id: 'timeline_spindle', name: 'Zeitlinienspindel', desc: 'Wickelt alternative Zeitlinien auf.', branch: 'time', visual: 'loom', t: 2.4, cost: 'essence:0.6,temporal:0.4', prod: 'temporal:0.6,data:0.4', requires: 't_spindle' },
    { id: 'bubble_nursery', name: 'Blasenkinderstube', desc: 'Lässt Babyuniversen bis zur Reife wachsen.', branch: 'cosmology', visual: 'bubble', t: 3, cost: 'essence:0.5,void:0.5', prod: 'seeds:0.7,void:0.3', cons: 'essence:0.1', requires: 't_nursery' },
    { id: 'omni_lab', name: 'Omnilabor', desc: 'Forschung in allen Universen gleichzeitig.', branch: 'cosmology', visual: 'lab', t: 3.6, cost: 'essence:0.5,seeds:0.5', prod: 'data:1', cons: 'essence:0.1', requires: 't_omnilab' },
  ],
  12: [
    { id: 'reality_loom', name: 'Realitätswebstuhl', desc: 'Webt Fragmente der Wirklichkeit.', branch: 'reality', visual: 'loom', t: 0, cost: 'essence:0.5,seeds:0.5', prod: 'reality:1', cons: 'essence:0.2', free: true },
    { id: 'existence_engine', name: 'Existenzmaschine', desc: 'Verdichtet Realität zu reiner Existenzenergie.', branch: 'reality', visual: 'spire', t: 0.6, cost: 'reality:0.6,essence:0.4', prod: 'existence:1', cons: 'reality:0.2', requires: 't_existence' },
    { id: 'thought_forge', name: 'Gedankenschmiede', desc: 'Was gedacht wird, wird wirklich.', branch: 'reality', visual: 'core', t: 1.2, cost: 'reality:0.5,existence:0.5', prod: 'reality:0.6,data:0.4', requires: 't_thought' },
    { id: 'aeon_spire', name: 'Aeon-Turm', desc: 'Ein Monument über allen Ebenen. +5 % Produktion in allen Zeitaltern je Einheit.', branch: 'reality', visual: 'spire', t: 1.8, cost: 'existence:0.6,reality:0.4', boost: [{ kind: 'all' }, 0.05], requires: 't_spire' },
    { id: 'paradox_engine', name: 'Paradoxmaschine', desc: 'Nutzt widersprüchliche Zustände als Energiequelle.', branch: 'reality', visual: 'tesseract', t: 2.4, cost: 'existence:0.5,temporal:0.5', prod: 'existence:0.7,temporal:0.3', cons: 'reality:0.1', requires: 't_paradox' },
    { id: 'infinity_mirror', name: 'Unendlichkeitsspiegel', desc: 'Reflektiert Existenz in sich selbst.', branch: 'reality', visual: 'mirrorInf', t: 3, cost: 'existence:0.6,essence:0.4', prod: 'existence:1', cons: 'essence:0.1', requires: 't_mirrorinf' },
    { id: 'omega_point', name: 'Omegapunkt', desc: 'Der Endpunkt aller Berechnung. +8 % Produktion in Zeitalter 12 je Einheit.', branch: 'reality', visual: 'singularity', t: 3.6, cost: 'existence:0.5,reality:0.5', boost: [E(12), 0.08], requires: 't_omega' },
    { id: 'genesis_engine', name: 'Genesis-Maschine', desc: 'Schließt den Kreis: erschafft aus Existenz neue Realität – und erinnert sich an den ersten Funken.', branch: 'reality', visual: 'core', t: 4.2, cost: 'existence:0.6,reality:0.4', prod: 'reality:0.6,existence:0.4', cons: 'essence:0.1', requires: 't_genesis_engine' },
  ],
};

/** Global tuning knobs for the generator (adjusted using the balance simulator). */
export const ECON = {
  /** log10 cost step per tier position as a fraction of the era span. */
  stepFrac: 0.15,
  /** payback seconds for a tier-0 building in era 1. */
  basePayback: 12,
  /** multiplicative payback growth per tier position. */
  paybackGrowth: 1.55,
  /** extra payback multiplier per era. */
  eraPayback: 1.8,
  defaultGrowth: 1.15,
  /** additional cost growth per era beyond the first (later eras scale harder) */
  eraGrowth: 0.008,
  /** discount exponent for older-era resource flows (production/consumption) */
  flowDiscount: 0.85,
  /** discount exponent for older-era resource costs */
  costDiscount: 0.5,
};

function parseW(s?: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (!s) return out;
  for (const part of s.split(',')) {
    const [k, v] = part.split(':');
    out[k!.trim()] = Number(v);
  }
  return out;
}

function eraSpan(era: number): number {
  const cur = ERAS[era - 1]!.scale;
  const next = ERAS[era] ? ERAS[era]!.scale : cur + 11;
  return next - cur;
}

export function buildBuildingDefs(): BuildingDef[] {
  const out: BuildingDef[] = [];
  for (const [eraStr, specs] of Object.entries(SPECS)) {
    const era = Number(eraStr);
    const scale = ERAS[era - 1]!.scale;
    const span = eraSpan(era);
    for (const s of specs) {
      const costLog = scale + s.t * span * ECON.stepFrac;
      const costValue = Math.pow(10, costLog);
      const payback = ECON.basePayback * Math.pow(ECON.paybackGrowth, s.t) * Math.pow(ECON.eraPayback, era - 1);
      const prodValue = costValue / payback;
      const cost: Record<string, number> = {};
      for (const [r, w] of Object.entries(parseW(s.cost))) {
        const lv = RES_BY_ID[r]!.lv;
        cost[r] = round3(Math.max(1, ((costValue * w) / Math.pow(10, lv)) * eraDiscount(era, r, ECON.costDiscount)));
      }
      const prod: Record<string, number> = {};
      for (const [r, w] of Object.entries(parseW(s.prod))) {
        prod[r] = round3(((prodValue * w) / Math.pow(10, RES_BY_ID[r]!.lv)) * eraDiscount(era, r, ECON.flowDiscount));
      }
      const cons: Record<string, number> = {};
      for (const [r, w] of Object.entries(parseW(s.cons))) {
        cons[r] = round3(((prodValue * w) / Math.pow(10, RES_BY_ID[r]!.lv)) * eraDiscount(era, r, ECON.flowDiscount));
      }
      const storage: Record<string, number> = {};
      for (const [r, mult] of Object.entries(parseW(s.storage))) {
        // storage amount = mult × cost value, expressed in that resource
        storage[r] = round3((costValue * mult) / Math.pow(10, RES_BY_ID[r]!.lv));
      }
      const kind: BuildingDef['kind'] = s.boost ? 'booster' : s.storage ? 'storage' : Object.keys(cons).length ? 'converter' : 'producer';
      const def: BuildingDef = {
        id: s.id, name: s.name, era, desc: s.desc, branch: s.branch, visual: s.visual, tier: s.t,
        cost, growth: round4((s.growth ?? ECON.defaultGrowth) + ECON.eraGrowth * (era - 1)), prod, cons, storage, kind,
      };
      if (s.boost) def.boost = { target: s.boost[0], perUnit: s.boost[1] };
      if (!s.free) def.requires = s.requires;
      out.push(def);
    }
  }
  return out;
}

/**
 * Older-era resources are exchanged at a discount: a building of era E that
 * produces or consumes a resource native to era R < E does so at
 * 10^(-k·(scale_E − scale_R)) of its nominal value. Without this, new eras
 * would demand (or flood) old resources at the new era's value scale, which
 * breaks every older production chain. Research data is universal.
 */
function eraDiscount(era: number, res: string, k: number): number {
  if (UNIVERSAL.has(res)) return 1;
  const rEra = RES_BY_ID[res]!.era;
  if (rEra >= era) return 1;
  return Math.pow(10, -k * (ERAS[era - 1]!.scale - ERAS[rEra - 1]!.scale));
}
const UNIVERSAL = new Set(['data']);

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

function round3(n: number): number {
  if (n === 0) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(Math.abs(n))) - 2);
  return Math.round(n / p) * p;
}

export const BUILDINGS: BuildingDef[] = buildBuildingDefs();
export const BLD_BY_ID: Record<string, BuildingDef> = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));
