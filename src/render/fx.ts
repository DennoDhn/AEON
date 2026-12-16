/**
 * Signature effects and environment pieces. Everything that moves is animated
 * in shaders from a shared time uniform, so the CPU only rebuilds attribute
 * buffers when the game state changes (at most twice per second).
 */
import * as THREE from 'three';
import type { SharedUniforms } from './kit';
import { rng } from './kit';

export const NOISE = /* glsl */ `
float hash13(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash13(i+vec3(0,0,0)),hash13(i+vec3(1,0,0)),f.x), mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x), mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm3(vec3 p){ float v=0.0; float a=0.5; for(int i=0;i<OCT;i++){ v+=a*vnoise(p); p*=2.03; a*=0.5; } return v; }
`;

export function octaves(detail: number): string {
  return `#define OCT ${detail >= 1 ? 5 : detail > 0.5 ? 4 : 3}\n`;
}

// ------------------------------------------------------------------ JS noise (terrain heights)

function h2(x: number, y: number, s: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
}
export function noise2(x: number, y: number, s = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h2(xi, yi, s), b = h2(xi + 1, yi, s), c = h2(xi, yi + 1, s), d = h2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm2(x: number, y: number, oct = 5, s = 0): number {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += a * noise2(x * f, y * f, s + i * 17); f *= 2.03; a *= 0.5; }
  return v;
}

// ------------------------------------------------------------------ particles

const POINT_FRAG = /* glsl */ `
uniform float uSoft;
varying vec3 vC; varying float vA;
void main(){
  vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard;
  float a = mix(pow(1.0 - r * 2.0, 1.6), smoothstep(0.5, 0.15, r), uSoft) * vA;
  gl_FragColor = vec4(vC * a, a);
}`;

export interface RiseOpts {
  perEmitter: number;
  color: THREE.ColorRepresentation;
  color2?: THREE.ColorRepresentation;
  height: number;
  spread: number;
  rate: number;
  size: number;
  grow?: number;
  wind?: [number, number];
  smoke?: boolean;
  opacity?: number;
}

