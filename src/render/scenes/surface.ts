/**
 * Planetary surface eras 1–4. A shared settlement system (terrain, districts,
 * central hero structure, energy streams) with a distinct look and effect
 * set per era:
 *  1 Genesis      – alien twilight, basalt with bioluminescent veins, two moons, spores
 *  2 Industrial   – rust-orange haze, smoke stacks, embers, pipe networks, power lines
 *  3 Singularity  – cold night, circuit-traced ground, data streams, drone swarms
 *  4 Planetary    – terraformed coast, megacity towers, sky traffic, atmosphere beams
 */
import * as THREE from 'three';
import { ERAS } from '../../content/eras';
import { G, ModelBuilder, rng, type Palette } from '../kit';
import { districtLayout, footprint } from '../field';
import type { ModelField } from '../field';
import { Orbits, Rise, skyDome, Streams, Terrain, water, glowLines, glowSprite, Shockwave, type SkyOpts, type TerrainOpts } from '../fx';
import { BUILDINGS_BY_ERA, EraScene, lightRig, type Ctx, type Snap } from './base';

const KIND_SCALE: Record<string, number> = { city: 1.7, reactor: 1.15, tower: 1.25, elevator: 1, core: 1.1, server: 1, dome: 1.2 };

interface SurfaceCfg {
  era: number;
  sky: SkyOpts;
  fog: [THREE.ColorRepresentation, number];
  terrain: Omit<TerrainOpts, 'size' | 'seg' | 'seed'>;
  palette: Palette;
  env: [THREE.ColorRepresentation, THREE.ColorRepresentation, THREE.ColorRepresentation, THREE.ColorRepresentation];
  light: { sky: THREE.ColorRepresentation; ground: THREE.ColorRepresentation; key: THREE.ColorRepresentation; keyI: number; dir: [number, number, number] };
  hero: string;
  exposure: number;
  bloom?: { strength: number; radius: number; threshold: number };
}

abstract class SurfaceScene extends EraScene {
  protected terrain!: Terrain;
  protected own!: ModelField;
  protected old!: ModelField;
  protected hero!: THREE.Mesh;
  protected heroGlow!: THREE.Sprite;
  protected energy!: Streams;
  protected ownIds: string[] = [];
  protected oldIds: string[] = [];
  protected sig = '';
  protected shock!: Shockwave;
  protected pow = 0;
  abstract cfg: SurfaceCfg;

  get title(): string { return ERAS[this.era - 1]!.name; }

