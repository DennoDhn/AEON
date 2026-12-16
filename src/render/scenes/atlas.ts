/**
 * Atlas scenes: the aggregate levels of the civilisation (region, continent,
 * planet, star system, galaxy, universe, multiverse). Each shows its child
 * places at their map positions as interactive markers whose look follows
 * the real state (unexplored / explored / opened, size of the industry,
 * production value), the dominant building models of every place as a small
 * production complex, and transport streams that carry production from the
 * places to the hub. Tapping a marker zooms into that place.
 */
import * as THREE from 'three';
import { children as childNodes, NODE_BY_ID, sitesUnder, type Level, type NodeDef } from '../../content/atlas';
import { ERAS } from '../../content/eras';
import { rng } from '../kit';
import { shownFor, type SlotXf } from '../field';
import type { ModelField } from '../field';
import { galaxy, glowSprite, Orbits, Planet, skyDome, spaceDome, Star, Streams, Terrain } from '../fx';
import { EraScene, lightRig, type Anchor, type AtlasChild, type Ctx, type Focusable, type Snap } from './base';

const GROUND: Level[] = ['region', 'continent'];

interface Marker {
  node: NodeDef;
  p: THREE.Vector3;
  beam: THREE.Mesh;
  halo: THREE.Sprite;
  ring: THREE.Mesh;
  field: ModelField | null;
  types: string[];
  size: number;
  state: string;
}

const beamGeo = new THREE.CylinderGeometry(0.5, 1.6, 1, 16, 1, true).translate(0, 0.5, 0);

function beamMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uC: { value: color.clone() }, uA: { value: 1 } },
    vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uC; uniform float uA; varying float vY; void main(){ float a = (1.0 - vY) * 0.85 * uA; gl_FragColor = vec4(uC * a * 1.6, a); }',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
}

export class AtlasScene extends EraScene {
  readonly era: number;
  readonly node: NodeDef;
  private level: Level;
  private markers: Marker[] = [];
  private terrain: Terrain | null = null;
  private body: Planet | null = null;
  private star: Star | null = null;
  private transport!: Streams;
  private orbiters: { g: THREE.Object3D; r: number; a: number; speed: number; m: Marker }[] = [];
  private spin: THREE.Object3D[] = [];
  private sig = '';
  private hub = new THREE.Vector3();

  constructor(nodeId: string) {
    super();
    this.node = NODE_BY_ID[nodeId]!;
    this.level = this.node.level;
    const eras = sitesUnder(nodeId).map((s) => s.era);
    this.era = Math.max(1, Math.min(12, Math.min(...eras, this.node.era)));
  }

  get title(): string { return this.node.name; }

  protected build(ctx: Ctx): void {
    const pal = ERAS[Math.max(0, Math.min(11, this.era - 1))]!.palette;
    this.materials({ hull: '#3a4256', metal: '#9aa6c0', glow: pal.accent, glass: pal.accent, accent: pal.glow, windows: pal.accent });
    const kids = childNodes(this.node.id);
    const L = this.level;
    if (GROUND.includes(L)) this.buildGround(ctx, pal);
    else if (L === 'planet') this.buildPlanet(ctx);
    else if (L === 'system') this.buildSystem(ctx);
    else if (L === 'galaxy') this.buildGalaxy(ctx);
    else this.buildCosmos(ctx);
    // markers for every child place
    kids.forEach((k, i) => this.markers.push(this.marker(ctx, k, i)));
    this.transport = new Streams(ctx.u, { color: pal.accent, color2: '#ffffff', size: GROUND.includes(L) ? 0.9 : 1.6, perPath: 6, speed: 0.08, arc: GROUND.includes(L) ? 0.18 : 0.08 });
    this.scene.add(this.transport.points);
    let d = { region: 300, continent: 380, planet: 230, system: 430, galaxy: 620, universe: 700, multiverse: 640, site: 200 }[L];
    // frame all places of this map: centre on their middle, distance from their spread
    const c = new THREE.Vector3();
    if (GROUND.includes(L) && this.markers.length) {
      for (const m of this.markers) c.add(m.p);
      c.divideScalar(this.markers.length);
      let r = 0;
      for (const m of this.markers) r = Math.max(r, Math.hypot(m.p.x - c.x, m.p.z - c.z));
      d = Math.max(d * 0.6, (r + 40) * 2.9);
      c.y = 0;
    }
    const tg: [number, number, number] = [c.x, c.y, c.z];
    this.presets = [
      { name: 'Übersicht', target: tg, dist: d, yaw: 0.9, pitch: GROUND.includes(L) ? 0.95 : 0.6 },
      { name: 'Schräg', target: tg, dist: d * 0.75, yaw: 2.2, pitch: 0.45 },
      { name: 'Draufsicht', target: tg, dist: d * 1.05, yaw: 1.2, pitch: 1.35 },
    ];
    this.limits = { minDist: d * 0.25, maxDist: d * 1.6, minPitch: 0.1, maxPitch: 1.45 };
  }

