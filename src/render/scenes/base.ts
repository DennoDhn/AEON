/**
 * Era scene base: every era owns a THREE.Scene with its own sky, lighting,
 * environment reflections, fog, bloom tuning, camera presets and limits.
 */
import * as THREE from 'three';
import { BUILDINGS } from '../../content/buildings';
import type { CamLimits, CamPose } from '../camera';
import { disposeObject, materialSet, type Palette, type SharedUniforms } from '../kit';
import { ModelField, isCachedGeometry } from '../field';
import { Landmark, type LandmarkState } from '../landmark';
import { Streams } from '../fx';
import { Traffic, type Route } from '../traffic';
import { Shrine, type ShrineState } from '../archive';
import type { Level } from '../../content/atlas';

export interface Snap {
  era: number;
  maxEra: number;
  b: Record<string, number>;
  /** log10(1 + total buildings) per era */
  eraPow: number[];
  proj: Record<string, number>;
  colonies: number;
  prestige: number;
  /** log10 of production value per second */
  logV: number;
  /** dev stress multiplier for building counts */
  stress: number;
  /** site being shown (b then holds that site's counts) */
  site?: string;
  /** aggregate map data (atlas scenes) */
  atlas?: AtlasSnap;
  /** visible production flows inside a site */
  flows?: Flow[];
  /** megaprojects standing at this site, with their real build progress */
  landmarks?: LandmarkState[];
  /** operating state per building type at this site (instance colour, see field opColor) */
  ops?: Record<string, [number, number, number]>;
  /** modernisation level per building group at this site */
  levels?: Record<string, number>;
  /** artefact displayed at this site (physical archive, render/archive.ts) */
  shrine?: ShrineState | null;
}

export interface AtlasChild {
  id: string;
  name: string;
  level: Level;
  /** opened (sites) / contains opened sites (aggregates) */
  open: boolean;
  /** explored or discoverable */
  known: boolean;
  /** not yet reachable in this era */
  locked: boolean;
  /** being explored right now */
  scanning: boolean;
  units: number;
  /** log10 production value (−Infinity = none) */
  value: number;
  color: string;
  pos: [number, number];
  /** dominant building models (kind, units) */
  top: { id: string; kind: string; n: number }[];
  /** child holds sites of these scene eras (render hint) */
  scene: number;
}

export interface AtlasSnap { node: string; level: Level; era: number; children: AtlasChild[] }

/** a resource moving between two building groups of a site ('hub' = site centre, 'in'/'out' = transport to other sites) */
export interface Flow { from: string; to: string; color: string; w: number }

export interface Ctx {
  u: SharedUniforms;
  detail: number;
  particles: number;
  cap: number;
  shadows: boolean;
  renderer: THREE.WebGLRenderer;
  /** per-site variation (terrain, layout) */
  variant?: number;
  /** building eras shown in a site view */
  siteEras?: [number, number];
}

export interface Anchor { id: string; p: THREE.Vector3; h: number; n?: number }

export interface Focusable { id: string; p: THREE.Vector3; h: number }

export const BUILDINGS_BY_ERA: { id: string; kind: string; name: string }[][] = Array.from({ length: 13 }, (_, e) => BUILDINGS.filter((b) => b.era === e).map((b) => ({ id: b.id, kind: b.visual, name: b.name })));

export abstract class EraScene {
  scene = new THREE.Scene();
  presets: CamPose[] = [];
  limits: CamLimits = { minDist: 10, maxDist: 200, minPitch: 0.05, maxPitch: 1.4 };
  exposure = 1;
  bloom = { strength: 0.55, radius: 0.55, threshold: 0.86 };
  /** world-space lensing source (black holes) */
  lens: { pos: THREE.Vector3; strength: number; radius: number } | null = null;
  fields: ModelField[] = [];
  mats: THREE.Material[] = [];
  protected ctx!: Ctx;
  private env: THREE.WebGLRenderTarget | null = null;
  shownSlots = 0;
  /** arrival framing: look outward from the centre (bright star / black hole stays behind the camera) */
  protected frameOutward = false;
  /** scenes whose own first preset already shows the districts (or where a frame could cut through a planet) opt out */
  frameArrival = true;

  abstract readonly era: number;
  abstract readonly title: string;

  init(ctx: Ctx): void {
    this.ctx = ctx;
    this.build(ctx);
  }

