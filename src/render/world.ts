/**
 * Living 3D world (Three.js / WebGL). Eight view layers from machines to the
 * multiverse, each reflecting the actual game state (building counts, era,
 * colonies, megaprojects, prestige). Rendering is fully decoupled from the
 * simulation: it only *reads* a compact snapshot twice per second.
 *
 * Performance features: instancing for every repeated object, quality presets
 * with automatic adaptation, render-resolution scaling, FPS cap, power-save
 * mode, reduced motion, pause when hidden, WebGL context-loss recovery.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BUILDINGS } from '../content/buildings';
import { ERAS } from '../content/eras';
import type { GameState } from '../engine/state';
import type { WorldApi } from '../ui/app';
import { prefs, type Quality } from '../ui/prefs';
import { Rng } from '../core/rng';

type Q = Exclude<Quality, 'auto'>;
const QUALITY: Record<Q, { pr: number; bloom: boolean; particles: number; bloomRes: number }> = {
  low: { pr: 0.75, bloom: false, particles: 0.3, bloomRes: 0.5 },
  medium: { pr: 1.25, bloom: true, particles: 0.6, bloomRes: 0.5 },
  high: { pr: 2, bloom: true, particles: 1, bloomRes: 0.75 },
  ultra: { pr: 3, bloom: true, particles: 1.6, bloomRes: 1 },
};
const ORDER: Q[] = ['low', 'medium', 'high', 'ultra'];

/** Snapshot of the game state that the world visualizes. */
interface Snapshot {
  era: number;
  eraCounts: number[];
  colonies: number;
  ring: number;
  dyson: number;
  prestige: number;
  expeditions: number;
  seed: number;
}

function snapshot(s: GameState): Snapshot {
  const eraCounts = new Array(13).fill(0) as number[];
  for (const b of BUILDINGS) eraCounts[b.era]! += s.buildings[b.id] ?? 0;
  let prestige = 0;
  for (const k of Object.keys(s.prestige) as (keyof GameState['prestige'])[]) prestige += s.prestige[k].count;
  return {
    era: s.era, eraCounts, colonies: s.exp.colonized.length, ring: s.projects.p_ring?.stage ?? 0, dyson: s.projects.p_dyson?.stage ?? 0,
    prestige, expeditions: s.exp.active.length, seed: s.seed,
  };
}

// ---------------------------------------------------------------- shaders

const NOISE = /* glsl */ `
float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i+vec3(0,0,0)),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float v=0.0; float a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
`;

function coreMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: color.clone() }, uPulse: { value: 0 } },
    vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vP; void main(){ vN=normalize(normalMatrix*normal); vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: /* glsl */ `uniform float uTime; uniform vec3 uColor; uniform float uPulse; varying vec3 vN; varying vec3 vP; ${NOISE}
      void main(){ float n=fbm(vP*2.2+vec3(uTime*0.25,uTime*0.1,0.0)); float f=pow(1.0-abs(vN.z),2.0);
        vec3 c=uColor*(0.15+0.9*n*n)+vec3(1.0)*pow(n,6.0)*0.6; c+=uColor*f*0.8; c*=1.0+uPulse*2.0; gl_FragColor=vec4(c,1.0);} `,
  });
}

function planetMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uLights: { value: 0 }, uSun: { value: new THREE.Vector3(1, 0.4, 0.6).normalize() }, uSeed: { value: 1 }, uAccent: { value: new THREE.Color('#4fd8ff') } },
    vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vP; varying vec3 vW; void main(){ vN=normalize(mat3(modelMatrix)*normal); vP=position; vW=(modelMatrix*vec4(position,1.0)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0);} `,
    fragmentShader: /* glsl */ `uniform float uTime; uniform float uLights; uniform vec3 uSun; uniform float uSeed; uniform vec3 uAccent; varying vec3 vN; varying vec3 vP; varying vec3 vW; ${NOISE}
      void main(){ vec3 p=normalize(vP); float h=fbm(p*2.6+uSeed); float land=smoothstep(0.48,0.52,h);
        vec3 ocean=mix(vec3(0.02,0.08,0.2),vec3(0.05,0.2,0.4),h); vec3 ground=mix(vec3(0.16,0.22,0.1),vec3(0.42,0.36,0.26),fbm(p*7.0));
        float ice=smoothstep(0.75,0.9,abs(p.y)); vec3 col=mix(mix(ocean,ground,land),vec3(0.9),ice);
        float cl=smoothstep(0.55,0.8,fbm(p*4.0+vec3(uTime*0.01,0.0,uSeed))); col=mix(col,vec3(1.0),cl*0.6);
        float d=dot(normalize(vN),uSun); float day=smoothstep(-0.15,0.3,d); vec3 lit=col*(0.05+day*1.1);
        float city=land*(1.0-ice)*step(0.62,noise(p*60.0))*uLights; lit+=uAccent*city*(1.0-day)*1.6;
        vec3 V=normalize(cameraPosition-vW); float rim=pow(1.0-max(dot(V,normalize(vN)),0.0),3.0); lit+=vec3(0.3,0.6,1.0)*rim*0.6*(0.3+day);
        gl_FragColor=vec4(lit,1.0);} `,
  });
}

function fresnelMaterial(color: THREE.Color, power = 2.5, strength = 1.2): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone() }, uPower: { value: power }, uStrength: { value: strength } },
    vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vV; void main(){ vec4 wp = modelMatrix * vec4(position,1.0);
      #ifdef USE_INSTANCING
        wp = modelMatrix * instanceMatrix * vec4(position,1.0);
        vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
      #else
        vN = normalize(mat3(modelMatrix) * normal);
      #endif
      vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uPower; uniform float uStrength; varying vec3 vN; varying vec3 vV;
      void main(){ float f=pow(1.0-abs(dot(vN,vV)),uPower)*uStrength; gl_FragColor=vec4(uColor*f,f); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
  });
}

/** Point sprites. `size` = pixels at distance `ref` (ref 0 = constant pixel size). */
function pointsMaterial(size: number, ref: number, opacity = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uSize: { value: size }, uRef: { value: ref }, uTime: { value: 0 }, uOpacity: { value: opacity }, uPr: { value: Math.min(2, window.devicePixelRatio || 1) } },
    vertexShader: /* glsl */ `attribute vec3 color; attribute float aSize; uniform float uSize; uniform float uRef; uniform float uTime; uniform float uPr; varying vec3 vC;
      void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.0); float tw=0.75+0.25*sin(uTime*2.0+position.x*13.0+position.z*7.0);
        float att = uRef > 0.0 ? uRef/max(0.5,-mv.z) : 1.0;
        gl_PointSize=clamp(uSize*aSize*uPr*tw*att, 0.0, 64.0); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: /* glsl */ `uniform float uOpacity; varying vec3 vC; void main(){ vec2 d=gl_PointCoord-0.5; float r=length(d); if(r>0.5) discard; float a=pow(1.0-r*2.0,1.8); gl_FragColor=vec4(vC*a*uOpacity,a*uOpacity);} `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

function makePoints(positions: Float32Array, colors: Float32Array, sizes: Float32Array, size: number, ref = 0): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const p = new THREE.Points(g, pointsMaterial(size, ref));
  p.frustumCulled = false;
  return p;
}

// ---------------------------------------------------------------- layers

interface Layer {
  group: THREE.Group;
  camDist: number;
  camHeight: number;
  update(dt: number, t: number, snap: Snapshot): void;
  apply(snap: Snapshot): void;
  pulse?(): void;
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpS = new THREE.Vector3();

export class World implements WorldApi {
  layer = 0;
  manual = false;
  fps = 60;
  frameMs = 16;
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(55, 1, 0.1, 5000);
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private layers: (Layer | null)[] = new Array(8).fill(null);
  private prevLayer = -1;
  private trans = 1;
  private snap: Snapshot;
  private lastSnap = 0;
  private quality: Q = 'medium';
  private autoTimer = 0;
  private lowFor = 0;
  private highFor = 0;
  private running = false;
  private lost = false;
  private last = performance.now();
  private lastRender = 0;
  private yaw = 0.6;
  private pitch = 0.35;
  private zoom = 1;
  private idle = 0;
  private stars!: THREE.Points;
  private accent = new THREE.Color('#4fd8ff');
  private fog = new THREE.Color('#05070c');
  private pulseV = 0;
  private era = 0;
  private fpsAcc = 0;
  private fpsN = 0;
  private particleMul = 1;

