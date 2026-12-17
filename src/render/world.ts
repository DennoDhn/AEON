/**
 * AEON world renderer (Three.js / WebGL).
 *
 * Twelve era scenes, each a self-contained THREE.Scene that reads a compact
 * snapshot of the game state twice per second (rendering never writes to the
 * simulation). The engine owns the renderer, the post chain (bloom + a single
 * finish pass for gravitational lensing, vignette, grain and chromatic
 * fringe), the camera rig, quality presets with adaptive resolution, era
 * transitions and the cinematic sequences.
 */
import * as THREE from 'three';
import { PROJECTS, projectStageCost } from '../content/projects';
import { hasLandmark } from './landmark';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { BUILDINGS } from '../content/buildings';
import { ERAS } from '../content/eras';
import type { GameState } from '../engine/state';
import type { Rates } from '../engine/economy';
import { HOME_SITE, NODE_BY_ID, SITES } from '../content/atlas';
import { RES_BY_ID } from '../content/resources';
import { RARITIES } from '../content/relics';
import { relicDef } from '../engine/relicfx';
import { mapChildren, primarySite, siteFlows } from '../engine/world';
import { AtlasScene } from './scenes/atlas';
import { prefs, type Quality } from '../ui/prefs';
import { CameraRig } from './camera';
import { sharedUniforms, type SharedUniforms } from './kit';
import { clearGeometryCache, opColor } from './field';
import type { EraScene, Snap } from './scenes/base';
import { GenesisScene, IndustrialScene, SingularityScene, PlanetaryScene } from './scenes/surface';
import { OrbitalScene, InterstellarScene, GalacticScene } from './scenes/space';
import { QuantumScene, GravityScene, DimensionalScene, MultiverseScene, BeyondScene } from './scenes/exotic';

export type Preset = Exclude<Quality, 'auto'>;
interface PresetCfg { pr: number; bloom: number; particles: number; detail: number; cap: number; shadows: boolean; post: boolean; grain: number; fps: number }
export const PRESETS: Record<Preset, PresetCfg> = {
  eco: { pr: 0.6, bloom: 0, particles: 0.25, detail: 0.3, cap: 8, shadows: false, post: false, grain: 0, fps: 30 },
  low: { pr: 0.85, bloom: 0, particles: 0.45, detail: 0.45, cap: 12, shadows: false, post: false, grain: 0, fps: 60 },
  medium: { pr: 1.25, bloom: 0.5, particles: 0.7, detail: 0.66, cap: 18, shadows: false, post: true, grain: 0, fps: 60 },
  high: { pr: 1.75, bloom: 0.6, particles: 1, detail: 1, cap: 24, shadows: true, post: true, grain: 0.02, fps: 60 },
  ultra: { pr: 2.25, bloom: 0.85, particles: 1.4, detail: 1, cap: 32, shadows: true, post: true, grain: 0.025, fps: 60 },
  cinematic: { pr: 2.5, bloom: 1, particles: 1.7, detail: 1, cap: 40, shadows: true, post: true, grain: 0.045, fps: 60 },
};
export const PRESET_ORDER: Preset[] = ['eco', 'low', 'medium', 'high', 'ultra', 'cinematic'];

const FACTORIES: Record<number, () => EraScene> = {
  1: () => new GenesisScene(), 2: () => new IndustrialScene(), 3: () => new SingularityScene(), 4: () => new PlanetaryScene(),
  5: () => new OrbitalScene(), 6: () => new InterstellarScene(), 7: () => new GalacticScene(), 8: () => new QuantumScene(),
  9: () => new GravityScene(), 10: () => new DimensionalScene(), 11: () => new MultiverseScene(), 12: () => new BeyondScene(),
};

const FinishShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null }, uTime: { value: 0 }, uVig: { value: 0.35 }, uGrain: { value: 0 }, uChroma: { value: 0.0015 },
    uLensC: { value: new THREE.Vector2(0.5, 0.5) }, uLensE: { value: 0 }, uLensH: { value: 0 }, uAspect: { value: 1 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVig; uniform float uGrain; uniform float uChroma;
    uniform vec2 uLensC; uniform float uLensE; uniform float uLensH; uniform float uAspect;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      if (uLensE > 0.0) {
        vec2 d = uv - uLensC; d.x *= uAspect;
        float r = length(d);
        if (r > uLensH) {
          float b = r - uLensE * uLensE / r;
          vec2 nd = normalize(d) * b; nd.x /= uAspect;
          uv = mix(uv, uLensC + nd, smoothstep(uLensH, uLensH * 1.15, r));
        }
      }
      vec2 c = uv - 0.5;
      float ca = uChroma * dot(c, c) * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ca).b;
      float v = smoothstep(0.95, 0.25, length(c * vec2(1.0, 0.85)));
      col *= mix(1.0, v, uVig);
      col += (h(vUv * 913.0) - 0.5) * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export interface FxToggles { bloom: boolean; particles: boolean; post: boolean; lens: boolean; shadows: boolean }
