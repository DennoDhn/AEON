/**
 * Camera rig: orbit around a target with damping, mouse/touch drag, pinch and
 * wheel zoom, two-finger pan, smooth flights between presets, building focus,
 * a slow cinematic autopilot and a free-fly mode for the developer tools.
 */
import * as THREE from 'three';

export interface CamPose { target: [number, number, number]; dist: number; yaw: number; pitch: number; fov?: number; name?: string }
export interface CamLimits { minDist: number; maxDist: number; minPitch: number; maxPitch: number }

interface Flight { from: CamPose; to: CamPose; t: number; dur: number; arc: number; done?: () => void }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function angleLerp(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export class CameraRig {
  // desired (input-driven) and smoothed pose
  target = new THREE.Vector3();
  dist = 40;
  yaw = 0.8;
  pitch = 0.45;
  fov = 50;
  private sTarget = new THREE.Vector3();
  private sDist = 40;
  private sYaw = 0.8;
  private sPitch = 0.45;
  limits: CamLimits = { minDist: 8, maxDist: 200, minPitch: 0.05, maxPitch: 1.45 };
  presets: CamPose[] = [];
  flight: Flight | null = null;
  idle = 0;
  autoOrbit = true;
  cinematic = false;
  private cineIdx = 0;
  private cineT = 0;
  free = false;
  private keys = new Set<string>();
  shake = 0;
  /** called when the user taps (not drags) on the canvas */
  onTap: ((x: number, y: number) => void) | null = null;
  /** called when the user keeps zooming out at the far limit (go up one map level) */
  onZoomOut: (() => void) | null = null;
  private outPress = 0;

  constructor(public camera: THREE.PerspectiveCamera, private el: HTMLElement) {
    this.bind();
  }

  setPose(p: CamPose, instant = false): void {
    this.target.set(...p.target);
    this.dist = p.dist;
    this.yaw = p.yaw;
    this.pitch = p.pitch;
    if (p.fov) this.fov = p.fov;
    if (instant) this.snap();
  }

  snap(): void {
    this.sTarget.copy(this.target);
    this.sDist = this.dist;
    this.sYaw = this.yaw;
    this.sPitch = this.pitch;
  }

  pose(): CamPose {
    return { target: [this.sTarget.x, this.sTarget.y, this.sTarget.z], dist: this.sDist, yaw: this.sYaw, pitch: this.sPitch, fov: this.fov };
  }

  flyTo(to: CamPose, dur = 2.2, arc = 0.35, done?: () => void): void {
    this.flight = { from: this.pose(), to, t: 0, dur: Math.max(0.01, dur), arc, done };
  }

  cancelFlight(): void {
    if (!this.flight) return;
    this.flight = null;
    this.snap();
  }

  focus(p: THREE.Vector3, size: number): void {
    this.flyTo({ target: [p.x, p.y + size * 0.35, p.z], dist: Math.max(this.limits.minDist * 1.4, size * 4.8), yaw: this.sYaw + 0.5, pitch: 0.42 }, 1.6, 0.15);
  }

  /** pose before the cinematic mode, restored when it ends */
  private preCine: CamPose | null = null;
  /** seconds the autopilot stays paused after the player touched the camera */
  cinePause = 0;

  setCinematic(on: boolean): void {
    if (on === this.cinematic) return;
    this.cinematic = on;
    this.cineT = 0;
    this.cinePause = 0;
    if (on) {
      // mid-flight, the pose the player was heading to is the one to return to
      const base = this.flight ? this.flight.to : this.pose();
      this.preCine = { ...base, target: [...base.target] as [number, number, number] };
      if (this.presets.length) { this.cineIdx = (this.cineIdx + 1) % this.presets.length; this.flyTo(this.presets[this.cineIdx]!, 3.5, 0.2); }
    } else {
      // leaving works at any moment, also mid-flight: back to where the player was
      this.flight = null;
      this.snap();
      if (this.preCine) this.flyTo(this.preCine, 1.1, 0.08);
      this.preCine = null;
    }
  }

  /** a scene change while cinematic: the old pose means nothing in the new scene */
  forgetCinePose(): void { this.preCine = null; }

  update(dt: number, reduced: boolean): void {
    if (this.free) { this.updateFree(dt); return; }
    if (this.outPress > 0) {
      if (this.outPress >= 3) { this.outPress = 0; this.onZoomOut?.(); }
      this.outPress = Math.max(0, this.outPress - dt * 1.5);
    }
    this.idle += dt;
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      const e = ease(f.t);
      this.sTarget.set(lerp(f.from.target[0], f.to.target[0], e), lerp(f.from.target[1], f.to.target[1], e), lerp(f.from.target[2], f.to.target[2], e));
      const bump = Math.sin(f.t * Math.PI) * f.arc;
      this.sDist = lerp(f.from.dist, f.to.dist, e) * (1 + bump);
      this.sYaw = angleLerp(f.from.yaw, f.to.yaw, e);
      this.sPitch = lerp(f.from.pitch, f.to.pitch, e) + bump * 0.3;
      if (f.to.fov) this.fov = lerp(f.from.fov ?? this.fov, f.to.fov, e);
      if (f.t >= 1) {
        this.flight = null;
        this.target.copy(this.sTarget);
        this.dist = f.to.dist;
        this.yaw = f.to.yaw;
        this.pitch = f.to.pitch;
        f.done?.();
      }
    } else {
      if (this.cinematic && this.cinePause > 0) {
        this.cinePause -= dt;
      } else if (this.cinematic && this.presets.length) {
        this.cineT += dt;
        this.yaw += dt * 0.035;
        this.dist *= 1 - dt * 0.004;
        if (this.cineT > 14) { this.cineT = 0; this.cineIdx = (this.cineIdx + 1) % this.presets.length; this.flyTo(this.presets[this.cineIdx]!, 4.5, 0.25); }
      } else if (this.autoOrbit && this.idle > 6 && !reduced) {
        this.yaw += dt * 0.025 * Math.min(1, (this.idle - 6) / 4);
      }
      this.clamp();
      const k = 1 - Math.exp(-dt * 5);
      this.sTarget.lerp(this.target, k);
      this.sDist = lerp(this.sDist, this.dist, k);
      this.sYaw = angleLerp(this.sYaw, this.yaw, k);
      this.sPitch = lerp(this.sPitch, this.pitch, k);
    }
    const cp = Math.cos(this.sPitch);
    // portrait screens see less horizontally: back off so compositions still fit
    const a = this.camera.aspect;
    const D = this.sDist * (a < 1 ? Math.min(1.7, Math.pow(a, -0.6)) : 1);
    this.camera.position.set(
      this.sTarget.x + Math.cos(this.sYaw) * cp * D,
      this.sTarget.y + Math.sin(this.sPitch) * D,
      this.sTarget.z + Math.sin(this.sYaw) * cp * D,
    );
    if (this.shake > 0 && !reduced) {
      const s = this.shake * this.sDist * 0.004;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    this.camera.lookAt(this.sTarget);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
  }

  private clamp(): void {
    const L = this.limits;
    this.dist = Math.max(L.minDist, Math.min(L.maxDist, this.dist));
    this.pitch = Math.max(L.minPitch, Math.min(L.maxPitch, this.pitch));
  }

  private updateFree(dt: number): void {
    const sp = (this.keys.has('shift') ? 60 : 18) * dt;
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    const right = new THREE.Vector3().crossVectors(fwd, this.camera.up).normalize();
    if (this.keys.has('w')) this.camera.position.addScaledVector(fwd, sp);
    if (this.keys.has('s')) this.camera.position.addScaledVector(fwd, -sp);
    if (this.keys.has('a')) this.camera.position.addScaledVector(right, -sp);
    if (this.keys.has('d')) this.camera.position.addScaledVector(right, sp);
    if (this.keys.has('q')) this.camera.position.y -= sp;
    if (this.keys.has('e')) this.camera.position.y += sp;
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch * -1, -this.yaw - Math.PI / 2, 0);
  }

  setFree(on: boolean): void {
    this.free = on;
    if (!on) this.snap();
  }

  private bind(): void {
    const pts = new Map<number, { x: number; y: number; x0: number; y0: number; t0: number }>();
    let pinch = 0;
    let mid: { x: number; y: number } | null = null;
    const el = this.el;
    el.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
      this.idle = 0;
      if (this.flight && !this.flight.done) this.cancelFlight();
      // touching the camera pauses the autopilot; it never silently ends the mode
      if (this.cinematic) this.cinePause = 8;
    });
    const end = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      pts.delete(e.pointerId);
      pinch = 0;
      mid = null;
      if (p && pts.size === 0 && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 6 && performance.now() - p.t0 < 350) this.onTap?.(e.clientX, e.clientY);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (pts.size === 1) {
        this.yaw += dx * 0.0055;
        this.pitch += dy * 0.004;
        if (this.free) this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (pinch) {
          if (d < pinch - 1 && this.dist >= this.limits.maxDist * 0.98) this.outPress += (pinch - d) * 0.03;
          this.dist *= pinch / Math.max(1, d);
        }
        pinch = d;
        const m = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
        if (mid) this.pan(m.x - mid.x, m.y - mid.y);
        mid = m;
      }
      p.x = e.clientX; p.y = e.clientY;
      this.idle = 0;
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.deltaY > 0 && this.dist >= this.limits.maxDist * 0.98) this.outPress += 0.8;
      this.dist *= 1 + Math.sign(e.deltaY) * Math.min(0.25, Math.abs(e.deltaY) * 0.0012 + 0.04);
      this.idle = 0;
      if (this.flight) this.cancelFlight();
    }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => { if (this.free) this.keys.add(e.key.toLowerCase()); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
  }

  private pan(dx: number, dy: number): void {
    const s = this.dist * 0.0016;
    const right = new THREE.Vector3(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const fwd = new THREE.Vector3(-Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.target.addScaledVector(right, -dx * s).addScaledVector(fwd, dy * s);
    const lim = this.limits.maxDist * 0.6;
    this.target.x = Math.max(-lim, Math.min(lim, this.target.x));
    this.target.z = Math.max(-lim, Math.min(lim, this.target.z));
  }
}
