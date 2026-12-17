/**
 * Procedural modelling kit.
 *
 * Every building model is assembled from parts. Each part sits in a material
 * slot (hull, metal, glow, glass, accent glow, windowed hull) and can carry
 * its own animation (spin around a pivot on one axis, bobbing). The parts are
 * merged into ONE BufferGeometry with one draw group per slot, so a model
 * rendered with an InstancedMesh costs at most one draw call per slot, however
 * many copies stand in the world. Animation runs entirely in the vertex
 * shader (no per-frame CPU work), with a per-instance phase derived from the
 * instance position so that copies do not move in lockstep.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const SLOT = { hull: 0, metal: 1, glow: 2, glass: 3, accent: 4, win: 5 } as const;
export type Slot = keyof typeof SLOT;
export const SLOT_COUNT = 6;

export interface Anim {
  /** 'y' | 'x' | 'z' spin axis (object space) */
  axis?: 'x' | 'y' | 'z';
  /** radians per second */
  speed?: number;
  /** pivot of the rotation (object space) */
  pivot?: [number, number, number];
  /** vertical bobbing amplitude / speed */
  bob?: number;
  bobSpeed?: number;
}

export interface Xf {
  p?: [number, number, number];
  r?: [number, number, number];
  s?: number | [number, number, number];
}

const AXIS = { y: 1, x: 2, z: 3 } as const;

/** Collects parts and bakes them into one grouped, animated geometry. */
export class ModelBuilder {
  private parts: { slot: number; g: THREE.BufferGeometry; stage: number }[] = [];
  constructor(public detail = 1) {}

  /** segments scaled by detail level (LOD) */
  seg(n: number): number {
    return Math.max(3, Math.round(n * (this.detail >= 1 ? 1 : this.detail > 0.5 ? 0.66 : 0.45)));
  }

  /**
   * @param stage 0: always; k (1..5): only from modernisation level k on (visible upgrades);
   *              -1: construction scaffold (only while the instance is being built)
   */
  add(slot: Slot, geom: THREE.BufferGeometry, xf: Xf = {}, anim?: Anim, stage = 0): this {
    let g = geom.index ? geom.toNonIndexed() : geom.clone();
    geom.dispose();
    g.deleteAttribute('uv');
    g.deleteAttribute('uv1');
    const m = new THREE.Matrix4();
    const s = xf.s === undefined ? [1, 1, 1] : typeof xf.s === 'number' ? [xf.s, xf.s, xf.s] : xf.s;
    m.compose(new THREE.Vector3(...(xf.p ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(xf.r ?? [0, 0, 0]))), new THREE.Vector3(s[0], s[1], s[2]));
    g.applyMatrix4(m);
    const n = g.getAttribute('position').count;
    const a = new Float32Array(n * 4);
    const pv = new Float32Array(n * 3);
    if (anim) {
      const ax = anim.axis ? AXIS[anim.axis] : 0;
      const piv = anim.pivot ?? (xf.p ?? [0, 0, 0]);
      for (let i = 0; i < n; i++) {
        a[i * 4] = anim.speed ? ax : 0;
        a[i * 4 + 1] = anim.speed ?? 0;
        a[i * 4 + 2] = anim.bob ?? 0;
        a[i * 4 + 3] = anim.bobSpeed ?? 1;
        pv[i * 3] = piv[0]; pv[i * 3 + 1] = piv[1]; pv[i * 3 + 2] = piv[2];
      }
    }
    g.setAttribute('aAnim', new THREE.BufferAttribute(a, 4));
    g.setAttribute('aPivot', new THREE.BufferAttribute(pv, 3));
    g.setAttribute('aStage', new THREE.BufferAttribute(new Float32Array(n).fill(stage), 1));
    this.parts.push({ slot: SLOT[slot], g, stage });
    return this;
  }

  /** current bounds of all parts added so far */
  bounds(): THREE.Box3 {
    const box = new THREE.Box3();
    for (const p of this.parts) { p.g.computeBoundingBox(); box.union(p.g.boundingBox!); }
    return box;
  }