  protected build(ctx: Ctx): void {
    const c = this.cfg;
    this.exposure = c.exposure;
    if (c.bloom) this.bloom = c.bloom;
    this.scene.fog = new THREE.FogExp2(new THREE.Color(c.fog[0]), c.fog[1]);
    this.scene.add(skyDome(ctx.u, c.sky));
    this.environment(...c.env, 1);
    lightRig(this.scene, c.light.sky, c.light.ground, c.light.key, c.light.keyI, c.light.dir, ctx.shadows);
    const v = ctx.variant ?? 0;
    this.terrain = new Terrain(ctx.u, { ...c.terrain, size: 420, seg: ctx.detail >= 1 ? 200 : ctx.detail > 0.5 ? 140 : 90, seed: this.era * 7 + v * 131 });
    this.scene.add(this.terrain.mesh);
    this.materials(c.palette);

    // hero structure at the centre
    const hb = new ModelBuilder(ctx.detail);
    heroModel(this.era, hb);
    this.hero = new THREE.Mesh(hb.build(), this.mats);
    this.hero.castShadow = ctx.shadows;
    this.hero.position.y = this.terrain.height(0, 0);
    this.scene.add(this.hero);
    this.heroGlow = glowSprite(c.palette.glow, 30, 0.6);
    this.heroGlow.position.set(0, this.hero.position.y + 10, 0);
    this.scene.add(this.heroGlow);
    this.shock = new Shockwave(c.palette.glow, 60);
    this.shock.mesh.position.y = this.hero.position.y + 0.5;
    this.scene.add(this.shock.mesh);

    // districts: this era's buildings inside, the previous era's on the outskirts
    const placed: { x: number; z: number; rad: number }[] = [{ x: 0, z: 0, rad: 9 }];
    const h = (x: number, z: number) => this.terrain.height(x, z);
    // a site shows every building era it can hold: this era (and newer) in the
    // centre districts, older eras on the outskirts
    const [e0, e1] = ctx.siteEras ?? [this.era - 1, this.era];
    const ownEras: number[] = [], oldEras: number[] = [];
    for (let e = Math.max(1, e0); e <= e1; e++) (e >= this.era ? ownEras : oldEras).push(e);
    if (!ownEras.length) ownEras.push(this.era);
    const own = ownEras.flatMap((e) => BUILDINGS_BY_ERA[e]!).map((b) => ({ id: b.id, kind: b.kind, scale: KIND_SCALE[b.kind] ?? 1 }));
    this.ownIds = own.map((b) => b.id);
    this.own = this.field(ctx.cap, 75);
    for (const t of districtLayout(own, { rMin: 15, rMax: 105, cap: ctx.cap, seed: this.era * 101 + v * 17, height: h, placed, avoid: this.avoid.bind(this) })) this.own.add(t);
    if (oldEras.length) {
      const old = oldEras.flatMap((e) => BUILDINGS_BY_ERA[e]!).map((b) => ({ id: b.id, kind: b.kind, scale: (KIND_SCALE[b.kind] ?? 1) * 0.85 }));
      this.oldIds = old.map((b) => b.id);
      this.old = this.field(Math.max(4, Math.round(ctx.cap / 3)), 60);
      for (const t of districtLayout(old, { rMin: 95, rMax: 160, cap: Math.max(4, Math.round(ctx.cap / 3)), seed: this.era * 57 + v * 7, height: h, placed, sectorOffset: 0.4, avoid: this.avoid.bind(this) })) this.old.add(t);
    }
    this.energy = new Streams(ctx.u, { color: c.palette.glow, color2: c.palette.accent, size: 0.35, perPath: 3, speed: 0.22, arc: 0.18 });
    this.scene.add(this.energy.points);
    this.decorate(ctx);
    this.presets = [
      { name: 'Übersicht', target: [0, 4, 0], dist: 105, yaw: 0.75, pitch: 0.5 },
      { name: 'Kern', target: [0, 8, 0], dist: 38, yaw: 2.1, pitch: 0.22 },
      { name: 'Horizont', target: [0, 10, 0], dist: 150, yaw: 4.0, pitch: 0.16 },
      { name: 'Draufsicht', target: [0, 0, 0], dist: 130, yaw: 1.2, pitch: 1.28 },
    ];
    this.limits = { minDist: 10, maxDist: 230, minPitch: 0.06, maxPitch: 1.42 };
  }

  protected avoid(_x: number, _z: number): boolean { return false; }
  protected override landmarkPos(k: number, r = 112): THREE.Vector3 {
    const p = super.landmarkPos(k, r);
    return p.setY(this.terrain.height(p.x, p.z) - 0.4);
  }
  protected override hubPos(): THREE.Vector3 { return new THREE.Vector3(0, this.hero.position.y + 6 * this.hero.scale.y, 0); }
  protected override edgePos(k: number): THREE.Vector3 { const a = 2.4 + k * 0.7; const x = Math.cos(a) * 150, z = Math.sin(a) * 150; return new THREE.Vector3(x, this.terrain.height(x, z) + 14, z); }
  protected abstract decorate(ctx: Ctx): void;
  protected abstract emitters(): void;