/** Rising particles: steam, smoke, embers, sparks, spores. */
export class Rise {
  points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  constructor(u: SharedUniforms, private o: RiseOpts) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: u.uTime, uRate: { value: o.rate }, uHeight: { value: o.height }, uSpread: { value: o.spread }, uSize: { value: o.size },
        uGrow: { value: o.grow ?? 2 }, uWind: { value: new THREE.Vector2(...(o.wind ?? [0.15, 0.05])) }, uC1: { value: new THREE.Color(o.color) },
        uC2: { value: new THREE.Color(o.color2 ?? o.color) }, uOp: { value: o.opacity ?? 1 }, uSoft: { value: o.smoke ? 1 : 0 }, uPr: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; uniform float uTime; uniform float uRate; uniform float uHeight; uniform float uSpread; uniform float uSize; uniform float uGrow; uniform vec2 uWind; uniform vec3 uC1; uniform vec3 uC2; uniform float uOp; uniform float uPr;
        varying vec3 vC; varying float vA;
        void main(){
          float life = fract(uTime * uRate * (0.7 + 0.6 * aSeed.x) + aSeed.y);
          vec3 p = position;
          float sp = uSpread * (0.25 + life);
          p.x += (aSeed.z - 0.5) * sp + sin(uTime * 0.7 + aSeed.w * 6.28) * 0.15 * life;
          p.z += (aSeed.w - 0.5) * sp;
          p.y += life * uHeight * (0.7 + 0.5 * aSeed.x);
          p.xz += uWind * life * life * uHeight;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uSize * (1.0 + life * uGrow) * uPr * 300.0 / max(1.0, -mv.z), 0.0, 96.0);
          vA = sin(life * 3.14159) * uOp * (0.6 + 0.4 * aSeed.x);
          vC = mix(uC1, uC2, life);
        }`,
      fragmentShader: POINT_FRAG,
      transparent: true, depthWrite: false, blending: o.smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(new THREE.BufferGeometry(), this.mat);
    this.points.frustumCulled = false;
  }
  setPixelRatio(pr: number): void { this.mat.uniforms.uPr!.value = pr; }
  setEmitters(pos: THREE.Vector3[], mul = 1): void {
    const k = Math.max(1, Math.round(this.o.perEmitter * mul));
    const n = pos.length * k;
    const p = new Float32Array(n * 3), s = new Float32Array(n * 4);
    const r = rng(pos.length * 31 + 7);
    for (let i = 0; i < pos.length; i++) for (let j = 0; j < k; j++) {
      const idx = i * k + j;
      p[idx * 3] = pos[i]!.x; p[idx * 3 + 1] = pos[i]!.y; p[idx * 3 + 2] = pos[i]!.z;
      s[idx * 4] = r(); s[idx * 4 + 1] = r(); s[idx * 4 + 2] = r(); s[idx * 4 + 3] = r();
    }
    const g = this.points.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(s, 4));
    g.setDrawRange(0, n);
    g.attributes.position!.needsUpdate = true;
  }
}

/** Particles flowing along arcs between endpoint pairs: energy transfer, data, traffic, ships. */
export class Streams {
  points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  constructor(u: SharedUniforms, private o: { color: THREE.ColorRepresentation; color2?: THREE.ColorRepresentation; size: number; perPath: number; speed: number; arc: number; trail?: number }) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uSize: { value: o.size }, uArc: { value: o.arc }, uSpeed: { value: o.speed }, uC1: { value: new THREE.Color(o.color) }, uC2: { value: new THREE.Color(o.color2 ?? o.color) }, uPr: { value: 1 }, uSoft: { value: 0 }, uAct: u.uActivity },
      vertexShader: /* glsl */ `
        attribute vec3 aB; attribute vec3 aSeed; uniform float uTime; uniform float uSize; uniform float uArc; uniform float uSpeed; uniform vec3 uC1; uniform vec3 uC2; uniform float uPr; uniform float uAct;
        varying vec3 vC; varying float vA;
        void main(){
          float t = fract(uTime * uSpeed * uAct * aSeed.y + aSeed.x);
          vec3 a = position; vec3 b = aB;
          float L = distance(a, b);
          vec3 p = mix(a, b, t);
          p.y += sin(t * 3.14159) * uArc * L * (0.6 + 0.4 * aSeed.z);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uSize * uPr * 300.0 / max(1.0, -mv.z), 0.0, 48.0);
          vA = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.85, t);
          vC = mix(uC1, uC2, aSeed.z);
        }`,
      fragmentShader: POINT_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(new THREE.BufferGeometry(), this.mat);
    this.points.frustumCulled = false;
  }
  setPixelRatio(pr: number): void { this.mat.uniforms.uPr!.value = pr; }
  setPaths(paths: [THREE.Vector3, THREE.Vector3][], mul = 1): void {
    const k = Math.max(1, Math.round(this.o.perPath * mul));
    const n = paths.length * k;
    const a = new Float32Array(n * 3), b = new Float32Array(n * 3), s = new Float32Array(n * 3);
    const r = rng(paths.length * 13 + 3);
    for (let i = 0; i < paths.length; i++) for (let j = 0; j < k; j++) {
      const idx = i * k + j;
      const [p, q] = paths[i]!;
      a.set([p.x, p.y, p.z], idx * 3); b.set([q.x, q.y, q.z], idx * 3);
      s.set([j / k + r() * 0.05, 0.6 + r() * 0.8, r()], idx * 3);
    }
    const g = this.points.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    g.setAttribute('aB', new THREE.BufferAttribute(b, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(s, 3));
    g.setDrawRange(0, n);
  }
}

/** Particles on orbits (traffic around planets, swarms, debris, accretion matter). */
export class Orbits {
  points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  constructor(u: SharedUniforms, size: number, opts: { flat?: number } = {}) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uSize: { value: size }, uPr: { value: 1 }, uSoft: { value: 0 }, uFlat: { value: opts.flat ?? 1 }, uAct: u.uActivity },
      vertexShader: /* glsl */ `
        attribute vec4 aOrb; attribute vec2 aTilt; attribute vec3 color; uniform float uTime; uniform float uSize; uniform float uPr; uniform float uAct;
        varying vec3 vC; varying float vA;
        void main(){
          float ang = aOrb.z + uTime * aOrb.y * uAct;
          vec3 p = vec3(cos(ang) * aOrb.x, aOrb.w, sin(ang) * aOrb.x);
          float ci = cos(aTilt.x), si = sin(aTilt.x);
          p = vec3(p.x, p.y * ci - p.z * si, p.y * si + p.z * ci);
          float cy = cos(aTilt.y), sy = sin(aTilt.y);
          p = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uSize * uPr * 300.0 / max(1.0, -mv.z), 0.0, 40.0);
          vC = color; vA = 1.0;
        }`,
      fragmentShader: POINT_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(new THREE.BufferGeometry(), this.mat);
    this.points.frustumCulled = false;
  }
  setPixelRatio(pr: number): void { this.mat.uniforms.uPr!.value = pr; }
  /** orbit = [radius, angular speed, phase, height], tilt = [inclination, node] */
  set(orbits: Float32Array, tilts: Float32Array, colors: Float32Array): void {
    const g = this.points.geometry;
    const n = orbits.length / 4;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aOrb', new THREE.BufferAttribute(orbits, 4));
    g.setAttribute('aTilt', new THREE.BufferAttribute(tilts, 2));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setDrawRange(0, n);
  }
}

// ------------------------------------------------------------------ sky & space

export interface SkyOpts {
  top: THREE.ColorRepresentation;
  horizon: THREE.ColorRepresentation;
  bottom: THREE.ColorRepresentation;
  sun?: [number, number, number];
  sunColor?: THREE.ColorRepresentation;
  stars?: number;
  moons?: number;
  haze?: number;
  aurora?: number;
}

export function skyDome(u: SharedUniforms, o: SkyOpts, radius = 1800): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTime: u.uTime, uTop: { value: new THREE.Color(o.top) }, uHor: { value: new THREE.Color(o.horizon) }, uBot: { value: new THREE.Color(o.bottom) },
      uSun: { value: new THREE.Vector3(...(o.sun ?? [0.5, 0.2, -0.8])).normalize() }, uSunC: { value: new THREE.Color(o.sunColor ?? '#ffffff') },
      uStars: { value: o.stars ?? 0 }, uMoons: { value: o.moons ?? 0 }, uHaze: { value: o.haze ?? 1 }, uAurora: { value: o.aurora ?? 0 },
    },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: octaves(0.6) + NOISE + /* glsl */ `
      uniform float uTime; uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uBot; uniform vec3 uSun; uniform vec3 uSunC; uniform float uStars; uniform float uMoons; uniform float uHaze; uniform float uAurora;
      varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        float y = d.y;
        vec3 c = y > 0.0 ? mix(uHor, uTop, pow(clamp(y, 0.0, 1.0), 0.55)) : mix(uHor, uBot, pow(clamp(-y, 0.0, 1.0), 0.4));
        float sd = max(dot(d, uSun), 0.0);
        c += uSunC * (pow(sd, 900.0) * 6.0 + pow(sd, 18.0) * 0.35 * uHaze + pow(sd, 3.0) * 0.08 * uHaze);
        if (uStars > 0.0 && y > -0.05) {
          vec3 g = floor(d * 380.0);
          float h = hash13(g);
          float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h * 3.0) + h * 50.0);
          float st = step(0.9965, h) * tw * smoothstep(-0.05, 0.25, y);
          c += vec3(0.8, 0.9, 1.0) * st * uStars * 1.4;
          float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.8, 0.5))) * 3.2, 2.0));
          c += uTop * 0.6 * band * fbm3(d * 6.0) * uStars;
        }
        if (uMoons > 0.0) {
          vec3 m1 = normalize(vec3(-0.55, 0.32, -0.75));
          float d1 = acos(clamp(dot(d, m1), -1.0, 1.0));
          float disc = smoothstep(0.052, 0.048, d1);
          vec3 n1 = normalize(d - m1 * dot(d, m1));
          float lit = 0.15 + 0.85 * smoothstep(-0.2, 0.6, dot(n1, normalize(uSun - m1)));
          c = mix(c, vec3(0.75, 0.78, 0.9) * lit * (0.75 + 0.25 * vnoise(d * 140.0)), disc);
          c += uHor * 0.25 * exp(-d1 * 18.0);
          if (uMoons > 1.0) {
            vec3 m2 = normalize(vec3(-0.25, 0.18, -0.95));
            float d2 = acos(clamp(dot(d, m2), -1.0, 1.0));
            c = mix(c, vec3(0.9, 0.6, 0.5) * 0.6, smoothstep(0.022, 0.019, d2));
          }
        }
        if (uAurora > 0.0) {
          float a = fbm3(vec3(d.x * 3.0, d.z * 3.0, uTime * 0.05));
          float band = smoothstep(0.08, 0.3, y) * smoothstep(0.65, 0.3, y);
          c += mix(vec3(0.1, 1.0, 0.7), vec3(0.6, 0.2, 1.0), a) * pow(a, 3.0) * band * uAurora;
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), m);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

