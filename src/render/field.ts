/**
 * Instanced building fields: one InstancedMesh per building type, placed on
 * precomputed slots. Owned counts map to visible instances through an
 * aggregation curve (1:1 for small counts, logarithmic beyond), and huge
 * counts additionally scale the structures up, so a billion machines look
 * mightier than a thousand. New instances grow in with an eased animation.
 * Two geometric detail levels (LOD) are swapped by camera distance.
 */
import * as THREE from 'three';
import { buildModel } from './models';
import { rng } from './kit';

export interface SlotXf { x: number; y: number; z: number; rot: number; s: number; tilt?: number; q?: THREE.Quaternion }

export interface FieldType {
  id: string;
  kind: string;
  scale: number;
  slots: SlotXf[];
}

const geoCache = new Map<string, THREE.BufferGeometry>();
export function modelGeometry(kind: string, detail: number): THREE.BufferGeometry {
  const key = `${kind}@${detail}`;
  let g = geoCache.get(key);
  if (!g) { g = buildModel(kind, detail); geoCache.set(key, g); }
  return g;
}
/** half-width of a model's footprint */
export function footprint(kind: string): number {
  const bb = modelGeometry(kind, 0.3).boundingBox!;
  return Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2;
}
/** shared model geometry from the cache (owned by no scene, freed by clearGeometryCache) */
export function isCachedGeometry(g: THREE.BufferGeometry): boolean {
  for (const c of geoCache.values()) if (c === g) return true;
  return false;
}
export function clearGeometryCache(): void {
  for (const g of geoCache.values()) g.dispose();
  geoCache.clear();
}

/** visible instances for an owned count */
export function shownFor(n: number, cap: number): number {
  if (n <= 0) return 0;
  const v = n <= 10 ? n : 10 + 7 * Math.log2(n / 10);
  return Math.max(1, Math.min(cap, Math.round(v)));
}

/** extra size for very large counts (aggregated power) */
export function boostFor(n: number): number {
  return 1 + Math.min(0.9, 0.09 * Math.max(0, Math.log10(Math.max(1, n)) - 1.3));
}

/** seconds a new structure takes to rise out of its scaffold */
export const BUILD_TIME = 3.2;

/** draw only the parts up to stage k (0..5; 6 = all, incl. the construction scaffold) */
function applyCut(g: THREE.BufferGeometry, k: number): void {
  const cuts = g.userData.stageCut as number[][] | undefined;
  if (!cuts) return;
  g.groups.forEach((gr, i) => { const c = cuts[i]; if (c) gr.count = c[k]!; });
}

/** a per-mesh view of a cached model geometry with its own per-instance attribute (level, construction) */
function instancedView(src: THREE.BufferGeometry, n: number): { g: THREE.BufferGeometry; inst: THREE.InstancedBufferAttribute } {
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
  for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.boundingBox = src.boundingBox;
  g.boundingSphere = src.boundingSphere;
  g.userData.stageCut = src.userData.stageCut;
  const inst = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
  inst.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aInst', inst);
  return { g, inst };
}

interface Entry {
  t: FieldType;
  hi: THREE.InstancedMesh;
  lo: THREE.InstancedMesh | null;
  hiInst: THREE.InstancedBufferAttribute;
  loInst: THREE.InstancedBufferAttribute | null;
  /** modernisation level of this building group (visible upgrade parts) */
  level: number;
  /** stage prefix currently drawn (see applyCut), -1 = not yet applied */
  cut: number;
  shown: number;
  boost: number;
  born: Float32Array;
  dirty: boolean;
  farMask: Uint8Array;
  /** operating-state colour currently applied */
  op: string;
}

const WHITE = new THREE.Color(1, 1, 1);
const OPC = new THREE.Color();