  /**
   * Generic construction scaffold around the model's bounding box: corner
   * poles, ring braces and a slewing crane jib (only visible while building).
   */
  private scaffold(): void {
    if (!this.parts.length || this.detail < 0.5) return;
    const box = new THREE.Box3();
    for (const p of this.parts) { p.g.computeBoundingBox(); box.union(p.g.boundingBox!); }
    const w = Math.max(0.6, (box.max.x - box.min.x) / 2 + 0.25), d = Math.max(0.6, (box.max.z - box.min.z) / 2 + 0.25);
    const cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2;
    const H = Math.max(1, Math.min(8, box.max.y)) + 0.4;
    for (const [x, z] of [[-w, -d], [w, -d], [w, d], [-w, d]] as const) this.add('metal', G.box(0.06, H, 0.06), { p: [cx + x, H / 2, cz + z] }, undefined, -1);
    for (let k = 1; k <= 3; k++) {
      const y = (k / 3.3) * H;
      this.add('metal', G.box(w * 2, 0.05, 0.05), { p: [cx, y, cz - d] }, undefined, -1);
      this.add('metal', G.box(w * 2, 0.05, 0.05), { p: [cx, y, cz + d] }, undefined, -1);
      this.add('metal', G.box(0.05, 0.05, d * 2), { p: [cx - w, y, cz] }, undefined, -1);
      this.add('metal', G.box(0.05, 0.05, d * 2), { p: [cx + w, y, cz] }, undefined, -1);
    }
    // tower crane at one corner: mast, slewing jib with counterweight and a warning light
    const mx = cx + w + 0.35, mz = cz - d - 0.35, top = H + 1.2;
    this.add('metal', G.box(0.14, top, 0.14), { p: [mx, top / 2, mz] }, undefined, -1);
    const jib = { axis: 'y' as const, speed: 0.5, pivot: [mx, top, mz] as [number, number, number] };
    this.add('accent', G.box(w * 2.4, 0.1, 0.1), { p: [mx - w * 1.2 + 0.4, top, mz] }, jib, -1);
    this.add('metal', G.box(0.35, 0.25, 0.25), { p: [mx + 0.55, top - 0.05, mz] }, jib, -1);
    this.add('glow', G.box(0.1, 0.1, 0.1), { p: [mx, top + 0.15, mz] }, undefined, -1);
  }

  /** @param scaffold add the construction scaffold (only building models are ever under construction) */
  build(scaffold = false): THREE.BufferGeometry {
    // the model's own bounds (footprint, label height) exclude the temporary scaffold
    const own = new THREE.Box3();
    for (const p of this.parts) { p.g.computeBoundingBox(); own.union(p.g.boundingBox!); }
    if (scaffold) this.scaffold();
    // within a material group: base parts, then upgrade stages 1..5, then the scaffold – so a mesh
    // can draw only the prefix it needs (stageCut) instead of collapsing hidden parts in the shader
    const order = (st: number) => (st < 0 ? 6 : st);
    this.parts.sort((a, b) => a.slot - b.slot || order(a.stage) - order(b.stage));
    const merged = mergeGeometries(this.parts.map((p) => p.g), false);
    if (!merged) throw new Error('model merge failed');
    merged.clearGroups();
    const cuts: number[][] = [];
    let start = 0;
    let i = 0;
    while (i < this.parts.length) {
      const slot = this.parts[i]!.slot;
      let count = 0;
      const cut = [0, 0, 0, 0, 0, 0, 0];
      while (i < this.parts.length && this.parts[i]!.slot === slot) {
        const p = this.parts[i]!;
        count += p.g.getAttribute('position').count;
        for (let k = order(p.stage); k <= 6; k++) cut[k] = count;
        i++;
      }
      merged.addGroup(start, count, slot);
      cuts.push(cut);
      start += count;
    }
    /** per group: vertices to draw up to stage k (index 0..5), index 6 = everything incl. scaffold */
    merged.userData.stageCut = cuts;
    for (const p of this.parts) p.g.dispose();
    this.parts = [];
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    if (!own.isEmpty()) merged.boundingBox = own;
    return merged;
  }
}

// ------------------------------------------------------------------ shapes