/** Deep-space backdrop: nebula clouds + star field in one shader. */
export function spaceDome(u: SharedUniforms, o: { c1: THREE.ColorRepresentation; c2: THREE.ColorRepresentation; c3?: THREE.ColorRepresentation; density?: number; stars?: number; band?: number }, detail = 1, radius = 2400): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uC1: { value: new THREE.Color(o.c1) }, uC2: { value: new THREE.Color(o.c2) }, uC3: { value: new THREE.Color(o.c3 ?? '#000000') }, uDen: { value: o.density ?? 1 }, uStars: { value: o.stars ?? 1 }, uBand: { value: o.band ?? 0.6 } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: octaves(detail) + NOISE + /* glsl */ `
      uniform float uTime; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform float uDen; uniform float uStars; uniform float uBand;
      varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        float band = exp(-pow(dot(d, normalize(vec3(0.15, 1.0, 0.35))) * 2.6, 2.0));
        float n = fbm3(d * 2.2 + vec3(0.0, 0.0, uTime * 0.003));
        float n2 = fbm3(d * 5.0 + n * 1.5);
        float neb = smoothstep(0.35, 0.85, n) * (0.35 + uBand * band);
        vec3 c = mix(uC1, uC2, n2) * neb * 0.55 * uDen;
        float dust = smoothstep(0.55, 0.75, fbm3(d * 9.0 + 3.0));
        c *= 1.0 - dust * 0.65 * band;
        c += uC3 * band * 0.18 * uBand;
        vec3 g = floor(d * 520.0);
        float h = hash13(g);
        float st = step(0.997 - band * 0.002 * uBand, h);
        float tw = 0.7 + 0.3 * sin(uTime * (0.5 + h * 3.0) + h * 80.0);
        vec3 sc = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.7), fract(h * 37.0));
        c += sc * st * tw * uStars * (0.6 + 2.0 * pow(fract(h * 91.0), 8.0));
        gl_FragColor = vec4(c, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), m);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

// ------------------------------------------------------------------ terrain

export interface TerrainOpts {
  size: number;
  seg: number;
  seed: number;
  amp: number;
  flatR: number;
  low: THREE.ColorRepresentation;
  mid: THREE.ColorRepresentation;
  high: THREE.ColorRepresentation;
  cliff: THREE.ColorRepresentation;
  vein: THREE.ColorRepresentation;
  veinI?: number;
  /** 0 organic veins, 1 circuit grid, 2 cracks, 3 none */
  pattern?: number;
  rough?: number;
}

export class Terrain {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  private veinU = { value: 0.5 };
  constructor(u: SharedUniforms, public o: TerrainOpts) {
    const g = new THREE.PlaneGeometry(o.size, o.size, o.seg, o.seg);
    g.rotateX(-Math.PI / 2);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const low = new THREE.Color(o.low), mid = new THREE.Color(o.mid), high = new THREE.Color(o.high), cliff = new THREE.Color(o.cliff);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, this.height(x, z));
    }
    g.computeVertexNormals();
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const slope = 1 - nor.getY(i);
      const t = THREE.MathUtils.clamp((y + o.amp * 0.2) / (o.amp * 1.4), 0, 1);
      c.copy(low).lerp(mid, THREE.MathUtils.smoothstep(t, 0.1, 0.45)).lerp(high, THREE.MathUtils.smoothstep(t, 0.55, 0.95));
      c.lerp(cliff, THREE.MathUtils.smoothstep(slope, 0.12, 0.35));
      const n = 0.85 + 0.3 * noise2(pos.getX(i) * 0.3, pos.getZ(i) * 0.3, 5);
      col.set([c.r * n, c.g * n, c.b * n], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: o.rough ?? 0.9, metalness: 0.05 });
    const vein = new THREE.Color(o.vein).multiplyScalar(o.veinI ?? 1.6);
    this.mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime: u.uTime, uVein: { value: vein }, uVeinAmt: this.veinU, uPattern: { value: o.pattern ?? 0 } });
      sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = octaves(0.6) + NOISE + 'uniform float uTime; uniform vec3 uVein; uniform float uVeinAmt; uniform float uPattern; varying vec3 vWp;\n' + sh.fragmentShader
        .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
          {
            float v = 0.0;
            vec2 p = vWp.xz;
            if (uPattern < 0.5) {
              float n = vnoise(vec3(p * 0.09, 1.7)) * 0.65 + vnoise(vec3(p * 0.31, 4.2)) * 0.35;
              v = pow(1.0 - abs(n * 2.0 - 1.0), 60.0);
              v *= 0.6 + 0.4 * sin(uTime * 0.8 - length(p) * 0.12);
            } else if (uPattern < 1.5) {
              vec2 cell = floor(p / 6.0);
              vec2 f = abs(fract(p / 6.0) - 0.5);
              float on = step(0.55, hash13(vec3(cell, 3.0)));
              float line = (1.0 - smoothstep(0.0, 0.03, abs(f.x - 0.46))) * on + (1.0 - smoothstep(0.0, 0.03, abs(f.y - 0.46))) * (1.0 - on);
              float flow = fract(dot(p, vec2(0.05, 0.07)) - uTime * 0.25);
              v = line * (0.3 + 0.7 * smoothstep(0.85, 1.0, flow));
            } else if (uPattern < 2.5) {
              float n = vnoise(vec3(p * 0.09, 2.3));
              v = pow(1.0 - abs(n * 2.0 - 1.0), 40.0) * (0.7 + 0.3 * sin(uTime * 2.0 + p.x));
            }
            float fade = smoothstep(${(o.size * 0.48).toFixed(1)}, 20.0, length(p));
            totalEmissiveRadiance += uVein * v * uVeinAmt * fade;
          }`);
    };
    this.mat.customProgramCacheKey = () => 'terrain';
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.receiveShadow = true;
  }
  /** emissive vein strength (grows with production) */
  setVeins(v: number): void { this.veinU.value = v; }
  height(x: number, z: number): number {
    const o = this.o;
    const d = Math.hypot(x, z);
    const ridge = 1 - Math.abs(fbm2(x * 0.012, z * 0.012, 4, o.seed) * 2 - 1);
    let h = fbm2(x * 0.025, z * 0.025, 5, o.seed + 3) * 0.6 + ridge * ridge * 0.7;
    h = (h - 0.45) * o.amp;
    const flat = THREE.MathUtils.smoothstep(d, o.flatR, o.flatR * 1.9);
    const far = 1 + THREE.MathUtils.smoothstep(d, o.size * 0.25, o.size * 0.48) * 2.2;
    return h * (0.12 + 0.88 * flat) * far;
  }
}

