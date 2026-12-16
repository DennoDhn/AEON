/**
 * 2D world map: the full play surface for devices without usable WebGL 2.
 *
 * Draws the same places, building complexes, material flows and map levels
 * as the 3D world on a plain canvas, with the same interaction contract
 * (pins, selection, zoom-out to the next level), so every gameplay feature
 * of the world system works on any browser.
 */
import { children, NODE_BY_ID, sitesUnder, type NodeDef } from '../content/atlas';
import { BLD_BY_ID, type BuildingDef } from '../content/buildings';
import { ERAS } from '../content/eras';
import { RES_BY_ID } from '../content/resources';
import type { Rates } from '../engine/economy';
import type { GameState } from '../engine/state';
import { mapChildren, primarySite, siteFlows, type MapChild, type SiteFlow } from '../engine/world';
import { prefs, type Quality } from '../ui/prefs';
import type { Arrival, FlourishKind, Pin, Selection, WorldView } from './api';

interface Item { id: string; x: number; y: number; r: number; color: string; label: string; n: number; dim: number; kind: 'group' | 'node'; state?: MapChild; b?: BuildingDef }
interface Dot { a: Item | { x: number; y: number }; b: Item | { x: number; y: number }; color: string; t: number; speed: number }

const TAU = Math.PI * 2;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
const mainRes = (b: BuildingDef) => Object.keys(b.prod)[0] ?? Object.keys(b.storage)[0] ?? 'energy';

export class FlatWorld implements WorldView {
  readonly kind = '2d' as const;
  node: string;
  view = 1;
  manual = false;
  fps = 60;
  frameMs = 0;
  onScene: ((era: number) => void) | null = null;
  onFocus: ((name: string) => void) | null = null;
  onSelect: ((sel: Selection) => void) | null = null;
  onPins: ((pins: Pin[]) => void) | null = null;
  onZoomOut: (() => void) | null = null;
  onNode: ((id: string) => void) | null = null;
  /** why the 3D world is not used (shown in diagnostics) */
  reason = '';
  private ctx: CanvasRenderingContext2D;
  private running = false;
  private items: Item[] = [];
  private dots: Dot[] = [];
  private cam = { x: 0, y: 0, z: 1 };
  private camT = { x: 0, y: 0, z: 1 };
  private zMin = 0.4;
  private zMax = 3;
  private fade = 0;
  private fadeTarget = 0;
  private pending: string | null = null;
  private flash = 0;
  private ripple = -1;
  private seqDone: (() => void) | null = null;
  private lastSnap = 0;
  private lastPins = 0;
  private last = performance.now();
  private time = 0;
  private outPress = 0;
  private followedEra: number;
  private bgSeed = 1;
  private focusIdx = 0;
  private fpsAcc = 0;
  private fpsN = 0;
  private stars: [number, number, number][] = [];

  constructor(private canvas: HTMLCanvasElement, private getState: () => GameState, private getRates: () => Rates) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    const s = getState();
    this.node = s.world?.view && NODE_BY_ID[s.world.view] ? s.world.view : primarySite(s, s.era);
    this.followedEra = s.era;
    const r = rng(99);
    for (let i = 0; i < 260; i++) this.stars.push([r() * 2 - 1, r() * 2 - 1, r()]);
    this.bindInput();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  // ------------------------------------------------------------ WorldView

  start(): void {
    if (this.running) return;
    this.running = true;
    this.enter(this.node);
    const loop = (t: number) => { if (!this.running) return; requestAnimationFrame(loop); this.frame(t); };
    requestAnimationFrame(loop);
  }

  stop(): void { this.running = false; }

  showNode(id: string, manual = true, arrival: Arrival = 'flight'): void {
    if (!NODE_BY_ID[id]) return;
    if (manual) this.manual = true;
    if (id === this.node && !this.pending) return;
    if (arrival === 'instant' || prefs.reducedMotion) { this.pending = null; this.enter(id); return; }
    this.pending = id;
    this.fadeTarget = 1;
    if (arrival === 'evolution') this.flash = 1;
  }

  showEra(era: number, manual = false, arrival: Arrival = 'flight'): void {
    this.showNode(primarySite(this.getState(), Math.max(1, Math.min(12, era))), manual, arrival);
  }