export const G = {
  box: (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d),
  /** box with chamfered vertical edges and top: catches highlights, never reads as a plain cube */
  chamfer(w: number, h: number, d: number, c = 0.08): THREE.BufferGeometry {
    const s = new THREE.Shape();
    const x = w / 2 - c, z = d / 2 - c;
    s.moveTo(-x, -z - c); s.lineTo(x, -z - c); s.lineTo(x + c, -z); s.lineTo(x + c, z); s.lineTo(x, z + c); s.lineTo(-x, z + c); s.lineTo(-x - c, z); s.lineTo(-x - c, -z); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: h - c * 2, bevelEnabled: true, bevelThickness: c, bevelSize: c * 0.6, bevelSegments: 1, curveSegments: 1 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, c, 0);
    g.translate(0, -h / 2, 0);
    return g;
  },
  cyl: (rt: number, rb: number, h: number, seg = 16, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open),
  sphere: (r: number, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h),
  hemi: (r: number, w = 16, h = 8) => new THREE.SphereGeometry(r, w, h, 0, Math.PI * 2, 0, Math.PI / 2),
  torus: (R: number, r: number, rs = 8, ts = 32, arc = Math.PI * 2) => new THREE.TorusGeometry(R, r, rs, ts, arc),
  ico: (r: number, d = 0) => new THREE.IcosahedronGeometry(r, d),
  octa: (r: number) => new THREE.OctahedronGeometry(r, 0),
  dodeca: (r: number) => new THREE.DodecahedronGeometry(r, 0),
  cone: (r: number, h: number, seg = 12) => new THREE.ConeGeometry(r, h, seg),
  /** surface of revolution from [radius, y] pairs */
  lathe: (pts: [number, number][], seg = 20) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y)), seg),
  /** tube along a polyline / smooth curve */
  tube(pts: [number, number, number][], r: number, seg = 24, rs = 6, smooth = true): THREE.BufferGeometry {
    const v = pts.map((p) => new THREE.Vector3(...p));
    const curve = smooth ? new THREE.CatmullRomCurve3(v, false, 'centripetal') : new THREE.CurvePath<THREE.Vector3>();
    if (!smooth) for (let i = 0; i < v.length - 1; i++) (curve as THREE.CurvePath<THREE.Vector3>).add(new THREE.LineCurve3(v[i]!, v[i + 1]!));
    return new THREE.TubeGeometry(curve as THREE.Curve<THREE.Vector3>, seg, r, rs, false);
  },
  /** hyperbolic cooling tower */
  hyperboloid(rb: number, rw: number, rt: number, h: number, seg = 20): THREE.BufferGeometry {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const y = t * h;
      const waist = 0.65;
      const r = t < waist ? rb + (rw - rb) * Math.sin((t / waist) * Math.PI / 2) : rw + (rt - rw) * Math.pow((t - waist) / (1 - waist), 1.6);
      pts.push([r, y]);
    }
    return G.lathe(pts, seg);
  },
  /** extruded polygon prism (n-gon), flat-shaded */
  prism(n: number, r: number, h: number): THREE.BufferGeometry {
    return new THREE.CylinderGeometry(r, r, h, n, 1);
  },
  /** sawtooth factory roof as one extruded profile */
  sawRoof(w: number, d: number, teeth: number, h: number): THREE.BufferGeometry {
    const s = new THREE.Shape();
    const step = w / teeth;
    s.moveTo(-w / 2, 0);
    for (let i = 0; i < teeth; i++) { s.lineTo(-w / 2 + i * step, h); s.lineTo(-w / 2 + (i + 1) * step, 0); }
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d / 2);
    return g;
  },
  /** gear / turbine rotor */
  rotor(r: number, blades: number, th: number, w = 0.25): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < blades; i++) {
      const b = new THREE.BoxGeometry(r, th, w);
      b.translate(r / 2, 0, 0);
      b.rotateX(0.35);
      b.rotateY((i / blades) * Math.PI * 2);
      parts.push(b.toNonIndexed());
    }
    const hub = new THREE.CylinderGeometry(r * 0.18, r * 0.18, th * 2, 10).toNonIndexed();
    parts.push(hub);
    const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }))!;
    return g;
  },
  /** ring of n copies of a generator around Y */
  ring(n: number, R: number, make: () => THREE.BufferGeometry, y = 0, faceOut = true): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < n; i++) {
      const g = make();
      const a = (i / n) * Math.PI * 2;
      if (faceOut) g.rotateY(-a);
      g.translate(Math.cos(a) * R, y, Math.sin(a) * R);
      const ng = g.index ? g.toNonIndexed() : g;
      ng.deleteAttribute('uv');
      parts.push(ng);
    }
    return mergeGeometries(parts)!;
  },
};

// ------------------------------------------------------------------ materials

export interface SharedUniforms {
  uTime: { value: number };
  uPulse: { value: number };
  uWindows: { value: number };
  uActivity: { value: number };
}