export function water(u: SharedUniforms, size: number, color: THREE.ColorRepresentation, y: number): THREE.Mesh {
  const m = new THREE.MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.88 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = u.uTime;
    sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform float uTime; varying vec3 vWp;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec2 p = vWp.xz; float a = sin(p.x * 0.35 + uTime * 0.9) * cos(p.y * 0.31 - uTime * 0.7) + sin(p.x * 1.1 - p.y * 0.9 + uTime * 1.6) * 0.4;
        vec3 tn = normalize(vec3(cos(p.x * 0.35 + uTime) * 0.05, 1.0, sin(p.y * 0.31 - uTime) * 0.05 + a * 0.02));
        normal = normalize((viewMatrix * vec4(tn, 0.0)).xyz); }`);
  };
  m.customProgramCacheKey = () => 'water';
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(size, 64).rotateX(-Math.PI / 2), m);
  mesh.position.y = y;
  return mesh;
}

// ------------------------------------------------------------------ celestial bodies

export interface PlanetLook {
  ocean: THREE.ColorRepresentation;
  land: THREE.ColorRepresentation;
  land2: THREE.ColorRepresentation;
  ice?: number;
  clouds?: number;
  lights: THREE.ColorRepresentation;
  atmo: THREE.ColorRepresentation;
  seed?: number;
  sea?: number;
}

export class Planet {
  group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private atmo: THREE.Mesh;
  constructor(u: SharedUniforms, public radius: number, look: PlanetLook, detail = 1, sun = new THREE.Vector3(1, 0.3, 0.5)) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: u.uTime, uSun: { value: sun.clone().normalize() }, uOcean: { value: new THREE.Color(look.ocean) }, uLand: { value: new THREE.Color(look.land) }, uLand2: { value: new THREE.Color(look.land2) },
        uIce: { value: look.ice ?? 0.8 }, uClouds: { value: look.clouds ?? 0.6 }, uLights: { value: 0 }, uLightC: { value: new THREE.Color(look.lights).multiplyScalar(2.2) }, uSeed: { value: look.seed ?? 1 }, uSea: { value: look.sea ?? 0.5 },
        uAtmo: { value: new THREE.Color(look.atmo) }, uGrid: { value: 0 },
      },
      vertexShader: 'varying vec3 vN; varying vec3 vP; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vP = position; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
      fragmentShader: octaves(detail) + NOISE + /* glsl */ `
        uniform float uTime; uniform vec3 uSun; uniform vec3 uOcean; uniform vec3 uLand; uniform vec3 uLand2; uniform float uIce; uniform float uClouds; uniform float uLights; uniform vec3 uLightC; uniform float uSeed; uniform float uSea; uniform vec3 uAtmo; uniform float uGrid;
        varying vec3 vN; varying vec3 vP; varying vec3 vW;
        void main(){
          vec3 p = normalize(vP);
          float h = fbm3(p * 2.4 + uSeed);
          float land = smoothstep(uSea - 0.02, uSea + 0.02, h);
          vec3 ground = mix(uLand, uLand2, smoothstep(0.3, 0.7, fbm3(p * 6.0 + 2.0)));
          vec3 ocean = uOcean * (0.6 + 0.6 * h);
          float ice = smoothstep(uIce, uIce + 0.08, abs(p.y) + h * 0.1);
          vec3 col = mix(mix(ocean, ground, land), vec3(0.70, 0.76, 0.84), ice);
          vec3 V = normalize(cameraPosition - vW);
          vec3 N = normalize(vN);
          float d = dot(N, uSun);
          float day = smoothstep(-0.12, 0.25, d);
          float spec = pow(max(dot(reflect(-uSun, N), V), 0.0), 40.0) * (1.0 - land) * day;
          vec3 lit = col * (0.03 + day * 1.05) + vec3(1.0, 0.95, 0.85) * spec * 0.5;
          float cl = smoothstep(0.5, 0.78, fbm3(p * 4.0 + vec3(uTime * 0.008, 0.0, uSeed))) * uClouds;
          lit = mix(lit, vec3(1.0) * (0.04 + day), cl * 0.75);
          float cityN = vnoise(p * 90.0) * vnoise(p * 23.0 + 4.0);
          float city = land * (1.0 - ice) * smoothstep(1.0 - uLights * 0.55, 1.0, cityN + uLights * 0.25) * uLights;
          float grid = 0.0;
          if (uGrid > 0.0) { vec3 g = abs(fract(p * 40.0) - 0.5); grid = (1.0 - smoothstep(0.0, 0.04, min(min(g.x, g.y), g.z))) * land * uGrid; }
          lit += uLightC * (city * 1.6 + grid * 0.5) * (1.0 - day * 0.92) * (1.0 - cl * 0.6);
          float rim = pow(1.0 - max(dot(V, N), 0.0), 2.5);
          lit += uAtmo * rim * (0.15 + day * 0.9);
          gl_FragColor = vec4(lit, 1.0);
        }`,
    });
    const seg = detail >= 1 ? 96 : detail > 0.5 ? 64 : 40;
    this.group.add(new THREE.Mesh(new THREE.SphereGeometry(radius, seg, seg / 2), this.mat));
    this.atmo = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.045, seg, seg / 2), atmosphereMaterial(look.atmo, sun));
    this.group.add(this.atmo);
  }
  setLights(v: number): void { this.mat.uniforms.uLights!.value = v; }
  setGrid(v: number): void { this.mat.uniforms.uGrid!.value = v; }
  setLook(l: Partial<PlanetLook>): void {
    const U = this.mat.uniforms;
    if (l.land) U.uLand!.value.set(l.land);
    if (l.land2) U.uLand2!.value.set(l.land2);
    if (l.ocean) U.uOcean!.value.set(l.ocean);
    if (l.sea !== undefined) U.uSea!.value = l.sea;
  }
}

export function atmosphereMaterial(color: THREE.ColorRepresentation, sun: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) }, uSun: { value: sun.clone().normalize() } },
    vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
    fragmentShader: /* glsl */ `uniform vec3 uC; uniform vec3 uSun; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 V = normalize(cameraPosition - vW); float f = pow(1.0 - abs(dot(V, normalize(vN))), 3.0);
        float day = smoothstep(-0.4, 0.4, dot(normalize(vN), uSun)); gl_FragColor = vec4(uC * f * (0.25 + day * 1.4), f); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide,
  });
}

