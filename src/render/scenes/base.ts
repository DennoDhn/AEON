/**
 * Era scene base: every era owns a THREE.Scene with its own sky, lighting,
 * environment reflections, fog, bloom tuning, camera presets and limits.
 */
import * as THREE from 'three';
import { BUILDINGS } from '../../content/buildings';
import type { CamLimits, CamPose } from '../camera';
import { disposeObject, materialSet, type Palette, type SharedUniforms } from '../kit';
import { ModelField } from '../field';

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
}

export interface Ctx {
  u: SharedUniforms;
  detail: number;
  particles: number;
  cap: number;
  shadows: boolean;
  renderer: THREE.WebGLRenderer;
}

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
  private env: THREE.Texture | null = null;
  shownSlots = 0;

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
  }
  pulse(): void { /* optional */ }

  focusables(): Focusable[] {
    const out: Focusable[] = [];
    for (const f of this.fields) out.push(...f.allPositions(200).map((x) => ({ ...x, p: x.p.clone().applyMatrix4(f.group.matrixWorld) })));
    return out;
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
    this.env = pm.fromScene(s, 0.03).texture;
    pm.dispose();
    disposeObject(s);
    this.scene.environment = this.env;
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
    for (const f of this.fields) f.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      // shared model geometries live in the cache; dispose only scene-owned ones
      if (m.geometry && !(o as THREE.InstancedMesh).isInstancedMesh) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    });
    for (const m of this.mats) m.dispose();
    this.env?.dispose();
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