  apply(s: Snap, first: boolean): void {
    if (first) {
      // a young settlement is framed close; the camera backs off as it grows
      const n = this.ownIds.reduce((a, id) => a + (s.b[id] ?? 0), 0);
      const k = Math.min(1, Math.log10(1 + n) / 2.2);
      this.presets[0]!.dist = 42 + 63 * k;
      this.presets[0]!.target = [0, 5 + 3 * (1 - k), 0];
    }
    this.own.setCounts(this.counts(s, this.ownIds), first);
    if (this.old) this.old.setCounts(this.counts(s, this.oldIds), first);
    this.pow = s.eraPow[this.era] ?? 0;
    const p = this.pow + (s.eraPow[this.era - 1] ?? 0) * 0.3;
    this.terrain.setVeins(0.35 + Math.min(1.6, p * 0.22));
    this.ctx.u.uWindows.value = Math.min(0.85, 0.12 + p * 0.09);
    const hs = 1 + Math.min(1.2, this.pow * 0.14);
    this.hero.scale.setScalar(hs);
    this.heroGlow.scale.setScalar(18 + p * 5);
    // particle emitters follow visible buildings
    this.own.group.updateMatrixWorld();
    const sig = `${this.own.totalShown()}|${this.old?.totalShown() ?? 0}`;
    if (sig !== this.sig) {
      this.sig = sig;
      const all = this.own.allPositions(120);
      const top = new THREE.Vector3(0, this.hero.position.y + 6 * hs, 0);
      this.energy.setPaths(all.map((b) => [top, b.p.clone().setY(b.p.y + b.h * 0.6)] as [THREE.Vector3, THREE.Vector3]), this.ctx.particles);
      this.emitters();
    }
  }

  override update(dt: number, t: number, cam: THREE.Camera): void {
    super.update(dt, t, cam);
    this.shock.update(dt);
  }

  override pulse(): void { this.shock.fire(); }

  protected scatter(n: number, rMin: number, rMax: number, seed: number): THREE.Vector3[] {
    const r = rng(seed);
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = rMin + Math.sqrt(r()) * (rMax - rMin);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      out.push(new THREE.Vector3(x, this.terrain.height(x, z), z));
    }
    return out;
  }

  protected tops(ids: string[], f: ModelField = this.own, k = 0.9): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const b of f.allPositions(400)) if (ids.includes(b.id)) out.push(b.p.clone().setY(b.p.y + b.h * k));
    return out;
  }
  protected idsOfKind(kinds: string[], f: 'own' | 'old' = 'own'): string[] {
    const ids = f === 'own' ? this.ownIds : this.oldIds;
    return BUILDINGS_BY_ERA.flat().filter((b) => ids.includes(b.id) && kinds.includes(b.kind)).map((b) => b.id);
  }
}