  // ---------------------------------------------------------------- backdrops

  private buildGround(ctx: Ctx, pal: { bg: string; accent: string; glow: string; fog: string }): void {
    const c = new THREE.Color(pal.fog);
    this.scene.fog = new THREE.FogExp2(c, 0.0016);
    this.scene.add(skyDome(ctx.u, { top: '#04060e', horizon: new THREE.Color(pal.glow).multiplyScalar(0.35).getStyle(), bottom: '#05060a', sun: [0.4, 0.15, -0.9], sunColor: pal.accent, stars: 1, haze: 0.6 }));
    this.environment('#2a3070', new THREE.Color(pal.glow).multiplyScalar(0.6), '#141428', pal.accent, 1.4);
    lightRig(this.scene, '#9aa8d8', '#181822', '#f0f2ff', 1.8, [0.4, 0.6, -0.7], false);
    const low = new THREE.Color(pal.bg).lerp(new THREE.Color('#1a1e2a'), 0.7);
    this.terrain = new Terrain(ctx.u, { size: 900, seg: ctx.detail >= 1 ? 160 : 100, seed: this.node.id.length * 31 + (ctx.variant ?? 0), amp: this.level === 'continent' ? 46 : 32, flatR: 0, low: low.getStyle(), mid: '#2a3040', high: '#58607a', cliff: '#14161e', vein: pal.accent, veinI: 0.9, pattern: this.era >= 3 ? 1 : 0, rough: 0.9 });
    this.terrain.setVeins(0.5);
    this.scene.add(this.terrain.mesh);
  }

  private buildPlanet(ctx: Ctx): void {
    this.scene.add(spaceDome(ctx.u, { c1: '#121a3a', c2: '#2a1240', c3: '#d0d6ff', density: 0.6, band: 0.7 }, ctx.detail));
    const sun = new THREE.Vector3(1, 0.3, 0.6).normalize();
    const moon = this.node.id.startsWith('m_');
    this.body = new Planet(ctx.u, moon ? 50 : 70, moon
      ? { ocean: '#3a3a40', land: '#77787f', land2: '#a0a0a8', lights: '#ffd7a0', atmo: '#9090a0', clouds: 0, sea: 0.2, ice: 1.2, seed: 7 }
      : { ocean: '#0a2a4a', land: '#2a5a3a', land2: '#8a7a5a', lights: '#ffcf7a', atmo: '#5aa8ff', clouds: 0.55, sea: 0.5, seed: 4, ice: 0.88 }, ctx.detail, sun);
    this.scene.add(this.body.group);
    this.scene.add(new THREE.AmbientLight('#ffffff', 0.25));
    const key = new THREE.DirectionalLight('#ffffff', 1.4);
    key.position.copy(sun).multiplyScalar(300);
    this.scene.add(key);
  }

  private buildSystem(ctx: Ctx): void {
    this.scene.add(spaceDome(ctx.u, { c1: '#10162e', c2: '#2a1030', c3: '#ffe0b0', density: 0.7, band: 0.5 }, ctx.detail));
    const color = this.node.id === 'sys_atlas' ? '#9fc4ff' : this.node.id === 'sys_kepler' ? '#ff8a5a' : this.node.id === 'sys_core' ? '#ffd0f0' : '#ffd27a';
    this.star = new Star(ctx.u, 16, color, ctx.detail);
    this.scene.add(this.star.group);
    const pl = new THREE.PointLight(color, 3, 0, 0.6);
    this.scene.add(pl);
    this.scene.add(new THREE.AmbientLight('#ffffff', 0.15));
  }

  private buildGalaxy(ctx: Ctx): void {
    this.scene.add(spaceDome(ctx.u, { c1: '#0a0a1a', c2: '#1a0a24', c3: '#ffffff', density: 0.4, band: 0.2 }, ctx.detail));
    const g = this.node.id === 'g_branes'
      ? galaxy(ctx.u, Math.round(16000 * ctx.particles), 300, 5, '#d0a0ff', '#5a3aff', 11, 1.4)
      : galaxy(ctx.u, Math.round(26000 * ctx.particles), 320, 2, '#fff0c0', '#6a8aff', 3, 1.5);
    this.scene.add(g);
    this.spin.push(g);
    this.scene.add(glowSprite('#ffe8c0', 140, 0.9));
  }

