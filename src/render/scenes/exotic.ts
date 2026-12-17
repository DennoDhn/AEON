/**
 * Exotic eras 8–12:
 *  8 Quantum Supremacy  – probability-wave floor, qubit lattice, entanglement links
 *  9 Gravity & Time     – black hole, Doppler-beamed accretion disk, relativistic jets,
 *                         screen-space gravitational lensing, orbiting time machinery
 * 10 Dimensional        – floating shards of reality, intersecting branes, portals
 * 11 Multiverse         – a foam of bubble universes joined by filaments, the cradle
 * 12 Beyond Infinity    – abstract golden armillary of thought around the Omega point
 */
import * as THREE from 'three';
import { ERAS } from '../../content/eras';
import { G, holoMaterial, ModelBuilder, rng } from '../kit';
import { clusterLayout, districtLayout, orbitLayout, boostFor } from '../field';
import type { ModelField } from '../field';
import { accretionDisk, glowLines, glowSprite, NOISE, octaves, Orbits, Rise, Shockwave, skyDome, spaceDome, Streams } from '../fx';
import { BUILDINGS_BY_ERA, EraScene, type Ctx, type Snap } from './base';

const types = (era: number, scale = 1) => BUILDINGS_BY_ERA[era]!.map((b) => ({ id: b.id, kind: b.kind, scale }));

// ------------------------------------------------------------------ era 8

export class QuantumScene extends EraScene {
  readonly era = 8;
  get title(): string { return ERAS[7]!.name; }
  private f!: ModelField;
  private ids: string[] = [];
  private links!: Streams;
  private lattice!: THREE.Points;
  private floorMat!: THREE.ShaderMaterial;
  private hero!: THREE.Mesh;
  private shock!: Shockwave;
  private sig = '';