/** central landmark per surface era */
function heroModel(era: number, b: ModelBuilder): void {
  const PI = Math.PI;
  if (era === 1) {
    // Genesis cradle: three curved arms holding a floating energy seed
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2;
      b.add('hull', G.tube([[Math.cos(a) * 7, 0, Math.sin(a) * 7], [Math.cos(a) * 6, 4, Math.sin(a) * 6], [Math.cos(a) * 3.4, 8.5, Math.sin(a) * 3.4], [Math.cos(a) * 1.6, 10.5, Math.sin(a) * 1.6]], 0.55, 24, 8));
      b.add('glow', G.tube([[Math.cos(a) * 6.6, 1.5, Math.sin(a) * 6.6], [Math.cos(a) * 5.4, 5, Math.sin(a) * 5.4], [Math.cos(a) * 3.1, 8.6, Math.sin(a) * 3.1]], 0.12, 20, 5));
    }
    b.add('hull', G.lathe([[8, 0], [7, 0.8], [5, 1.2], [4.6, 1.6]], 40));
    b.add('accent', G.torus(4.6, 0.12, 4, 48), { p: [0, 1.62, 0], r: [PI / 2, 0, 0] });
    b.add('accent', G.ico(1.6, 2), { p: [0, 8, 0] }, { axis: 'y', speed: 0.5, bob: 0.4, bobSpeed: 0.8 });
    b.add('glass', G.sphere(2.6, 24, 16), { p: [0, 8, 0] }, { bob: 0.4, bobSpeed: 0.8 });
    b.add('metal', G.torus(3.4, 0.1, 4, 48), { p: [0, 8, 0] }, { axis: 'x', speed: 0.4, pivot: [0, 8, 0] });
    b.add('metal', G.torus(3.9, 0.08, 4, 48), { p: [0, 8, 0], r: [PI / 2, 0, 0] }, { axis: 'z', speed: -0.3, pivot: [0, 8, 0] });
  } else if (era === 2) {
    // Grand foundry: chimney cluster around a glowing crucible
    b.add('hull', G.chamfer(14, 3, 10, 0.4), { p: [0, 1.5, 0] });
    b.add('metal', G.sawRoof(14, 10, 7, 1.6), { p: [0, 3, 0] });
    for (const [x, z, h] of [[-4, -3, 22], [-1.5, -3.4, 26], [1.5, -3.4, 24], [4, -3, 20]] as const) {
      b.add('hull', G.cyl(0.9, 1.3, h, 14), { p: [x, h / 2, z] });
      for (let y = 5; y < h; y += 5) b.add('metal', G.torus(1.0, 0.12, 4, 14), { p: [x, y, z], r: [PI / 2, 0, 0] });
      b.add('glow', G.torus(0.95, 0.12, 4, 14), { p: [x, h, z], r: [PI / 2, 0, 0] });
    }
    b.add('hull', G.lathe([[4, 0], [4.2, 3], [3, 6], [2.2, 7]], 24), { p: [0, 3, 3.5] });
    b.add('glow', G.cyl(2.2, 2.2, 0.1, 24), { p: [0, 10, 3.5] });
    b.add('win', G.chamfer(5, 5, 4, 0.2), { p: [-8, 2.5, 3] });
    b.add('win', G.chamfer(4, 6, 4, 0.2), { p: [8, 3, 2] });
  } else if (era === 3) {
    // The Mind: monumental AI core
    b.add('hull', G.lathe([[10, 0], [9, 1], [6, 2], [4, 6], [5, 7], [4.4, 7.5]], 48));
    b.add('glow', G.cyl(4.3, 4.3, 0.1, 48), { p: [0, 7.5, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      b.add('win', G.chamfer(1.2, 9, 1.2, 0.1), { p: [Math.cos(a) * 8, 4.5, Math.sin(a) * 8], r: [0, -a, 0] });
      b.add('accent', G.box(0.1, 8.5, 0.3), { p: [Math.cos(a) * 7.35, 4.5, Math.sin(a) * 7.35], r: [0, -a, 0] });
    }
    b.add('accent', G.ico(3.2, 2), { p: [0, 15, 0] }, { axis: 'y', speed: 0.3, bob: 0.6, bobSpeed: 0.5 });
    b.add('glass', G.sphere(4.6, 32, 20), { p: [0, 15, 0] }, { bob: 0.6, bobSpeed: 0.5 });
    for (let i = 0; i < 3; i++) b.add('metal', G.torus(6 + i * 1.2, 0.14, 4, 64), { p: [0, 15, 0], r: [i * 0.9, i * 0.6, 0] }, { axis: (['x', 'y', 'z'] as const)[i], speed: 0.25 + i * 0.1, pivot: [0, 15, 0] });
  } else {
    // Planetary nexus: needle megatower
    b.add('hull', G.lathe([[12, 0], [10, 2], [6, 5], [3.5, 14], [2.6, 34], [1.6, 52], [0.4, 62]], 24));
    for (let i = 0; i < 6; i++) b.add(i % 2 ? 'accent' : 'metal', G.torus(5.5 - i * 0.6, i % 2 ? 0.12 : 0.3, 4, 48), { p: [0, 10 + i * 7.5, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: (i % 2 ? 1 : -1) * 0.2 });
    b.add('win', G.cyl(4.6, 6.2, 12, 24), { p: [0, 7, 0] });
    b.add('glow', G.sphere(1.0, 16, 12), { p: [0, 63, 0] });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2 + PI / 4;
      b.add('win', G.cyl(1.4, 2.2, 22, 6), { p: [Math.cos(a) * 9, 11, Math.sin(a) * 9] });
      b.add('hull', G.tube([[Math.cos(a) * 9, 18, Math.sin(a) * 9], [Math.cos(a) * 5, 24, Math.sin(a) * 5], [Math.cos(a) * 2.8, 26, Math.sin(a) * 2.8]], 0.5, 16, 6));
    }
  }
}

// ------------------------------------------------------------------ era 1

export class GenesisScene extends SurfaceScene {
  readonly era = 1;
  cfg: SurfaceCfg = {
    era: 1,
    sky: { top: '#050816', horizon: '#3b2f6e', bottom: '#0a0a18', sun: [0.4, 0.06, -0.9], sunColor: '#9fb6ff', stars: 1, moons: 2, haze: 0.8, aurora: 0.6 },
    fog: ['#1a1838', 0.0062],
    terrain: { amp: 26, flatR: 30, low: '#0b0e18', mid: '#1b2132', high: '#3d4660', cliff: '#10131c', vein: '#3fe0ff', veinI: 0.5, pattern: 0, rough: 0.85 },
    palette: { hull: '#3a4256', metal: '#8a96b0', glow: '#4fd8ff', glass: '#6fe8ff', accent: '#7cf7c4', windows: '#7fe0ff', glowI: 1.35, accentI: 1.15 },
    env: ['#1a2050', '#5a4a9a', '#0a0a18', '#9fb6ff'],
    light: { sky: '#6a78c8', ground: '#120e20', key: '#b8c4ff', keyI: 1.25, dir: [0.4, 0.5, -0.9] },
    hero: 'cradle',
    exposure: 1.05,
    bloom: { strength: 0.59, radius: 0.6, threshold: 0.86 },
  };
  private spores!: Rise;
  private steam!: Rise;
  private flora!: THREE.InstancedMesh;

  protected decorate(ctx: Ctx): void {
    this.spores = new Rise(ctx.u, { perEmitter: 1, color: '#4fd8ff', color2: '#7cf7c4', height: 14, spread: 3, rate: 0.05, size: 0.09, grow: 0.5, wind: [0.08, 0.02] });
    this.spores.setEmitters(this.scatter(Math.round(700 * ctx.particles), 10, 140, 3));
    this.scene.add(this.spores.points);
    this.steam = new Rise(ctx.u, { perEmitter: 18, color: '#8aa0c0', color2: '#2a3048', height: 9, spread: 1.6, rate: 0.12, size: 0.9, grow: 3, smoke: true, opacity: 0.35 });
    this.scene.add(this.steam.points);
    // bioluminescent crystal flora scattered over the land
    const geo = new ModelBuilder(ctx.detail);
    geo.add('hull', G.octa(0.6), { p: [0, 0.8, 0], s: [0.6, 2.6, 0.6] });
    geo.add('accent', G.octa(0.35), { p: [0.6, 0.6, 0.2], r: [0.5, 0, 0.3], s: [0.6, 2.0, 0.6] });
    geo.add('glow', G.octa(0.25), { p: [-0.5, 0.5, -0.1], r: [-0.4, 0, -0.3], s: [0.6, 1.8, 0.6] });
    const pts = this.scatter(Math.round(420 * Math.max(0.4, ctx.particles)), 24, 170, 11);
    this.flora = new THREE.InstancedMesh(geo.build(), this.mats, pts.length);
    const r = rng(5);
    const m = new THREE.Matrix4();
    pts.forEach((p, i) => {
      const s = 0.6 + Math.pow(r(), 3) * 3;
      m.compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.4, r() * 6, (r() - 0.5) * 0.4)), new THREE.Vector3(s, s, s));
      this.flora.setMatrixAt(i, m);
    });
    this.flora.castShadow = ctx.shadows;
    this.scene.add(this.flora);
  }

  protected emitters(): void {
    this.steam.setEmitters(this.tops(this.idsOfKind(['vent']), this.own, 0.8), this.ctx.particles);
  }
}