export class Star {
  group = new THREE.Group();
  mat: THREE.ShaderMaterial;
  corona: THREE.Sprite;
  constructor(u: SharedUniforms, public radius: number, color: THREE.ColorRepresentation, detail = 1) {
    const c = new THREE.Color(color);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uC: { value: c.clone() }, uHot: { value: new THREE.Color('#fff6e0') } },
      vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vW; void main(){ vP = position; vN = normalize(mat3(modelMatrix) * normal); vW = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
      fragmentShader: octaves(detail) + NOISE + /* glsl */ `uniform float uTime; uniform vec3 uC; uniform vec3 uHot; varying vec3 vP; varying vec3 vN; varying vec3 vW;
        void main(){ vec3 p = normalize(vP); float n = fbm3(p * 5.0 + vec3(uTime * 0.05, uTime * 0.03, 0.0)); float g = fbm3(p * 18.0 - vec3(uTime * 0.1));
          float limb = pow(max(dot(normalize(cameraPosition - vW), normalize(vN)), 0.0), 0.45);
          vec3 col = mix(uC, uHot, smoothstep(0.35, 0.8, n * 0.7 + g * 0.5)) * (0.55 + limb * 0.9);
          gl_FragColor = vec4(col * 2.2, 1.0); }`,
      toneMapped: false,
    });
    const seg = detail >= 1 ? 64 : 40;
    this.group.add(new THREE.Mesh(new THREE.SphereGeometry(radius, seg, seg / 2), this.mat));
    this.corona = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: c.clone().multiplyScalar(0.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.corona.scale.setScalar(radius * 5);
    this.group.add(this.corona);
  }
}