  protected build(ctx: Ctx): void {
    this.bloom = { strength: 0.7, radius: 0.6, threshold: 0.86 };
    this.scene.add(spaceDome(ctx.u, { c1: '#1c0c30', c2: '#6a2e58', c3: '#a690d0', density: 0.45, band: 0.4, stars: 0.8 }, ctx.detail));
    this.scene.fog = new THREE.FogExp2(new THREE.Color('#12061e'), 0.0042);
    this.environment('#221034', '#5a3a78', '#08020c', '#f0d0e8', 0.9);
    this.scene.add(new THREE.HemisphereLight('#a06ad0', '#100418', 0.6));
    const key = new THREE.DirectionalLight('#ffd0f0', 1.4);
    key.position.set(40, 80, 30);
    this.scene.add(key);
    this.materials({ hull: '#2a2236', metal: '#e0b060', glow: '#b49ae0', glass: '#c0a8e8', accent: '#d48a9e', windows: '#e8c8f0', rough: 0.3 });
    // interference floor: three moving wave sources over a fine grid
    this.floorMat = new THREE.ShaderMaterial({
      uniforms: { uTime: ctx.u.uTime, uAmp: { value: 0.5 }, uC1: { value: new THREE.Color('#b49ae0') }, uC2: { value: new THREE.Color('#d48a9e') } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `uniform float uTime; uniform float uAmp; uniform vec3 uC1; uniform vec3 uC2; varying vec2 vP;
        void main(){
          vec2 s1 = vec2(cos(uTime * 0.13) * 40.0, sin(uTime * 0.11) * 40.0), s2 = vec2(-50.0, 30.0), s3 = vec2(sin(uTime * 0.07) * 60.0, -45.0);
          float w = sin(length(vP - s1) * 0.55 - uTime * 2.0) + sin(length(vP - s2) * 0.5 - uTime * 1.6) + sin(length(vP - s3) * 0.6 - uTime * 2.3);
          w = w / 3.0;
          vec2 g = abs(fract(vP / 4.0) - 0.5);
          float grid = 1.0 - smoothstep(0.0, 0.03, min(g.x, g.y));
          float fade = 1.0 - smoothstep(40.0, 175.0, length(vP));
          vec3 c = (mix(uC1, uC2, w * 0.5 + 0.5) * (pow(max(w, 0.0), 3.0) * 0.6 * uAmp + grid * 0.1) + vec3(0.016, 0.012, 0.026)) * fade;
          gl_FragColor = vec4(c, 1.0);
        }`,
      toneMapped: false,
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(180, 96), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    // qubit lattice hovering above
    const pts: number[] = [], col: number[] = [], sz: number[] = [];
    for (let x = -7; x <= 7; x++) for (let y = 0; y < 5; y++) for (let z = -7; z <= 7; z++) { pts.push(x * 9, 34 + y * 9, z * 9); col.push(0.8, 0.55, 1); sz.push(1); }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    lg.setAttribute('aSize', new THREE.Float32BufferAttribute(sz, 1));
    this.lattice = new THREE.Points(lg, new THREE.ShaderMaterial({
      uniforms: { uTime: ctx.u.uTime, uPr: { value: 1 }, uOn: { value: 0.3 } },
      vertexShader: /* glsl */ `attribute vec3 color; uniform float uTime; uniform float uPr; uniform float uOn; varying vec3 vC; varying float vA;
        void main(){ float w = sin(length(position.xz) * 0.08 - uTime * 1.5 + position.y * 0.2); float on = step(1.0 - uOn, fract(sin(dot(position, vec3(1.3, 7.1, 3.7))) * 43758.5));
          vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((2.0 + 3.0 * max(w, 0.0)) * uPr * 300.0 / max(1.0, -mv.z) * 0.12, 0.0, 30.0); vC = color * (0.25 + on * (0.6 + 0.6 * w)); vA = 1.0; }`,
      fragmentShader: 'varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard; float a = pow(1.0 - r * 2.0, 2.0); gl_FragColor = vec4(vC * a, a); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.lattice.frustumCulled = false;
    this.scene.add(this.lattice);
    // central probability engine
    const hb = new ModelBuilder(ctx.detail);
    for (let i = 0; i < 5; i++) hb.add(i % 2 ? 'metal' : 'accent', G.torus(4 + i * 1.6, i % 2 ? 0.22 : 0.09, 6, 64), { p: [0, 12, 0], r: [i * 0.7, i * 0.4, 0] }, { axis: (['x', 'y', 'z'] as const)[i % 3], speed: 0.2 + i * 0.12, pivot: [0, 12, 0] });
    hb.add('glow', G.ico(2.2, 2), { p: [0, 12, 0] }, { axis: 'y', speed: 1, bob: 0.4, bobSpeed: 1.2 });
    hb.add('glass', G.sphere(3.2, 32, 20), { p: [0, 12, 0] }, { bob: 0.4, bobSpeed: 1.2 });
    hb.add('hull', G.lathe([[9, 0], [7, 1], [3, 2], [2.4, 4]], 48));
    this.hero = new THREE.Mesh(hb.build(), this.mats);
    this.scene.add(this.hero);
    this.ids = BUILDINGS_BY_ERA[8]!.map((b) => b.id);
    this.f = this.field(ctx.cap, 80);
    for (const t of districtLayout(types(8, 1.0).map((x) => ({ ...x, scale: x.kind === 'ring' ? 0.7 : 1.05 })), { rMin: 16, rMax: 95, cap: ctx.cap, seed: 88, height: () => 0, placed: [{ x: 0, z: 0, rad: 10 }] })) this.f.add(t);
    this.links = new Streams(ctx.u, { color: '#d48a9e', color2: '#b49ae0', size: 0.45, perPath: 2, speed: 1.4, arc: 0.4 });
    this.scene.add(this.links.points);
    this.shock = new Shockwave('#c58bff', 110);
    this.shock.mesh.position.y = 0.3;
    this.scene.add(this.shock.mesh);
    this.presets = [
      { name: 'Wellenfeld', target: [0, 6, 0], dist: 110, yaw: 0.7, pitch: 0.42 },
      { name: 'Gitter', target: [0, 40, 0], dist: 70, yaw: 2.0, pitch: 0.08 },
      { name: 'Maschine', target: [0, 12, 0], dist: 32, yaw: 3.0, pitch: 0.2 },
      { name: 'Draufsicht', target: [0, 0, 0], dist: 150, yaw: 1.0, pitch: 1.3 },
    ];
    this.limits = { minDist: 12, maxDist: 280, minPitch: 0.03, maxPitch: 1.45 };
  }

  apply(s: Snap, first: boolean): void {
    this.f.setCounts(this.counts(s, this.ids), first);
    const p = s.eraPow[8] ?? 0;
    this.floorMat.uniforms.uAmp!.value = 0.3 + Math.min(1.5, p * 0.18);
    (this.lattice.material as THREE.ShaderMaterial).uniforms.uOn!.value = Math.min(1, 0.08 + p * 0.1 + (s.proj.p_qnet ?? 0) * 0.08);
    this.hero.scale.setScalar(1 + Math.min(1, p * 0.1));
    this.ctx.u.uWindows.value = Math.min(0.85, 0.3 + p * 0.07);
    const sig = String(this.f.totalShown());
    if (sig !== this.sig) {
      this.sig = sig;
      const bs = this.f.allPositions(200);
      const r = rng(bs.length + 8);
      const paths: [THREE.Vector3, THREE.Vector3][] = [];
      for (let i = 0; i < bs.length; i++) {
        const j = Math.floor(r() * bs.length);
        if (i !== j) paths.push([bs[i]!.p.clone().setY(bs[i]!.p.y + bs[i]!.h), bs[j]!.p.clone().setY(bs[j]!.p.y + bs[j]!.h)]);
      }
      this.links.setPaths(paths, this.ctx.particles);
    }
  }
  override update(dt: number, t: number, cam: THREE.Camera): void { super.update(dt, t, cam); this.shock.update(dt); }
  override pulse(): void { this.shock.fire(); }
}

// ------------------------------------------------------------------ era 9

export class GravityScene extends EraScene {
  readonly era = 9;
  get title(): string { return ERAS[8]!.name; }
  private f!: ModelField;
  private ids: string[] = [];
  private disk!: THREE.Mesh;
  private infall!: Orbits;
  private jets!: Streams;
  private sig = '';
  private shock!: Shockwave;
  private bh = new THREE.Group();

  protected build(ctx: Ctx): void {
    this.bloom = { strength: 0.66, radius: 0.65, threshold: 0.88 };
    this.exposure = 0.92;
    this.scene.add(spaceDome(ctx.u, { c1: '#0a1a40', c2: '#3a1a6a', c3: '#2a6a70', density: 0.35, band: 0.6, stars: 1.4 }, ctx.detail));
    this.environment('#0a1430', '#3a2a6a', '#020308', '#ffd0a0', 0.9);
    this.scene.add(new THREE.AmbientLight('#1a2040', 0.7));
    this.scene.add(new THREE.PointLight('#ffb070', 5, 0, 0));
    this.materials({ hull: '#2a2e3e', metal: '#9aa8c8', glow: '#6dffe7', glass: '#7a8cff', accent: '#ffb070', windows: '#a0fff0', rough: 0.3 });
    const horizon = new THREE.Mesh(new THREE.SphereGeometry(6, 48, 24), new THREE.MeshBasicMaterial({ color: '#000000' }));
    this.bh.add(horizon);
    this.disk = accretionDisk(ctx.u, 8, 38, ctx.detail);
    this.bh.add(this.disk);
    const photon = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.12, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe0b0').multiplyScalar(3), toneMapped: false }));
    this.bh.add(photon);
    this.photon = photon;
    const glow = glowSprite('#ff9050', 70, 0.5);
    this.bh.add(glow);
    this.bh.rotation.z = 0.18;
    this.scene.add(this.bh);
    this.infall = new Orbits(ctx.u, 0.35);
    this.bh.add(this.infall.points);
    this.jets = new Streams(ctx.u, { color: '#bfe8ff', color2: '#6dffe7', size: 0.9, perPath: 60, speed: 0.35, arc: 0 });
    const jp: [THREE.Vector3, THREE.Vector3][] = [];
    const r = rng(9);
    for (let i = 0; i < 12; i++) {
      const sp = new THREE.Vector3((r() - 0.5) * 2, 0, (r() - 0.5) * 2);
      jp.push([sp.clone().setY(4), sp.clone().multiplyScalar(6).setY(140)], [sp.clone().setY(-4), sp.clone().multiplyScalar(6).setY(-140)]);
    }
    this.jets.setPaths(jp, ctx.particles);
    this.bh.add(this.jets.points);
    this.ids = BUILDINGS_BY_ERA[9]!.map((b) => b.id);
    this.f = this.field(ctx.cap, 90);
    for (const t of orbitLayout(types(9, 1.2), { r0: 72, r1: 150, cap: ctx.cap, seed: 99, flat: 0.3 })) this.f.add(t);
    this.shock = new Shockwave('#6dffe7', 160);
    this.scene.add(this.shock.mesh);
    this.lens = { pos: new THREE.Vector3(0, 0, 0), strength: 0.06, radius: 6 };
    this.presets = [
      { name: 'Ereignishorizont', target: [0, 0, 0], dist: 64, yaw: 0.5, pitch: 0.1 },
      { name: 'Scheibe', target: [0, 0, 0], dist: 90, yaw: 1.8, pitch: 0.42 },
      { name: 'Pol', target: [0, 0, 0], dist: 120, yaw: 2.6, pitch: 1.25 },
      { name: 'Station', target: [60, 0, 20], dist: 40, yaw: 3.6, pitch: 0.18 },
    ];
    this.limits = { minDist: 22, maxDist: 520, minPitch: -1.4, maxPitch: 1.45 };
  }
  private photon!: THREE.Mesh;

  apply(s: Snap, first: boolean): void {
    this.f.setCounts(this.counts(s, this.ids), first);
    const p = s.eraPow[9] ?? 0;
    const grow = 1 + Math.min(0.8, p * 0.07 + (s.proj.p_chronos ?? 0) * 0.05);
    this.bh.scale.setScalar(grow);
    this.lens!.strength = 0.05 + Math.min(0.08, p * 0.008);
    this.lens!.radius = 6 * grow;
    this.ctx.u.uWindows.value = Math.min(0.8, 0.25 + p * 0.07);
    const sig = String(Math.round(p * 4));
    if (sig !== this.sig) {
      this.sig = sig;
      const n = Math.round(Math.min(7000, (1500 + p * 500) * this.ctx.particles));
      const r = rng(n);
      const orb = new Float32Array(n * 4), tilt = new Float32Array(n * 2), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const rad = 8 + Math.pow(r(), 1.8) * 34;
        orb.set([rad, 2.2 / Math.pow(rad / 8, 1.5), r() * 6.28, (r() - 0.5) * 0.6 * (rad / 30)], i * 4);
        tilt.set([0, 0], i * 2);
        const t = (rad - 8) / 34;
        col.set([1, 0.9 - t * 0.5, 0.75 - t * 0.6], i * 3);
      }
      this.infall.set(orb, tilt, col);
    }
  }

  override update(dt: number, t: number, cam: THREE.Camera): void {
    super.update(dt, t, cam);
    this.photon.lookAt(cam.position);
    this.photon.quaternion.premultiply(this.bh.quaternion.clone().invert());
    this.lens!.pos.set(0, 0, 0);
    this.shock.update(dt);
  }
  override pulse(): void { this.shock.fire(); }
}

// ------------------------------------------------------------------ era 10

export class DimensionalScene extends EraScene {
  readonly era = 10;
  get title(): string { return ERAS[9]!.name; }
  private f!: ModelField;
  private ids: string[] = [];
  private islands!: THREE.InstancedMesh;
  private branes: THREE.Mesh[] = [];
  private shards!: Orbits;
  private rifts!: Streams;
  private isleAnchors: THREE.Vector3[] = [];
  private sig = '';
  private shock!: Shockwave;

  protected build(ctx: Ctx): void {
    this.bloom = { strength: 0.7, radius: 0.65, threshold: 0.86 };
    this.scene.add(skyDome(ctx.u, { top: '#0a0420', horizon: '#3a1a6a', bottom: '#02080c', sun: [0.2, 0.5, -0.8], sunColor: '#6dffe7', stars: 1.4, haze: 1.2, aurora: 1 }));
    this.scene.fog = new THREE.FogExp2(new THREE.Color('#1a0c36'), 0.0035);
    this.environment('#1a0a40', '#6a3aa0', '#04101a', '#6dffe7', 1);
    this.scene.add(new THREE.HemisphereLight('#8a6ad0', '#0a2a30', 0.7));
    const key = new THREE.DirectionalLight('#c0fff4', 1.6);
    key.position.set(30, 90, -60);
    this.scene.add(key);
    this.materials({ hull: '#3a3450', metal: '#9a90c0', glow: '#6dffe7', glass: '#b16dff', accent: '#ff8af0', windows: '#c0fff4', rough: 0.35 });
    // floating islands: jagged rock cones with a flat top
    const r = rng(10);
    const ib = new ModelBuilder(ctx.detail);
    const prof: [number, number][] = [[0.05, -9], [2, -6.5], [4.4, -3.5], [6, -1.2], [6.4, -0.3], [6.2, 0]];
    ib.add('hull', G.lathe(prof, 9), {});
    ib.add('glow', G.torus(6.2, 0.08, 3, 9), { r: [Math.PI / 2, 0, 0], p: [0, -0.3, 0] });
    ib.add('metal', G.cyl(6.1, 6.1, 0.3, 9), { p: [0, 0.05, 0] });
    const ig = ib.build();
    const N = 11;
    this.islands = new THREE.InstancedMesh(ig, this.mats, N);
    const m = new THREE.Matrix4();
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + r() * 0.3;
      const d = i === 0 ? 0 : 36 + r() * 55;
      const p = new THREE.Vector3(Math.cos(a) * d, (r() - 0.5) * 36 + (i === 0 ? 0 : 6), Math.sin(a) * d);
      const s = i === 0 ? 2.6 : 1.0 + r() * 0.9;
      m.compose(p, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6), new THREE.Vector3(s, s * (0.8 + r() * 0.5), s));
      this.islands.setMatrixAt(i, m);
      this.isleAnchors.push(p.clone().setY(p.y + 0.2));
    }
    this.scene.add(this.islands);
    // intersecting branes
    const bm = holoMaterial(ctx.u, '#b16dff', 0.35);
    for (let i = 0; i < 3; i++) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(320, 320, 1, 40), bm);
      pl.rotation.set(i * 1.1 + 0.3, i * 0.8, i * 0.5);
      this.branes.push(pl);
      this.scene.add(pl);
    }
    this.ids = BUILDINGS_BY_ERA[10]!.map((b) => b.id);
    this.f = this.field(ctx.cap, 80);
    const tps = types(10, 1.1);
    for (const t of clusterLayout(tps, this.isleAnchors.slice(1), { spread: 6, cap: ctx.cap, seed: 1010, flatY: 0 })) this.f.add(t);
    this.shards = new Orbits(ctx.u, 0.5);
    this.scene.add(this.shards.points);
    this.rifts = new Streams(ctx.u, { color: '#6dffe7', color2: '#ff8af0', size: 0.6, perPath: 10, speed: 0.15, arc: 0.25 });
    this.scene.add(this.rifts.points);
    this.shock = new Shockwave('#6dffe7', 140);
    this.scene.add(this.shock.mesh);
    this.presets = [
      { name: 'Archipel', target: [0, 0, 0], dist: 150, yaw: 0.8, pitch: 0.3 },
      { name: 'Insel', target: [40, 6, 20], dist: 45, yaw: 1.6, pitch: 0.25 },
      { name: 'Branen', target: [0, 20, 0], dist: 220, yaw: 3.0, pitch: 0.55 },
      { name: 'Abgrund', target: [0, -20, 0], dist: 90, yaw: 4.2, pitch: -0.5 },
    ];
    this.limits = { minDist: 16, maxDist: 420, minPitch: -1.2, maxPitch: 1.45 };
  }

  apply(s: Snap, first: boolean): void {
    this.f.setCounts(this.counts(s, this.ids), first);
    const p = s.eraPow[10] ?? 0;
    this.ctx.u.uWindows.value = Math.min(0.85, 0.3 + p * 0.07);
    for (const b of this.branes) ((b.material as THREE.ShaderMaterial).uniforms.uStrength!.value = 0.12 + Math.min(0.5, p * 0.05));
    const sig = String(this.f.totalShown());
    if (sig !== this.sig) {
      this.sig = sig;
      const n = Math.round(Math.min(3000, (500 + p * 260) * this.ctx.particles));
      const r = rng(n);
      const orb = new Float32Array(n * 4), tilt = new Float32Array(n * 2), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        orb.set([20 + r() * 140, 0.01 + r() * 0.03, r() * 6.28, (r() - 0.5) * 80], i * 4);
        tilt.set([(r() - 0.5) * 0.4, r() * 6.28], i * 2);
        const c = r() < 0.5 ? [0.43, 1, 0.9] : [1, 0.55, 0.95];
        col.set(c, i * 3);
      }
      this.shards.set(orb, tilt, col);
      const paths: [THREE.Vector3, THREE.Vector3][] = [];
      for (let i = 1; i < this.isleAnchors.length; i++) if ((this.f.positions(this.ids[(i - 1) % this.ids.length]!, 1)[0])) paths.push([this.isleAnchors[0]!.clone().setY(this.isleAnchors[0]!.y + 4), this.isleAnchors[i]!.clone().setY(this.isleAnchors[i]!.y + 3)]);
      this.rifts.setPaths(paths, this.ctx.particles);
    }
  }