// ------------------------------------------------------------------ era 2

export class IndustrialScene extends SurfaceScene {
  readonly era = 2;
  cfg: SurfaceCfg = {
    era: 2,
    sky: { top: '#24161a', horizon: '#d0742e', bottom: '#1a0e08', sun: [-0.6, 0.07, -0.78], sunColor: '#ffb070', stars: 0, haze: 2.2 },
    fog: ['#5a3420', 0.0068],
    terrain: { amp: 22, flatR: 34, low: '#2a1c12', mid: '#4b3322', high: '#7a6248', cliff: '#2a1f17', vein: '#ff7a1b', veinI: 1.0, pattern: 2, rough: 0.95 },
    palette: { hull: '#5a4a3e', metal: '#9a8a78', glow: '#ff9a3c', glass: '#ffc080', accent: '#ffd27a', windows: '#ffb85c', rough: 0.7, glowI: 1.15, accentI: 0.95 },
    env: ['#3a2620', '#e08040', '#20140c', '#ffc080'],
    light: { sky: '#e0a070', ground: '#2a160c', key: '#ffc49a', keyI: 1.7, dir: [-0.6, 0.35, -0.75] },
    hero: 'foundry',
    exposure: 1.0,
    bloom: { strength: 0.49, radius: 0.5, threshold: 0.86 },
  };
  private smoke!: Rise;
  private embers!: Rise;
  private pipes: THREE.Mesh | null = null;
  private cables: THREE.LineSegments | null = null;

