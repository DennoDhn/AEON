/**
 * Space eras 5–7:
 *  5 Orbital Dominion   – home planet whose night side lights up with every
 *                         surface building, a growing orbital ring, space
 *                         elevators, stations, a moon colony, orbital traffic
 *  6 Interstellar       – star system diorama; colonised worlds light up,
 *                         warp traffic between them, relay network, arks
 *  7 Galactic Empire    – home star wrapped in a Dyson swarm that closes with
 *                         progress, star lifters, matrioshka brains, galaxy
 */
import * as THREE from 'three';
import { ERAS } from '../../content/eras';
import { G, ModelBuilder, rng } from '../kit';
import { orbitLayout, type FieldType, type SlotXf } from '../field';
import type { ModelField } from '../field';
import { galaxy, glowLines, glowSprite, Orbits, Planet, Shockwave, spaceDome, Star, Streams } from '../fx';
import { BUILDINGS_BY_ERA, EraScene, type Ctx, type Snap } from './base';

const UP = new THREE.Vector3(0, 1, 0);

function surfaceSlots(center: THREE.Vector3, R: number, n: number, seed: number, latMax = 0.9, lift = 0): SlotXf[] {
  const r = rng(seed);
  const out: SlotXf[] = [];
  for (let i = 0; i < n; i++) {
    const lat = (r() - 0.5) * 2 * latMax;
    const lon = r() * Math.PI * 2;
    const d = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, r() * 6.28));
    const p = d.clone().multiplyScalar(R + lift).add(center);
    out.push({ x: p.x, y: p.y, z: p.z, rot: 0, s: 0.8 + r() * 0.4, q });
  }
  return out;
}

function fieldTypes(era: number): { id: string; kind: string; scale: number }[] {
  return BUILDINGS_BY_ERA[era]!.map((b) => ({ id: b.id, kind: b.kind, scale: 1 }));
}

// ------------------------------------------------------------------ era 5

export class OrbitalScene extends EraScene {
  override frameArrival = false;
  readonly era = 5;
  get title(): string { return ERAS[4]!.name; }
  private planet!: Planet;
  private moon!: THREE.Mesh;
  private ring!: THREE.InstancedMesh;
  private ringMax = 120;
  private f!: ModelField;
  private ids: string[] = [];
  private traffic!: Orbits;
  private lifts!: Streams;
  private shock!: Shockwave;
  private sig = '';