  followEra(): void { this.manual = false; this.showNode(primarySite(this.getState(), this.getState().era), false); }

  playEvolution(era: number): Promise<void> {
    return new Promise((res) => {
      const st = this.getState();
      this.followedEra = era;
      this.manual = false;
      this.flash = 1;
      this.seqDone = res;
      const first = sitesUnder(NODE_BY_ID.mv!.id).find((x) => x.era === era);
      this.showNode(first && !st.world.sites[first.id] ? first.parent! : primarySite(st, era), false, 'evolution');
      setTimeout(() => { const d = this.seqDone; this.seqDone = null; d?.(); }, 2600);
    });
  }

  flourish(_kind: FlourishKind): Promise<void> {
    this.ripple = 0;
    return new Promise((res) => setTimeout(res, 1800));
  }

  skipSequence(): void {
    if (this.pending) { const p = this.pending; this.pending = null; this.enter(p); }
    this.fade = 0; this.fadeTarget = 0; this.flash = 0;
    const d = this.seqDone; this.seqDone = null; d?.();
  }

  pulse(): void { this.ripple = 0; }
  setCinematic(_on: boolean): void { /* the 2D map has no camera autopilot */ }

  focusNext(): string {
    if (!this.items.length) return '';
    const it = this.items[this.focusIdx++ % this.items.length]!;
    this.focusOn(it.id);
    this.onFocus?.(it.label);
    return it.label;
  }

  focusOn(id: string): void {
    const it = this.items.find((x) => x.id === id);
    if (!it) return;
    this.camT.x = it.x; this.camT.y = it.y;
    this.camT.z = Math.min(this.zMax, Math.max(this.camT.z, 1.6));
  }

  presetNames(): string[] { return ['Übersicht', 'Nah']; }
  flyPreset(i: number): void { this.camT = { x: 0, y: 0, z: i === 0 ? this.fitZoom() : Math.min(this.zMax, this.fitZoom() * 2) }; }
  sceneTitle(): string { return NODE_BY_ID[this.node]?.name ?? ''; }
  setQuality(_q: Quality): void { /* 2D map: nothing to scale */ }

  info(): Record<string, string | number> {
    return { 'Renderer': '2D-Karte (Canvas)', 'Grund': this.reason || '–', 'Ort': this.node, 'FPS': this.fps.toFixed(0), 'Frame': `${this.frameMs.toFixed(1)} ms`, 'Objekte': this.items.length, 'Flusspunkte': this.dots.length };
  }

  // ------------------------------------------------------------ scene

  private get W() { return this.canvas.clientWidth || window.innerWidth; }
  private get H() { return this.canvas.clientHeight || window.innerHeight; }