export function sharedUniforms(): SharedUniforms {
  return { uTime: { value: 0 }, uPulse: { value: 0 }, uWindows: { value: 0.3 }, uActivity: { value: 1 } };
}

const ANIM_HEAD = /* glsl */ `
attribute vec4 aAnim;
attribute vec3 aPivot;
uniform float uTime;
uniform float uActivity;
varying float vPhase;
float instPhase(){
#ifdef USE_INSTANCING
  return fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898,78.233,37.719)))*43758.5453)*6.2831;
#else
  return 0.0;
#endif
}
/* per-instance operating state from the simulation, carried in the instance colour's
   green channel (g = 0.4 + 0.6·activity): stopped, starved, economy, normal, overdrive */
float instAct(){
#ifdef USE_INSTANCING_COLOR
  return clamp((instanceColor.g - 0.4) / 0.6, 0.0, 2.0);
#else
  return 1.0;
#endif
}
attribute float aStage;
/* per instance (ModelField): x = modernisation level, y = construction still to go (1 → 0).
   Meshes without the attribute read (0, 0): base level, finished. */
attribute vec2 aInst;
float stageHide(){
  if (aStage < -0.5) return aInst.y > 0.001 ? 0.0 : 1.0;      // scaffold: only during construction
  if (aStage > 0.5 && aInst.x < aStage - 0.5) return 1.0;      // upgrade part not reached yet
  return 0.0;
}
mat3 animRot(float ph){
  float a = uTime*aAnim.y*uActivity*instAct() + ph;
  float c=cos(a), s=sin(a);
  if (aAnim.x < 0.5) return mat3(1.0);
  if (aAnim.x < 1.5) return mat3(c,0.,-s, 0.,1.,0., s,0.,c);
  if (aAnim.x < 2.5) return mat3(1.,0.,0., 0.,c,s, 0.,-s,c);
  return mat3(c,s,0., -s,c,0., 0.,0.,1.);
}
vec3 animPos(vec3 p, float ph){
  if (stageHide() > 0.5) return vec3(0.0);                     // collapsed: no fragments
  vec3 q = animRot(ph)*(p - aPivot) + aPivot;
  q.y += sin(uTime*aAnim.w + ph)*aAnim.z*min(1.0, instAct());
  // construction: the structure rises out of its foundation (the scaffold stands at full height)
  if (aInst.y > 0.001 && aStage > -0.5) q.y = min(q.y, 0.15 + (1.0 - aInst.y) * 7.0);
  return q;
}
`;