  protected decorate(ctx: Ctx): void {
    this.smoke = new Rise(ctx.u, { perEmitter: 22, color: '#5a4a44', color2: '#a08f86', height: 26, spread: 2.5, rate: 0.06, size: 1.4, grow: 4, smoke: true, opacity: 0.55, wind: [0.35, 0.1] });
    this.embers = new Rise(ctx.u, { perEmitter: 14, color: '#ffd27a', color2: '#ff4a10', height: 9, spread: 2, rate: 0.35, size: 0.08, grow: 0.2, wind: [0.2, 0.05] });
    this.scene.add(this.smoke.points, this.embers.points);
    // the hero foundry always smokes
    const ha = [[-4, 22, -3], [-1.5, 26, -3.4], [1.5, 24, -3.4], [4, 20, -3]].map(([x, y, z]) => new THREE.Vector3(x!, y!, z!));
    this.heroStacks = ha;
  }
  private heroStacks: THREE.Vector3[] = [];

  protected emitters(): void {
    const hs = this.hero.scale.x;
    const stacks = this.heroStacks.map((v) => v.clone().multiplyScalar(hs).add(this.hero.position));
    this.smoke.setEmitters([...stacks, ...this.tops(this.idsOfKind(['furnace', 'powerplant', 'factory']), this.own, 0.95)], this.ctx.particles);
    this.embers.setEmitters(this.tops(this.idsOfKind(['furnace', 'excavator']), this.own, 0.7), this.ctx.particles);
    // pipe network between neighbouring plants
    if (this.pipes) { this.scene.remove(this.pipes); this.pipes.geometry.dispose(); }
    const bs = this.own.allPositions(50);
    const b = new ModelBuilder(0.5);
    let n = 0;
    for (let i = 0; i < bs.length; i++) {
      let best = -1, bd = 1e9;
      for (let j = 0; j < bs.length; j++) if (j !== i && bs[j]!.id !== bs[i]!.id) { const d = bs[i]!.p.distanceTo(bs[j]!.p); if (d < bd) { bd = d; best = j; } }
      if (best < 0 || bd > 15 || n > 28) continue;
      const a = bs[i]!.p, c = bs[best]!.p;
      const m = a.clone().lerp(c, 0.5);
      b.add('metal', G.tube([[a.x, a.y + 0.6, a.z], [m.x, Math.max(a.y, c.y) + 1.6, m.z], [c.x, c.y + 0.6, c.z]], 0.09, 14, 5));
      n++;
    }
    if (n) { this.pipes = new THREE.Mesh(b.build(), this.mats); this.pipes.castShadow = this.ctx.shadows; this.scene.add(this.pipes); } else this.pipes = null;
    // power lines from pylons to the foundry
    if (this.cables) { this.scene.remove(this.cables); this.cables.geometry.dispose(); }
    const py = this.tops(this.idsOfKind(['pylon']), this.own, 0.82);
    const lines: THREE.Vector3[] = [];
    const hub = new THREE.Vector3(0, 12 * hs, 0);
    py.forEach((p, i) => {
      const q = i === 0 ? hub : py[i - 1]!;
      const steps = 8;
      for (let k = 0; k < steps; k++) {
        const t0 = k / steps, t1 = (k + 1) / steps;
        const p0 = p.clone().lerp(q, t0); p0.y -= Math.sin(t0 * Math.PI) * 2.2;
        const p1 = p.clone().lerp(q, t1); p1.y -= Math.sin(t1 * Math.PI) * 2.2;
        lines.push(p0, p1);
      }
    });
    this.cables = lines.length ? glowLines(lines, '#ffb347', 0.5) : null;
    if (this.cables) this.scene.add(this.cables);
  }
}