let glowTex: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.12, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

export function glowSprite(color: THREE.ColorRepresentation, size: number, intensity = 1): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(color).multiplyScalar(intensity), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  s.scale.setScalar(size);
  return s;
}

/** Accretion disk with temperature gradient, turbulent streaks and Doppler beaming. */
export function accretionDisk(u: SharedUniforms, inner: number, outer: number, detail = 1): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uIn: { value: inner }, uOut: { value: outer } },
    vertexShader: 'varying vec2 vP; varying vec3 vW; void main(){ vP = position.xy; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
    fragmentShader: octaves(detail) + NOISE + /* glsl */ `
      uniform float uTime; uniform float uIn; uniform float uOut; varying vec2 vP; varying vec3 vW;
      void main(){
        float r = length(vP);
        float t = clamp((r - uIn) / (uOut - uIn), 0.0, 1.0);
        float a = atan(vP.y, vP.x);
        float swirl = a + uTime * 0.6 / (0.3 + t * 2.0) - log(r) * 2.5;
        float n = fbm3(vec3(cos(swirl) * 3.0, sin(swirl) * 3.0, r * 0.35));
        float streak = 0.55 + 0.9 * n;
        vec3 hot = vec3(1.0, 0.95, 0.85), mid = vec3(1.0, 0.55, 0.18), cool = vec3(0.55, 0.12, 0.05);
        vec3 col = mix(hot, mid, smoothstep(0.0, 0.35, t));
        col = mix(col, cool, smoothstep(0.35, 1.0, t));
        vec3 V = normalize(cameraPosition - vW);
        vec3 tang = normalize(vec3(-vW.z, 0.0, vW.x));
        float doppler = 1.0 + 0.75 * dot(tang, V);
        float alpha = smoothstep(0.0, 0.04, t) * (1.0 - smoothstep(0.7, 1.0, t));
        float I = streak * (2.6 - t * 2.0) * doppler;
        gl_FragColor = vec4(col * I * alpha, alpha);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const g = new THREE.RingGeometry(inner, outer, detail >= 1 ? 160 : 96, 4);
  const mesh = new THREE.Mesh(g, m);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/** Spiral galaxy point cloud. Returns points; colours vary from core to arms. */
export function galaxy(u: SharedUniforms, n: number, radius: number, arms: number, c1: THREE.ColorRepresentation, c2: THREE.ColorRepresentation, seed = 3, size = 1.6): THREE.Points {
  const r = rng(seed);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), sz = new Float32Array(n);
  const A = new THREE.Color(c1), B = new THREE.Color(c2), tmp = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const core = r() < 0.18;
    const d = core ? Math.pow(r(), 2) * radius * 0.22 : Math.pow(r(), 0.75) * radius;
    const arm = Math.floor(r() * arms);
    const ang = (arm / arms) * Math.PI * 2 + d / radius * 5.5 + (r() - 0.5) * (core ? 6 : 0.55 + 0.4 * (1 - d / radius));
    const h = (r() - 0.5) * (core ? radius * 0.08 : radius * 0.025) * (1 - d / radius);
    pos.set([Math.cos(ang) * d, h, Math.sin(ang) * d], i * 3);
    tmp.copy(A).lerp(B, Math.min(1, d / radius * 1.3 + (r() - 0.5) * 0.3));
    if (r() < 0.04) tmp.setRGB(1, 0.4, 0.6);
    const br = core ? 1.2 : 0.6 + r() * 0.6;
    col.set([tmp.r * br, tmp.g * br, tmp.b * br], i * 3);
    sz[i] = (core ? 1.2 : 0.7) + Math.pow(r(), 8) * 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uSize: { value: size }, uPr: { value: 1 }, uSoft: { value: 0 } },
    vertexShader: /* glsl */ `attribute vec3 color; attribute float aSize; uniform float uTime; uniform float uSize; uniform float uPr; varying vec3 vC; varying float vA;
      void main(){ float d = length(position.xz); float ang = uTime * 0.02 / (0.4 + d * 0.01);
        float c = cos(ang), s = sin(ang); vec3 p = vec3(position.x * c - position.z * s, position.y, position.x * s + position.z * c);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * aSize * uPr * 300.0 / max(1.0, -mv.z), 0.5, 24.0); vC = color; vA = 0.9; }`,
    fragmentShader: POINT_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  return p;
}

/** Thin glowing line segments (cables, hyperlanes, filaments). */
export function glowLines(points: THREE.Vector3[], color: THREE.ColorRepresentation, opacity = 0.6): THREE.LineSegments {
  const g = new THREE.BufferGeometry().setFromPoints(points);
  const m = new THREE.LineBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.5), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  return new THREE.LineSegments(g, m);
}

/** Expanding shockwave ring (triggered on pulse / milestones). */
export class Shockwave {
  mesh: THREE.Mesh;
  private t = 1;
  constructor(color: THREE.ColorRepresentation, maxR: number) {
    const m = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 1 }, uC: { value: new THREE.Color(color).multiplyScalar(2) } },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uT; uniform vec3 uC; varying vec2 vU; void main(){ float r = length(vU - 0.5) * 2.0; float w = smoothstep(uT - 0.08, uT, r) * (1.0 - smoothstep(uT, uT + 0.02, r)); float a = w * (1.0 - uT); gl_FragColor = vec4(uC * a, a); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.scale.setScalar(maxR * 2);
    this.mesh.visible = false;
  }
  fire(): void { this.t = 0; this.mesh.visible = true; }
  update(dt: number): void {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt * 0.8);
    (this.mesh.material as THREE.ShaderMaterial).uniforms.uT!.value = this.t;
    if (this.t >= 1) this.mesh.visible = false;
  }
}