  protected abstract build(ctx: Ctx): void;
  abstract apply(s: Snap, first: boolean): void;
  update(_dt: number, _t: number, cam: THREE.Camera): void {
    for (const f of this.fields) f.update(_dt, cam);
    this.vehicles?.update(_dt, this.ctx.u.uActivity.value);
    this.shrine?.update(_t);
  }

  /** transport vehicles carrying the site's real resource flows (null until there is a flow) */
  vehicles: Traffic | null = null;
  /** vehicle size relative to the scene's building scale */
  protected trafficSize = 1;
  pulse(): void { /* optional */ }

  /** points of interest for interactive labels (building groups / child places) */
  anchors(): Anchor[] {
    const out: Anchor[] = [];
    for (const f of this.fields) for (const g of f.groups()) out.push({ id: g.id, p: g.p.clone().setY(g.p.y + g.h * 1.15 + 1.5), h: g.h, n: g.shown });
    return out;
  }

  /** where production flows start/end for 'hub' / 'in' / 'out' */
  protected hubPos(): THREE.Vector3 { return new THREE.Vector3(0, 8, 0); }
  protected edgePos(k: number): THREE.Vector3 { const a = 2.4 + k * 0.7; return new THREE.Vector3(Math.cos(a) * 150, 20, Math.sin(a) * 150); }

  private flowFx = new Map<string, Streams>();
  /** show resource flows between building groups (colour per resource) */
  setFlows(flows: Flow[]): void {
    const groups = new Map<string, THREE.Vector3>();
    for (const f of this.fields) for (const g of f.groups()) groups.set(g.id, g.p.clone().setY(g.p.y + g.h * 0.55));
    const pos = (id: string, k: number): THREE.Vector3 | null => id === 'hub' ? this.hubPos() : id === 'in' || id === 'out' ? this.edgePos(k) : groups.get(id) ?? null;
    const byColor = new Map<string, [THREE.Vector3, THREE.Vector3][]>();
    flows.forEach((f, k) => {
      const a = pos(f.from, k), b = pos(f.to, k);
      if (!a || !b || a.distanceTo(b) < 1) return;
      const list = byColor.get(f.color) ?? [];
      for (let i = 0; i < Math.max(1, Math.round(f.w)); i++) list.push([a, b]);
      byColor.set(f.color, list);
    });
    // vehicles: one route per building-to-building (or -hub) flow; edge flows (imports) stay particles only
    const routes: Route[] = [];
    flows.forEach((f, k) => {
      if (f.from === 'in' || f.to === 'out' || f.from === f.to) return;
      const a = pos(f.from, k), b = pos(f.to, k);
      if (a && b && a.distanceTo(b) >= 4) routes.push({ a, b, w: f.w, color: f.color });
    });
    if (routes.length && !this.vehicles && this.mats.length) {
      this.vehicles = new Traffic(this.mats, this.era, this.ctx.detail, this.trafficSize);
      this.scene.add(this.vehicles.group);
    }
    this.vehicles?.setRoutes(routes, Math.min(1, 0.5 + this.ctx.particles * 0.5));
    for (const [c, st] of this.flowFx) if (!byColor.has(c)) { st.setPaths([]); }
    for (const [c, paths] of byColor) {
      let st = this.flowFx.get(c);
      if (!st) {
        st = new Streams(this.ctx.u, { color: c, color2: '#ffffff', size: 0.55, perPath: 4, speed: 0.12, arc: 0.12 });
        this.flowFx.set(c, st);
        this.scene.add(st.points);
      }
      st.setPaths(paths, this.ctx.particles);
    }
  }

  landmarks = new Map<string, Landmark>();
  /** where the k-th megastructure stands (scenes with terrain override the height) */
  protected landmarkPos(k: number, r = 112): THREE.Vector3 {
    const a = -0.7 + k * 0.9;
    return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
  }

