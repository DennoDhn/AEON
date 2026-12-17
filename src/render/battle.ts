/**
 * Frontier battle replay – pure visualisation of a BattleResult timeline that
 * the engine (engine/frontier.ts) has already computed. Nothing here can
 * change the outcome.
 *
 * Two implementations behind one interface:
 *  - Battle3D: own small three.js renderer on its own canvas (the world view is
 *    paused while it is open), instanced ships per squadron, beams/tracers/
 *    missile trails per damage type, shield bubbles, explosions,
 *  - Battle2D: top-down canvas drawing for devices without WebGL 2.
 */
import * as THREE from 'three';
import type { BattleResult, ChassisId, DmgType, Formation } from '../engine/frontier';

export interface BattleRenderer {
  readonly kind: '3d' | '2d';
  /** pos: fractional frame index (0 … frames.length) */
  draw(pos: number, dt: number): void;
  resize(): void;
  /** swap in a re-simulated result (same stacks, new timeline after a command) */
  setResult(r: BattleResult): void;
  dispose(): void;
}

const SHOT_COL: Record<DmgType, number> = { energy: 0x5ff2ff, kinetic: 0xffe27a, explosive: 0xff8a3d };
const SIDE_COL = [0x7fd8ff, 0xff6a5a];
const MAX_DRAWN = 28;
const SCALE = 0.36; // engine distance unit → scene units

/** deterministic slot of ship i inside its squadron */
function slot(i: number, n: number, side: 0 | 1, formation: Formation): [number, number, number] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * 1.6)));
  const r = Math.floor(i / cols), c = i % cols - (cols - 1) / 2;
  const jit = ((i * 7919) % 13) / 13 - 0.5;
  const dir = side === 0 ? -1 : 1;
  let x = r * 2.2 * dir, z = c * 2.4;
  if (side === 0 && formation === 'wedge') x += Math.abs(c) * 1.6 * -dir;
  if (side === 0 && formation === 'screen') x += -Math.cos(c * 0.5) * 2.5 * dir;
  return [x + jit * 0.6, jit * 1.4 + (r % 2) * 0.6, z];
}

interface Squad { side: 0 | 1; n0: number; drawn: number; base: THREE.Vector3; mesh?: THREE.InstancedMesh; bubble?: THREE.Mesh; slots: [number, number, number][]; shown: number }

function squads(r: BattleResult): Squad[] {
  const per = [0, 0];
  return r.stacks.map((x) => {
    const k = per[x.side]!++;
    const cnt = r.stacks.filter((y) => y.side === x.side).length;
    const z = (k - (cnt - 1) / 2) * 16;
    const drawn = Math.min(MAX_DRAWN, x.n0);
    return { side: x.side, n0: x.n0, drawn, base: new THREE.Vector3(0, 0, z), slots: [], shown: drawn };
  });
}

function shipGeo(c: ChassisId): THREE.BufferGeometry {
  const g: THREE.BufferGeometry[] = [];
  if (c === 'drone') {
    g.push(new THREE.OctahedronGeometry(0.32, 0).scale(1.3, 0.5, 1));
    g.push(new THREE.BoxGeometry(0.08, 0.04, 1.0));
    g.push(new THREE.BoxGeometry(1.0, 0.04, 0.08));
  } else if (c === 'dread') {
    g.push(new THREE.CylinderGeometry(1.4, 2.0, 9, 10).rotateZ(Math.PI / 2));
    g.push(new THREE.BoxGeometry(4.5, 2.2, 3.8).translate(-1.6, 1.2, 0));
    g.push(new THREE.BoxGeometry(1.4, 0.4, 7.5).translate(-3, 0, 0));
    g.push(new THREE.BoxGeometry(2.2, 3.2, 0.5).translate(-0.4, 2.6, 0));
    g.push(new THREE.ConeGeometry(1.4, 2.6, 10).rotateZ(-Math.PI / 2).translate(5.8, 0, 0));
    for (const z of [-1.6, 1.6]) g.push(new THREE.CylinderGeometry(0.25, 0.25, 2.4, 6).rotateZ(Math.PI / 2).translate(2.2, 0.9, z));
  } else if (c === 'corvette') {
    g.push(new THREE.ConeGeometry(0.35, 1.4, 5).rotateZ(-Math.PI / 2));
    g.push(new THREE.BoxGeometry(0.3, 0.06, 1.1).translate(-0.3, 0, 0));
  } else if (c === 'frigate') {
    g.push(new THREE.BoxGeometry(2.0, 0.45, 0.55));
    g.push(new THREE.ConeGeometry(0.32, 0.8, 6).rotateZ(-Math.PI / 2).translate(1.35, 0, 0));
    g.push(new THREE.BoxGeometry(0.7, 0.08, 1.8).translate(-0.4, 0, 0));
  } else {
    g.push(new THREE.CylinderGeometry(0.55, 0.7, 3.4, 8).rotateZ(Math.PI / 2));
    g.push(new THREE.BoxGeometry(1.6, 0.9, 1.5).translate(-0.6, 0.35, 0));
    g.push(new THREE.BoxGeometry(0.5, 0.15, 2.8).translate(-1.2, 0, 0));
    g.push(new THREE.ConeGeometry(0.5, 1.0, 8).rotateZ(-Math.PI / 2).translate(2.2, 0, 0));
  }
  const merged = mergeSimple(g);
  for (const x of g) x.dispose();
  return merged;
}