import type { Arrival, Pin, Selection, WorldView } from './api';
export type { Arrival, Pin, Selection } from './api';

export class World implements WorldView {
  readonly kind = '3d' as const;
  /** the renderer gave up (no WebGL 2, broken output, lost context): the app switches to the 2D map */
  onFail: ((reason: string) => void) | null = null;
  private failed = false;
  private renderErrors = 0;
  private healthAt = 0;
  private healthBad = 0;
  private lostAt = 0;
  private floatOk = true;
  /** era of the scene being shown (look) */
  view = 1;
  /** atlas node being shown (site or aggregate map) */
  node = HOME_SITE;
  manual = false;
  fps = 60;
  frameMs = 16;
  preset: Preset = 'high';
  fx: FxToggles = { bloom: true, particles: true, post: true, lens: true, shadows: true };
  stress = 1;
  /** dev: render every megaproject as completed (render-only, save untouched) */
  previewProjects = false;
  onScene: ((era: number) => void) | null = null;
  onFocus: ((name: string) => void) | null = null;
  /** a building group or a place was tapped in the world */
  onSelect: ((sel: Selection) => void) | null = null;
  /** screen positions of interactive labels, ~20×/s */
  onPins: ((pins: Pin[]) => void) | null = null;
  /** the player keeps zooming out at the edge of the map */
  onZoomOut: (() => void) | null = null;
  /** a node view became visible */
  onNode: ((id: string) => void) | null = null;
  private followedEra = 0;
  private lastPins = 0;
  renderer!: THREE.WebGLRenderer;
  camera = new THREE.PerspectiveCamera(50, 1, 0.5, 8000);
  rig: CameraRig;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private finish: ShaderPass | null = null;
  private u: SharedUniforms = sharedUniforms();
  private cur: EraScene | null = null;
  private snap: Snap;
  private lastSnap = 0;
  private running = false;
  private lost = false;
  private last = performance.now();
  private lastRender = 0;
  private fpsAcc = 0;
  private fpsN = 0;
  private drs = 1;
  private lowFor = 0;
  private highFor = 0;
  private fade: HTMLDivElement;
  private fadeV = 0;
  private fadeTarget = 0;
  private fadeSpeed = 2;
  private pending: { node: string; arrival: Arrival } | null = null;
  private seqDone: (() => void) | null = null;
  private shotReq: ((url: string) => void) | null = null;
  private focusIdx = 0;
  private time = 0;
  private buildMs = 0;