  shrine: Shrine | null = null;
  /** show (or remove) the displayed artefact's pavilion */
  setShrine(st: ShrineState | null): void {
    if (!st && !this.shrine) return;
    if (!this.shrine) {
      this.shrine = new Shrine(this.mats, this.ctx.detail);
      this.shrine.group.position.copy(this.landmarkPos(-0.9, 70));
      this.shrine.group.scale.setScalar(this.trafficSize);
      this.scene.add(this.shrine.group);
    }
    this.shrine.set(st);
  }
  setLandmarks(list: LandmarkState[]): void {
    list.forEach((st, k) => {
      let l = this.landmarks.get(st.id);
      if (!l) {
        l = new Landmark(st.id, this.mats, this.ctx.u, this.ctx.detail, this.landmarkColor());
        l.group.position.copy(this.landmarkPos(k));
        l.group.rotation.y = -Math.atan2(l.group.position.z, l.group.position.x) + Math.PI / 2;
        this.landmarks.set(st.id, l);
        this.scene.add(l.group);
      }
      l.set(st);
    });
  }
  protected landmarkColor(): THREE.ColorRepresentation { return '#7cf7ff'; }

  focusables(): Focusable[] {
    const out: Focusable[] = [];
    for (const l of this.landmarks.values()) out.push({ id: l.id, p: l.group.position.clone().setY(l.group.position.y + l.height * 0.45), h: l.height });
    if (this.shrine?.group.visible) out.push({ id: 'shrine', p: this.shrine.group.position.clone().setY(this.shrine.group.position.y + 6 * this.trafficSize), h: this.shrine.height * this.trafficSize });
    for (const f of this.fields) out.push(...f.allPositions(200).map((x) => ({ ...x, p: x.p.clone().applyMatrix4(f.group.matrixWorld) })));
    return out;
  }

  /**
   * Camera pose that shows the player's largest building district at a readable
   * size (Phase V: on arrival the facilities are in view, not an empty overview).
   * Null when nothing is built here yet.
   */
  fieldFrame(aspect = 1): CamPose | null {
    this.scene.updateMatrixWorld(true);
    let best: { id: string; shown: number; f: ModelField } | null = null;
    for (const f of this.fields) for (const g of f.groups()) if (!best || g.shown > best.shown) best = { id: g.id, shown: g.shown, f };
    if (!best) return null;
    const all = best.f.allPositions(400).filter((x) => x.id === best!.id).map((x) => ({ p: x.p.clone().applyMatrix4(best!.f.group.matrixWorld), h: x.h }));
    if (!all.length) return null;
    // a local cluster around the first instance (a ring of districts would otherwise centre on the void)
    const a0 = all[0]!.p;
    const pts = [...all].sort((x, y) => x.p.distanceToSquared(a0) - y.p.distanceToSquared(a0)).slice(0, 14);
    const c = new THREE.Vector3();
    let hMax = 0;
    for (const x of pts) { c.add(x.p); hMax = Math.max(hMax, x.h); }
    c.divideScalar(pts.length);
    let r = 0;
    for (const x of pts) r = Math.max(r, x.p.distanceTo(c));
    const base = this.presets[0];
    const portrait = aspect < 1 ? 1 / Math.sqrt(Math.max(0.35, aspect)) : 1;
    const dist = Math.min(base?.dist ?? 120, Math.max(this.limits.minDist * 1.15, (r * 1.7 + hMax * 3.2 + 6) * portrait));
    // camera outside the district looking towards the centre (landmark in the background), or the reverse
    const far = Math.hypot(c.x, c.z) > 5;
    const yaw = !far ? (base?.yaw ?? 0.8) + 0.35 : this.frameOutward ? Math.atan2(-c.z, -c.x) + 0.25 : Math.atan2(c.z, c.x) + 0.45;
    // looking outward the camera stands between centre and district: never at or behind the centre
    const d2 = far && this.frameOutward ? Math.max(this.limits.minDist, Math.min(dist, Math.hypot(c.x, c.z) * 0.55)) : dist;
    return { name: 'Anlagen', target: [c.x, c.y + hMax * 0.35, c.z], dist: d2, yaw, pitch: Math.max(0.3, Math.min(0.62, this.limits.maxPitch)) };
  }

  protected materials(p: Palette): THREE.Material[] {
    this.mats = materialSet(this.ctx.u, p);
    return this.mats;
  }

  protected field(cap: number, lodDist = 70): ModelField {
    const f = new ModelField(this.mats, this.ctx.detail, cap, lodDist, this.ctx.shadows);
    this.fields.push(f);
    this.scene.add(f.group);
    return f;
  }

  /** counts for a set of building ids (with dev stress multiplier) */
  protected counts(s: Snap, ids: string[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const id of ids) out[id] = Math.floor((s.b[id] ?? 0) * s.stress);
    return out;
  }