/** minimal non-indexed merge (avoids pulling BufferGeometryUtils into this chunk) */
function mergeSimple(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    g.computeVertexNormals();
    pos.push(...(g.attributes.position!.array as Float32Array));
    nor.push(...(g.attributes.normal!.array as Float32Array));
    if (g !== g0) g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

export class Battle3D implements BattleRenderer {
  readonly kind = '3d' as const;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(48, 1, 0.5, 2000);
  private sq: Squad[];
  private shots: THREE.LineSegments;
  private shotPos: Float32Array;
  private shotCol: Float32Array;
  private booms: THREE.Points;
  private boomPos: Float32Array;
  private boomAge: Float32Array;
  private boomNext = 0;
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private yaw = 0.55;
  private pitch = 0.5;
  private dist = 80;
  private t = 0;
  private dummy = new THREE.Object3D();
  private drag: { x: number; y: number } | null = null;
  private off: (() => void)[] = [];

  setResult(r: BattleResult): void { this.r = r; }

  constructor(private canvas: HTMLCanvasElement, private r: BattleResult, formation: Formation, phone: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !phone, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(phone ? 1.5 : 2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color('#03050b');
    this.scene.fog = new THREE.FogExp2('#03050b', 0.0016);
    const key = new THREE.DirectionalLight('#ffffff', 2.4);
    key.position.set(30, 60, 20);
    this.scene.add(key, new THREE.HemisphereLight('#8fb8ff', '#120a10', 0.9));
    // star field + a distant nebula disc
    {
      const n = 1400, p = new Float32Array(n * 3);
      let s = 9;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < n; i++) {
        const th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1), rr = 600 + rnd() * 300;
        p.set([rr * Math.sin(ph) * Math.cos(th), rr * Math.cos(ph), rr * Math.sin(ph) * Math.sin(th)], i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const m = new THREE.PointsMaterial({ color: 0xbfd4ff, size: 1.6, sizeAttenuation: false });
      this.geos.push(g); this.mats.push(m);
      this.scene.add(new THREE.Points(g, m));
      // soft nebula glow far behind the fleets (fogless sprite, additive)
      const cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      const cx = cv.getContext('2d');
      if (cx) {
        const gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
        gr.addColorStop(0, 'rgba(120,70,190,0.55)'); gr.addColorStop(0.5, 'rgba(60,40,120,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
        const tex = new THREE.CanvasTexture(cv);
        const sm = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
        const neb = new THREE.Sprite(sm);
        neb.position.set(-260, -60, -700);
        neb.scale.setScalar(900);
        this.mats.push(sm);
        this.off.push(() => tex.dispose());
        this.scene.add(neb);
      }
    }
    // squadrons
    this.sq = squads(r);
    const geoBy = new Map<ChassisId, THREE.BufferGeometry>();
    r.stacks.forEach((x, i) => {
      const q = this.sq[i]!;
      let g = geoBy.get(x.design.chassis);
      if (!g) { g = shipGeo(x.design.chassis); geoBy.set(x.design.chassis, g); this.geos.push(g); }
      const m = new THREE.MeshStandardMaterial({ color: SIDE_COL[x.side], metalness: 0.55, roughness: 0.35, emissive: SIDE_COL[x.side], emissiveIntensity: 0.25, flatShading: true });
      this.mats.push(m);
      const mesh = new THREE.InstancedMesh(g, m, q.drawn);
      mesh.frustumCulled = false;
      q.mesh = mesh;
      for (let k = 0; k < q.drawn; k++) q.slots.push(slot(k, q.drawn, x.side, formation));
      this.scene.add(mesh);
      if (x.design.defense === 'shield') {
        // fresnel rim: transparent in the middle, glowing at the edge
        const bm = new THREE.ShaderMaterial({
          uniforms: { uA: { value: 0.5 }, uC: { value: new THREE.Color(0x6fd8ff) } },
          vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
          fragmentShader: 'uniform float uA; uniform vec3 uC; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 3.0); gl_FragColor = vec4(uC * f * uA * 1.6, 1.0); }',
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        });
        const b = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), bm);
        this.geos.push(b.geometry); this.mats.push(bm);
        q.bubble = b;
        this.scene.add(b);
      }
    });
    // shots (2 vertices per beam; up to 3 beams per shot)
    const maxSeg = 300;
    this.shotPos = new Float32Array(maxSeg * 6);
    this.shotCol = new Float32Array(maxSeg * 6);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.shotPos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(this.shotCol, 3));
    const sm = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    this.shots = new THREE.LineSegments(sg, sm);
    this.shots.frustumCulled = false;
    this.geos.push(sg); this.mats.push(sm);
    this.scene.add(this.shots);
    // explosions (points that grow and fade)
    const nb = 96;
    this.boomPos = new Float32Array(nb * 3).fill(1e5);
    this.boomAge = new Float32Array(nb).fill(9);
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(this.boomPos, 3));
    // round, soft flash (untextured points would be drawn as squares)
    const bc = document.createElement('canvas');
    bc.width = bc.height = 64;
    const bx = bc.getContext('2d');
    if (bx) {
      const gr = bx.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,200,120,0.9)'); gr.addColorStop(0.6, 'rgba(255,110,40,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      bx.fillStyle = gr; bx.fillRect(0, 0, 64, 64);
    }
    const btex = new THREE.CanvasTexture(bc);
    this.off.push(() => btex.dispose());
    const bmat = new THREE.PointsMaterial({ map: btex, color: 0xffffff, size: 6, sizeAttenuation: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, alphaTest: 0.01 });
    this.booms = new THREE.Points(bg, bmat);
    this.booms.frustumCulled = false;
    this.geos.push(bg); this.mats.push(bmat);
    this.scene.add(this.booms);
    // orbit by drag / pinch-free wheel zoom
    const down = (e: PointerEvent) => { this.drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture?.(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!this.drag) return;
      this.yaw -= (e.clientX - this.drag.x) * 0.006;
      this.pitch = Math.max(0.12, Math.min(1.35, this.pitch + (e.clientY - this.drag.y) * 0.004));
      this.drag = { x: e.clientX, y: e.clientY };
    };
    const up = () => { this.drag = null; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); this.dist = Math.max(40, Math.min(200, this.dist * (1 + Math.sign(e.deltaY) * 0.1))); };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    this.off.push(() => { canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); canvas.removeEventListener('wheel', wheel); });
    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    // portrait phones: pull back so both fleets stay in frame
    this.cam.fov = w < h ? 62 : 44;
    this.dist = w < h ? 108 : 78;
    this.cam.updateProjectionMatrix();
  }

  private stackPos(i: number, d: number): THREE.Vector3 {
    const q = this.sq[i]!;
    return new THREE.Vector3((q.side === 0 ? -1 : 1) * (d * SCALE * 0.5 + 6), q.base.y, q.base.z);
  }

  draw(pos: number, dt: number): void {
    const fr = this.r.frames;
    if (!fr.length) { this.renderer.render(this.scene, this.cam); return; }
    this.t += dt;
    const i0 = Math.max(0, Math.min(fr.length - 1, Math.floor(pos) - 1));
    const i1 = Math.max(0, Math.min(fr.length - 1, Math.floor(pos)));
    const f = pos - Math.floor(pos);
    const a = pos < 1 ? { d: 100, alive: this.r.stacks.map((x) => x.n0), shield: this.r.stacks.map(() => 1), shots: [] } : fr[i0]!;
    const b = fr[i1]!;
    const d = a.d + (b.d - a.d) * f;
    const live = pos < 1 ? a : b;
    // ships
    this.sq.forEach((q, i) => {
      const alive = live.alive[i] ?? 0;
      const shown = alive <= 0 ? 0 : Math.max(1, Math.round((alive / q.n0) * q.drawn));
      const c = this.stackPos(i, d);
      if (shown < q.shown) for (let k = shown; k < q.shown; k++) this.boom(c.x + q.slots[k]![0], c.y + q.slots[k]![1], c.z + q.slots[k]![2]);
      q.shown = shown;
      const m = q.mesh!;
      m.count = shown;
      for (let k = 0; k < shown; k++) {
        const s = q.slots[k]!;
        const bob = Math.sin(this.t * 1.3 + k * 1.7) * 0.25;
        this.dummy.position.set(c.x + s[0], c.y + s[1] + bob, c.z + s[2]);
        this.dummy.rotation.set(0, q.side === 0 ? 0 : Math.PI, Math.sin(this.t * 0.9 + k) * 0.08);
        this.dummy.scale.setScalar(1.5);
        this.dummy.updateMatrix();
        m.setMatrixAt(k, this.dummy.matrix);
      }
      m.instanceMatrix.needsUpdate = true;
      if (q.bubble) {
        const sh = live.shield[i] ?? 0;
        q.bubble.visible = shown > 0 && sh > 0.02;
        const rr = 4 + Math.sqrt(q.drawn) * 2.6;
        q.bubble.position.copy(c).add(new THREE.Vector3(q.side === 0 ? -rr * 0.3 : rr * 0.3, 0, 0));
        q.bubble.scale.setScalar(rr);
        (q.bubble.material as THREE.ShaderMaterial).uniforms.uA!.value = 0.15 + 0.85 * sh;
      }
    });
    // shots of the current tick: beams flicker, tracers and missiles travel
    let seg = 0;
    const col = new THREE.Color();
    const shotsNow = pos < 1 ? [] : fr[Math.min(fr.length - 1, Math.floor(pos))]!.shots;
    for (const s of shotsNow) {
      const A = this.stackPos(s.a, d), B = this.stackPos(s.b, d);
      const qa = this.sq[s.a]!, qb = this.sq[s.b]!;
      if (!qa.shown || !qb.slots.length) continue;
      for (let k = 0; k < Math.min(3, s.k) && seg < 300; k++) {
        const sa = qa.slots[(k * 5 + Math.floor(pos)) % Math.max(1, qa.shown)]!;
        const sb = qb.slots[(k * 3 + Math.floor(pos)) % Math.max(1, qb.shown || 1)]!;
        const p0 = new THREE.Vector3(A.x + sa[0], A.y + sa[1], A.z + sa[2]);
        const p1 = new THREE.Vector3(B.x + sb[0], B.y + sb[1], B.z + sb[2]);
        let q0 = p0, q1 = p1;
        if (s.type !== 'energy') {
          // travelling projectile: a short streak at phase f (+ per-beam offset)
          const ph = (f + k * 0.33) % 1;
          const len = s.type === 'kinetic' ? 0.12 : 0.07;
          q0 = p0.clone().lerp(p1, ph);
          q1 = p0.clone().lerp(p1, Math.min(1, ph + len));
          if (s.type === 'explosive') { q0.y += Math.sin(ph * Math.PI) * 6; q1.y += Math.sin(Math.min(1, ph + len) * Math.PI) * 6; }
        } else if (((pos * 4 + k) | 0) % 2) continue; // pulsed beam
        col.setHex(SHOT_COL[s.type]);
        this.shotPos.set([q0.x, q0.y, q0.z, q1.x, q1.y, q1.z], seg * 6);
        this.shotCol.set([col.r, col.g, col.b, col.r * 0.6, col.g * 0.6, col.b * 0.6], seg * 6);
        seg++;
      }
    }
    this.shots.geometry.setDrawRange(0, seg * 2);
    (this.shots.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.shots.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    // explosions
    for (let k = 0; k < this.boomAge.length; k++) {
      this.boomAge[k]! += dt;
      if (this.boomAge[k]! > 0.9) this.boomPos[k * 3 + 1] = 1e5;
    }
    (this.booms.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.booms.material as THREE.PointsMaterial).size = 5 + 1.5 * Math.sin(this.t * 20);
    // camera: slow drift around the centre of the engagement
    if (!this.drag) this.yaw += dt * 0.05;
    const tgt = new THREE.Vector3(0, 0, 0);
    this.cam.position.set(Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist, Math.sin(this.pitch) * this.dist, Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist);
    this.cam.lookAt(tgt);
    this.renderer.render(this.scene, this.cam);
  }

  private boom(x: number, y: number, z: number): void {
    const k = this.boomNext++ % this.boomAge.length;
    this.boomPos.set([x, y, z], k * 3);
    this.boomAge[k] = 0;
  }

  dispose(): void {
    for (const f of this.off) f();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/** top-down fallback (no WebGL) – same timeline, same information */
export class Battle2D implements BattleRenderer {
  readonly kind = '2d' as const;
  private ctx: CanvasRenderingContext2D;
  private sq: Squad[];
  setResult(r: BattleResult): void { this.r = r; }

  constructor(private canvas: HTMLCanvasElement, private r: BattleResult, formation: Formation) {
    this.ctx = canvas.getContext('2d')!;
    this.sq = squads(r);
    this.sq.forEach((q, i) => { for (let k = 0; k < q.drawn; k++) q.slots.push(slot(k, q.drawn, r.stacks[i]!.side, formation)); });
    this.resize();
  }
  resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    this.canvas.height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
  }
  draw(pos: number): void {
    const c = this.ctx, W = this.canvas.width, H = this.canvas.height;
    c.fillStyle = '#03050b';
    c.fillRect(0, 0, W, H);
    const fr = this.r.frames;
    const cur = pos < 1 || !fr.length ? null : fr[Math.min(fr.length - 1, Math.floor(pos))]!;
    const d = cur ? cur.d : 100;
    // fleets face each other along the long screen axis (top/bottom on a phone)
    const vert = H > W;
    const long = Math.max(W, H), short = Math.min(W, H);
    const u = short / 55; // one slot unit
    const sep = (d / 100) * long * 0.2 + long * 0.06;
    const P = (a: number, b: number): [number, number] => (vert ? [W / 2 + b, H / 2 + a] : [W / 2 + a, H / 2 + b]);
    const at = (i: number): [number, number] => {
      const q = this.sq[i]!;
      return P((q.side === 0 ? 1 : -1) * sep * (vert ? 1 : -1), (q.base.z / 16) * short * 0.28);
    };
    const shipAt = (i: number, k: number): [number, number] => {
      const q = this.sq[i]!, s = q.slots[k]!;
      const [x, y] = at(i);
      const along = s[0] * u * 0.8 * (vert ? -1 : 1), across = s[2] * u * 0.8;
      return vert ? [x + across, y + along] : [x + along, y + across];
    };
    if (cur) {
      c.globalAlpha = 0.75;
      for (const s of cur.shots) {
        const qa = this.sq[s.a]!, qb = this.sq[s.b]!;
        if (!qa.drawn || !qb.drawn) continue;
        for (let k = 0; k < Math.min(3, s.k); k++) {
          const [x0, y0] = shipAt(s.a, (k * 5 + Math.floor(pos)) % qa.drawn), [x1, y1] = shipAt(s.b, (k * 3 + Math.floor(pos)) % qb.drawn);
          c.strokeStyle = `#${SHOT_COL[s.type].toString(16).padStart(6, '0')}`;
          c.lineWidth = Math.max(1, short / 300);
          c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
        }
      }
      c.globalAlpha = 1;
    }
    this.sq.forEach((q, i) => {
      const alive = cur ? cur.alive[i] ?? 0 : q.n0;
      const shown = alive <= 0 ? 0 : Math.max(1, Math.round((alive / q.n0) * q.drawn));
      c.fillStyle = `#${SIDE_COL[q.side]!.toString(16).padStart(6, '0')}`;
      const ch = this.r.stacks[i]!.design.chassis;
      const size = u * (ch === 'dread' ? 2.6 : ch === 'cruiser' ? 1.1 : ch === 'frigate' ? 0.8 : ch === 'drone' ? 0.38 : 0.55);
      for (let k = 0; k < shown; k++) {
        const [x, y] = shipAt(i, k);
        c.beginPath();
        // small arrowhead pointing at the enemy
        const dir = (q.side === 0 ? 1 : -1) * (vert ? -1 : 1);
        if (vert) { c.moveTo(x, y + dir * size); c.lineTo(x - size * 0.6, y - dir * size * 0.6); c.lineTo(x + size * 0.6, y - dir * size * 0.6); }
        else { c.moveTo(x + dir * size, y); c.lineTo(x - dir * size * 0.6, y - size * 0.6); c.lineTo(x - dir * size * 0.6, y + size * 0.6); }
        c.closePath();
        c.fill();
      }
      const sh = cur ? cur.shield[i] ?? 0 : 1;
      if (this.r.stacks[i]!.design.defense === 'shield' && sh > 0.02 && shown) {
        const [x, y] = at(i);
        c.strokeStyle = `rgba(111,216,255,${0.2 + 0.6 * sh})`;
        c.lineWidth = Math.max(1.5, short / 250);
        c.beginPath(); c.arc(x, y, u * (3 + Math.sqrt(q.drawn) * 1.6), 0, Math.PI * 2); c.stroke();
      }
    });
  }
  dispose(): void { /* nothing to free */ }
}