  override update(dt: number, t: number, cam: THREE.Camera): void {
    super.update(dt, t, cam);
    this.branes.forEach((b, i) => { b.rotation.y += dt * 0.01 * (i + 1); b.rotation.x += dt * 0.004; });
    this.shock.update(dt);
  }
  override pulse(): void { this.shock.fire(); }
}

// ------------------------------------------------------------------ era 11

export class MultiverseScene extends EraScene {
  readonly era = 11;
  get title(): string { return ERAS[10]!.name; }
  private f!: ModelField;
  private ids: string[] = [];
  private bubbles!: THREE.InstancedMesh;
  private bubbleMax = 140;
  private bubblePos: { p: THREE.Vector3; s: number }[] = [];
  private filaments: THREE.LineSegments | null = null;
  private cradle!: THREE.Mesh;
  private sig = '';
  private shock!: Shockwave;
  private seeds!: Streams;

  protected build(ctx: Ctx): void {
    this.bloom = { strength: 0.5, radius: 0.65, threshold: 0.9 };
    this.exposure = 0.82;
    this.scene.add(spaceDome(ctx.u, { c1: '#26101f', c2: '#8a6080', c3: '#efe0b4', density: 0.55, band: 0.3, stars: 0.7 }, ctx.detail));
    this.environment('#281420', '#7a5a70', '#0a040a', '#fff3b0', 1);
    this.scene.add(new THREE.AmbientLight('#3a1a30', 0.9));
    this.scene.add(new THREE.PointLight('#fff3b0', 4, 0, 0));
    this.materials({ hull: '#3a2a38', metal: '#d0b0c8', glow: '#fff3b0', glass: '#d8bcd0', accent: '#ffd6a0', windows: '#fff0d0', rough: 0.3 });
    // bubble universes: a glass shell around a tiny spiral of light
    const bb = new ModelBuilder(ctx.detail);
    bb.add('glass', G.sphere(1, 28, 18));
    bb.add('accent', G.torus(0.35, 0.12, 4, 24), { r: [Math.PI / 2 + 0.3, 0, 0], s: [1, 1, 0.12] }, { axis: 'y', speed: 0.5 });
    bb.add('glow', G.sphere(0.07, 8, 6));
    this.bubbles = new THREE.InstancedMesh(bb.build(), this.mats, this.bubbleMax);
    const r = rng(11);
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.bubbleMax; i++) {
      const d = new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.6, r() - 0.5).normalize().multiplyScalar(40 + Math.pow(r(), 0.7) * 190);
      const s = 3 + Math.pow(r(), 2) * 14;
      this.bubblePos.push({ p: d, s });
      m.compose(d, new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, 0)), new THREE.Vector3(s, s, s));
      this.bubbles.setMatrixAt(i, m);
    }
    this.bubbles.count = 0;
    this.scene.add(this.bubbles);
    // the cradle (project p_cradle): nested rings around a birthing core
    const cb = new ModelBuilder(ctx.detail);
    for (let i = 0; i < 7; i++) cb.add(i % 2 ? 'metal' : 'accent', G.torus(7 + i * 2, i % 2 ? 0.25 : 0.1, 6, 72), { r: [Math.PI / 2 + i * 0.25, i * 0.5, 0] }, { axis: (['y', 'x', 'z'] as const)[i % 3], speed: 0.08 + i * 0.03 });
    cb.add('glow', G.ico(3, 3), {}, { axis: 'y', speed: 0.3 });
    cb.add('glass', G.sphere(5, 32, 20));
    this.cradle = new THREE.Mesh(cb.build(), this.mats);
    this.scene.add(this.cradle);
    this.scene.add(glowSprite('#fff3b0', 60, 0.7));
    this.ids = BUILDINGS_BY_ERA[11]!.map((b) => b.id);
    this.f = this.field(ctx.cap, 90);
    const anchors = [0, 1, 2, 3, 4, 5, 6].map((i) => new THREE.Vector3(Math.cos(i * 0.9) * 34, Math.sin(i * 1.7) * 8, Math.sin(i * 0.9) * 34));
    for (const t of clusterLayout(types(11, 1.2), anchors, { spread: 7, cap: ctx.cap, seed: 1111, flatY: 0.6 })) this.f.add(t);
    this.seeds = new Streams(ctx.u, { color: '#fff3b0', color2: '#d8bcd0', size: 0.8, perPath: 6, speed: 0.08, arc: 0.15 });
    this.scene.add(this.seeds.points);
    this.shock = new Shockwave('#ffa6f2', 180);
    this.scene.add(this.shock.mesh);
    this.presets = [
      { name: 'Schaum', target: [0, 0, 0], dist: 300, yaw: 0.7, pitch: 0.3 },
      { name: 'Wiege', target: [0, 0, 0], dist: 60, yaw: 1.8, pitch: 0.25 },
      { name: 'Blase', target: [90, 10, 40], dist: 60, yaw: 2.6, pitch: 0.1 },
      { name: 'Ferne', target: [0, 0, 0], dist: 480, yaw: 4.0, pitch: 0.6 },
    ];
    this.limits = { minDist: 20, maxDist: 700, minPitch: -1.4, maxPitch: 1.45 };
  }

  apply(s: Snap, first: boolean): void {
    this.f.setCounts(this.counts(s, this.ids), first);
    const tot = this.ids.reduce((a, id) => a + (s.b[id] ?? 0) * s.stress, 0);
    const n = Math.min(this.bubbleMax, Math.round(6 + Math.log10(1 + tot) * 18 + (s.prestige > 0 ? Math.log10(1 + s.prestige) * 6 : 0)));
    this.bubbles.count = n;
    this.cradle.scale.setScalar(0.7 + (s.proj.p_cradle ?? 0) * 0.12 + Math.min(0.5, (s.eraPow[11] ?? 0) * 0.05));
    this.ctx.u.uWindows.value = Math.min(0.85, 0.3 + (s.eraPow[11] ?? 0) * 0.07);
    const sig = `${n}|${this.f.totalShown()}`;
    if (sig !== this.sig) {
      this.sig = sig;
      if (this.filaments) { this.scene.remove(this.filaments); this.filaments.geometry.dispose(); }
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < n; i++) {
        let best = -1, bd = 1e9;
        for (let j = 0; j < n; j++) if (j !== i) { const d = this.bubblePos[i]!.p.distanceTo(this.bubblePos[j]!.p); if (d < bd) { bd = d; best = j; } }
        if (best >= 0) pts.push(this.bubblePos[i]!.p, this.bubblePos[best]!.p);
        if (i < 12) pts.push(this.bubblePos[i]!.p, new THREE.Vector3());
      }
      this.filaments = glowLines(pts, '#c8a4bc', 0.18);
      this.scene.add(this.filaments);
      this.seeds.setPaths(this.bubblePos.slice(0, Math.min(n, 30)).map((b) => [new THREE.Vector3(), b.p.clone()] as [THREE.Vector3, THREE.Vector3]), this.ctx.particles);
    }
  }

  override update(dt: number, t: number, cam: THREE.Camera): void {
    super.update(dt, t, cam);
    this.bubbles.rotation.y += dt * 0.006;
    if (this.filaments) this.filaments.rotation.y = this.bubbles.rotation.y;
    this.seeds.points.rotation.y = this.bubbles.rotation.y;
    this.shock.update(dt);
  }
  override pulse(): void { this.shock.fire(); }
}

