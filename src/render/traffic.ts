/**
 * Traffic: transport vehicles that carry the site's real resource flows
 * between building districts (Phase V "living world").
 *
 * Routes come from the simulation (`siteFlows`): a route exists only while a
 * producing group is switched on and has output, its weight follows the
 * logarithm of the flow. Each vehicle flies the route loaded (cargo pod lit in
 * the resource colour) and returns empty. Vehicle type follows the era band:
 * cargo quadcopters on planetary surfaces, shuttles in space, field skiffs in
 * the exotic eras. All vehicles of a scene are two instanced meshes; the CPU
 * work is one matrix per vehicle and frame (at most `MAX` vehicles).
 */
import * as THREE from 'three';
import { G, rng } from './kit';
import { buildModel } from './models';

export interface Route { a: THREE.Vector3; b: THREE.Vector3; w: number; color: string }

const MAX = 48;
const PI = Math.PI;

/** vehicle model kind for an era band (see models.ts) */
export function vehicleKind(era: number): string {
  return era <= 4 ? 'veh-drone' : era <= 7 ? 'veh-shuttle' : 'veh-skiff';
}

interface Vehicle { route: number; phase: number; speed: number; lift: number }

export class Traffic {
  group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private cargo: THREE.InstancedMesh;
  private routes: Route[] = [];
  private v: Vehicle[] = [];
  private len: number[] = [];
  private mid: THREE.Vector3[] = [];
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private q = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private sc = new THREE.Vector3();
  private col = new THREE.Color();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  /** surface vehicles fly at a fixed clearance; space vehicles follow a flatter arc */
  private arc: number;

  constructor(mats: THREE.Material[], private era: number, detail: number, private size = 1) {
    const g = buildModel(vehicleKind(era), detail);
    this.mesh = new THREE.InstancedMesh(g, mats, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX; i++) { this.mesh.setMatrixAt(i, this.zero); this.mesh.setColorAt(i, this.col.setRGB(1, 1, 1)); }
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    const pod = era <= 4 ? G.box(0.55, 0.3, 0.7) : era <= 7 ? G.cyl(0.16, 0.16, 0.7, 8) : G.ico(0.2, 0);
    if (era > 4 && era <= 7) pod.rotateX(PI / 2);
    pod.translate(0, era <= 4 ? 0.02 : -0.28, 0);
    this.cargo = new THREE.InstancedMesh(pod, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), MAX);
    this.cargo.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX; i++) { this.cargo.setMatrixAt(i, this.zero); this.cargo.setColorAt(i, this.col.setRGB(1, 1, 1)); }
    this.cargo.count = 0;
    this.cargo.frustumCulled = false;
    this.group.add(this.mesh, this.cargo);
    this.arc = era <= 4 ? 0.22 : 0.1;
  }

  /** vehicles currently flying (for tests / diagnostics) */
  get count(): number { return this.v.length; }

  /**
   * Replace the routes. Vehicles on routes that still exist keep their phase
   * (no popping when the flows are refreshed every few seconds).
   */
  setRoutes(routes: Route[], density = 1): void {
    const key = (r: Route) => `${r.a.x.toFixed(1)},${r.a.z.toFixed(1)}>${r.b.x.toFixed(1)},${r.b.z.toFixed(1)}`;
    const old = new Map<string, Vehicle[]>();
    this.routes.forEach((r, i) => { const k = key(r); old.set(k, this.v.filter((x) => x.route === i)); });
    this.routes = routes;
    this.len = routes.map((r) => Math.max(1, r.a.distanceTo(r.b)));
    this.mid = routes.map((r, i) => r.a.clone().lerp(r.b, 0.5).addScaledVector(this.up, this.arc * this.len[i]! + (this.era <= 4 ? 3 : 1)));
    const next: Vehicle[] = [];
    const rnd = rng(routes.length * 7919 + 17);
    routes.forEach((r, i) => {
      const want = Math.max(1, Math.round(r.w * density));
      const keep = old.get(key(r)) ?? [];
      for (let k = 0; k < want && next.length < MAX; k++) {
        const o = keep[k];
        next.push(o ? { ...o, route: i } : { route: i, phase: rnd() * 2, speed: (5 + 1.5 * r.w) * (0.85 + rnd() * 0.3), lift: (rnd() - 0.5) * 1.2 });
      }
    });
    this.v = next;
    this.mesh.count = this.cargo.count = next.length;
    next.forEach((x, i) => this.cargo.setColorAt(i, this.col.set(routes[x.route]!.color)));
    if (this.cargo.instanceColor) this.cargo.instanceColor.needsUpdate = true;
  }

  private at(i: number, t: number, out: THREE.Vector3): THREE.Vector3 {
    const r = this.routes[i]!, m = this.mid[i]!;
    const u = 1 - t;
    return out.set(
      u * u * r.a.x + 2 * u * t * m.x + t * t * r.b.x,
      u * u * r.a.y + 2 * u * t * m.y + t * t * r.b.y,
      u * u * r.a.z + 2 * u * t * m.z + t * t * r.b.z,
    );
  }

  update(dt: number, activity = 1): void {
    if (!this.v.length) return;
    const s = this.size;
    this.v.forEach((x, i) => {
      // phase 0..1: loaded outbound, 1..2: empty return; speed in units per second
      x.phase = (x.phase + (dt * activity * x.speed) / this.len[x.route]!) % 2;
      const out = x.phase < 1;
      // ease in/out near the pads: a short hover, then cruise
      const raw = out ? x.phase : 2 - x.phase;
      const t = raw * raw * (3 - 2 * raw);
      this.at(x.route, t, this.p);
      this.at(x.route, Math.min(1, Math.max(0, t + (out ? 0.02 : -0.02))), this.q);
      this.p.y += x.lift;
      this.q.y += x.lift;
      if (this.q.distanceToSquared(this.p) < 1e-6) this.q.x += 0.01;
      this.m.lookAt(this.q, this.p, this.up);
      this.m.setPosition(this.p);
      this.m.scale(this.sc.set(s, s, s));
      this.mesh.setMatrixAt(i, this.m);
      this.cargo.setMatrixAt(i, out ? this.m : this.zero);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cargo.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.cargo.geometry.dispose();
    (this.cargo.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.cargo.dispose();
  }
}