/** operating state → instance colour (green channel encodes the animation activity, see kit instAct) */
export function opColor(state: 'off' | 'short' | 'eco' | 'over' | 'ok', eff = 1): [number, number, number] {
  const g = (act: number) => 0.4 + 0.6 * act;
  switch (state) {
    case 'off': return [0.24, g(0), 0.32];
    case 'short': { const a = Math.max(0.15, Math.min(1, eff)); return [1.05, g(a), g(a) * 0.92]; }
    case 'eco': return [0.8, g(0.7), 0.95];
    case 'over': return [1.3, g(1.45), 1.05];
    default: return [1, 1, 1];
  }
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

export class ModelField {
  group = new THREE.Group();
  private entries: Entry[] = [];
  private time = 0;
  private lodTimer = 0;
  constructor(private mats: THREE.Material[], private detail: number, private cap: number, private lodDist = 70, private shadows = false) {}

  add(t: FieldType): void {
    const n = Math.min(this.cap, t.slots.length);
    const hv = instancedView(modelGeometry(t.kind, this.detail), n);
    const hi = new THREE.InstancedMesh(hv.g, this.mats, n);
    hi.count = 0;
    hi.frustumCulled = false;
    hi.castShadow = this.shadows;
    hi.receiveShadow = this.shadows;
    for (let i = 0; i < n; i++) hi.setColorAt(i, WHITE); // colour attribute from the start: no recompile later
    this.group.add(hi);
    let lo: THREE.InstancedMesh | null = null;
    let lv: ReturnType<typeof instancedView> | null = null;
    if (this.detail >= 0.66 && this.lodDist > 0) {
      lv = instancedView(modelGeometry(t.kind, 0.3), n);
      lo = new THREE.InstancedMesh(lv.g, this.mats, n);
      lo.count = 0;
      lo.frustumCulled = false;
      for (let i = 0; i < n; i++) lo.setColorAt(i, WHITE);
      this.group.add(lo);
    }
    this.entries.push({ t, hi, lo, hiInst: hv.inst, loInst: lv?.inst ?? null, level: 0, cut: -1, shown: 0, boost: 1, born: new Float32Array(n).fill(-99), dirty: true, farMask: new Uint8Array(n), op: '1,1,1' });
  }

  setCounts(counts: Record<string, number>, instant = false): void {
    for (const e of this.entries) {
      const n = counts[e.t.id] ?? 0;
      const shown = shownFor(n, Math.min(this.cap, e.t.slots.length));
      const boost = boostFor(n);
      if (shown !== e.shown || Math.abs(boost - e.boost) > 0.005) {
        for (let i = e.shown; i < shown; i++) e.born[i] = instant ? -99 : this.time + (i - e.shown) * 0.12;
        e.shown = shown;
        e.boost = boost;
        e.dirty = true;
      }
    }
  }

  /** modernisation level per building type: upgrade parts of the models appear from their stage on */
  setLevels(levels: Record<string, number>): void {
    for (const e of this.entries) {
      const l = levels[e.t.id] ?? 0;
      if (l !== e.level) { e.level = l; e.dirty = true; }
    }
  }

  /** live operating state per building type (colour tint + animation speed of every copy) */
  setOps(ops: Record<string, [number, number, number]>): void {
    for (const e of this.entries) {
      const c = ops[e.t.id] ?? [1, 1, 1];
      const k = c.map((v) => v.toFixed(2)).join(',');
      if (k === e.op) continue;
      e.op = k;
      OPC.setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);
      for (const m of e.lo ? [e.hi, e.lo] : [e.hi]) {
        const n = m.instanceMatrix.count;
        for (let i = 0; i < n; i++) m.setColorAt(i, OPC);
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
  }

  /** world positions of visible instances of one type (for particle emitters / streams) */
  positions(id: string, max = 999): THREE.Vector3[] {
    const e = this.entries.find((x) => x.t.id === id);
    if (!e) return [];
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < Math.min(e.shown, max); i++) {
      const s = e.t.slots[i]!;
      out.push(new THREE.Vector3(s.x, s.y, s.z).applyMatrix4(this.group.matrixWorld));
    }
    return out;
  }

  allPositions(max = 400): { id: string; p: THREE.Vector3; h: number }[] {
    const out: { id: string; p: THREE.Vector3; h: number }[] = [];
    for (const e of this.entries) for (let i = 0; i < e.shown && out.length < max; i++) {
      const s = e.t.slots[i]!;
      out.push({ id: e.t.id, p: new THREE.Vector3(s.x, s.y, s.z), h: (e.hi.geometry.boundingBox?.max.y ?? 2) * s.s * e.t.scale * e.boost });
    }
    return out;
  }

  totalShown(): number { return this.entries.reduce((a, e) => a + e.shown, 0); }

  /** types with visible instances and the centroid / top height of their district */
  groups(): { id: string; p: THREE.Vector3; h: number; shown: number }[] {
    const out: { id: string; p: THREE.Vector3; h: number; shown: number }[] = [];
    for (const e of this.entries) {
      if (!e.shown) continue;
      const c = new THREE.Vector3();
      let h = 0;
      for (let i = 0; i < e.shown; i++) { const s = e.t.slots[i]!; c.x += s.x; c.y += s.y; c.z += s.z; h = Math.max(h, (e.hi.geometry.boundingBox?.max.y ?? 2) * s.s * e.t.scale * e.boost); }
      c.divideScalar(e.shown).applyMatrix4(this.group.matrixWorld);
      out.push({ id: e.t.id, p: c, h, shown: e.shown });
    }
    return out;
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    this.lodTimer -= dt;
    const lodNow = this.lodTimer <= 0;
    if (lodNow) this.lodTimer = 0.5;
    const camPos = camera.position;
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const localCam = camPos.clone().applyMatrix4(inv);
    for (const e of this.entries) {
      let animating = false;
      if (lodNow && e.lo) {
        for (let i = 0; i < e.shown; i++) {
          const s = e.t.slots[i]!;
          const far = Math.hypot(s.x - localCam.x, s.y - localCam.y, s.z - localCam.z) > this.lodDist * e.t.scale ? 1 : 0;
          if (far !== e.farMask[i]) { e.farMask[i] = far; e.dirty = true; }
        }
      }
      for (let i = 0; i < e.shown; i++) if (this.time - e.born[i]! < BUILD_TIME) { animating = true; break; }
      const k = animating ? 6 : Math.max(0, Math.min(5, Math.floor(e.level)));
      if (k !== e.cut) { e.cut = k; applyCut(e.hi.geometry, k); if (e.lo) applyCut(e.lo.geometry, k); }
      if (!e.dirty && !animating) continue;
      e.dirty = false;
      let nh = 0, nl = 0;
      for (let i = 0; i < e.shown; i++) {
        const s = e.t.slots[i]!;
        const age = this.time - e.born[i]!;
        // a short pop of the foundation, then the structure rises inside its scaffold
        const g = age >= 0.5 ? 1 : age <= 0 ? 0.0001 : easeOutBack(age / 0.5);
        const rem = age >= BUILD_TIME ? 0 : age <= 0 ? 1 : 1 - age / BUILD_TIME;
        const sc = s.s * e.t.scale * e.boost * g;
        if (s.q) Q.copy(s.q); else { E.set(s.tilt ?? 0, s.rot, 0); Q.setFromEuler(E); }
        P.set(s.x, s.y - (s.q ? 0 : (1 - Math.min(1, g)) * 0.6), s.z);
        S.set(sc, sc, sc);
        M.compose(P, Q, S);
        if (e.lo && e.farMask[i]) { e.loInst!.setXY(nl, e.level, rem); e.lo.setMatrixAt(nl++, M); } else { e.hiInst.setXY(nh, e.level, rem); e.hi.setMatrixAt(nh++, M); }
      }
      e.hi.count = nh;
      e.hi.instanceMatrix.needsUpdate = true;
      e.hiInst.needsUpdate = true;
      if (e.lo) { e.lo.count = nl; e.lo.instanceMatrix.needsUpdate = true; e.loInst!.needsUpdate = true; }
    }
  }

  dispose(): void {
    // the views only own their per-instance attribute; the shared model geometry stays cached
    const release = (g: THREE.BufferGeometry) => {
      for (const k of Object.keys(g.attributes)) if (k !== 'aInst') g.deleteAttribute(k);
      g.dispose(); // frees only aInst and the view's vertex-array state
    };
    for (const e of this.entries) { e.hi.dispose(); e.lo?.dispose(); release(e.hi.geometry); if (e.lo) release(e.lo.geometry); }
    this.entries = [];
  }
}

function easeOutBack(x: number): number {
  const c1 = 1.4, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

// ------------------------------------------------------------------ layouts

/**
 * District layout for surface scenes: each building type gets its own sector
 * (a district), slots are filled from the inside out, ground height from the
 * terrain. Candidate points come from a jittered spiral with minimum spacing.
 */
export function districtLayout(types: { id: string; kind: string; scale: number; foot?: number }[], opts: { rMin: number; rMax: number; cap: number; seed: number; height: (x: number, z: number) => number; avoid?: (x: number, z: number) => boolean; placed?: { x: number; z: number; rad: number }[]; sectorOffset?: number }): FieldType[] {
  const r = rng(opts.seed);
  const n = types.length;
  const out: FieldType[] = [];
  const placed = opts.placed ?? [];
  const sector = (Math.PI * 2) / Math.max(1, n);
  types.forEach((t, ti) => {
    const slots: SlotXf[] = [];
    const a0 = ti * sector + r() * 0.2 + (opts.sectorOffset ?? 0);
    const foot = (t.foot ?? footprint(t.kind)) * t.scale;
    let tries = 0;
    let ring = opts.rMin;
    while (slots.length < opts.cap && tries < opts.cap * 40) {
      tries++;
      const a = a0 + (r() * 0.9 + 0.05) * sector;
      const d = ring + r() * foot * 1.6;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (d > opts.rMax) break;
      if (opts.avoid?.(x, z)) { ring += foot * 0.15; continue; }
      let ok = true;
      for (const p of placed) if (Math.hypot(p.x - x, p.z - z) < (p.rad + foot) * 0.95) { ok = false; break; }
      if (!ok) { if (tries % 12 === 0) ring += foot * 0.35; continue; }
      placed.push({ x, z, rad: foot });
      const y = Math.min(opts.height(x, z), opts.height(x + foot * 0.4, z), opts.height(x - foot * 0.4, z), opts.height(x, z + foot * 0.4), opts.height(x, z - foot * 0.4));
      slots.push({ x, y, z, rot: Math.round(r() * 8) * (Math.PI / 4) + (r() - 0.5) * 0.2, s: 0.85 + r() * 0.3 });
    }
    out.push({ id: t.id, kind: t.kind, scale: t.scale, slots });
  });
  return out;
}

/** Orbital layout: slots on inclined rings around a centre. */
export function orbitLayout(types: { id: string; kind: string; scale: number }[], opts: { r0: number; r1: number; cap: number; seed: number; flat?: number; y?: number }): FieldType[] {
  const r = rng(opts.seed);
  return types.map((t, ti) => {
    const slots: SlotXf[] = [];
    const rad = opts.r0 + (opts.r1 - opts.r0) * (ti / Math.max(1, types.length - 1));
    const inc = (r() - 0.5) * (opts.flat ?? 0.5);
    const node = r() * Math.PI * 2;
    for (let i = 0; i < opts.cap; i++) {
      const a = node + (i * 2.39996) + r() * 0.2;
      const rr = rad * (1 + (r() - 0.5) * 0.12);
      const x0 = Math.cos(a) * rr, z0 = Math.sin(a) * rr;
      const y0 = (r() - 0.5) * rad * 0.06 + (opts.y ?? 0);
      const y = y0 * Math.cos(inc) - z0 * Math.sin(inc);
      const z = y0 * Math.sin(inc) + z0 * Math.cos(inc);
      slots.push({ x: x0, y, z, rot: -a + Math.PI / 2, s: 0.8 + r() * 0.4 });
    }
    return { id: t.id, kind: t.kind, scale: t.scale, slots };
  });
}

/** Constellation layout: clusters floating in 3D around anchors (abstract eras). */
export function clusterLayout(types: { id: string; kind: string; scale: number }[], anchors: THREE.Vector3[], opts: { spread: number; cap: number; seed: number; flatY?: number }): FieldType[] {
  const r = rng(opts.seed);
  return types.map((t, ti) => {
    const a = anchors[ti % anchors.length]!;
    const slots: SlotXf[] = [];
    for (let i = 0; i < opts.cap; i++) {
      const k = Math.sqrt(i + 1) * opts.spread * 0.55;
      const ang = i * 2.39996 + ti;
      slots.push({ x: a.x + Math.cos(ang) * k, y: a.y + (r() - 0.5) * opts.spread * (opts.flatY ?? 0.3), z: a.z + Math.sin(ang) * k, rot: r() * Math.PI * 2, s: 0.8 + r() * 0.4 });
    }
    return { id: t.id, kind: t.kind, scale: t.scale, slots };
  });
}