  /** PMREM environment from a tiny gradient scene: metal parts pick up the era's light */
  protected environment(top: THREE.ColorRepresentation, horizon: THREE.ColorRepresentation, bottom: THREE.ColorRepresentation, key: THREE.ColorRepresentation, intensity = 1): void {
    const s = new THREE.Scene();
    const g = new THREE.SphereGeometry(10, 32, 16);
    const col = new Float32Array(g.attributes.position!.count * 3);
    const T = new THREE.Color(top), H = new THREE.Color(horizon), B = new THREE.Color(bottom), c = new THREE.Color();
    for (let i = 0; i < g.attributes.position!.count; i++) {
      const y = g.attributes.position!.getY(i) / 10;
      if (y > 0) c.copy(H).lerp(T, Math.pow(y, 0.6)); else c.copy(H).lerp(B, Math.pow(-y, 0.5));
      col.set([c.r * intensity, c.g * intensity, c.b * intensity], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const k = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(key).multiplyScalar(4), side: THREE.DoubleSide }));
    k.position.set(4, 6, 3);
    k.lookAt(0, 0, 0);
    s.add(k);
    const pm = new THREE.PMREMGenerator(this.ctx.renderer);
    // keep the render target itself: its texture is only freed through renderTarget.dispose()
    this.env?.dispose();
    this.env = pm.fromScene(s, 0.03);
    pm.dispose();
    disposeObject(s);
    this.scene.environment = this.env.texture;
  }

  setPixelRatio(pr: number): void {
    this.scene.traverse((o) => {
      const m = (o as THREE.Points).material as THREE.ShaderMaterial | undefined;
      if ((o as THREE.Points).isPoints && m?.uniforms?.uPr) m.uniforms.uPr.value = pr;
    });
  }

  stats(): { objects: number; instances: number } {
    let objects = 0;
    this.scene.traverse(() => objects++);
    return { objects, instances: this.fields.reduce((a, f) => a + f.totalShown(), 0) };
  }

  dispose(): void {
    this.vehicles?.dispose();
    this.vehicles = null;
    for (const f of this.fields) f.dispose();
    for (const l of this.landmarks.values()) l.dispose();
    this.shrine?.dispose();
    this.shrine = null;
    // textures a material owns (maps, shader uniforms); render-target textures belong to the pipeline
    const freeTex = (v: unknown) => { const t = v as THREE.Texture | null; if (t && t.isTexture && !(t as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) t.dispose(); };
    const freeMat = (x: THREE.Material) => {
      for (const v of Object.values(x)) freeTex(v);
      const u = (x as THREE.ShaderMaterial).uniforms;
      if (u) for (const k of Object.keys(u)) freeTex(u[k]?.value);
      x.dispose();
    };
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      // shared model geometries live in the cache; dispose only scene-owned ones
      if (m.geometry && !isCachedGeometry(m.geometry)) m.geometry.dispose();
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(freeMat); else if (mat) freeMat(mat);
      const l = o as THREE.DirectionalLight;
      if (l.isLight && l.shadow) l.shadow.dispose();
    });
    for (const m of this.mats) freeMat(m);
    this.env?.dispose();
    this.env = null;
    this.scene.clear();
  }
}

/** standard light rig: hemisphere fill + key light (optionally shadow casting) */
export function lightRig(scene: THREE.Scene, sky: THREE.ColorRepresentation, ground: THREE.ColorRepresentation, key: THREE.ColorRepresentation, keyI: number, dir: [number, number, number], shadows: boolean, shadowSize = 90): THREE.DirectionalLight {
  scene.add(new THREE.HemisphereLight(sky, ground, 0.55));
  const d = new THREE.DirectionalLight(key, keyI);
  d.position.set(...dir).multiplyScalar(100);
  if (shadows) {
    d.castShadow = true;
    d.shadow.mapSize.set(2048, 2048);
    const c = d.shadow.camera;
    c.left = -shadowSize; c.right = shadowSize; c.top = shadowSize; c.bottom = -shadowSize; c.near = 10; c.far = 320;
    d.shadow.bias = -0.0006;
    d.shadow.normalBias = 0.04;
  }
  scene.add(d);
  scene.add(d.target);
  return d;
}

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