// ------------------------------------------------------------------ era 12

export class BeyondScene extends EraScene {
  readonly era = 12;
  get title(): string { return ERAS[11]!.name; }
  private f!: ModelField;
  private ids: string[] = [];
  private rings!: THREE.InstancedMesh;
  private ringMax = 48;
  private omega!: THREE.Group;
  private dust!: Rise;
  private floorMat!: THREE.ShaderMaterial;
  private shock!: Shockwave;

  protected build(ctx: Ctx): void {
    this.bloom = { strength: 0.59, radius: 0.75, threshold: 0.86 };
    this.exposure = 1.0;
    this.scene.add(skyDome(ctx.u, { top: '#060508', horizon: '#3a2c14', bottom: '#0a0806', sun: [0, 0.02, -1], sunColor: '#b89a5a', stars: 0.6, haze: 0.6 }));
    this.scene.fog = new THREE.FogExp2(new THREE.Color('#120e08'), 0.0016);
    this.environment('#1a1408', '#a08040', '#0a0806', '#ffffff', 1.1);
    this.scene.add(new THREE.HemisphereLight('#ffe8b0', '#100c06', 0.7));
    const key = new THREE.DirectionalLight('#fff4d8', 1.6);
    key.position.set(0, 60, -80);
    this.scene.add(key);
    this.materials({ hull: '#2a2620', metal: '#e8c878', glow: '#ffe6a0', glass: '#ffffff', accent: '#ffe2a0', windows: '#fff4d8', glowI: 1.5, rough: 0.2 });
    // infinite golden floor grid fading to the horizon
    this.floorMat = new THREE.ShaderMaterial({
      uniforms: { uTime: ctx.u.uTime, uI: { value: 0.4 } },
      vertexShader: 'varying vec2 vP; void main(){ vP = (modelMatrix * vec4(position, 1.0)).xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
      fragmentShader: octaves(0.5) + NOISE + /* glsl */ `uniform float uTime; uniform float uI; varying vec2 vP;
        void main(){ float d = length(vP); vec2 g = abs(fract(vP / 10.0) - 0.5); float line = 1.0 - smoothstep(0.0, 0.015 + d * 0.00004, min(g.x, g.y));
          float ring = 1.0 - smoothstep(0.0, 0.6, abs(fract(d / 40.0 - uTime * 0.05) - 0.5) * 40.0);
          float fade = exp(-d * 0.004);
          vec3 c = vec3(1.0, 0.82, 0.45) * (line * 0.35 + ring * 0.25) * fade * uI;
          gl_FragColor = vec4(c, 1.0); }`,
      toneMapped: false,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -30;
    this.scene.add(floor);
    // armillary of golden rings: one more for every stage of "Das Aeon"
    const rb = new ModelBuilder(ctx.detail);
    rb.add('glow', G.torus(1, 0.0025, 3, 128), {});
    this.rings = new THREE.InstancedMesh(rb.build(), this.mats, this.ringMax);
    const r = rng(12);
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.ringMax; i++) {
      const s = 24 + i * 3.2;
      m.compose(new THREE.Vector3(), new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * Math.PI, r() * Math.PI, 0)), new THREE.Vector3(s, s, s));
      this.rings.setMatrixAt(i, m);
    }
    this.rings.count = 0;
    this.scene.add(this.rings);
    this.omega = new THREE.Group();
    const ob = new ModelBuilder(ctx.detail);
    ob.add('glow', G.ico(3.4, 3), {}, { axis: 'y', speed: 0.2 });
    ob.add('glass', G.sphere(6, 40, 24));
    const om = new THREE.Mesh(ob.build(), this.mats);
    this.omega.add(om);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.OctahedronGeometry(10)), new THREE.LineBasicMaterial({ color: new THREE.Color('#ffd700').multiplyScalar(2), toneMapped: false, transparent: true, opacity: 0.8 }));
    this.omega.add(edges);
    this.omega.add(glowSprite('#fff4d8', 50, 0.55));
    this.scene.add(this.omega);
    this.ids = BUILDINGS_BY_ERA[12]!.map((b) => b.id);
    this.f = this.field(ctx.cap, 100);
    const anchors = this.ids.map((_, i) => new THREE.Vector3(Math.cos((i / this.ids.length) * Math.PI * 2) * 70, -6 + (i % 2) * 10, Math.sin((i / this.ids.length) * Math.PI * 2) * 70));
    for (const t of clusterLayout(types(12, 1.3), anchors, { spread: 7, cap: ctx.cap, seed: 1212, flatY: 0.2 })) this.f.add(t);
    this.dust = new Rise(ctx.u, { perEmitter: 1, color: '#ffe6a0', color2: '#ffffff', height: 60, spread: 8, rate: 0.02, size: 0.12, grow: 0.3, wind: [0, 0] });
    const em: THREE.Vector3[] = [];
    for (let i = 0; i < Math.round(1600 * ctx.particles); i++) em.push(new THREE.Vector3((r() - 0.5) * 300, -30, (r() - 0.5) * 300));
    this.dust.setEmitters(em);
    this.scene.add(this.dust.points);
    this.shock = new Shockwave('#ffe6a0', 220);
    this.shock.mesh.position.y = -29;
    this.scene.add(this.shock.mesh);
    this.presets = [
      { name: 'Omega', target: [0, 0, 0], dist: 120, yaw: 0.9, pitch: 0.18 },
      { name: 'Armillarsphäre', target: [0, 0, 0], dist: 260, yaw: 2.0, pitch: 0.4 },
      { name: 'Horizont', target: [0, -10, 0], dist: 340, yaw: 3.2, pitch: 0.05 },
      { name: 'Zenit', target: [0, 0, 0], dist: 180, yaw: 4.0, pitch: 1.35 },
    ];
    this.limits = { minDist: 20, maxDist: 700, minPitch: -0.05, maxPitch: 1.45 };
  }

  apply(s: Snap, first: boolean): void {
    this.f.setCounts(this.counts(s, this.ids), first);
    const p = s.eraPow[12] ?? 0;
    this.rings.count = Math.min(this.ringMax, 3 + (s.proj.p_aeon ?? 0) * 4 + Math.round(p * 1.5));
    this.omega.scale.setScalar(0.6 + Math.min(1.4, p * 0.12) * boostFor(1 + (s.b.omega_point ?? 0)));
    this.floorMat.uniforms.uI!.value = 0.3 + Math.min(1.2, p * 0.12);
    this.ctx.u.uWindows.value = Math.min(0.9, 0.4 + p * 0.06);
  }

  override update(dt: number, t: number, cam: THREE.Camera): void {
    super.update(dt, t, cam);
    this.rings.rotation.y += dt * 0.02;
    this.rings.rotation.x = Math.sin(t * 0.05) * 0.2;
    this.omega.rotation.y += dt * 0.05;
    this.shock.update(dt);
  }
  override pulse(): void { this.shock.fire(); }
}