  protected build(ctx: Ctx): void {
    this.exposure = 1.0;
    this.bloom = { strength: 0.56, radius: 0.55, threshold: 0.86 };
    const sun = new THREE.Vector3(1, 0.25, 0.45).normalize();
    this.scene.add(spaceDome(ctx.u, { c1: '#1a2450', c2: '#3a1a50', c3: '#d0d6ff', density: 0.6, band: 0.8 }, ctx.detail));
    this.environment('#101830', '#3a4a7a', '#050810', '#ffffff', 0.8);
    this.scene.add(new THREE.AmbientLight('#1a2040', 0.6));
    const key = new THREE.DirectionalLight('#fff4e0', 2.4);
    key.position.copy(sun).multiplyScalar(200);
    this.scene.add(key);
    const sunS = glowSprite('#fff0d0', 160, 1.6);
    sunS.position.copy(sun).multiplyScalar(1400);
    this.scene.add(sunS);
    this.planet = new Planet(ctx.u, 40, { ocean: '#0a2a4a', land: '#2a5a3a', land2: '#8a7a5a', lights: '#ffcf7a', atmo: '#5aa8ff', clouds: 0.65, sea: 0.5, seed: 4 }, ctx.detail, sun);
    this.scene.add(this.planet.group);
    // moon with a domed colony
    const moonMat = new THREE.MeshStandardMaterial({ color: '#8a8a90', roughness: 0.95, metalness: 0 });
    moonMat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec3 vOP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vOP = position;');
      sh.fragmentShader = 'varying vec3 vOP;\nfloat mh(vec3 p){ return fract(sin(dot(floor(p), vec3(12.9898,78.233,37.719)))*43758.5453); }\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec3 q = vOP * 0.6; float c = 0.0; for (int i = 0; i < 3; i++) { vec3 g = fract(q) - 0.5; float h = mh(q); c += smoothstep(0.32, 0.28, length(g)) * step(0.6, h) * 0.25; q *= 2.1; }
        diffuseColor.rgb *= 1.0 - c;`);
    };
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(9, 48, 24), moonMat);
    this.moon.position.set(-110, 22, -70);
    this.scene.add(this.moon);
    this.materials({ hull: '#c8ccd8', metal: '#8a92a8', glow: '#9ab4ff', glass: '#bcd0ff', accent: '#ffd27a', windows: '#ffe0a0', rough: 0.4 });

    // orbital ring segments (project p_ring)
    const seg = new ModelBuilder(ctx.detail);
    seg.add('hull', G.chamfer(3.2, 1.2, 2.2, 0.15));
    seg.add('metal', G.box(3.4, 0.2, 0.2), { p: [0, 0.8, 0.9] });
    seg.add('metal', G.box(3.4, 0.2, 0.2), { p: [0, 0.8, -0.9] });
    seg.add('win', G.chamfer(1.2, 0.8, 1.4, 0.08), { p: [0, 1.0, 0] });
    seg.add('accent', G.box(3.3, 0.08, 0.08), { p: [0, -0.62, 0] });
    this.ring = new THREE.InstancedMesh(seg.build(), this.mats, this.ringMax);
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.ringMax; i++) {
      const a = (i / this.ringMax) * Math.PI * 2;
      m.compose(new THREE.Vector3(Math.cos(a) * 58, 0, Math.sin(a) * 58), new THREE.Quaternion().setFromAxisAngle(UP, -a + Math.PI / 2), new THREE.Vector3(1, 1, 1));
      this.ring.setMatrixAt(i, m);
    }
    this.ring.count = 0;
    this.ring.rotation.x = 0.12;
    this.scene.add(this.ring);

    // buildings
    const types = fieldTypes(5);
    this.ids = types.map((t) => t.id);
    this.f = this.field(ctx.cap, 120);
    const orbital = types.filter((t) => !['dome', 'elevator', 'tower'].includes(t.kind));
    const lay: FieldType[] = orbitLayout(orbital, { r0: 66, r1 : 104, cap: ctx.cap, seed: 55, flat: 0.5 });
    for (const t of types) {
      if (t.kind === 'dome') lay.push({ ...t, scale: 0.55, slots: surfaceSlots(this.moon.position, 9, ctx.cap, 9, 1.1, -0.1) });
      else if (t.kind === 'elevator') lay.push({ ...t, scale: 0.8, slots: surfaceSlots(new THREE.Vector3(), 40, ctx.cap, 21, 0.15, -0.4) });
      else if (t.kind === 'tower') lay.push({ ...t, scale: 0.6, slots: surfaceSlots(new THREE.Vector3(), 40, ctx.cap, 31, 0.7, -0.3) });
    }
    for (const t of lay) this.f.add(t);
    this.traffic = new Orbits(ctx.u, 0.35);
    this.scene.add(this.traffic.points);
    this.lifts = new Streams(ctx.u, { color: '#ffe0a0', color2: '#9ab4ff', size: 0.4, perPath: 4, speed: 0.1, arc: 0.05 });
    this.scene.add(this.lifts.points);
    this.shock = new Shockwave('#9ab4ff', 90);
    this.scene.add(this.shock.mesh);
    this.presets = [
      { name: 'Orbit', target: [0, 0, 0], dist: 175, yaw: 0.4, pitch: 0.28 },
      { name: 'Ring', target: [40, 4, 30], dist: 60, yaw: 1.2, pitch: 0.12 },
      { name: 'Mond', target: [-110, 22, -70], dist: 42, yaw: 2.4, pitch: 0.4 },
      { name: 'Nachtseite', target: [0, 0, 0], dist: 120, yaw: 3.8, pitch: 0.2 },
    ];
    this.limits = { minDist: 55, maxDist: 420, minPitch: -1.3, maxPitch: 1.4 };
  }

  apply(s: Snap, first: boolean): void {
    this.f.setCounts(this.counts(s, this.ids), first);
    const surface = (s.eraPow[1] ?? 0) + (s.eraPow[2] ?? 0) + (s.eraPow[3] ?? 0) + (s.eraPow[4] ?? 0) * 1.5;
    this.planet.setLights(Math.min(1.2, 0.08 + surface * 0.06));
    this.planet.setGrid(Math.min(0.6, (s.eraPow[4] ?? 0) * 0.08));
    const stage = s.proj.p_ring ?? 0;
    const segs = Math.round((stage / 6) * this.ringMax) + Math.min(14, Math.round((s.eraPow[5] ?? 0) * 3));
    this.ring.count = Math.min(this.ringMax, segs);
    this.ctx.u.uWindows.value = Math.min(0.8, 0.2 + (s.eraPow[5] ?? 0) * 0.1);
    const sig = String(this.f.totalShown());
    if (sig !== this.sig) {
      this.sig = sig;
      const n = Math.round(Math.min(4000, (300 + this.f.totalShown() * 40) * this.ctx.particles));
      const r = rng(n);
      const orb = new Float32Array(n * 4), tilt = new Float32Array(n * 2), col = new Float32Array(n * 3);
      const c1 = new THREE.Color('#ffe0a0'), c2 = new THREE.Color('#9ab4ff');
      for (let i = 0; i < n; i++) {
        const rad = 44 + Math.pow(r(), 1.5) * 60;
        orb.set([rad, (0.6 / Math.sqrt(rad / 44)) * 0.25 * (r() < 0.85 ? 1 : -1), r() * 6.28, (r() - 0.5) * 1.5], i * 4);
        tilt.set([(r() - 0.5) * 1.6, r() * 6.28], i * 2);
        const c = r() < 0.6 ? c1 : c2;
        col.set([c.r, c.g, c.b], i * 3);
      }
      this.traffic.set(orb, tilt, col);
      const els = this.f.positions(BUILDINGS_BY_ERA[5]!.find((b) => b.kind === 'elevator')?.id ?? '', 20);
      this.lifts.setPaths(els.map((p) => [p.clone(), p.clone().normalize().multiplyScalar(58)] as [THREE.Vector3, THREE.Vector3]), this.ctx.particles);
    }
  }

  override update(dt: number, t: number, cam: THREE.Camera): void {
    super.update(dt, t, cam);
    this.planet.group.rotation.y += dt * 0.01;
    this.ring.rotation.y += dt * 0.004;
    this.moon.rotation.y += dt * 0.005;
    this.shock.update(dt);
  }
  override pulse(): void { this.shock.fire(); }
}

// ------------------------------------------------------------------ era 6

const SYSTEM: { r: number; size: number; look: ConstructorParameters<typeof Planet>[2]; speed: number }[] = [
  { r: 34, size: 2.4, look: { ocean: '#3a2010', land: '#8a5a3a', land2: '#c09060', lights: '#ffb060', atmo: '#ff9050', clouds: 0.1, sea: 0.2, seed: 2 }, speed: 0.02 },
  { r: 55, size: 4.5, look: { ocean: '#0a2a4a', land: '#2a5a3a', land2: '#8a7a5a', lights: '#ffcf7a', atmo: '#5aa8ff', clouds: 0.6, sea: 0.5, seed: 4 }, speed: 0.014 },
  { r: 78, size: 3.2, look: { ocean: '#1a0a2a', land: '#6a3a7a', land2: '#c08ad0', lights: '#ff8af0', atmo: '#c08aff', clouds: 0.4, sea: 0.45, seed: 7 }, speed: 0.011 },
  { r: 104, size: 7.5, look: { ocean: '#2a1a0a', land: '#c09a6a', land2: '#e0c090', lights: '#ffe0a0', atmo: '#ffd090', clouds: 0.9, sea: 0.7, seed: 11 }, speed: 0.008 },
  { r: 132, size: 5.5, look: { ocean: '#0a2a3a', land: '#4aa0b0', land2: '#a0e0f0', lights: '#a0f0ff', atmo: '#80e0ff', clouds: 0.7, sea: 0.6, seed: 13, ice: 0.3 }, speed: 0.006 },
  { r: 160, size: 3.0, look: { ocean: '#101010', land: '#505060', land2: '#9090a0', lights: '#ffffff', atmo: '#a0a0ff', clouds: 0.1, sea: 0.3, seed: 17, ice: 0.4 }, speed: 0.0045 },
];

export class InterstellarScene extends EraScene {
  protected override frameOutward = true;
  readonly era = 6;
  get title(): string { return ERAS[5]!.name; }
  private planets: { p: Planet; r: number; a: number; speed: number; stations: THREE.InstancedMesh }[] = [];
  private f!: ModelField;
  private ids: string[] = [];
  private warp!: Streams;
  private home!: THREE.Group;
  private colonies = 0;
  private applyTimer = 0;
  private shock!: Shockwave;

  protected build(ctx: Ctx): void {
    this.bloom = { strength: 0.63, radius: 0.6, threshold: 0.86 };
    this.scene.add(spaceDome(ctx.u, { c1: '#24123e', c2: '#7a3e6e', c3: '#c8a6c4', density: 0.8, band: 1.0 }, ctx.detail));
    this.environment('#201030', '#6a3a8a', '#080410', '#ffe0c0', 0.8);
    this.scene.add(new THREE.AmbientLight('#2a1a3a', 0.7));
    this.scene.add(new THREE.PointLight('#ffe8c8', 4, 0, 0));
    const star = new Star(ctx.u, 10, '#ffb070', ctx.detail);
    this.scene.add(star.group);
    this.materials({ hull: '#b8b0c8', metal: '#7a7090', glow: '#e0b8e4', glass: '#b8a8e0', accent: '#9a7ac8', windows: '#ffe0d0', rough: 0.4 });
    const orbitPts: THREE.Vector3[] = [];
    const stationGeo = new ModelBuilder(0.6);
    stationGeo.add('hull', G.torus(1.0, 0.12, 6, 24), { r: [Math.PI / 2, 0, 0] }, { axis: 'y', speed: 0.5 });
    stationGeo.add('glow', G.sphere(0.2, 8, 6));
    const sg = stationGeo.build();
    SYSTEM.forEach((d, i) => {
      const p = new Planet(ctx.u, d.size, d.look, Math.min(ctx.detail, 0.6), new THREE.Vector3(1, 0, 0));
      const st = new THREE.InstancedMesh(sg, this.mats, 6);
      st.count = 0;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        st.setMatrixAt(k, new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * d.size * 1.8, Math.sin(a * 2) * 0.6, Math.sin(a) * d.size * 1.8), new THREE.Quaternion(), new THREE.Vector3(d.size * 0.4, d.size * 0.4, d.size * 0.4)));
      }
      p.group.add(st);
      this.scene.add(p.group);
      // the home world (index 1) holds still so the camera can stay on its orbital districts
      this.planets.push({ p, r: d.r, a: i === 1 ? 0 : i * 1.7, speed: i === 1 ? 0 : d.speed, stations: st });
      for (let k = 0; k < 128; k++) {
        const a0 = (k / 128) * Math.PI * 2, a1 = ((k + 1) / 128) * Math.PI * 2;
        orbitPts.push(new THREE.Vector3(Math.cos(a0) * d.r, 0, Math.sin(a0) * d.r), new THREE.Vector3(Math.cos(a1) * d.r, 0, Math.sin(a1) * d.r));
      }
    });
    this.scene.add(glowLines(orbitPts, '#b16dff', 0.18));
    // the home world (index 1) carries this era's buildings in orbit
    this.home = this.planets[1]!.p.group;
    const types = fieldTypes(6);
    this.ids = types.map((t) => t.id);
    this.f = this.field(ctx.cap, 60);
    for (const t of orbitLayout(types.map((x) => ({ ...x, scale: 0.42 })), { r0: 9, r1: 20, cap: ctx.cap, seed: 66, flat: 0.8 })) this.f.add(t);
    this.scene.remove(this.f.group);
    this.home.add(this.f.group);
    this.warp = new Streams(ctx.u, { color: '#ff8af0', color2: '#6dffe7', size: 0.7, perPath: 8, speed: 0.06, arc: 0.12 });
    this.scene.add(this.warp.points);
    this.shock = new Shockwave('#ff8af0', 120);
    this.scene.add(this.shock.mesh);
    this.presets = [
      { name: 'System', target: [0, 0, 0], dist: 260, yaw: 0.6, pitch: 0.55 },
      { name: 'Heimatwelt', target: [55, 0, 0], dist: 48, yaw: 1.0, pitch: 0.3 },
      { name: 'Ekliptik', target: [0, 0, 0], dist: 210, yaw: 2.2, pitch: 0.06 },
      { name: 'Stern', target: [0, 0, 0], dist: 70, yaw: 4.0, pitch: 0.25 },
    ];
    this.limits = { minDist: 25, maxDist: 520, minPitch: -1.2, maxPitch: 1.45 };
    this.layoutPlanets(0);
  }

  private layoutPlanets(dt: number): void {
    for (const p of this.planets) {
      p.a += p.speed * dt;
      p.p.group.position.set(Math.cos(p.a) * p.r, 0, Math.sin(p.a) * p.r);
      if (p.speed) p.p.group.rotation.y += dt * 0.05; // the home world (and its districts) stays put
    }
  }

  apply(s: Snap, first: boolean): void {
    this.f.setCounts(this.counts(s, this.ids), first);
    this.colonies = Math.min(this.planets.length - 1, s.colonies);
    const others = this.planets.filter((_, i) => i !== 1);
    this.planets[1]!.p.setLights(Math.min(1.2, 0.5 + (s.eraPow[4] ?? 0) * 0.08));
    this.planets[1]!.stations.count = Math.min(6, Math.round((s.eraPow[5] ?? 0)));
    others.forEach((p, i) => {
      const col = i < this.colonies;
      p.p.setLights(col ? Math.min(1, 0.3 + (s.eraPow[6] ?? 0) * 0.07) : 0);
      p.stations.count = col ? Math.min(6, 1 + Math.round((s.eraPow[6] ?? 0) * 0.6)) : 0;
    });
    this.ctx.u.uWindows.value = Math.min(0.8, 0.25 + (s.eraPow[6] ?? 0) * 0.08);
    this.rebuildWarp();
  }

  private rebuildWarp(): void {
    const home = this.planets[1]!.p.group.position;
    const others = this.planets.filter((_, i) => i !== 1).slice(0, Math.max(1, this.colonies));
    const paths: [THREE.Vector3, THREE.Vector3][] = [];
    for (const o of others) {
      const k = this.colonies ? 2 + Math.round(this.f.totalShown() / 12) : 1;
      for (let j = 0; j < k; j++) paths.push([home.clone(), o.p.group.position.clone()], [o.p.group.position.clone(), home.clone()]);
    }
    this.warp.setPaths(paths, this.ctx.particles);
  }

  override update(dt: number, t: number, cam: THREE.Camera): void {
    this.layoutPlanets(dt);
    this.home.updateMatrixWorld();
    super.update(dt, t, cam);
    this.applyTimer += dt;
    if (this.applyTimer > 3) { this.applyTimer = 0; this.rebuildWarp(); }
    this.shock.update(dt);
  }
  override pulse(): void { this.shock.fire(); }
}

// ------------------------------------------------------------------ era 7

export class GalacticScene extends EraScene {
  readonly era = 7;
  get title(): string { return ERAS[6]!.name; }
  private dyson!: THREE.InstancedMesh;
  private dysonMax = 900;
  private f!: ModelField;
  private ids: string[] = [];
  private glints!: Orbits;
  private beams!: Streams;
  private star!: Star;
  private gal!: THREE.Points;
  private sig = '';
  private shock!: Shockwave;

  protected build(ctx: Ctx): void {
    this.bloom = { strength: 0.6, radius: 0.6, threshold: 0.88 };
    this.exposure = 0.85;
    this.scene.add(spaceDome(ctx.u, { c1: '#3a2008', c2: '#ffb000', c3: '#ffe066', density: 0.7, band: 1.2 }, ctx.detail));
    this.environment('#2a1a08', '#a07020', '#0a0602', '#fff0c0', 1);
    this.scene.add(new THREE.AmbientLight('#2a2010', 0.8));
    this.scene.add(new THREE.PointLight('#ffd890', 6, 0, 0));
    this.star = new Star(ctx.u, 16, '#ffa040', ctx.detail);
    this.scene.add(this.star.group);
    this.materials({ hull: '#6a5a40', metal: '#c0a070', glow: '#ffe066', glass: '#ffd080', accent: '#ffb000', windows: '#ffe8b0', glowI: 2, rough: 0.35 });
    // Dyson swarm: hex collectors on a Fibonacci sphere, facing the star
    const panel = new ModelBuilder(ctx.detail);
    panel.add('metal', G.prism(6, 1.6, 0.12), { r: [Math.PI / 2, 0, 0] });
    panel.add('glow', G.prism(6, 1.35, 0.14), { r: [Math.PI / 2, 0, 0], p: [0, 0, -0.03] });
    panel.add('hull', G.box(0.3, 0.3, 0.9), { p: [0, 0, 0.5] });
    this.dyson = new THREE.InstancedMesh(panel.build(), this.mats, this.dysonMax);
    const m = new THREE.Matrix4();
    const golden = Math.PI * (3 - Math.sqrt(5));
    const order: number[] = [];
    for (let i = 0; i < this.dysonMax; i++) order.push(i);
    // fill in bands from the equator outwards so the shell visibly closes
    const pos = order.map((i) => {
      const y = 1 - (i / (this.dysonMax - 1)) * 2;
      const rr = Math.sqrt(1 - y * y);
      const th = golden * i;
      return new THREE.Vector3(Math.cos(th) * rr, y, Math.sin(th) * rr);
    }).sort((a, b) => Math.abs(a.y) - Math.abs(b.y));
    pos.forEach((d, i) => {
      const p = d.clone().multiplyScalar(30);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), d.clone().negate());
      m.compose(p, q, new THREE.Vector3(1, 1, 1));
      this.dyson.setMatrixAt(i, m);
    });
    this.dyson.count = 0;
    this.scene.add(this.dyson);
    this.glints = new Orbits(ctx.u, 0.3);
    this.scene.add(this.glints.points);
    const types = fieldTypes(7).filter((t) => t.kind !== 'swarm');
    this.ids = fieldTypes(7).map((t) => t.id);
    this.f = this.field(ctx.cap, 120);
    for (const t of orbitLayout(types.map((x) => ({ ...x, scale: x.kind === 'brain' ? 1.5 : 1.1 })), { r0: 52, r1: 120, cap: ctx.cap, seed: 77, flat: 0.35 })) this.f.add(t);
    this.beams = new Streams(ctx.u, { color: '#fff0c0', color2: '#ff7020', size: 0.9, perPath: 14, speed: 0.25, arc: 0.0 });
    this.scene.add(this.beams.points);
    this.gal = galaxy(ctx.u, Math.round(36000 * ctx.particles), 1100, 4, '#ffe8c0', '#6a8aff', 9, 2.2);
    this.gal.position.set(300, -520, -900);
    this.gal.rotation.set(0.35, 0, 0.2);
    this.scene.add(this.gal);
    const lanes: THREE.Vector3[] = [];
    const r = rng(4);
    for (let i = 0; i < 14; i++) {
      const tgt = new THREE.Vector3((r() - 0.5) * 1600, -300 + (r() - 0.5) * 400, -700 + (r() - 0.5) * 800);
      lanes.push(new THREE.Vector3(0, 0, 0), tgt);
    }
    this.lanes = glowLines(lanes, '#ffe066', 0.12);
    this.scene.add(this.lanes);
    this.shock = new Shockwave('#ffe066', 140);
    this.scene.add(this.shock.mesh);
    this.presets = [
      { name: 'Schwarm', target: [0, 0, 0], dist: 150, yaw: 0.6, pitch: 0.35 },
      { name: 'Sternenhülle', target: [0, 0, 0], dist: 62, yaw: 1.9, pitch: 0.15 },
      { name: 'Galaxis', target: [0, -80, -200], dist: 420, yaw: 1.4, pitch: 0.4 },
      { name: 'Imperium', target: [0, 0, 0], dist: 240, yaw: 3.4, pitch: 0.7 },
    ];
    this.limits = { minDist: 40, maxDist: 900, minPitch: -1.3, maxPitch: 1.45 };
  }
  private lanes!: THREE.LineSegments;

  apply(s: Snap, first: boolean): void {
    this.f.setCounts(this.counts(s, this.ids), first);
    const segs = (s.b.dyson_segment ?? 0) * s.stress + (s.b.nova_harvester ?? 0) * s.stress * 2;
    const stage = s.proj.p_dyson ?? 0;
    const frac = Math.min(1, (stage / 8) * 0.75 + Math.min(0.35, Math.log10(1 + segs) * 0.07));
    this.dyson.count = Math.round(frac * this.dysonMax);
    (this.lanes.material as THREE.LineBasicMaterial).opacity = Math.min(0.5, 0.05 + (s.eraPow[7] ?? 0) * 0.05);
    const sig = `${this.f.totalShown()}|${this.dyson.count}`;
    if (sig !== this.sig) {
      this.sig = sig;
      const n = Math.round(Math.min(6000, (400 + Math.log10(1 + segs) * 900) * this.ctx.particles));
      const r = rng(n + 1);
      const orb = new Float32Array(n * 4), tilt = new Float32Array(n * 2), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const rad = 22 + r() * 22;
        orb.set([rad, 0.08 + r() * 0.1, r() * 6.28, (r() - 0.5)], i * 4);
        tilt.set([(r() - 0.5) * 2.6, r() * 6.28], i * 2);
        const w = 0.7 + r() * 0.5;
        col.set([1 * w, 0.8 * w, 0.4 * w], i * 3);
      }
      this.glints.set(orb, tilt, col);
      const lifters = this.f.positions(BUILDINGS_BY_ERA[7]!.find((b) => b.kind === 'lifter')?.id ?? '', 16);
      this.beams.setPaths(lifters.map((p) => [p.clone().normalize().multiplyScalar(15), p.clone()] as [THREE.Vector3, THREE.Vector3]), this.ctx.particles);
    }
  }

  override update(dt: number, t: number, cam: THREE.Camera): void {
    super.update(dt, t, cam);
    this.dyson.rotation.y += dt * 0.012;
    this.star.group.rotation.y += dt * 0.02;
    this.shock.update(dt);
  }
  override pulse(): void { this.shock.fire(); }
}