  private resize(): void {
    const pr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.W * pr);
    this.canvas.height = Math.round(this.H * pr);
    this.ctx.setTransform(pr, 0, 0, pr, 0, 0);
  }

  private fitZoom(): number {
    let r = 120;
    for (const it of this.items) r = Math.max(r, Math.hypot(it.x, it.y) + it.r + 30);
    return Math.max(0.25, Math.min(2.2, (Math.min(this.W, this.H * 1.3) * 0.42) / r));
  }

  private enter(id: string): void {
    const n = NODE_BY_ID[id]!;
    this.node = id;
    this.view = n.level === 'site' ? n.scene ?? n.era : n.era;
    this.bgSeed = hash(id);
    try { const st = this.getState(); if (st.world) st.world.view = id; } catch { /* ignore */ }
    this.rebuild(true);
    const z = this.fitZoom();
    this.zMin = z * 0.55; this.zMax = z * 4;
    this.cam = { x: 0, y: 0, z: z * 0.8 };
    this.camT = { x: 0, y: 0, z };
    this.outPress = 0;
    this.onScene?.(this.view);
    this.onNode?.(id);
  }

  /** (re)build items from the live state; keeps layout stable */
  private rebuild(full: boolean): void {
    const s = this.getState();
    const n = NODE_BY_ID[this.node]!;
    let rates: Rates | null = null;
    try { rates = this.getRates(); } catch { /* ignore */ }
    if (n.level === 'site') {
      const st = s.world.sites[this.node];
      const ids = Object.keys(st?.b ?? {}).filter((b) => BLD_BY_ID[b]).sort((a, b) => BLD_BY_ID[a]!.era - BLD_BY_ID[b]!.era || BLD_BY_ID[a]!.tier - BLD_BY_ID[b]!.tier);
      const items: Item[] = [];
      ids.forEach((bid, i) => {
        const b = BLD_BY_ID[bid]!;
        const k = st!.b[bid] ?? 0;
        // golden-angle spiral around the hub: older types inside, newer outside
        const ang = i * 2.39996 + (this.bgSeed % 100) * 0.01;
        const rad = 95 + 46 * Math.sqrt(i + 1);
        const r = 16 + Math.min(34, Math.log10(1 + k) * 13);
        items.push({ id: bid, x: Math.cos(ang) * rad, y: Math.sin(ang) * rad * 0.8, r, color: RES_BY_ID[mainRes(b)]?.color ?? '#9fb4ff', label: b.name, n: k, dim: st!.off[bid] ? 0.35 : b.era < (n.scene ?? n.era) - 1 ? 0.7 : 1, kind: 'group', b });
      });
      this.items = items;
      if (rates) this.setFlows(siteFlows(s, this.node, rates));
      else this.dots = [];
    } else {
      const kids: MapChild[] = rates ? mapChildren(s, this.node, rates) : children(this.node).map((c) => ({ id: c.id, name: c.name, level: c.level, open: false, known: false, locked: true, scanning: false, units: 0, value: -Infinity, color: c.color, pos: c.pos, top: [], scene: 1 }));
      const R = n.level === 'region' ? 300 : n.level === 'continent' ? 340 : 360;
      this.items = kids.map((c) => ({ id: c.id, x: c.pos[0] * R, y: -c.pos[1] * R, r: c.open ? 22 + Math.min(30, Math.log10(1 + c.units) * 8) : 16, color: c.color, label: c.name, n: c.units, dim: c.open ? 1 : c.locked ? 0.3 : 0.6, kind: 'node', state: c }));
      if (full || this.dots.length === 0) {
        const open = this.items.filter((x) => x.state?.open);
        const hub = open.sort((a, b) => (b.state!.value) - (a.state!.value))[0];
        this.dots = [];
        if (hub) for (const it of open) if (it !== hub) for (let q = 0; q < 6; q++) this.dots.push({ a: it, b: hub, color: it.color, t: q / 6, speed: 0.12 });
      }
    }
  }

  private setFlows(flows: SiteFlow[]): void {
    const byId = new Map(this.items.map((x) => [x.id, x]));
    const hub = { x: 0, y: 0 };
    const edge = { x: -420, y: 260 };
    const dots: Dot[] = [];
    for (const f of flows) {
      const a = f.from === 'in' ? edge : byId.get(f.from);
      const b = f.to === 'hub' ? hub : byId.get(f.to);
      if (!a || !b) continue;
      const color = RES_BY_ID[f.res]?.color ?? '#fff';
      for (let q = 0; q < f.w * 2; q++) dots.push({ a, b, color, t: q / (f.w * 2), speed: 0.18 });
    }
    this.dots = dots;
  }

  // ------------------------------------------------------------ input

  private toWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.W / 2) / this.cam.z + this.cam.x, y: (sy - this.H / 2) / this.cam.z + this.cam.y };
  }

  private toScreen(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.cam.x) * this.cam.z + this.W / 2, y: (y - this.cam.y) * this.cam.z + this.H / 2 };
  }

  private zoomBy(f: number): void {
    const z = this.camT.z * f;
    if (z < this.zMin && f < 1) {
      this.outPress += 1;
      if (this.outPress >= 3) { this.outPress = 0; this.onZoomOut?.(); }
    }
    this.camT.z = Math.max(this.zMin, Math.min(this.zMax, z));
  }

  private bindInput(): void {
    const c = this.canvas;
    const pts = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch0 = 0, down = { x: 0, y: 0 };
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; down = { x: e.clientX, y: e.clientY }; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a!.x - b!.x, a!.y - b!.y); } });
    c.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (pts.size === 1) {
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        moved += Math.abs(dx) + Math.abs(dy);
        this.camT.x -= dx / this.cam.z; this.camT.y -= dy / this.cam.z;
        this.cam.x = this.camT.x; this.cam.y = this.camT.y;
      }
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (pinch0 > 0) this.zoomBy(d / pinch0);
        pinch0 = d; moved += 10;
      }
    });
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      if (pts.size === 0 && moved < 8) this.tap(down.x, down.y);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', (e) => pts.delete(e.pointerId));
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomBy(e.deltaY > 0 ? 0.88 : 1.14); }, { passive: false });
  }

  private tap(sx: number, sy: number): void {
    const w = this.toWorld(sx, sy);
    let best: Item | null = null, bd = Infinity;
    for (const it of this.items) {
      const d = Math.hypot(it.x - w.x, it.y - w.y) - it.r - 14 / this.cam.z;
      if (d < 0 && d < bd) { bd = d; best = it; }
    }
    if (!best) return;
    if (best.kind === 'node') this.onSelect?.({ kind: 'node', id: best.id });
    else { this.focusOn(best.id); this.onFocus?.(best.label); this.onSelect?.({ kind: 'building', id: best.id, site: this.node }); }
  }

  // ------------------------------------------------------------ frame

  private frame(now: number): void {
    if (document.hidden) { this.last = now; return; }
    if (prefs.powerSave && now - this.last < 32) return;
    const t0 = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    // transitions
    if (this.fade !== this.fadeTarget) {
      this.fade = this.fadeTarget > this.fade ? Math.min(1, this.fade + dt * 4) : Math.max(0, this.fade - dt * 3);
      if (this.fade >= 1 && this.pending) { const p = this.pending; this.pending = null; this.enter(p); this.fadeTarget = 0; }
    }
    this.flash = Math.max(0, this.flash - dt * 0.6);
    if (this.ripple >= 0) { this.ripple += dt; if (this.ripple > 1.4) this.ripple = -1; }
    if (now - this.lastSnap > 500) {
      this.lastSnap = now;
      this.rebuild(false);
      const s = this.getState();
      if (!this.manual && s.era !== this.followedEra && !this.pending && !this.seqDone) { this.followedEra = s.era; this.showNode(primarySite(s, s.era), false); }
    }
    const k = 1 - Math.pow(0.001, dt);
    this.cam.x += (this.camT.x - this.cam.x) * k;
    this.cam.y += (this.camT.y - this.cam.y) * k;
    this.cam.z += (this.camT.z - this.cam.z) * k;
    for (const d of this.dots) d.t = (d.t + dt * d.speed * (prefs.reducedMotion ? 0.3 : 1)) % 1;
    this.draw();
    if (this.onPins && now - this.lastPins > 50) { this.lastPins = now; this.onPins(this.pins()); }
    this.frameMs = this.frameMs * 0.9 + (performance.now() - t0) * 0.1;
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc >= 1) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
  }

  private pins(): Pin[] {
    return this.items.map((it) => {
      const p = this.toScreen(it.x, it.y - it.r);
      return { id: it.id, x: p.x, y: p.y - 4, vis: p.x > -40 && p.x < this.W + 40 && p.y > -40 && p.y < this.H + 40, scale: Math.max(0.75, Math.min(1.1, this.cam.z)), n: it.n };
    });
  }

  private draw(): void {
    const g = this.ctx, W = this.W, H = this.H;
    const n = NODE_BY_ID[this.node]!;
    const pal = ERAS[Math.max(0, Math.min(11, this.view - 1))]!.palette;
    this.background(g, n, pal, W, H);
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(this.cam.z, this.cam.z);
    g.translate(-this.cam.x, -this.cam.y);
    if (n.level === 'site') this.drawSite(g, pal); else this.drawMap(g, n);
    // flows
    g.globalCompositeOperation = 'lighter';
    for (const d of this.dots) {
      const x = d.a.x + (d.b.x - d.a.x) * d.t, y = d.a.y + (d.b.y - d.a.y) * d.t - Math.sin(d.t * Math.PI) * 18;
      g.fillStyle = d.color;
      g.globalAlpha = 0.85 * Math.sin(d.t * Math.PI);
      g.beginPath(); g.arc(x, y, 2.6 / Math.sqrt(this.cam.z), 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    if (this.ripple >= 0) {
      g.strokeStyle = pal.accent;
      g.lineWidth = 3 / this.cam.z;
      g.globalAlpha = Math.max(0, 1 - this.ripple / 1.4);
      g.beginPath(); g.arc(0, 0, 40 + this.ripple * 320, 0, TAU); g.stroke();
      g.globalAlpha = 1;
    }
    g.globalCompositeOperation = 'source-over';
    g.restore();
    if (this.fade > 0) { g.fillStyle = `rgba(0,0,0,${this.fade.toFixed(3)})`; g.fillRect(0, 0, W, H); }
    if (this.flash > 0) { g.fillStyle = `rgba(255,255,255,${(this.flash * 0.7).toFixed(3)})`; g.fillRect(0, 0, W, H); }
  }

  private background(g: CanvasRenderingContext2D, n: NodeDef, pal: { bg: string; accent: string; glow: string; fog: string }, W: number, H: number): void {
    const grd = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.8);
    const ground = n.level === 'site' || n.level === 'region' || n.level === 'continent';
    grd.addColorStop(0, ground ? mix(pal.glow, '#000000', 0.78) : '#0b1022');
    grd.addColorStop(1, pal.bg);
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    // parallax stars / terrain contours
    g.save();
    if (!ground) {
      for (const [x, y, b] of this.stars) {
        const sx = ((x * W * 0.8 - this.cam.x * 0.08 * b) % W + W * 1.5) % W, sy = ((y * H * 0.8 - this.cam.y * 0.08 * b) % H + H * 1.5) % H;
        g.fillStyle = `rgba(220,230,255,${(0.25 + 0.6 * b).toFixed(2)})`;
        g.fillRect(sx, sy, 1 + b, 1 + b);
      }
    } else {
      g.translate(W / 2, H / 2);
      g.scale(this.cam.z, this.cam.z);
      g.translate(-this.cam.x, -this.cam.y);
      const r = rng(this.bgSeed);
      g.strokeStyle = pal.accent;
      g.lineWidth = 1 / this.cam.z;
      for (let i = 0; i < 26; i++) {
        const cx = (r() - 0.5) * 1400, cy = (r() - 0.5) * 1000, rr = 40 + r() * 160;
        g.globalAlpha = 0.05 + r() * 0.06;
        for (let k = 0; k < 4; k++) {
          g.beginPath();
          for (let a = 0; a <= 24; a++) {
            const t = (a / 24) * TAU, w = rr * (1 - k * 0.22) * (1 + 0.18 * Math.sin(t * 3 + i));
            const x = cx + Math.cos(t) * w, y = cy + Math.sin(t) * w * 0.75;
            if (a) g.lineTo(x, y); else g.moveTo(x, y);
          }
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    }
    g.restore();
  }

  private drawSite(g: CanvasRenderingContext2D, pal: { accent: string; glow: string }): void {
    // hub
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 2);
    const hg = g.createRadialGradient(0, 0, 0, 0, 0, 90);
    hg.addColorStop(0, pal.accent); hg.addColorStop(0.25, mix(pal.accent, '#000000', 0.6)); hg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = hg; g.globalAlpha = 0.55 + 0.25 * pulse;
    g.beginPath(); g.arc(0, 0, 90, 0, TAU); g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = pal.accent; g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, 30, 0, TAU); g.stroke();
    // roads from the hub to every complex
    g.strokeStyle = 'rgba(160,190,240,0.12)'; g.lineWidth = 6;
    for (const it of this.items) { g.beginPath(); g.moveTo(0, 0); g.lineTo(it.x, it.y); g.stroke(); }
    for (const it of this.items) this.drawGroup(g, it);
  }

  private drawGroup(g: CanvasRenderingContext2D, it: Item): void {
    g.globalAlpha = it.dim;
    // plot
    g.fillStyle = 'rgba(20,28,44,0.85)';
    g.strokeStyle = mix(it.color, '#000000', 0.35);
    g.lineWidth = 1.5;
    hexPath(g, it.x, it.y, it.r + 10);
    g.fill(); g.stroke();
    // units: a cluster of small blocks, up to 19 shown (log scale)
    const shown = Math.min(19, Math.max(1, Math.round(Math.log2(1 + it.n) * 2.6)));
    const r = rng(hash(it.id));
    for (let q = 0; q < shown; q++) {
      const a = q * 2.39996, d = Math.sqrt(q / shown) * it.r;
      const x = it.x + Math.cos(a) * d, y = it.y + Math.sin(a) * d * 0.8;
      const s = 4 + r() * 3;
      g.fillStyle = mix(it.color, '#0a0f18', 0.45);
      g.fillRect(x - s, y - s, s * 2, s * 2);
      g.fillStyle = it.color;
      g.globalAlpha = it.dim * (0.6 + 0.4 * Math.sin(this.time * 2 + q));
      g.fillRect(x - s * 0.45, y - s * 0.45, s * 0.9, s * 0.9);
      g.globalAlpha = it.dim;
    }
    g.globalAlpha = 1;
  }

  private drawMap(g: CanvasRenderingContext2D, n: NodeDef): void {
    // level backdrop
    if (n.level === 'planet') {
      const pg = g.createRadialGradient(-60, -60, 20, 0, 0, 260);
      pg.addColorStop(0, '#2a6a8a'); pg.addColorStop(0.7, '#0c2a44'); pg.addColorStop(1, '#04101c');
      g.fillStyle = pg; g.beginPath(); g.arc(0, 0, 250, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(90,168,255,0.35)'; g.lineWidth = 6; g.stroke();
    } else if (n.level === 'system') {
      const sg = g.createRadialGradient(0, 0, 0, 0, 0, 80);
      sg.addColorStop(0, '#fff6d0'); sg.addColorStop(0.4, '#ffcf6b'); sg.addColorStop(1, 'rgba(255,160,60,0)');
      g.fillStyle = sg; g.beginPath(); g.arc(0, 0, 80, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(140,160,200,0.25)'; g.lineWidth = 1;
      for (const it of this.items) { g.beginPath(); g.arc(0, 0, Math.hypot(it.x, it.y), 0, TAU); g.stroke(); }
    } else if (n.level === 'galaxy' || n.level === 'universe' || n.level === 'multiverse') {
      const r = rng(this.bgSeed);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 900; i++) {
        const arm = i % 3, t = r() * 4.5, a = t + arm * (TAU / 3) + this.time * 0.01, d = t * 75 + r() * 30;
        g.fillStyle = n.level === 'galaxy' ? 'rgba(255,230,170,0.35)' : 'rgba(190,150,255,0.25)';
        g.fillRect(Math.cos(a) * d, Math.sin(a) * d * 0.7, 2, 2);
      }
      g.globalCompositeOperation = 'source-over';
    }
    // places
    for (const it of this.items) {
      const st = it.state!;
      g.globalAlpha = it.dim;
      if (st.open) {
        const gl = g.createRadialGradient(it.x, it.y, 0, it.x, it.y, it.r * 2.2);
        gl.addColorStop(0, it.color); gl.addColorStop(0.35, mix(it.color, '#000000', 0.6)); gl.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gl; g.beginPath(); g.arc(it.x, it.y, it.r * 2.2, 0, TAU); g.fill();
        g.fillStyle = mix(it.color, '#0a0f18', 0.3);
        g.beginPath(); g.arc(it.x, it.y, it.r, 0, TAU); g.fill();
        // the dominant complexes as small blocks
        st.top.slice(0, 4).forEach((t, j) => {
          const b = BLD_BY_ID[t.id];
          const a = j * 1.57 + 0.4;
          g.fillStyle = b ? RES_BY_ID[mainRes(b)]?.color ?? '#fff' : '#fff';
          g.fillRect(it.x + Math.cos(a) * it.r * 0.5 - 4, it.y + Math.sin(a) * it.r * 0.5 - 4, 8, 8);
        });
      } else {
        g.strokeStyle = st.known || st.scanning ? '#9fb0d0' : '#5a6480';
        g.lineWidth = 2;
        g.setLineDash(st.known ? [] : [5, 5]);
        g.beginPath(); g.arc(it.x, it.y, it.r, 0, TAU); g.stroke();
        g.setLineDash([]);
        if (st.scanning) {
          g.strokeStyle = '#ffffff';
          g.beginPath(); g.arc(it.x, it.y, it.r + 6, this.time * 3, this.time * 3 + 1.4); g.stroke();
        }
      }
      g.globalAlpha = 1;
    }
  }
}

function hexPath(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + Math.PI / 6;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r * 0.82;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath();
}

function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const c = (sh: number) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}