  constructor(private canvas: HTMLCanvasElement, private getState: () => GameState) {
    this.snap = snapshot(getState());
    this.quality = prefs.quality === 'auto' ? (matchMedia('(pointer: coarse)').matches ? 'medium' : 'high') : prefs.quality;
    this.initRenderer();
    this.bindInput();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }, false);
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.rebuild(); }, false);
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.last = performance.now(); });
  }

  private initRenderer(): void {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.fog = new THREE.FogExp2(0x05070c, 0.0009);
    this.scene.background = new THREE.Color('#03050a');
    this.scene.add(new THREE.HemisphereLight(0x8fb8ff, 0x0a0a14, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(5, 8, 4);
    this.scene.add(key);
    this.applyQuality();
    this.buildStars();
    this.resize();
  }

  private applyQuality(): void {
    const q = QUALITY[prefs.powerSave ? 'low' : this.quality];
    this.particleMul = q.particles;
    const dpr = Math.min(window.devicePixelRatio || 1, q.pr) * prefs.resolution;
    this.renderer.setPixelRatio(Math.max(0.5, dpr));
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (q.bloom && !prefs.powerSave) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      const size = new THREE.Vector2(window.innerWidth * q.bloomRes, window.innerHeight * q.bloomRes);
      this.bloom = new UnrealBloomPass(size, this.quality === 'ultra' ? 0.95 : 0.8, 0.45, 0.55);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.resize();
  }

  /** Full rebuild (after context restore or particle-count change). */
  rebuild(): void {
    for (const l of this.layers) if (l) { this.scene.remove(l.group); dispose(l.group); }
    this.layers = new Array(8).fill(null);
    if (this.stars) { this.scene.remove(this.stars); dispose(this.stars); }
    this.applyQuality();
    this.buildStars();
    this.ensureLayer(this.layer);
    this.layers[this.layer]!.group.scale.setScalar(1);
    this.layers[this.layer]!.group.visible = true;
  }

  private resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
    const q = QUALITY[this.quality];
    this.bloom?.setSize(w * q.bloomRes, h * q.bloomRes);
  }

  private bindInput(): void {
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    this.canvas.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.idle = 0; });
    window.addEventListener('pointerup', (e) => { pts.delete(e.pointerId); pinch = 0; });
    window.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); pinch = 0; });
    this.canvas.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (pts.size === 1) {
        this.yaw -= (e.clientX - p.x) * 0.005;
        this.pitch = Math.max(-1.2, Math.min(1.3, this.pitch + (e.clientY - p.y) * 0.004));
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (pinch) this.zoom = Math.max(0.4, Math.min(2.5, this.zoom * (pinch / d)));
        pinch = d;
      }
      p.x = e.clientX; p.y = e.clientY;
      this.idle = 0;
    });
    this.canvas.addEventListener('wheel', (e) => { this.zoom = Math.max(0.4, Math.min(2.5, this.zoom * (1 + Math.sign(e.deltaY) * 0.08))); this.idle = 0; }, { passive: true });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.ensureLayer(this.layer);
    this.layers[this.layer]!.group.visible = true;
    const loop = (now: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.frame(now);
    };
    requestAnimationFrame(loop);
  }

  stop(): void { this.running = false; }

  setLayer(i: number, manual = false): void {
    i = Math.max(0, Math.min(7, i));
    if (manual) this.manual = true;
    if (i === this.layer) return;
    this.ensureLayer(i);
    this.prevLayer = this.layer;
    this.layer = i;
    this.trans = 0;
    this.layers[i]!.group.visible = true;
    this.zoom = 1;
  }

  pulse(): void {
    this.pulseV = 1;
    this.layers[this.layer]?.pulse?.();
  }

  info(): Record<string, string | number> {
    const r = this.renderer.info.render;
    return { 'Render-Qualität': `${this.quality}${prefs.quality === 'auto' ? ' (auto)' : ''}`, 'Pixel-Ratio': this.renderer.getPixelRatio().toFixed(2), 'Draw Calls': r.calls, 'Dreiecke': r.triangles, 'Bloom': this.bloom ? 'an' : 'aus', 'Kontext': this.lost ? 'verloren' : 'ok' };
  }

  // ------------------------------------------------------------ frame

  private frame(now: number): void {
    if (this.lost || document.hidden) { this.last = now; return; }
    const cap = prefs.powerSave ? 30 : prefs.fpsCap;
    if (cap && now - this.lastRender < 1000 / cap - 2) return;
    const dtReal = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.lastRender = now;
    const motion = prefs.reducedMotion ? 0.25 : 1;
    const dt = dtReal * motion;
    const t = now / 1000;
    // snapshot (2 Hz)
    if (now - this.lastSnap > 500) {
      this.lastSnap = now;
      this.snap = snapshot(this.getState());
      if (this.snap.era !== this.era) this.setEra(this.snap.era);
      for (const l of this.layers) l?.apply(this.snap);
      this.syncQualityPref();
    }
    // layer transition
    if (this.trans < 1) {
      this.trans = Math.min(1, this.trans + dtReal / (prefs.reducedMotion ? 0.4 : 1.3));
      const e = easeInOut(this.trans);
      const cur = this.layers[this.layer]!;
      const up = this.layer > this.prevLayer;
      cur.group.scale.setScalar(up ? 3.5 - 2.5 * e : 0.02 + 0.98 * e);
      const prev = this.prevLayer >= 0 ? this.layers[this.prevLayer] : null;
      if (prev) {
        prev.group.scale.setScalar(up ? 1 - 0.98 * e : 1 + 2.5 * e);
        if (this.trans >= 1) prev.group.visible = false;
      }
    }
    for (let i = 0; i < 8; i++) {
      const l = this.layers[i];
      if (l && l.group.visible) l.update(dt, t, this.snap);
    }
    // camera
    this.idle += dtReal;
    if (this.idle > 4) this.yaw += dt * 0.04;
    const L = this.layers[this.layer]!;
    const dist = L.camDist * this.zoom;
    const target = tmpV.set(Math.cos(this.yaw) * Math.cos(this.pitch) * dist, Math.sin(this.pitch) * dist + L.camHeight, Math.sin(this.yaw) * Math.cos(this.pitch) * dist);
    this.camera.position.lerp(target, 1 - Math.exp(-dtReal * 3));
    if (this.pulseV > 0 && !prefs.reducedMotion) this.camera.position.addScalar((Math.random() - 0.5) * this.pulseV * 0.03 * dist / 10);
    this.camera.lookAt(0, 0, 0);
    this.pulseV = Math.max(0, this.pulseV - dtReal * 2.5);
    (this.stars.material as THREE.ShaderMaterial).uniforms.uTime!.value = t;
    this.stars.rotation.y += dt * 0.002;
    // render
    if (this.composer) this.composer.render(dtReal);
    else this.renderer.render(this.scene, this.camera);
    // fps measurement & auto quality
    const ms = performance.now() - now;
    this.frameMs = this.frameMs * 0.95 + ms * 0.05;
    this.fpsAcc += dtReal;
    this.fpsN++;
    if (this.fpsAcc >= 1) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
      this.autoQuality();
    }
  }

  private syncQualityPref(): void {
    const want: Q = prefs.quality === 'auto' ? this.quality : prefs.quality;
    if (want !== this.quality) { this.quality = want; this.rebuild(); }
    const pr = Math.max(0.5, Math.min(window.devicePixelRatio || 1, QUALITY[prefs.powerSave ? 'low' : this.quality].pr) * prefs.resolution);
    if (Math.abs(pr - this.renderer.getPixelRatio()) > 0.01) this.applyQuality();
  }

  private autoQuality(): void {
    if (prefs.quality !== 'auto' || prefs.powerSave) return;
    const cap = prefs.fpsCap || 60;
    if (this.fps < Math.min(45, cap * 0.75)) { this.lowFor++; this.highFor = 0; } else if (this.fps > cap * 0.95) { this.highFor++; this.lowFor = 0; } else { this.lowFor = 0; this.highFor = 0; }
    this.autoTimer++;
    const i = ORDER.indexOf(this.quality);
    if (this.lowFor >= 3 && i > 0) { this.quality = ORDER[i - 1]!; this.lowFor = 0; this.rebuild(); }
    else if (this.highFor >= 20 && i < 2) { this.quality = ORDER[i + 1]!; this.highFor = 0; this.rebuild(); }
  }

  private setEra(era: number): void {
    this.era = era;
    const p = ERAS[era - 1]!.palette;
    this.accent.set(p.accent);
    this.fog.set(p.fog);
    (this.scene.fog as THREE.FogExp2).color.copy(this.fog);
    (this.scene.background as THREE.Color).set(p.bg);
    for (const l of this.layers) l?.apply(this.snap);
  }

  // ------------------------------------------------------------ construction

  private buildStars(): void {
    const n = Math.floor(3500 * this.particleMul) + 500;
    const r = new Rng(7);
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = r.next() * 2 - 1, th = r.next() * Math.PI * 2, rad = 1200 + r.next() * 1500;
      const s = Math.sqrt(1 - u * u);
      pos.set([Math.cos(th) * s * rad, u * rad, Math.sin(th) * s * rad], i * 3);
      const c = new THREE.Color().setHSL(0.55 + r.range(-0.1, 0.15), 0.4, 0.6 + r.next() * 0.4);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = 0.5 + Math.pow(r.next(), 6) * 3;
    }
    this.stars = makePoints(pos, col, size, 1.6, 0);
    (this.stars.material as THREE.ShaderMaterial).fog = false;
    this.scene.add(this.stars);
  }

  private ensureLayer(i: number): void {
    if (this.layers[i]) return;
    const builders = [() => this.machines(), () => this.industry(), () => this.planet(false), () => this.planet(true), () => this.starSystem(), () => this.galaxy(), () => this.universe(), () => this.multiverse()];
    const l = builders[i]!();
    l.group.visible = false;
    this.scene.add(l.group);
    l.apply(this.snap);
    this.layers[i] = l;
  }

  /** Layer 0: the first machines around an energy core. */
  private machines(): Layer {
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 4), coreMaterial(this.accent));
    g.add(core);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(2.1, 32, 16), fresnelMaterial(this.accent, 3.5, 0.8));
    g.add(halo);
    const max = 400;
    const geo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const mat = new THREE.MeshStandardMaterial({ color: 0x9aa4b5, metalness: 0.85, roughness: 0.35, emissive: this.accent.clone(), emissiveIntensity: 0.25 });
    const inst = new THREE.InstancedMesh(geo, mat, max);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const r = new Rng(11);
    const slots: { a: number; rad: number; y: number; h: number; spin: number }[] = [];
    for (let i = 0; i < max; i++) {
      const ring = Math.floor(i / 24);
      slots.push({ a: (i % 24) / 24 * Math.PI * 2 + ring * 0.13, rad: 4 + ring * 1.15, y: r.range(-0.3, 0.3), h: r.range(0.6, 2.2), spin: r.range(-1, 1) });
    }
    inst.count = 0;
    g.add(inst);
    // energy particles flowing into the core
    const pn = Math.floor(900 * this.particleMul) + 100;
    const pos = new Float32Array(pn * 3), col = new Float32Array(pn * 3), size = new Float32Array(pn);
    const seeds = new Float32Array(pn * 3);
    for (let i = 0; i < pn; i++) {
      seeds.set([r.next() * Math.PI * 2, 2.2 + r.next() * 18, r.range(-2, 2)], i * 3);
      size[i] = 0.4 + r.next() * 0.8;
      col.set([this.accent.r, this.accent.g, this.accent.b], i * 3);
    }
    const flow = makePoints(pos, col, size, 3, 16);
    g.add(flow);
    // faint concentric guide rings on the ground plane
    const ringMat = new THREE.MeshBasicMaterial({ color: this.accent.clone(), transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
    for (let i = 0; i < 9; i++) {
      const rr = 4 + i * 2.3;
      const disc = new THREE.Mesh(new THREE.RingGeometry(rr - 0.03, rr + 0.03, 128, 1), ringMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = -1.2;
      g.add(disc);
    }
    let count = 0;
    let boost = 0;
    return {
      group: g, camDist: 16, camHeight: 1,
      apply: (snap) => {
        count = Math.min(max, snap.eraCounts[1]! + Math.floor(snap.eraCounts[2]! / 3));
        inst.count = count;
        (core.material as THREE.ShaderMaterial).uniforms.uColor!.value.copy(this.accent);
        (halo.material as THREE.ShaderMaterial).uniforms.uColor!.value.copy(this.accent);
        mat.emissive.copy(this.accent);
        const ca = flow.geometry.getAttribute('color') as THREE.BufferAttribute;
        for (let i = 0; i < pn; i++) ca.setXYZ(i, this.accent.r, this.accent.g, this.accent.b);
        ca.needsUpdate = true;
      },
      pulse: () => { boost = 1; },
      update: (dt, t) => {
        boost = Math.max(0, boost - dt * 2);
        core.rotation.y += dt * 0.3;
        core.rotation.x += dt * 0.1;
        const cm = core.material as THREE.ShaderMaterial;
        cm.uniforms.uTime!.value = t;
        cm.uniforms.uPulse!.value = boost;
        core.scale.setScalar(1 + boost * 0.25 + Math.sin(t * 2) * 0.03);
        for (let i = 0; i < count; i++) {
          const s = slots[i]!;
          const a = s.a + t * 0.05;
          tmpV.set(Math.cos(a) * s.rad, s.y + s.h * 0.25 - 1, Math.sin(a) * s.rad);
          tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -a + s.spin * t * 0.3);
          tmpS.set(1, s.h, 1);
          inst.setMatrixAt(i, tmpM.compose(tmpV, tmpQ, tmpS));
        }
        inst.instanceMatrix.needsUpdate = true;
        const pa = flow.geometry.getAttribute('position') as THREE.BufferAttribute;
        const speed = 0.15 + Math.min(1, count / 100) * 0.6 + boost;
        for (let i = 0; i < pn; i++) {
          let rad = seeds[i * 3 + 1]! - dt * speed * 6;
          if (rad < 1.3) rad = 2.2 + Math.random() * 18;
          seeds[i * 3 + 1] = rad;
          const a = seeds[i * 3]! + rad * 0.15 + t * 0.1;
          pa.setXYZ(i, Math.cos(a) * rad, seeds[i * 3 + 2]! * (rad / 20), Math.sin(a) * rad);
        }
        pa.needsUpdate = true;
        (flow.material as THREE.ShaderMaterial).uniforms.uTime!.value = t;
      },
    };
  }

  /** Layer 1: an industrial/computational city grid. */
  private industry(): Layer {
    const g = new THREE.Group();
    const N = 30, max = N * N;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x1b1f2a, metalness: 0.75, roughness: 0.35, emissive: this.accent.clone(), emissiveIntensity: 0.07 });
    const inst = new THREE.InstancedMesh(geo, mat, max);
    const r = new Rng(21);
    const cells: { x: number; z: number; h: number; d: number }[] = [];
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) {
      if (x % 6 === 0 || z % 6 === 0) continue;
      const dx = x - N / 2, dz = z - N / 2;
      cells.push({ x: dx * 1.4, z: dz * 1.4, h: 0.4 + Math.pow(r.next(), 3) * 7 * Math.exp(-(dx * dx + dz * dz) / 220), d: Math.hypot(dx, dz) });
    }
    cells.sort((a, b) => a.d - b.d);
    inst.count = 0;
    g.add(inst);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60, 30, 30), new THREE.MeshBasicMaterial({ color: this.accent.clone().multiplyScalar(0.25), wireframe: true, transparent: true, opacity: 0.18 }));
    ground.rotation.x = -Math.PI / 2;
    g.add(ground);
    // traffic / data streams along the roads
    const pn = Math.floor(1400 * this.particleMul) + 200;
    const pos = new Float32Array(pn * 3), col = new Float32Array(pn * 3), size = new Float32Array(pn);
    const lanes = new Float32Array(pn * 3);
    for (let i = 0; i < pn; i++) {
      const horiz = r.next() < 0.5;
      const lane = (Math.floor(r.next() * 6) * 6 - N / 2) * 1.4;
      lanes.set([horiz ? 1 : 0, lane, r.range(-21, 21)], i * 3);
      const warm = r.next() < 0.5;
      col.set(warm ? [1, 0.7, 0.3] : [this.accent.r, this.accent.g, this.accent.b], i * 3);
      size[i] = 0.3 + r.next() * 0.5;
    }
    const traffic = makePoints(pos, col, size, 3, 30);
    g.add(traffic);
    let built = 0;
    return {
      group: g, camDist: 48, camHeight: 16,
      apply: (snap) => {
        const total = snap.eraCounts[2]! + snap.eraCounts[3]! + snap.eraCounts[1]! / 4;
        built = Math.min(cells.length, Math.floor(total * 1.2));
        for (let i = 0; i < built; i++) {
          const c = cells[i]!;
          const grow = snap.era >= 3 ? 1.6 : 1;
          tmpV.set(c.x, 0, c.z);
          tmpS.set(1, c.h * grow, 1);
          inst.setMatrixAt(i, tmpM.compose(tmpV, tmpQ.identity(), tmpS));
        }
        inst.count = built;
        inst.instanceMatrix.needsUpdate = true;
        mat.emissive.copy(this.accent);
        (ground.material as THREE.MeshBasicMaterial).color.copy(this.accent).multiplyScalar(0.25);
      },
      update: (dt, t) => {
        const pa = traffic.geometry.getAttribute('position') as THREE.BufferAttribute;
        const active = Math.min(pn, Math.floor(pn * Math.min(1, built / 200 + 0.05)));
        for (let i = 0; i < pn; i++) {
          let p = lanes[i * 3 + 2]! + dt * (i % 2 ? 4 : -4);
          if (p > 21) p = -21; if (p < -21) p = 21;
          lanes[i * 3 + 2] = p;
          if (i >= active) { pa.setXYZ(i, 0, -999, 0); continue; }
          if (lanes[i * 3]) pa.setXYZ(i, p, 0.15, lanes[i * 3 + 1]!); else pa.setXYZ(i, lanes[i * 3 + 1]!, 0.15, p);
        }
        pa.needsUpdate = true;
        (traffic.material as THREE.ShaderMaterial).uniforms.uTime!.value = t;
        g.rotation.y = Math.sin(t * 0.03) * 0.05;
      },
    };
  }

  /** Layers 2 & 3: the planet; with orbit = satellites, ring and stations. */
  private planet(orbit: boolean): Layer {
    const g = new THREE.Group();
    const R = orbit ? 5 : 8;
    const pm = planetMaterial();
    const planet = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), pm);
    g.add(planet);
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.06, 64, 32), fresnelMaterial(new THREE.Color('#5fb4ff'), 3, 1.6));
    g.add(atmo);
    let sats: THREE.InstancedMesh | null = null;
    let ring: THREE.Mesh | null = null;
    const orbits: { r: number; inc: number; node: number; speed: number; ph: number }[] = [];
    if (orbit) {
      const max = 900;
      sats = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.03, 0.14), new THREE.MeshStandardMaterial({ color: 0xc9ccd6, metalness: 0.9, roughness: 0.3, emissive: new THREE.Color('#9fd8ff'), emissiveIntensity: 0.5 }), max);
      sats.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const r = new Rng(33);
      for (let i = 0; i < max; i++) orbits.push({ r: R * (1.25 + r.next() * 0.9), inc: r.range(-1.2, 1.2), node: r.next() * Math.PI * 2, speed: r.range(0.1, 0.35), ph: r.next() * Math.PI * 2 });
      sats.count = 0;
      g.add(sats);
      ring = new THREE.Mesh(new THREE.TorusGeometry(R * 1.7, 0.08, 8, 200), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: this.accent.clone(), emissiveIntensity: 1.2, metalness: 0.8, roughness: 0.2 }));
      ring.rotation.x = Math.PI / 2 + 0.25;
      ring.visible = false;
      g.add(ring);
    }
    let nSats = 0;
    return {
      group: g, camDist: orbit ? 30 : 30, camHeight: 0,
      apply: (snap) => {
        pm.uniforms.uSeed!.value = (snap.seed % 1000) / 37;
        pm.uniforms.uLights!.value = Math.min(1, (snap.eraCounts[3]! + snap.eraCounts[4]! + snap.eraCounts[2]! * 0.3) / 120);
        pm.uniforms.uAccent!.value.copy(this.accent);
        if (sats) {
          nSats = Math.min(orbits.length, Math.floor(snap.eraCounts[5]! * 3 + snap.eraCounts[6]! * 2));
          sats.count = nSats;
                  }
        if (ring) {
          ring.visible = snap.ring > 0;
          ring.scale.set(1, 1, 1 + snap.ring * 0.5);
        }
      },
      update: (dt, t) => {
        planet.rotation.y += dt * 0.03;
        pm.uniforms.uTime!.value = t;
        if (sats) {
          for (let i = 0; i < nSats; i++) {
            const o = orbits[i]!;
            const a = o.ph + t * o.speed;
            tmpV.set(Math.cos(a) * o.r, 0, Math.sin(a) * o.r);
            tmpV.applyAxisAngle(new THREE.Vector3(1, 0, 0), o.inc).applyAxisAngle(THREE.Object3D.DEFAULT_UP, o.node);
            tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -a);
            sats.setMatrixAt(i, tmpM.compose(tmpV, tmpQ, tmpS.set(1, 1, 1)));
          }
          sats.instanceMatrix.needsUpdate = true;
        }
        if (ring) ring.rotation.z += dt * 0.02;
      },
    };
  }

  /** Layer 4: home star system with planets and a Dyson swarm. */
  private starSystem(): Layer {
    const g = new THREE.Group();
    const sunColor = new THREE.Color('#ffb347');
    const sun = new THREE.Mesh(new THREE.IcosahedronGeometry(4, 5), coreMaterial(sunColor));
    g.add(sun);
    g.add(new THREE.Mesh(new THREE.SphereGeometry(6.5, 32, 16), fresnelMaterial(sunColor, 1.6, 1.3)));
    const light = new THREE.PointLight(0xffd9a0, 400, 0, 1.6);
    g.add(light);
    const r = new Rng(44);
    const planets: { m: THREE.Mesh; r: number; s: number; ph: number }[] = [];
    const colors = ['#a58c6f', '#3d7bd9', '#d6a35c', '#bfe6ff', '#ff5a2b', '#3fae5a'];
    for (let i = 0; i < 6; i++) {
      const rad = 10 + i * 5 + r.next() * 2;
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.4 + r.next() * (i === 3 ? 1.6 : 0.8), 24, 16), new THREE.MeshStandardMaterial({ color: colors[i]!, roughness: 0.8 }));
      g.add(m);
      const orbitLine = new THREE.Mesh(new THREE.RingGeometry(rad - 0.02, rad + 0.02, 128), new THREE.MeshBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide }));
      orbitLine.rotation.x = -Math.PI / 2;
      g.add(orbitLine);
      planets.push({ m, r: rad, s: 0.4 / Math.sqrt(rad), ph: r.next() * Math.PI * 2 });
    }
    const max = 2400;
    const swarm = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.35, 0.35), new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: new THREE.Color('#ffb347'), emissiveIntensity: 0.8, side: THREE.DoubleSide, metalness: 0.9, roughness: 0.2 }), max);
    const dirs: THREE.Vector3[] = [];
    for (let i = 0; i < max; i++) {
      const u = r.next() * 2 - 1, th = r.next() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      dirs.push(new THREE.Vector3(Math.cos(th) * s, u, Math.sin(th) * s).multiplyScalar(7.5 + r.next() * 1.2));
    }
    for (let i = 0; i < max; i++) {
      tmpQ.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dirs[i]!.clone().normalize());
      swarm.setMatrixAt(i, tmpM.compose(dirs[i]!, tmpQ, tmpS.set(1, 1, 1)));
    }
    swarm.count = 0;
    g.add(swarm);
    return {
      group: g, camDist: 55, camHeight: 8,
      apply: (snap) => {
        swarm.count = Math.min(max, Math.floor(snap.eraCounts[7]! * 6 + snap.dyson * 250));
      },
      pulse: () => { (sun.material as THREE.ShaderMaterial).uniforms.uPulse!.value = 0.8; },
      update: (dt, t) => {
        const sm = sun.material as THREE.ShaderMaterial;
        sm.uniforms.uTime!.value = t * 0.6;
        sm.uniforms.uPulse!.value = Math.max(0, sm.uniforms.uPulse!.value - dt * 2);
        for (const p of planets) {
          const a = p.ph + t * p.s;
          p.m.position.set(Math.cos(a) * p.r, 0, Math.sin(a) * p.r);
          p.m.rotation.y += dt * 0.5;
        }
        swarm.rotation.y += dt * 0.05;
        swarm.rotation.x = Math.sin(t * 0.05) * 0.2;
      },
    };
  }

  /** Layer 5: spiral galaxy; colonies light up. */
  private galaxy(): Layer {
    const g = new THREE.Group();
    const n = Math.floor(40000 * this.particleMul) + 4000;
    const r = new Rng(55);
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    const arms = 4;
    const core = new THREE.Color('#ffe7b0'), edge = new THREE.Color('#5d9bff'), pink = new THREE.Color('#ff7ad9');
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const d = Math.pow(r.next(), 1.6) * 60;
      const arm = (i % arms) / arms * Math.PI * 2;
      const spin = d * 0.12;
      const spread = (r.next() - 0.5) * (2 + d * 0.25) * Math.pow(r.next(), 2);
      const a = arm + spin + spread * 0.08;
      pos.set([Math.cos(a) * d + spread, (r.next() - 0.5) * (4 * Math.exp(-d / 20) + 0.6), Math.sin(a) * d + spread * 0.5], i * 3);
      c.copy(core).lerp(edge, Math.min(1, d / 45));
      if (r.next() < 0.04) c.copy(pink);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = 0.3 + Math.pow(r.next(), 5) * 2.5;
    }
    const pts = makePoints(pos, col, size, 1.6, 95);
    g.add(pts);
    // colonies = bright markers
    const cn = 300;
    const cpos = new Float32Array(cn * 3), ccol = new Float32Array(cn * 3), csize = new Float32Array(cn);
    for (let i = 0; i < cn; i++) {
      const k = Math.floor(r.next() * n);
      cpos.set([pos[k * 3]!, pos[k * 3 + 1]!, pos[k * 3 + 2]!], i * 3);
      ccol.set([0.3, 1, 0.85], i * 3);
      csize[i] = 0;
    }
    const cols = makePoints(cpos, ccol, csize, 7, 95);
    g.add(cols);
    g.rotation.x = 0.35;
    return {
      group: g, camDist: 95, camHeight: 20,
      apply: (snap) => {
        const sa = cols.geometry.getAttribute('aSize') as THREE.BufferAttribute;
        const lit = Math.min(cn, snap.colonies * 3 + snap.eraCounts[7]! + snap.eraCounts[6]!);
        for (let i = 0; i < cn; i++) sa.setX(i, i < lit ? 1 : 0);
        sa.needsUpdate = true;
      },
      update: (dt, t) => {
        g.rotation.y += dt * 0.015;
        (pts.material as THREE.ShaderMaterial).uniforms.uTime!.value = t;
        (cols.material as THREE.ShaderMaterial).uniforms.uTime!.value = t * 2;
      },
    };
  }

  /** Layer 6: cosmic web of galaxies. */
  private universe(): Layer {
    const g = new THREE.Group();
    const r = new Rng(66);
    const nodes: THREE.Vector3[] = [];
    for (let i = 0; i < 60; i++) nodes.push(new THREE.Vector3(r.range(-120, 120), r.range(-70, 70), r.range(-120, 120)));
    const n = Math.floor(45000 * this.particleMul) + 5000;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = nodes[Math.floor(r.next() * nodes.length)]!;
      const b = nodes[Math.floor(r.next() * nodes.length)]!;
      const onNode = r.next() < 0.35;
      const f = onNode ? 0 : r.next();
      const jitter = onNode ? 6 : 2.5;
      tmpV.copy(a).lerp(b, f);
      if (!onNode && a.distanceTo(b) > 110) { tmpV.copy(a); }
      pos.set([tmpV.x + r.range(-jitter, jitter), tmpV.y + r.range(-jitter, jitter), tmpV.z + r.range(-jitter, jitter)], i * 3);
      c.setHSL(0.6 + r.range(-0.12, 0.2), 0.7, 0.55 + r.next() * 0.3);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = onNode ? 0.8 + r.next() * 2 : 0.4 + r.next() * 0.6;
    }
    const pts = makePoints(pos, col, size, 3.4, 230);
    g.add(pts);
    return {
      group: g, camDist: 230, camHeight: 30,
      apply: (snap) => { (pts.material as THREE.ShaderMaterial).uniforms.uOpacity!.value = 0.6 + Math.min(0.4, snap.eraCounts[10]! / 200); },
      update: (dt, t) => { g.rotation.y += dt * 0.008; (pts.material as THREE.ShaderMaterial).uniforms.uTime!.value = t * 0.3; },
    };
  }

  /** Layer 7: multiverse bubbles. */
  private multiverse(): Layer {
    const g = new THREE.Group();
    const max = 160;
    const mat = fresnelMaterial(new THREE.Color('#b16dff'), 2.2, 1.4);
    const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 32, 16), mat, max);
    const r = new Rng(77);
    const data: { p: THREE.Vector3; s: number; ph: number }[] = [];
    for (let i = 0; i < max; i++) data.push({ p: new THREE.Vector3(r.range(-60, 60), r.range(-35, 35), r.range(-60, 60)), s: 2 + Math.pow(r.next(), 2) * 9, ph: r.next() * 6 });
    bubbles.count = 0;
    g.add(bubbles);
    const inner = new THREE.Mesh(new THREE.IcosahedronGeometry(6, 5), coreMaterial(new THREE.Color('#ffd700')));
    g.add(inner);
    let n = 0;
    return {
      group: g, camDist: 120, camHeight: 10,
      apply: (snap) => {
        n = Math.min(max, 8 + snap.eraCounts[11]! + snap.eraCounts[12]! * 2 + snap.prestige);
        bubbles.count = n;
        mat.uniforms.uColor!.value.copy(this.accent);
      },
      pulse: () => { (inner.material as THREE.ShaderMaterial).uniforms.uPulse!.value = 1; },
      update: (dt, t) => {
        for (let i = 0; i < n; i++) {
          const d = data[i]!;
          tmpV.copy(d.p).addScalar(Math.sin(t * 0.2 + d.ph) * 1.5);
          bubbles.setMatrixAt(i, tmpM.compose(tmpV, tmpQ.identity(), tmpS.setScalar(d.s * (1 + Math.sin(t * 0.5 + d.ph) * 0.05))));
        }
        bubbles.instanceMatrix.needsUpdate = true;
        const im = inner.material as THREE.ShaderMaterial;
        im.uniforms.uTime!.value = t;
        im.uniforms.uPulse!.value = Math.max(0, im.uniforms.uPulse!.value - dt * 2);
        inner.rotation.y += dt * 0.2;
        g.rotation.y += dt * 0.01;
      },
    };
  }
}

function easeInOut(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function dispose(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
  });
}

/** Probe for WebGL support without creating the full renderer. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