// ------------------------------------------------------------------ era 3

export class SingularityScene extends SurfaceScene {
  readonly era = 3;
  cfg: SurfaceCfg = {
    era: 3,
    sky: { top: '#01030a', horizon: '#0d2048', bottom: '#020408', sun: [0.3, 0.12, 0.95], sunColor: '#6a9cff', stars: 1.2, haze: 0.6 },
    fog: ['#081430', 0.0058],
    terrain: { amp: 18, flatR: 34, low: '#05070d', mid: '#0c1220', high: '#1d2638', cliff: '#080b12', vein: '#3a8bff', veinI: 2.4, pattern: 1, rough: 0.6 },
    palette: { hull: '#1c2232', metal: '#6c7a96', glow: '#5d9bff', glass: '#7cf7c4', accent: '#7cf7c4', windows: '#78b4ff' },
    env: ['#0a1430', '#20407a', '#04060c', '#8ab4ff'],
    light: { sky: '#3a5a9a', ground: '#04060c', key: '#9ab8ff', keyI: 1.1, dir: [0.3, 0.6, 0.8] },
    hero: 'mind',
    exposure: 1.1,
    bloom: { strength: 0.66, radius: 0.55, threshold: 0.86 },
  };
  private data!: Streams;
  private swarm!: Orbits;

  protected decorate(ctx: Ctx): void {
    this.data = new Streams(ctx.u, { color: '#7cf7c4', color2: '#5d9bff', size: 0.22, perPath: 5, speed: 0.5, arc: 0.06 });
    this.scene.add(this.data.points);
    this.swarm = new Orbits(ctx.u, 0.28);
    this.scene.add(this.swarm.points);
  }

  protected emitters(): void {
    const bs = this.own.allPositions(160);
    const paths: [THREE.Vector3, THREE.Vector3][] = [];
    const r = rng(bs.length);
    for (let i = 0; i < bs.length; i++) {
      const j = Math.floor(r() * bs.length);
      if (j !== i) paths.push([bs[i]!.p.clone().setY(bs[i]!.p.y + 0.3), bs[j]!.p.clone().setY(bs[j]!.p.y + 0.3)]);
    }
    this.data.setPaths(paths, this.ctx.particles);
    // drone swarm grows with robot works / nanoforges
    const n = Math.round(Math.min(3000, (40 + bs.length * 18) * this.ctx.particles));
    const orb = new Float32Array(n * 4), tilt = new Float32Array(n * 2), col = new Float32Array(n * 3);
    const c1 = new THREE.Color('#7cf7c4'), c2 = new THREE.Color('#ff5d8f');
    for (let i = 0; i < n; i++) {
      orb.set([14 + r() * 60, (0.05 + r() * 0.15) * (r() < 0.5 ? 1 : -1), r() * 6.28, 16 + r() * 26], i * 4);
      tilt.set([(r() - 0.5) * 0.3, r() * 6.28], i * 2);
      const c = r() < 0.92 ? c1 : c2;
      col.set([c.r, c.g, c.b], i * 3);
    }
    this.swarm.set(orb, tilt, col);
  }
}