/** Standard PBR material with vertex animation, panel seams and (optionally) lit windows. */
export function hullMaterial(u: SharedUniforms, color: THREE.ColorRepresentation, opts: { metal?: number; rough?: number; windows?: THREE.Color; panel?: number; seam?: number } = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, metalness: opts.metal ?? 0.55, roughness: opts.rough ?? 0.48, envMapIntensity: 1 });
  const win = opts.windows;
  const uniforms = { uWinColor: { value: win ?? new THREE.Color(0) }, uPanel: { value: opts.panel ?? 2.2 }, uSeam: { value: opts.seam ?? 0.5 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, uniforms);
    sh.vertexShader = ANIM_HEAD + 'varying vec3 vObj; varying vec3 vObjN;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'float ph = instPhase(); vPhase = ph; vec3 objectNormal = animRot(ph) * vec3(normal);\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif')
      .replace('#include <begin_vertex>', 'vec3 transformed = animPos(position, ph); vObj = position; vObjN = normal;');
    sh.fragmentShader = /* glsl */ `
      uniform float uTime; uniform float uWindows; uniform vec3 uWinColor; uniform float uPanel; uniform float uSeam; uniform float uPulse;
      varying vec3 vObj; varying vec3 vObjN; varying float vPhase;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    ` + sh.fragmentShader
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 an = abs(normalize(vObjN));
        vec2 uvp = an.x > an.y && an.x > an.z ? vObj.zy : (an.y > an.z ? vObj.xz : vObj.xy);
        vec2 gp = uvp * uPanel;
        vec2 fp = abs(fract(gp) - 0.5);
        float seam = smoothstep(0.455, 0.5, max(fp.x, fp.y));
        float tone = 0.88 + 0.24 * h21(floor(gp) + vPhase);
        diffuseColor.rgb *= tone * (1.0 - seam * uSeam);`)
      .replace('#include <emissivemap_fragment>', win ? /* glsl */ `#include <emissivemap_fragment>
        {
          vec2 wg = uvp * vec2(7.0, 10.0);
          vec2 wc = floor(wg);
          float hh = h21(wc + vec2(vPhase*3.1, vPhase));
          float flick = step(0.995, h21(wc + floor(uTime*0.25)));
          float lit = step(1.0 - uWindows, hh) * (1.0 - flick);
          vec2 wf = fract(wg);
          float rect = step(0.22, wf.x) * step(wf.x, 0.78) * step(0.28, wf.y) * step(wf.y, 0.72);
          float wall = 1.0 - step(0.6, an.y);
          totalEmissiveRadiance += uWinColor * lit * rect * wall * (0.7 + 0.6 * hh);
        }` : '#include <emissivemap_fragment>');
  };
  m.customProgramCacheKey = () => `hull-${win ? 'w' : 'n'}`;
  return m;
}

/** Unlit emissive material for energy parts; values > 1 feed the bloom pass. */
export function glowMaterial(u: SharedUniforms, color: THREE.ColorRepresentation, intensity = 2.4, pulse = 0.25, pulseSpeed = 2): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: false });
  const uniforms = { uPulseAmt: { value: pulse }, uPulseSpeed: { value: pulseSpeed } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, uniforms);
    sh.vertexShader = ANIM_HEAD + sh.vertexShader
      .replace('#include <begin_vertex>', 'float ph = instPhase(); vPhase = ph; vec3 transformed = animPos(position, ph);');
    sh.fragmentShader = 'uniform float uTime; uniform float uPulse; uniform float uPulseAmt; uniform float uPulseSpeed; varying float vPhase;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= (1.0 - uPulseAmt + uPulseAmt * (0.5 + 0.5 * sin(uTime * uPulseSpeed + vPhase))) * (1.0 + uPulse * 1.5);');
  };
  m.customProgramCacheKey = () => 'glow';
  return m;
}

/** Additive fresnel hologram with scanlines; used for shields, projections, glass domes. */
export function holoMaterial(u: SharedUniforms, color: THREE.ColorRepresentation, strength = 1.2): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: ANIM_HEAD + /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){
        float ph = instPhase(); vPhase = ph;
        vec3 p = animPos(position, ph);
        vec3 n = animRot(ph) * normal;
        vec4 wp = vec4(p, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp; n = mat3(instanceMatrix) * n;
        #endif
        wp = modelMatrix * wp; n = normalize(mat3(modelMatrix) * n);
        vN = n; vV = normalize(cameraPosition - wp.xyz); vY = position.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength; uniform float uTime; uniform float uPulse; varying vec3 vN; varying vec3 vV; varying float vY; varying float vPhase;
      void main(){
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float scan = 0.65 + 0.35 * sin(vY * 38.0 - uTime * 3.0 + vPhase);
        vec3 c = uColor * (f * 1.4 + 0.03) * scan * uStrength * (1.0 + uPulse);
        gl_FragColor = vec4(c, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
}

export interface Palette {
  hull: THREE.ColorRepresentation;
  metal: THREE.ColorRepresentation;
  glow: THREE.ColorRepresentation;
  glass: THREE.ColorRepresentation;
  accent: THREE.ColorRepresentation;
  windows?: THREE.ColorRepresentation;
  glowI?: number;
  accentI?: number;
  rough?: number;
}

/** Six-slot material set for a scene. */
export function materialSet(u: SharedUniforms, p: Palette): THREE.Material[] {
  return [
    hullMaterial(u, p.hull, { metal: 0.45, rough: p.rough ?? 0.55, panel: 2.0, seam: 0.45 }),
    hullMaterial(u, p.metal, { metal: 0.85, rough: 0.32, panel: 4.0, seam: 0.25 }),
    glowMaterial(u, p.glow, p.glowI ?? 1.7, 0.22, 1.7),
    holoMaterial(u, p.glass, 0.55),
    glowMaterial(u, p.accent, p.accentI ?? 1.45, 0.45, 3.1),
    hullMaterial(u, p.hull, { metal: 0.4, rough: 0.6, panel: 1.6, seam: 0.35, windows: new THREE.Color(p.windows ?? p.glow).multiplyScalar(1.5) }),
  ];
}

export function disposeObject(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    if ((c as THREE.InstancedMesh).isInstancedMesh) (c as THREE.InstancedMesh).dispose();
  });
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