  private buildCosmos(ctx: Ctx): void {
    this.scene.add(spaceDome(ctx.u, { c1: '#0a0612', c2: '#200a2a', c3: '#ffd0ff', density: 0.5, band: 0.1 }, ctx.detail));
    // faint cosmic web
    const r = rng(77);
    const n = Math.round(9000 * ctx.particles);
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.6) * 520;
      pos.set([Math.cos(a) * d, (r() - 0.5) * 90, Math.sin(a) * d], i * 3);
      const c = new THREE.Color(this.level === 'multiverse' ? '#ffa6f2' : '#b16dff').multiplyScalar(0.25 + r() * 0.5);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(p);
  }

  // ---------------------------------------------------------------- markers

  private marker(ctx: Ctx, k: NodeDef, i: number): Marker {
    const L = this.level;
    const col = new THREE.Color(k.color);
    let p: THREE.Vector3;
    let size = 10;
    if (GROUND.includes(L)) {
      const S = L === 'continent' ? 300 : 230;
      const x = k.pos[0] * S, z = -k.pos[1] * S;
      p = new THREE.Vector3(x, this.terrain!.height(x, z), z);
      size = L === 'continent' ? 30 : 24;
    } else if (L === 'planet') {
      const space = sitesUnder(k.id).every((s) => (s.scene ?? 1) >= 5);
      if (space) {
        const a = 0.6 + i * 1.7;
        p = new THREE.Vector3(Math.cos(a) * 105, 22, Math.sin(a) * 105);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(105, 0.25, 4, 160), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(0.6), transparent: true, opacity: 0.5 }));
        ring.rotation.x = Math.PI / 2 - 0.2;
        this.scene.add(ring);
      } else {
        const R = (this.body?.radius ?? 70) + 1;
        const lon = k.pos[0] * 2.4, lat = k.pos[1] * 1.1;
        p = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)).multiplyScalar(R);
      }
      size = 9;
    } else if (L === 'system') {
      const rad = 70 + i * 48;
      const a = Math.atan2(k.pos[1], k.pos[0]) + i;
      p = new THREE.Vector3(Math.cos(a) * rad, 0, Math.sin(a) * rad);
      const orbit = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.18, 4, 200), new THREE.MeshBasicMaterial({ color: '#8090b0', transparent: true, opacity: 0.35 }));
      orbit.rotation.x = Math.PI / 2;
      this.scene.add(orbit);
      if (k.level === 'region') {
        // belt / orbital zone: a ring of rocks
        const o = new Orbits(ctx.u, 0.9);
        const m = Math.round(2600 * ctx.particles);
        const orb = new Float32Array(m * 4), tilt = new Float32Array(m * 2), cc = new Float32Array(m * 3);
        const r = rng(i + 9);
        for (let j = 0; j < m; j++) { orb.set([rad + (r() - 0.5) * 18, 0.01 + r() * 0.02, r() * 6.28, (r() - 0.5) * 4], j * 4); tilt.set([(r() - 0.5) * 0.05, 0], j * 2); const g = 0.4 + r() * 0.4; cc.set([g, g * 0.95, g * 0.9], j * 3); }
        o.set(orb, tilt, cc);
        this.scene.add(o.points);
      } else {
        const moon = k.id.startsWith('m_');
        const pl = new Planet(ctx.u, moon ? 5 : 9, moon
          ? { ocean: '#3a3a40', land: '#77787f', land2: '#a0a0a8', lights: '#ffd7a0', atmo: '#9090a0', clouds: 0, sea: 0.2, ice: 1.2, seed: 7 }
          : { ocean: k.id === 'p_home' ? '#0a2a4a' : '#3a1a10', land: k.id === 'p_home' ? '#2a5a3a' : '#6a3a2a', land2: '#8a7a5a', lights: '#ffcf7a', atmo: k.color, clouds: 0.4, sea: k.id === 'p_home' ? 0.5 : 0.3, seed: i + 2 }, Math.min(ctx.detail, 0.5), new THREE.Vector3(-1, 0, 0));
        pl.group.position.copy(p);
        this.scene.add(pl.group);
        this.orbiters.push({ g: pl.group, r: rad, a, speed: 0.02 / (1 + i), m: null as unknown as Marker });
      }
      size = 14;
    } else if (L === 'galaxy') {
      p = new THREE.Vector3(k.pos[0] * 290, (i % 2 ? 6 : -6), -k.pos[1] * 290);
      const st = glowSprite(k.color, 40, 1);
      st.position.copy(p);
      this.scene.add(st);
      size = 18;
    } else {
      p = new THREE.Vector3(k.pos[0] * 330, 0, -k.pos[1] * 330);
      if (L === 'multiverse') {
        const bubble = new THREE.Mesh(new THREE.SphereGeometry(52, 40, 24), this.mats[3]!);
        bubble.position.copy(p);
        this.scene.add(bubble);
      }
      const g = galaxy(ctx.u, Math.round(3500 * ctx.particles), L === 'multiverse' ? 36 : 60, 2 + (i % 3), k.color, '#ffffff', i + 21, 1.2);
      g.position.copy(p);
      this.scene.add(g);
      this.spin.push(g);
      size = 30;
    }
    // beacon: light beam + halo + base ring (colour/height follow the state in apply())
    const beam = new THREE.Mesh(beamGeo, beamMaterial(col));
    beam.position.copy(p);
    if (L === 'planet' && p.length() < 90) beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.clone().normalize());
    this.scene.add(beam);
    const halo = glowSprite(k.color, size * 1.6, 0.8);
    halo.position.copy(p);
    this.scene.add(halo);
    const ring = new THREE.Mesh(new THREE.RingGeometry(size * 0.55, size * 0.62, 48), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.6), transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    ring.position.copy(p).add(new THREE.Vector3(0, 0.4, 0));
    if (L === 'planet' && p.length() < 90) ring.lookAt(p.clone().multiplyScalar(2)); else ring.rotation.x = -Math.PI / 2;
    this.scene.add(ring);
    // production complex: the dominant building models of the place
    let field: ModelField | null = null;
    const types: string[] = [];
    if (GROUND.includes(L) || L === 'galaxy' || L === 'system') {
      field = this.field(8, 0);
      const r = rng(k.id.length * 97 + i);
      const scale = GROUND.includes(L) ? (L === 'continent' ? 4.2 : 3.2) : 4;
      const slotsFor = (j: number): SlotXf[] => {
        const out: SlotXf[] = [];
        for (let q = 0; q < 8; q++) {
          const ang = j * 2.1 + q * 0.75 + r() * 0.3, d = size * (0.55 + 0.12 * q);
          const x = p.x + Math.cos(ang) * d, z = p.z + Math.sin(ang) * d;
          const y = this.terrain ? this.terrain.height(x, z) : p.y + (r() - 0.5) * 3;
          out.push({ x, y, z, rot: r() * 6.28, s: 0.8 + r() * 0.3 });
        }
        return out;
      };
      // the actual kinds are set from the snapshot (top building types); reserve 3 typed slots
      for (let j = 0; j < 3; j++) types.push(`${k.id}#${j}`);
      this.pendingSlots.set(k.id, { field, slotsFor, scale });
    }
    return { node: k, p, beam, halo, ring, field, types, size, state: '' };
  }

  private pendingSlots = new Map<string, { field: ModelField; slotsFor: (j: number) => SlotXf[]; scale: number }>();
  private fieldKinds = new Map<string, string>();

  // ---------------------------------------------------------------- state

  apply(s: Snap, first: boolean): void {
    const A = s.atlas;
    if (!A) return;
    const byId = new Map(A.children.map((c) => [c.id, c]));
    let maxV = -Infinity;
    for (const c of A.children) if (c.value > maxV) maxV = c.value;
    const paths: [THREE.Vector3, THREE.Vector3][] = [];
    // hub: the most productive open place (or the centre)
    let hubM: Marker | null = null, hv = -Infinity;
    for (const m of this.markers) { const c = byId.get(m.node.id); if (c?.open && c.value > hv) { hv = c.value; hubM = m; } }
    this.hub.copy(hubM ? hubM.p : new THREE.Vector3());
    for (const m of this.markers) {
      const c = byId.get(m.node.id);
      if (!c) continue;
      this.styleMarker(m, c, maxV);
      // production complexes from the place's dominant buildings
      const pend = this.pendingSlots.get(m.node.id);
      if (pend) {
        const kinds = c.top.slice(0, 3).map((t) => t.kind).join(',');
        if (this.fieldKinds.get(m.node.id) !== kinds) {
          this.fieldKinds.set(m.node.id, kinds);
          // rebuild this marker's field with its current dominant types
          pend.field.dispose();
          pend.field.group.clear();
          c.top.slice(0, 3).forEach((t, j) => pend.field.add({ id: `${m.node.id}#${j}`, kind: t.kind, scale: pend.scale, slots: pend.slotsFor(j) }));
        }
        const counts: Record<string, number> = {};
        c.top.slice(0, 3).forEach((t, j) => { counts[`${m.node.id}#${j}`] = Math.min(8, shownFor(t.n, 8)); });
        pend.field.setCounts(counts, first);
      }
      if (c.open && hubM && m !== hubM && c.value > -Infinity) {
        const w = Math.max(1, Math.min(6, Math.round(1 + (c.value - (maxV - 6)) * 0.8)));
        for (let q = 0; q < w; q++) paths.push([m.p.clone().add(new THREE.Vector3(0, 3, 0)), this.hub.clone().add(new THREE.Vector3(0, 3, 0))]);
      }
    }
    const sig = paths.length + ':' + A.children.map((c) => `${c.open ? 1 : 0}${Math.round(c.value)}`).join('');
    if (sig !== this.sig) { this.sig = sig; this.transport.setPaths(paths, this.ctx.particles); }
    if (this.body) {
      const total = A.children.reduce((a, c) => a + c.units, 0);
      this.body.setLights(Math.min(1.2, 0.05 + Math.log10(1 + total) * 0.22));
      this.body.setGrid(Math.min(0.5, Math.log10(1 + total) * 0.06));
    }
  }

  private styleMarker(m: Marker, c: AtlasChild, maxV: number): void {
    const state = `${c.open}|${c.known}|${c.locked}|${c.scanning}|${Math.round(Math.log10(1 + c.units) * 4)}|${Math.round(c.value - maxV)}`;
    if (state === m.state) return;
    m.state = state;
    const col = new THREE.Color(m.node.color);
    const bm = m.beam.material as THREE.ShaderMaterial;
    const rm = m.ring.material as THREE.MeshBasicMaterial;
    let h: number, a: number;
    if (c.open) {
      const rel = c.value > -Infinity ? Math.max(0, 1 - (maxV - c.value) / 8) : 0.15;
      h = m.size * (1.2 + 3.5 * rel + Math.log10(1 + c.units) * 0.6);
      a = 0.55 + 0.45 * rel;
      bm.uniforms.uC!.value.copy(col);
      rm.color.copy(col).multiplyScalar(1.6);
      m.halo.material.color.copy(col);
      m.halo.material.opacity = 0.9;
    } else if (c.known || c.scanning) {
      h = m.size * (c.scanning ? 2.4 : 1.2);
      a = c.scanning ? 0.8 : 0.35;
      bm.uniforms.uC!.value.set(c.scanning ? '#ffffff' : '#9fb0d0');
      rm.color.set('#9fb0d0');
      m.halo.material.color.set('#9fb0d0');
      m.halo.material.opacity = 0.45;
    } else {
      h = m.size * 0.6;
      a = c.locked ? 0.12 : 0.25;
      bm.uniforms.uC!.value.set('#5a6480');
      rm.color.set('#3a4258');
      m.halo.material.color.set('#3a4258');
      m.halo.material.opacity = c.locked ? 0.15 : 0.3;
    }
    bm.uniforms.uA!.value = a;
    m.beam.scale.set(m.size * 0.08, h, m.size * 0.08);
  }

  override update(dt: number, t: number, cam: THREE.Camera): void {
    super.update(dt, t, cam);
    for (const o of this.orbiters) {
      o.a += dt * o.speed;
      // planets keep their marker positions (markers are what the player taps); spin only
      o.g.rotation.y += dt * 0.05;
    }
    for (const s of this.spin) s.rotation.y += dt * 0.004;
    if (this.body) this.body.group.rotation.y += dt * 0.006;
    for (const m of this.markers) m.ring.rotation.z += dt * 0.3;
  }

  override anchors(): Anchor[] {
    return this.markers.map((m) => {
      const top = m.p.clone();
      if (this.level === 'planet' && m.p.length() < 90) top.add(m.p.clone().normalize().multiplyScalar(m.size * 0.8));
      else top.y += m.size * 0.9;
      return { id: m.node.id, p: top, h: m.size };
    });
  }

  override focusables(): Focusable[] {
    return this.markers.map((m) => ({ id: m.node.id, p: m.p.clone(), h: m.size * 1.4 }));
  }

  override pulse(): void { /* aggregate maps have no pulse effect */ }

  protected override hubPos(): THREE.Vector3 { return this.hub.clone(); }
}