// ------------------------------------------------------------------ era 4

export class PlanetaryScene extends SurfaceScene {
  readonly era = 4;
  cfg: SurfaceCfg = {
    era: 4,
    sky: { top: '#06182a', horizon: '#3fb3b0', bottom: '#04121a', sun: [0.75, 0.12, 0.6], sunColor: '#fff0c8', stars: 0.4, haze: 1.4, aurora: 0.35 },
    fog: ['#1c5a60', 0.0042],
    terrain: { amp: 30, flatR: 40, low: '#123426', mid: '#2a5a3a', high: '#8a9a88', cliff: '#3a4440', vein: '#29ffb0', veinI: 1.1, pattern: 1, rough: 0.85 },
    palette: { hull: '#c8d2d8', metal: '#7a8c98', glow: '#7cf7c4', glass: '#9af8ff', accent: '#29ffb0', windows: '#fff0c0', rough: 0.4 },
    env: ['#2a6a8a', '#8adad0', '#0c2a2a', '#fff0d0'],
    light: { sky: '#a8e8ff', ground: '#103020', key: '#fff2d8', keyI: 2.0, dir: [0.75, 0.45, 0.6] },
    hero: 'nexus',
    exposure: 0.95,
    bloom: { strength: 0.42, radius: 0.5, threshold: 0.86 },
  };
  private traffic!: Streams;
  private beams: THREE.InstancedMesh | null = null;
  private clouds!: Rise;

  protected override avoid(x: number, z: number): boolean { return this.terrain.height(x, z) < -3.5; }

  protected decorate(ctx: Ctx): void {
    this.scene.add(water(ctx.u, 260, '#0c3a4a', -4));
    this.traffic = new Streams(ctx.u, { color: '#fff0c0', color2: '#ff6a5a', size: 0.32, perPath: 6, speed: 0.12, arc: 0.12 });
    this.scene.add(this.traffic.points);
    this.clouds = new Rise(ctx.u, { perEmitter: 10, color: '#e8f8ff', color2: '#a0c8d0', height: 30, spread: 6, rate: 0.03, size: 2.6, grow: 3, smoke: true, opacity: 0.22, wind: [0.4, 0.1] });
    this.scene.add(this.clouds.points);
  }

  protected emitters(): void {
    const cities = this.own.allPositions(200).filter((b) => b.h > 4);
    const paths: [THREE.Vector3, THREE.Vector3][] = [];
    const hub = new THREE.Vector3(0, 30 * this.hero.scale.x, 0);
    const r = rng(cities.length + 5);
    for (const c of cities) {
      paths.push([c.p.clone().setY(c.p.y + c.h * 0.7), hub]);
      const o = cities[Math.floor(r() * cities.length)]!;
      if (o !== c) paths.push([c.p.clone().setY(c.p.y + c.h * 0.5), o.p.clone().setY(o.p.y + o.h * 0.5)]);
    }
    this.traffic.setPaths(paths, this.ctx.particles);
    // atmosphere processors and terraformers project light columns into the sky
    if (this.beams) { this.scene.remove(this.beams); this.beams.geometry.dispose(); }
    const towers = this.tops(this.idsOfKind(['tower']), this.own, 1.0).slice(0, 5);
    if (towers.length) {
      const g = new ModelBuilder(0.5).add('glass', G.cyl(0.25, 0.9, 80, 10, true), { p: [0, 40, 0] }).build();
      this.beams = new THREE.InstancedMesh(g, this.mats, towers.length);
      towers.forEach((p, i) => this.beams!.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
      this.scene.add(this.beams);
    }
    this.clouds.setEmitters(towers.map((p) => p.clone().setY(p.y + 4)), this.ctx.particles);
  }
}

export function footprintOf(kind: string): number { return footprint(kind); }