  constructor(private canvas: HTMLCanvasElement, private getState: () => GameState, private getLogV: () => number = () => 0, private getRates: (() => Rates) | null = null) {
    const st0 = getState();
    this.node = st0.world?.view && NODE_BY_ID[st0.world.view] ? st0.world.view : primarySite(st0, st0.era);
    this.followedEra = st0.era;
    this.snap = this.takeSnap();
    this.preset = this.initialPreset();
    this.initRenderer();
    this.rig = new CameraRig(this.camera, canvas);
    this.rig.onTap = (x, y) => this.pick(x, y);
    this.rig.onZoomOut = () => this.onZoomOut?.();
    this.fade = document.createElement('div');
    this.fade.className = 'world-fade';
    canvas.parentElement?.insertBefore(this.fade, canvas.nextSibling);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.lostAt = performance.now(); }, false);
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.lostAt = 0; this.rebuild(); }, false);
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.last = performance.now(); });
    this.view = this.sceneEra(this.node);
  }

  /** era look of a node */
  sceneEra(id: string): number {
    const n = NODE_BY_ID[id];
    if (!n) return 1;
    if (n.level === 'site') return n.scene ?? n.era;
    return n.era;
  }

  // ------------------------------------------------------------ public API

  /** Show an era's main site (developer views, sequences). */
  showEra(era: number, manual = false, arrival: Arrival = 'flight'): void {
    era = Math.max(1, Math.min(12, Math.round(era)));
    this.showNode(primarySite(this.getState(), era), manual, arrival);
  }

  /** Show a place of the atlas (a site or an aggregate map); with a transition if one is visible. */
  showNode(id: string, manual = true, arrival: Arrival = 'flight'): void {
    if (!NODE_BY_ID[id]) return;
    if (manual) this.manual = true;
    if (this.cur && id === this.node && !this.pending) return;
    const era = this.sceneEra(id);
    if (!this.cur || arrival === 'instant' || prefs.reducedMotion) {
      this.pending = null;
      this.fadeTarget = 0; this.fadeV = 0; this.fade.style.opacity = '0';
      this.swapScene(id, arrival === 'evolution' ? 'evolution' : 'instant');
      return;
    }
    this.pending = { node: id, arrival };
    const col = new THREE.Color(ERAS[era - 1]!.palette.glow);
    this.fade.style.background = arrival === 'evolution' ? `radial-gradient(circle at 50% 50%, #ffffff 0%, #${col.getHexString()} 45%, #000 100%)` : '#000';
    this.fadeTarget = 1;
    this.fadeSpeed = arrival === 'evolution' ? 1.1 : 2.6;
    const p = this.rig.pose();
    this.rig.flyTo({ ...p, dist: p.dist * (arrival === 'evolution' ? 0.35 : 1.8), pitch: p.pitch + 0.15 }, arrival === 'evolution' ? 1.2 : 0.55, 0);
  }

  /** follow the player's era again (leave manual view mode) */
  followEra(): void { this.manual = false; this.lastSnap = 0; this.showNode(primarySite(this.getState(), this.getState().era), false); }

  /** Era evolution: dive into the old world, white-out, arrive in the new one with a sweeping flight. */
  playEvolution(era: number): Promise<void> {
    return new Promise((res) => {
      this.seqDone = res;
      this.manual = false;
      // the new era opens new territory: show the region where it lies
      const st = this.getState();
      const first = SITES.find((x) => x.era === era);
      const target = first && !st.world.sites[first.id] ? first.parent! : primarySite(st, era);
      this.followedEra = era;
      if (prefs.reducedMotion) { this.showNode(target, false, 'instant'); this.seqDone = null; res(); return; }
      this.showNode(target, false, 'evolution');
    });
  }

  /** A camera flourish for big moments (research breakthrough, megaproject, prestige …). */
  flourish(kind: 'breakthrough' | 'project' | 'prestige' | 'colony' | 'infinity' | 'reality'): Promise<void> {
    return new Promise((res) => {
      const s = this.cur;
      if (!s || prefs.reducedMotion) { res(); return; }
      s.pulse();
      this.u.uPulse.value = 1;
      this.rig.shake = kind === 'prestige' || kind === 'reality' || kind === 'infinity' ? 1.4 : 0.6;
      const p0 = s.presets[0]!;
      const close = s.presets[1] ?? p0;
      const yaw = this.rig.pose().yaw;
      this.seqDone = res;
      this.rig.flyTo({ ...close, yaw: yaw + 0.8 }, 2.2, 0.15, () => this.rig.flyTo({ ...p0, yaw: yaw + 2.2 }, 3.2, 0.3, () => { const d = this.seqDone; this.seqDone = null; d?.(); }));
    });
  }

  skipSequence(): void {
    this.rig.cancelFlight();
    if (this.pending) { const p = this.pending; this.pending = null; this.swapScene(p.node, 'instant'); this.rig.cancelFlight(); }
    this.fadeTarget = 0;
    this.fadeV = 0;
    this.fade.style.opacity = '0';
    const d = this.seqDone; this.seqDone = null; d?.();
  }

  get busy(): boolean { return !!this.pending || !!this.seqDone; }

  setQuality(q: Quality): void {
    prefs.quality = q;
    const want = q === 'auto' ? this.initialPreset() : q;
    if (want !== this.preset) { this.preset = want; this.rebuild(); }
  }

  setCinematic(on: boolean): void { this.rig.setCinematic(on); }
  get cinematic(): boolean { return this.rig.cinematic; }
  presetNames(): string[] { return this.cur?.presets.map((p) => p.name ?? '') ?? []; }
  flyPreset(i: number): void { const p = this.cur?.presets[i]; if (p) this.rig.flyTo(p, 2, 0.2); }
  setFreeCamera(on: boolean): void { this.rig.setFree(on); }
  sceneTitle(): string { return NODE_BY_ID[this.node]?.name ?? this.cur?.title ?? ''; }

  focusNext(): string {
    const f = this.cur?.focusables() ?? [];
    if (!f.length) return '';
    const seen = new Set<string>();
    const list = f.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
    const t = list[this.focusIdx++ % list.length]!;
    this.rig.focus(t.p, Math.max(3, t.h));
    const name = t.id === 'shrine' ? 'Artefaktarchiv' : BUILDINGS.find((b) => b.id === t.id)?.name ?? NODE_BY_ID[t.id]?.name ?? t.id;
    this.onFocus?.(name);
    return name;
  }

  pulse(): void {
    this.u.uPulse.value = 1;
    this.cur?.pulse();
    this.rig.shake = Math.max(this.rig.shake, 0.25);
  }

  setFx(k: keyof FxToggles, v: boolean): void {
    this.fx[k] = v;
    if (k === 'shadows') this.rebuild();
    else this.applyFxVisibility();
  }

  setStress(m: number): void { this.stress = Math.max(1, m); this.lastSnap = 0; }

  screenshot(): Promise<string> { return new Promise((res) => { this.shotReq = res; }); }

  info(): Record<string, string | number> {
    const r = this.renderer.info;
    const gl = this.renderer.getContext();
    const st = this.cur?.stats() ?? { objects: 0, instances: 0 };
    return {
      'Szene': this.cur ? `${this.view} · ${this.sceneTitle()}` : '–',
      'Ort': this.node,
      'Qualität': `${this.preset}${prefs.quality === 'auto' ? ' (auto)' : ''}`,
      'Auflösung': `${this.renderer.getPixelRatio().toFixed(2)}× (dyn. ${(this.drs * 100).toFixed(0)} %)`,
      'FPS': this.fps.toFixed(0), 'Frame (CPU)': `${this.frameMs.toFixed(1)} ms`,
      'Draw Calls': r.render.calls, 'Dreiecke': r.render.triangles, 'Objekte': st.objects, 'Instanzen': st.instances,
      'Geometrien': r.memory.geometries, 'Texturen': r.memory.textures, 'Shader-Programme': r.programs?.length ?? 0,
      'WebGL': typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? 'WebGL 2' : 'WebGL 1', 'Kontext': this.lost ? 'verloren' : 'ok',
      'Szenenaufbau': `${this.buildMs.toFixed(0)} ms`,
    };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    if (!this.cur) this.swapScene(this.node, 'instant');
    const loop = (now: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.frame(now);
    };
    requestAnimationFrame(loop);
  }

  stop(): void { this.running = false; }

  /** Full rebuild (quality change, context restore). */
  rebuild(): void {
    const v = this.node;
    this.cur?.dispose();
    this.cur = null;
    clearGeometryCache();
    this.applyQuality();
    this.swapScene(v, 'keep');
  }

  // ------------------------------------------------------------ internals

  private initialPreset(): Preset {
    if (prefs.quality !== 'auto') return prefs.quality;
    if (prefs.powerSave) return 'eco';
    const coarse = matchMedia('(pointer: coarse)').matches;
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
    return coarse ? (mem <= 3 ? 'low' : 'medium') : 'high';
  }

  private cfg(): PresetCfg { return PRESETS[prefs.powerSave ? 'eco' : this.preset]; }

  private initRenderer(): void {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // post-processing renders into half-float targets: only where the GPU can render to them
    const ex = this.renderer.extensions;
    this.floatOk = ex.has('EXT_color_buffer_float') || ex.has('EXT_color_buffer_half_float');
    this.applyQuality();
  }

  private applyQuality(): void {
    const c = this.cfg();
    this.renderer.shadowMap.enabled = c.shadows && this.fx.shadows;
    this.composer?.dispose();
    this.composer = null;
    this.bloomPass = null;
    this.finish = null;
    this.renderPass = null;
    if (this.floatOk && (c.post || c.bloom > 0)) {
      this.composer = new EffectComposer(this.renderer);
      this.renderPass = new RenderPass(this.cur?.scene ?? new THREE.Scene(), this.camera);
      this.composer.addPass(this.renderPass);
      if (c.bloom > 0) {
        this.bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.5, 0.82);
        this.composer.addPass(this.bloomPass);
      }
      this.composer.addPass(new OutputPass());
      if (c.post) {
        this.finish = new ShaderPass(FinishShader);
        this.composer.addPass(this.finish);
      }
    }
    this.resize();
  }

  private resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    const c = this.cfg();
    const pr = Math.max(0.5, Math.min(window.devicePixelRatio || 1, c.pr) * prefs.resolution * this.drs);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(w, h);
    if (this.bloomPass) this.bloomPass.setSize(Math.round(w * pr * c.bloom), Math.round(h * pr * c.bloom));
    this.cur?.setPixelRatio(pr);
  }

  private takeSnap(): Snap {
    const s = this.getState();
    const node = NODE_BY_ID[this.node]!;
    const isSite = node.level === 'site';
    const counts: Record<string, number> = isSite ? { ...(s.world?.sites[this.node]?.b ?? {}) } : s.buildings;
    const eraPow = new Array(13).fill(0) as number[];
    const tot = new Array(13).fill(0) as number[];
    for (const b of BUILDINGS) tot[b.era]! += counts[b.id] ?? 0;
    for (let e = 1; e <= 12; e++) eraPow[e] = Math.log10(1 + tot[e]! * this.stress);
    const proj: Record<string, number> = {};
    for (const [k, v] of Object.entries(s.projects)) proj[k] = v.stage;
    if (this.previewProjects) for (const p of PROJECTS) proj[p.id] = p.stages;
    let prestige = 0;
    for (const k of Object.keys(s.prestige) as (keyof GameState['prestige'])[]) prestige += s.prestige[k].count;
    let logV = 0;
    try { logV = this.getLogV(); } catch { /* ignore */ }
    const snap: Snap = { era: s.era, maxEra: s.stats.maxEra, b: counts, eraPow, proj, colonies: this.previewProjects ? Math.max(12, s.exp.colonized.length) : s.exp.colonized.length, prestige, logV, stress: this.stress };
    const rates = this.getRates?.();
    if (isSite) {
      snap.site = this.node;
      const st = s.world?.sites[this.node];
      if (st) {
        const ops: Record<string, [number, number, number]> = {};
        for (const [bid, n] of Object.entries(st.b)) {
          if (!n) continue;
          const eff = rates?.eff[bid] ?? 1;
          ops[bid] = st.off[bid] || s.paused?.[bid] ? opColor('off') : eff < 0.95 ? opColor('short', eff) : st.mode[bid] === 1 ? opColor('over') : st.mode[bid] === -1 ? opColor('eco') : opColor('ok');
        }
        snap.ops = ops;
        snap.levels = { ...st.lv };
      }
      const rid = s.relics?.display[this.node];
      const rd = rid ? relicDef(rid) : null;
      snap.shrine = rd ? { id: rd.id, color: RARITIES[rd.rarity]!.color, shape: rd.shape, rarity: rd.rarity } : null;
      // legendary objects: a megaproject of this scene's era stands at that era's main site
      const se = this.sceneEra(this.node);
      if (s.world && primarySite(s, se) === this.node) {
        snap.landmarks = PROJECTS.filter((p) => p.era === se && hasLandmark(p.id) && (s.era >= p.era || this.previewProjects)).map((p) => {
          const ps = s.projects[p.id];
          const stage = this.previewProjects ? p.stages : ps?.stage ?? 0;
          let frac = 0;
          if (ps && stage < p.stages) {
            const cost = projectStageCost(p, stage);
            const ks = Object.keys(cost);
            frac = ks.reduce((a, r) => a + Math.min(1, (ps.progress[r]?.toNumber() ?? 0) / Math.max(1e-300, cost[r]!)), 0) / Math.max(1, ks.length);
          }
          return { id: p.id, name: p.name, stage, stages: p.stages, frac };
        });
      }
      if (rates && s.world) snap.flows = siteFlows(s, this.node, rates).map((f) => ({ from: f.from, to: f.to, color: RES_BY_ID[f.res]?.color ?? '#ffffff', w: f.w }));
    } else if (rates && s.world) {
      snap.atlas = { node: this.node, level: node.level, era: s.era, children: mapChildren(s, this.node, rates) };
    }
    return snap;
  }

  private swapScene(nodeId: string, arrival: 'instant' | 'evolution' | 'keep'): void {
    const keepPose = arrival === 'keep' ? this.rig.pose() : null;
    const t0 = performance.now();
    if (this.cur) this.cur.dispose();
    const c = this.cfg();
    const node = NODE_BY_ID[nodeId] ?? NODE_BY_ID[HOME_SITE]!;
    const era = this.sceneEra(node.id);
    const sc = node.level === 'site' ? FACTORIES[era]!() : new AtlasScene(node.id);
    let variant = 0;
    for (let i = 0; i < node.id.length; i++) variant = (variant * 31 + node.id.charCodeAt(i)) % 997;
    sc.init({ u: this.u, detail: c.detail, particles: c.particles, cap: c.cap, shadows: c.shadows && this.fx.shadows, renderer: this.renderer, variant: node.home ? 0 : variant, siteEras: node.eras });
    this.cur = sc;
    this.node = node.id;
    this.view = era;
    try { const st = this.getState(); if (st.world) st.world.view = node.id; } catch { /* ignore */ }
    this.snap = this.takeSnap();
    sc.apply(this.snap, true);
    if (this.snap.ops) for (const f of sc.fields) f.setOps(this.snap.ops);
    if (this.snap.levels) for (const f of sc.fields) f.setLevels(this.snap.levels);
    if (this.snap.landmarks) sc.setLandmarks(this.snap.landmarks);
    if (this.snap.shrine !== undefined) sc.setShrine(this.snap.shrine);
    if (this.snap.flows) sc.setFlows(this.snap.flows);
    sc.setPixelRatio(this.renderer.getPixelRatio());
    if (this.renderPass) this.renderPass.scene = sc.scene;
    if (this.bloomPass) { this.bloomPass.radius = sc.bloom.radius; this.bloomPass.threshold = sc.bloom.threshold; }
    this.renderer.toneMappingExposure = sc.exposure;
    // arrival frames the largest building district (when something is built here)
    if (node.level === 'site' && sc.frameArrival && !sc.presets.some((x) => x.name === 'Anlagen')) {
      const fr = sc.fieldFrame(this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
      if (fr) sc.presets = [fr, ...sc.presets];
    }
    this.rig.presets = sc.presets;
    this.rig.forgetCinePose();
    this.rig.limits = sc.limits;
    if (keepPose) this.rig.setPose({ ...keepPose }, true);
    else if (arrival === 'evolution') {
      const p0 = sc.presets[0]!;
      const p2 = sc.presets[2] ?? p0;
      this.rig.setPose({ ...p2, dist: Math.min(sc.limits.maxDist, p2.dist * 1.8), pitch: Math.min(1.3, p2.pitch + 0.5) }, true);
      this.rig.flyTo(p2, 3.2, 0, () => this.rig.flyTo(p0, 4.2, 0.2, () => { const d = this.seqDone; this.seqDone = null; d?.(); }));
    } else {
      const p0 = sc.presets[0]!;
      this.rig.setPose({ ...p0, dist: Math.min(sc.limits.maxDist, p0.dist * 1.6) }, true);
      this.rig.flyTo(p0, 1.6, 0);
    }
    this.applyFxVisibility();
    this.buildMs = performance.now() - t0;
    this.onScene?.(era);
    this.onNode?.(node.id);
  }

  private applyFxVisibility(): void {
    if (!this.cur) return;
    this.cur.scene.traverse((o) => { if ((o as THREE.Points).isPoints) o.visible = this.fx.particles; });
    if (this.bloomPass) this.bloomPass.strength = this.cur.bloom.strength * (this.fx.bloom ? 1 : 0);
  }

  /** projected interactive labels of the current view */
  pins(): Pin[] {
    if (!this.cur) return [];
    const w = window.innerWidth, h = window.innerHeight;
    const out: Pin[] = [];
    const v = new THREE.Vector3();
    for (const a of this.cur.anchors()) {
      v.copy(a.p).project(this.camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      const d = this.camera.position.distanceTo(a.p);
      out.push({ id: a.id, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, vis, scale: Math.max(0.6, Math.min(1.15, (a.h * 9) / Math.max(1, d))), n: a.n });
    }
    return out;
  }

  private pick(x: number, y: number): void {
    if (!this.cur) return;
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    let best: { p: THREE.Vector3; h: number; id: string } | null = null;
    let bd = Infinity;
    for (const f of this.cur.focusables()) {
      const c = f.p.clone().setY(f.p.y + f.h * 0.4);
      const d = ray.ray.distanceToPoint(c);
      const along = c.clone().sub(this.camera.position).dot(ray.ray.direction);
      if (along > 0 && d < Math.max(2, f.h * 0.6) && along < bd) { bd = along; best = f; }
    }
    if (!best) return;
    if (NODE_BY_ID[best.id]) { this.onSelect?.({ kind: 'node', id: best.id }); return; }
    this.rig.focus(best.p, Math.max(3, best.h));
    this.onFocus?.(BUILDINGS.find((b) => b.id === best!.id)?.name ?? best.id);
    this.onSelect?.({ kind: 'building', id: best.id, site: this.node });
  }

  /** fly the camera to a place marker or building group of the current view */
  focusOn(id: string): void {
    const a = this.cur?.anchors().find((x) => x.id === id);
    if (a) { this.rig.focus(a.p.clone().setY(a.p.y - a.h), Math.max(3, a.h)); return; }
    const l = this.cur?.landmarks.get(id);
    if (l) { this.rig.focus(l.group.position.clone().setY(l.group.position.y + l.height * 0.45), Math.max(10, l.height * 0.8)); this.onFocus?.(PROJECTS.find((p) => p.id === id)?.name ?? id); }
  }

  /** the site where a megaproject stands (null: not shown as a landmark) */
  landmarkSite(id: string): string | null {
    const p = PROJECTS.find((x) => x.id === id);
    if (!p || !hasLandmark(p.id)) return null;
    return primarySite(this.getState(), p.era);
  }

  private fail(reason: string): void {
    if (this.failed) return;
    this.failed = true;
    this.running = false;
    try { this.cur?.dispose(); this.composer?.dispose(); this.renderer.dispose(); } catch { /* ignore */ }
    this.canvas.style.display = 'none';
    this.fade.remove();
    this.onFail?.(reason);
  }

  /** Renders the current view into a tiny 8-bit target and checks that something is visible. */
  private healthCheck(): boolean {
    const sc = this.cur;
    if (!sc) return true;
    const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.UnsignedByteType });
    const buf = new Uint8Array(16 * 16 * 4);
    try {
      this.renderer.setRenderTarget(rt);
      this.renderer.render(sc.scene, this.camera);
      this.renderer.readRenderTargetPixels(rt, 0, 0, 16, 16, buf);
    } finally {
      this.renderer.setRenderTarget(null);
      rt.dispose();
    }
    let sum = 0;
    for (let i = 0; i < buf.length; i += 4) sum += buf[i]! + buf[i + 1]! + buf[i + 2]!;
    return sum > 0;
  }

  private frame(now: number): void {
    if (this.failed) return;
    if (this.lost) { if (this.lostAt && now - this.lostAt > 5000) this.fail('Der Grafikkontext ging verloren und wurde nicht wiederhergestellt.'); this.last = now; return; }
    if (document.hidden) { this.last = now; return; }
    try { this.frameInner(now); this.renderErrors = 0; } catch (e) {
      console.error(e);
      if (++this.renderErrors >= 3) {
        if (this.composer) { this.floatOk = false; this.applyQuality(); this.renderErrors = 0; }
        else this.fail(`Darstellungsfehler: ${(e as Error)?.message ?? e}`);
      }
    }
    // output check: a few seconds after start and after every quality step down
    if (this.cur && !this.pending && now - this.healthAt > (this.healthBad ? 1500 : 4000) && this.healthAt >= 0) {
      this.healthAt = now;
      let ok = true;
      try { ok = this.healthCheck(); } catch { ok = false; }
      if (ok) this.healthAt = -1; // passed once: stop checking
      else if (++this.healthBad === 1 && this.composer) { this.floatOk = false; this.applyQuality(); }
      else if (this.healthBad >= 3) this.fail('Die 3D-Ausgabe blieb leer.');
    }
  }

  private frameInner(now: number): void {
    const c = this.cfg();
    const cap = prefs.powerSave ? 30 : Math.min(c.fps, prefs.fpsCap || 120);
    if (cap && now - this.lastRender < 1000 / cap - 2) return;
    const t0 = performance.now();
    this.renderer.info.reset(); // count the whole frame (scene + post passes), see initRenderer
    const dtReal = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.lastRender = now;
    const dt = dtReal * (prefs.reducedMotion ? 0.3 : 1);
    this.time += dt;
    this.u.uTime.value = this.time;
    this.u.uPulse.value = Math.max(0, this.u.uPulse.value - dtReal * 2.5);
    // fade / transitions
    if (this.fadeV !== this.fadeTarget) {
      const step = dtReal * this.fadeSpeed;
      this.fadeV = this.fadeTarget > this.fadeV ? Math.min(this.fadeTarget, this.fadeV + step) : Math.max(this.fadeTarget, this.fadeV - step * 0.8);
      this.fade.style.opacity = this.fadeV.toFixed(3);
      if (this.fadeV >= 1 && this.pending) {
        const p = this.pending;
        this.pending = null;
        this.swapScene(p.node, p.arrival === 'evolution' ? 'evolution' : 'instant');
        this.fadeTarget = 0;
        this.fadeSpeed = p.arrival === 'evolution' ? 0.7 : 1.6;
      }
    }
    if (now - this.lastSnap > 500) {
      this.lastSnap = now;
      this.snap = this.takeSnap();
      this.cur?.apply(this.snap, false);
      if (this.cur && this.snap.ops) for (const f of this.cur.fields) f.setOps(this.snap.ops);
      if (this.cur && this.snap.levels) for (const f of this.cur.fields) f.setLevels(this.snap.levels);
      if (this.cur && this.snap.landmarks) this.cur.setLandmarks(this.snap.landmarks);
      if (this.cur && this.snap.shrine !== undefined) this.cur.setShrine(this.snap.shrine);
      if (this.snap.flows) this.cur?.setFlows(this.snap.flows);
      // follow the civilisation's newest era unless the player navigates
      if (!this.manual && this.snap.era !== this.followedEra && !this.pending && !this.seqDone) { this.followedEra = this.snap.era; this.showNode(primarySite(this.getState(), this.snap.era), false); }
    }
    this.rig.update(dtReal, prefs.reducedMotion);
    const sc = this.cur;
    if (sc) {
      sc.update(dt, this.time, this.camera);
      if (this.finish) {
        const U = this.finish.uniforms;
        U.uTime!.value = this.time % 100;
        U.uGrain!.value = this.fx.post ? c.grain : 0;
        U.uVig!.value = this.fx.post ? 0.38 : 0;
        U.uChroma!.value = this.fx.post ? (this.preset === 'cinematic' ? 0.004 : 0.0015) : 0;
        U.uAspect!.value = this.camera.aspect;
        const L = sc.lens;
        if (L && this.fx.lens) {
          const p = L.pos.clone().project(this.camera);
          const camDist = this.camera.position.distanceTo(L.pos);
          const ang = Math.atan(L.radius / Math.max(1, camDist));
          const hScreen = (ang / (THREE.MathUtils.degToRad(this.camera.fov) / 2)) * 0.5;
          const visible = p.z < 1 && Math.abs(p.x) < 1.6 && Math.abs(p.y) < 1.6;
          U.uLensC!.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
          U.uLensH!.value = hScreen * 1.02;
          U.uLensE!.value = visible ? hScreen * (0.75 + L.strength * 3) : 0;
        } else U.uLensE!.value = 0;
      }
      if (this.composer) this.composer.render(dtReal);
      else this.renderer.render(sc.scene, this.camera);
      if (this.shotReq) { const r = this.shotReq; this.shotReq = null; r(this.canvas.toDataURL('image/png')); }
      if (this.onPins && now - this.lastPins > 50) { this.lastPins = now; this.onPins(this.pins()); }
    }
    const ms = performance.now() - t0;
    this.frameMs = this.frameMs * 0.93 + ms * 0.07;
    this.fpsAcc += dtReal;
    this.fpsN++;
    if (this.fpsAcc >= 1) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
      this.adapt(cap);
    }
  }

  /** dynamic resolution first, then (in auto mode) preset steps */
  private adapt(cap: number): void {
    if (this.pending || this.seqDone) return;
    const target = Math.min(cap, 60);
    if (this.fps < target * 0.8) { this.lowFor++; this.highFor = 0; } else if (this.fps > target * 0.95) { this.highFor++; this.lowFor = 0; } else { this.lowFor = 0; this.highFor = 0; }
    if (this.lowFor >= 2 && this.drs > 0.6) { this.drs = Math.max(0.6, this.drs - 0.1); this.lowFor = 0; this.resize(); return; }
    if (this.highFor >= 6 && this.drs < 1) { this.drs = Math.min(1, this.drs + 0.05); this.highFor = 0; this.resize(); return; }
    if (prefs.quality !== 'auto' || prefs.powerSave) return;
    const i = PRESET_ORDER.indexOf(this.preset);
    if (this.lowFor >= 3 && this.drs <= 0.6 && i > 0) { this.preset = PRESET_ORDER[i - 1]!; this.drs = 0.85; this.lowFor = 0; this.rebuild(); }
    else if (this.highFor >= 30 && this.drs >= 1 && i < PRESET_ORDER.indexOf('high')) { this.preset = PRESET_ORDER[i + 1]!; this.highFor = 0; this.rebuild(); }
  }
}

/** Probe for WebGL 2 (required by the 3D renderer) without creating the full renderer. */
export function webglAvailable(): boolean {
  return probeWebGL().ok;
}

export function probeWebGL(): { ok: boolean; reason: string } {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (gl) { gl.getExtension('WEBGL_lose_context')?.loseContext(); return { ok: true, reason: '' }; }
    const g1 = c.getContext('webgl');
    return { ok: false, reason: g1 ? 'Nur WebGL 1 verfügbar – die 3D-Welt benötigt WebGL 2.' : 'WebGL ist deaktiviert oder wird nicht unterstützt.' };
  } catch (e) {
    return { ok: false, reason: `WebGL-Prüfung fehlgeschlagen: ${(e as Error)?.message ?? e}` };
  }
}
