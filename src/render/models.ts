/**
 * Procedural building models, one per `visual` kind of the building catalogue.
 * Each is assembled from parts with recognisable silhouettes and moving
 * elements (rotors, rings, gantries, pumps, holograms). Units: roughly one
 * unit = 10 m; models stand on y = 0 and fit a footprint of about 3–5 units.
 */
import * as THREE from 'three';
import { G, ModelBuilder } from './kit';

type Make = (b: ModelBuilder) => void;
const PI = Math.PI;

function pad(b: ModelBuilder, r = 1.8, h = 0.3, sides = 8): void {
  b.add('hull', G.cyl(r, r * 1.08, h, sides), { p: [0, h / 2, 0] });
  b.add('accent', G.torus(r * 0.98, 0.04, 4, b.seg(32)), { p: [0, h + 0.01, 0], r: [PI / 2, 0, 0] });
}

function legs(b: ModelBuilder, n: number, R: number, h: number, r = 0.07, y0 = 0): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2 + PI / n;
    b.add('metal', G.cyl(r, r, h, 6), { p: [Math.cos(a) * R, y0 + h / 2, Math.sin(a) * R] });
  }
}

function pipe(b: ModelBuilder, pts: [number, number, number][], r = 0.09, slot: 'metal' | 'hull' | 'accent' | 'glow' = 'metal'): void {
  b.add(slot, G.tube(pts, r, b.seg(20), 6, true));
}

function lattice(b: ModelBuilder, h: number, rb: number, rt: number, levels = 5, sides = 4, slot: 'metal' | 'hull' = 'metal'): void {
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * PI * 2 + PI / 4;
    const p0: [number, number, number] = [Math.cos(a) * rb, 0, Math.sin(a) * rb];
    const p1: [number, number, number] = [Math.cos(a) * rt, h, Math.sin(a) * rt];
    pipe(b, [p0, p1], 0.06, slot);
  }
  for (let l = 1; l <= levels; l++) {
    const y = (l / (levels + 1)) * h;
    const r = rb + (rt - rb) * (y / h);
    b.add(slot, G.torus(r * 1.05, 0.035, 3, sides), { p: [0, y, 0], r: [PI / 2, 0, PI / 4] });
  }
}

export const MODELS: Record<string, Make> = {
  // ------------------------------------------------------------ Genesis
  cell(b) {
    // cluster of hexagonal energy pods around a floating spark
    const pods: [number, number, number][] = [[0.9, 0, 1.3], [-0.9, 0.3, 1.0], [0.1, -0.9, 1.6], [-0.4, 1.0, 0.8]];
    for (const [x, z, h] of pods) {
      b.add('hull', G.prism(6, 0.55, h), { p: [x, h / 2, z] });
      b.add('glow', G.prism(6, 0.4, 0.08), { p: [x, h + 0.04, z] });
      b.add('metal', G.prism(6, 0.6, 0.12), { p: [x, h * 0.35, z] });
    }
    b.add('glass', G.sphere(0.65, b.seg(16), b.seg(12)), { p: [0, 2.4, 0] }, { bob: 0.18, bobSpeed: 1.3 });
    b.add('glow', G.ico(0.3, 1), { p: [0, 2.4, 0] }, { axis: 'y', speed: 1.4, bob: 0.18, bobSpeed: 1.3 });
  },
  extractor(b) {
    // pump-jack style siphon: derrick, flywheel and a stroking piston
    b.add('hull', G.chamfer(2.6, 0.5, 1.8, 0.12), { p: [0, 0.25, 0] });
    pipe(b, [[-0.9, 0.5, -0.5], [0, 2.6, 0], [0.9, 0.5, -0.5]], 0.08);
    pipe(b, [[-0.9, 0.5, 0.5], [0, 2.6, 0], [0.9, 0.5, 0.5]], 0.08);
    b.add('metal', G.cyl(0.65, 0.65, 0.2, b.seg(16)), { p: [0.6, 1.4, 0], r: [PI / 2, 0, 0] }, { axis: 'z', speed: 1.8 });
    b.add('accent', G.torus(0.66, 0.05, 4, b.seg(20)), { p: [0.6, 1.4, 0.1] }, { axis: 'z', speed: 1.8 });
    b.add('metal', G.cyl(0.14, 0.14, 1.8, 8), { p: [-0.7, 1.6, 0] }, { bob: 0.35, bobSpeed: 1.8 });
    b.add('glow', G.cyl(0.32, 0.32, 0.1, b.seg(14)), { p: [-0.7, 0.55, 0] });
    pipe(b, [[-0.7, 0.55, 0], [-1.3, 0.3, 0.6], [-1.6, 0.2, 1.4]], 0.12, 'hull');
  },
  capacitor(b) {
    // tesla column: stacked coils, glowing gaps, charged crown
    b.add('hull', G.cyl(0.9, 1.1, 0.6, b.seg(12)), { p: [0, 0.3, 0] });
    b.add('metal', G.cyl(0.35, 0.4, 3.6, b.seg(12)), { p: [0, 2.2, 0] });
    for (let i = 0; i < 7; i++) b.add(i % 2 ? 'glow' : 'metal', G.torus(0.55 - i * 0.02, i % 2 ? 0.05 : 0.11, 6, b.seg(20)), { p: [0, 0.9 + i * 0.45, 0], r: [PI / 2, 0, 0] });
    b.add('metal', G.torus(0.8, 0.22, 8, b.seg(24)), { p: [0, 4.2, 0], r: [PI / 2, 0, 0] });
    b.add('accent', G.sphere(0.32, 12, 8), { p: [0, 4.5, 0] });
  },
  lab(b) {
    // research dome with rotating holographic model
    b.add('hull', G.cyl(1.7, 1.9, 0.7, b.seg(16)), { p: [0, 0.35, 0] });
    b.add('win', G.cyl(1.45, 1.6, 0.8, b.seg(16)), { p: [0, 1.1, 0] });
    b.add('hull', G.hemi(1.45, b.seg(18), b.seg(8)), { p: [0, 1.5, 0], s: [1, 0.55, 1] });
    b.add('metal', G.cyl(0.08, 0.08, 1.6, 6), { p: [0.9, 2.3, 0.3] });
    b.add('accent', G.sphere(0.1, 8, 6), { p: [0.9, 3.1, 0.3] });
    b.add('glass', G.ico(0.55, 1), { p: [0, 2.7, 0] }, { axis: 'y', speed: 0.9, bob: 0.12, bobSpeed: 1 });
    b.add('glass', G.torus(0.8, 0.02, 3, b.seg(28)), { p: [0, 2.7, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: -0.6 });
    b.add('glow', G.cyl(0.5, 0.6, 0.06, b.seg(16)), { p: [0, 2.0, 0] });
  },
  vent(b) {
    // volcanic vent harnessed by a crown of heat exchangers
    b.add('hull', G.lathe([[2.0, 0], [1.6, 0.6], [0.9, 1.3], [0.7, 1.5], [0.55, 1.3]], b.seg(18)), {});
    b.add('glow', G.cyl(0.55, 0.55, 0.05, b.seg(16)), { p: [0, 1.32, 0] });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      b.add('metal', G.chamfer(0.35, 1.2, 0.5, 0.05), { p: [Math.cos(a) * 1.5, 1.0, Math.sin(a) * 1.5], r: [0, -a, 0.3] });
      pipe(b, [[Math.cos(a) * 1.5, 1.5, Math.sin(a) * 1.5], [Math.cos(a) * 0.8, 2.0, Math.sin(a) * 0.8], [0, 2.2, 0]], 0.06);
    }
  },
  assembler(b) {
    // gantry crane over an assembly bed
    b.add('hull', G.chamfer(3.2, 0.35, 2.4, 0.1), { p: [0, 0.18, 0] });
    b.add('accent', G.box(2.4, 0.05, 1.6), { p: [0, 0.38, 0] });
    for (const x of [-1.4, 1.4]) for (const z of [-1, 1]) b.add('metal', G.box(0.16, 2.4, 0.16), { p: [x, 1.4, z] });
    for (const z of [-1, 1]) b.add('metal', G.box(3.0, 0.18, 0.18), { p: [0, 2.6, z] });
    b.add('hull', G.box(0.4, 0.3, 2.3), { p: [0, 2.6, 0] }, { axis: 'y', speed: 0.5, pivot: [0, 2.6, 0] });
    b.add('metal', G.cyl(0.06, 0.06, 1.4, 6), { p: [0, 1.9, 0.5] }, { axis: 'y', speed: 0.5, pivot: [0, 2.6, 0] });
    b.add('glow', G.cone(0.12, 0.3, 8), { p: [0, 1.1, 0.5], r: [PI, 0, 0] }, { axis: 'y', speed: 0.5, pivot: [0, 2.6, 0] });
    b.add('metal', G.chamfer(1.0, 0.5, 0.7, 0.08), { p: [0.3, 0.65, -0.2] });
  },
  drone(b) {
    // landing platform with a hovering drone flight
    pad(b, 1.7, 0.35, 8);
    b.add('hull', G.chamfer(0.9, 0.9, 0.9, 0.1), { p: [-1.0, 0.8, -0.9] });
    b.add('glow', G.torus(0.8, 0.05, 4, b.seg(24)), { p: [0, 0.4, 0], r: [PI / 2, 0, 0] });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2;
      const p: [number, number, number] = [Math.cos(a) * 1.0, 1.6 + i * 0.35, Math.sin(a) * 1.0];
      b.add('hull', G.octa(0.22), { p, s: [1.4, 0.5, 1.4] }, { axis: 'y', speed: 0.8, pivot: [0, p[1], 0], bob: 0.2, bobSpeed: 2 + i * 0.3 });
      b.add('glow', G.sphere(0.07, 6, 4), { p: [p[0], p[1] - 0.08, p[2]] }, { axis: 'y', speed: 0.8, pivot: [0, p[1] - 0.08, 0], bob: 0.2, bobSpeed: 2 + i * 0.3 });
    }
  },
  dynamo(b) {
    // vertical flywheel generator with glowing rim
    b.add('hull', G.chamfer(2.6, 0.6, 2.6, 0.15), { p: [0, 0.3, 0] });
    b.add('metal', G.cyl(0.25, 0.3, 2.4, 10), { p: [0, 1.6, 0] });
    b.add('metal', G.rotor(1.3, 6, 0.12, 0.35), { p: [0, 2.0, 0] }, { axis: 'y', speed: 3 });
    b.add('glow', G.torus(1.35, 0.06, 4, b.seg(32)), { p: [0, 2.0, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 3 });
    b.add('hull', G.cyl(0.6, 0.6, 0.4, 10), { p: [0, 2.9, 0] });
    b.add('accent', G.cyl(0.62, 0.62, 0.06, 10), { p: [0, 2.75, 0] });
  },

  // ------------------------------------------------------------ Industrial
  furnace(b) {
    b.add('hull', G.lathe([[1.3, 0], [1.4, 0.8], [1.1, 2.4], [0.8, 3.6], [0.9, 4.0], [0.7, 4.1]], b.seg(16)), {});
    b.add('glow', G.cyl(0.66, 0.66, 0.05, b.seg(12)), { p: [0, 4.05, 0] });
    b.add('glow', G.box(0.7, 0.5, 0.2), { p: [0, 0.6, 1.33] });
    b.add('metal', G.chamfer(1.6, 1.2, 1.4, 0.1), { p: [-1.8, 0.6, 0] });
    pipe(b, [[-1.6, 1.2, 0], [-1.6, 3.2, 0], [-0.9, 3.4, 0]], 0.16);
    pipe(b, [[1.0, 2.2, 0.6], [1.9, 2.4, 0.9], [2.1, 0.2, 1.0]], 0.12);
    for (let i = 0; i < 3; i++) b.add('metal', G.torus(1.26 - i * 0.12, 0.06, 4, b.seg(20)), { p: [0, 1.0 + i * 0.9, 0], r: [PI / 2, 0, 0] });
  },
  powerplant(b) {
    b.add('hull', G.hyperboloid(1.5, 0.95, 1.15, 4.2, b.seg(20)), { p: [-1.3, 0, 0] });
    b.add('accent', G.torus(1.1, 0.05, 4, b.seg(24)), { p: [-1.3, 4.2, 0], r: [PI / 2, 0, 0] });
    b.add('win', G.chamfer(2.0, 1.6, 2.6, 0.12), { p: [1.4, 0.8, 0] });
    b.add('metal', G.cyl(0.22, 0.28, 3.4, 10), { p: [1.9, 2.4, 0.8] });
    b.add('metal', G.cyl(0.22, 0.28, 3.4, 10), { p: [1.9, 2.4, -0.8] });
    b.add('glow', G.torus(0.24, 0.04, 4, 12), { p: [1.9, 3.9, 0.8], r: [PI / 2, 0, 0] });
    b.add('glow', G.torus(0.24, 0.04, 4, 12), { p: [1.9, 3.9, -0.8], r: [PI / 2, 0, 0] });
    pipe(b, [[0.4, 1.0, 0], [-0.2, 1.3, 0], [-0.6, 0.8, 0]], 0.18);
  },
  refinery(b) {
    // distillation columns, spherical tanks and pipework
    b.add('hull', G.chamfer(4, 0.25, 3, 0.08), { p: [0, 0.12, 0] });
    for (const [x, z, h] of [[-1.2, -0.8, 4.2], [-0.5, -0.9, 3.4], [0.2, -0.8, 4.8]] as const) {
      b.add('metal', G.cyl(0.32, 0.36, h, b.seg(12)), { p: [x, h / 2 + 0.2, z] });
      for (let y = 0.8; y < h; y += 0.9) b.add('hull', G.torus(0.38, 0.05, 4, b.seg(14)), { p: [x, y, z], r: [PI / 2, 0, 0] });
      b.add('glow', G.sphere(0.08, 6, 4), { p: [x, h + 0.3, z] });
    }
    for (const [x, z] of [[1.1, 0.6], [1.2, -0.7]] as const) {
      b.add('hull', G.sphere(0.75, b.seg(16), b.seg(12)), { p: [x, 1.3, z] });
      legs(b, 4, 0.55, 0.9, 0.06, 0.2);
    }
    pipe(b, [[-1.2, 1.5, -0.8], [-0.2, 1.8, 0.2], [1.1, 1.6, 0.6]], 0.1);
    pipe(b, [[0.2, 2.5, -0.8], [0.8, 2.2, -0.8], [1.2, 1.8, -0.7]], 0.1);
    pipe(b, [[-1.6, 0.4, 1.0], [0, 0.5, 1.2], [1.1, 0.7, 0.6]], 0.14, 'hull');
  },
  conveyor(b) {
    // transfer hub: raised trestles, belts and a rotating sorter
    for (const a of [0, PI / 2]) {
      b.add('metal', G.box(4.6, 0.12, 0.6), { p: [0, 1.1, 0], r: [0, a, 0] });
      b.add('accent', G.box(4.4, 0.03, 0.4), { p: [0, 1.18, 0], r: [0, a, 0] });
      for (const x of [-2, -1, 1, 2]) b.add('hull', G.box(0.12, 1.1, 0.5), { p: [Math.cos(a) * x, 0.55, -Math.sin(a) * x], r: [0, a, 0] });
    }
    b.add('hull', G.cyl(0.9, 1.0, 1.0, b.seg(10)), { p: [0, 0.6, 0] });
    b.add('metal', G.rotor(0.9, 4, 0.1, 0.25), { p: [0, 1.3, 0] }, { axis: 'y', speed: 1.4 });
    for (const x of [-1.6, -0.9, 1.4]) b.add('hull', G.chamfer(0.35, 0.3, 0.32, 0.04), { p: [x, 1.32, 0] });
  },
  crystal(b) {
    // crystal growth vat: glass cylinder with glowing shards
    b.add('hull', G.cyl(1.4, 1.5, 0.5, b.seg(14)), { p: [0, 0.25, 0] });
    b.add('glass', G.cyl(1.2, 1.2, 2.6, b.seg(16), true), { p: [0, 1.8, 0] });
    b.add('metal', G.torus(1.22, 0.08, 4, b.seg(20)), { p: [0, 3.1, 0], r: [PI / 2, 0, 0] });
    const shards: [number, number, number, number, number][] = [[0, 0, 1.7, 0, 0], [0.4, 0.2, 1.1, 0.3, 0.4], [-0.35, 0.3, 1.2, -0.3, 1.2], [0.1, -0.45, 0.9, 0.25, 2.4]];
    for (const [x, z, h, tilt, yaw] of shards) b.add('accent', G.octa(0.3), { p: [x, 0.6 + h / 2, z], r: [tilt, yaw, 0], s: [0.6, h * 1.6, 0.6] }, { axis: 'y', speed: 0.15, pivot: [0, 0, 0] });
  },
  pylon(b) {
    lattice(b, 5.2, 0.9, 0.25, 5, 4);
    b.add('metal', G.box(2.8, 0.12, 0.12), { p: [0, 4.3, 0] });
    b.add('metal', G.box(2.0, 0.1, 0.1), { p: [0, 3.5, 0] });
    for (const x of [-1.3, 1.3, -0.9, 0.9]) b.add('glow', G.cyl(0.06, 0.06, 0.35, 6), { p: [x, Math.abs(x) > 1 ? 4.1 : 3.3, 0] });
    b.add('accent', G.sphere(0.12, 8, 6), { p: [0, 5.3, 0] });
  },
  factory(b) {
    b.add('win', G.chamfer(4.2, 1.6, 2.8, 0.1), { p: [0, 0.8, 0] });
    b.add('metal', G.sawRoof(4.2, 2.8, 5, 0.7), { p: [0, 1.6, 0] });
    b.add('glass', G.box(4.0, 0.04, 2.6), { p: [0, 1.9, 0] });
    for (const x of [-1.6, -0.9]) {
      b.add('hull', G.cyl(0.22, 0.3, 3.2, 10), { p: [x, 2.6, -1.1] });
      b.add('glow', G.torus(0.23, 0.035, 4, 12), { p: [x, 4.2, -1.1], r: [PI / 2, 0, 0] });
    }
    b.add('hull', G.chamfer(1.3, 2.4, 1.3, 0.08), { p: [2.6, 1.2, 0.6] });
    b.add('metal', G.rotor(0.45, 3, 0.06, 0.15), { p: [2.6, 2.45, 0.6] }, { axis: 'y', speed: 4 });
    b.add('accent', G.box(1.0, 0.8, 0.06), { p: [0.6, 0.5, 1.43] });
  },
  excavator(b) {
    // bucket-wheel excavator: crawler, boom and a turning wheel
    b.add('hull', G.chamfer(2.8, 0.7, 2.0, 0.12), { p: [0, 0.35, 0] });
    b.add('metal', G.chamfer(1.8, 1.4, 1.5, 0.1), { p: [-0.2, 1.4, 0] });
    b.add('win', G.chamfer(0.8, 0.6, 0.8, 0.06), { p: [-0.5, 2.4, 0.3] });
    pipe(b, [[0.4, 1.8, 0], [2.2, 2.6, 0], [3.4, 2.2, 0]], 0.18, 'metal');
    pipe(b, [[-0.6, 2.2, 0], [-0.4, 3.8, 0], [2.2, 2.7, 0]], 0.05, 'metal');
    b.add('metal', G.rotor(1.1, 8, 0.25, 0.35), { p: [3.6, 2.2, 0], r: [PI / 2, 0, 0] }, { axis: 'z', speed: -1.2 });
    b.add('hull', G.torus(1.1, 0.12, 6, b.seg(20)), { p: [3.6, 2.2, 0] }, { axis: 'z', speed: -1.2 });
    b.add('glow', G.sphere(0.1, 6, 4), { p: [-0.9, 2.8, 0.3] });
  },

  // ------------------------------------------------------------ Singularity
  server(b) {
    // monolithic rack rows with blinking status lights
    for (let i = 0; i < 4; i++) b.add('win', G.chamfer(0.55, 3.0 + (i % 2) * 0.6, 2.6, 0.05), { p: [-1.2 + i * 0.8, 1.5 + (i % 2) * 0.3, 0] });
    b.add('hull', G.chamfer(3.6, 0.3, 3.0, 0.08), { p: [0, 0.15, 0] });
    b.add('accent', G.box(3.2, 0.05, 0.05), { p: [0, 0.32, 1.35] });
    b.add('metal', G.box(3.4, 0.15, 3.0), { p: [0, 3.65, 0] });
    for (const x of [-1, 0, 1]) b.add('metal', G.rotor(0.35, 5, 0.04, 0.12), { p: [x, 3.75, 0.6] }, { axis: 'y', speed: 6 });
  },
  core(b) {
    // AI core: pedestal, gyroscopic rings and a floating crystalline mind
    b.add('hull', G.lathe([[1.8, 0], [1.6, 0.4], [0.9, 0.7], [0.7, 1.4], [1.1, 1.6], [0.9, 1.7]], b.seg(16)), {});
    b.add('glow', G.cyl(0.85, 0.85, 0.05, b.seg(16)), { p: [0, 1.68, 0] });
    b.add('accent', G.ico(0.7, 1), { p: [0, 3.2, 0] }, { axis: 'y', speed: 0.6, bob: 0.15, bobSpeed: 0.9 });
    b.add('metal', G.torus(1.3, 0.07, 4, b.seg(36)), { p: [0, 3.2, 0] }, { axis: 'x', speed: 0.7 });
    b.add('metal', G.torus(1.55, 0.06, 4, b.seg(40)), { p: [0, 3.2, 0], r: [PI / 2, 0, 0] }, { axis: 'z', speed: -0.5 });
    b.add('glass', G.sphere(1.0, b.seg(18), b.seg(12)), { p: [0, 3.2, 0] }, { bob: 0.15, bobSpeed: 0.9 });
  },
  robot(b) {
    // robot works: hall with a big articulated arm
    b.add('win', G.chamfer(3.6, 1.4, 2.6, 0.1), { p: [-0.6, 0.7, 0] });
    b.add('metal', G.sawRoof(3.6, 2.6, 3, 0.5), { p: [-0.6, 1.4, 0] });
    b.add('hull', G.cyl(0.6, 0.7, 0.5, b.seg(12)), { p: [1.8, 0.25, 0] });
    const piv: [number, number, number] = [1.8, 0, 0];
    b.add('metal', G.cyl(0.35, 0.4, 0.6, 10), { p: [1.8, 0.8, 0] }, { axis: 'y', speed: 0.7, pivot: piv });
    b.add('hull', G.chamfer(0.4, 2.0, 0.4, 0.06), { p: [1.8, 1.9, 0], r: [0, 0, -0.3] }, { axis: 'y', speed: 0.7, pivot: piv });
    b.add('hull', G.chamfer(0.3, 1.6, 0.3, 0.05), { p: [2.6, 2.9, 0], r: [0, 0, -1.2] }, { axis: 'y', speed: 0.7, pivot: piv });
    b.add('glow', G.sphere(0.16, 8, 6), { p: [3.3, 2.5, 0] }, { axis: 'y', speed: 0.7, pivot: piv });
    b.add('metal', G.sphere(0.22, 8, 6), { p: [2.1, 2.85, 0] }, { axis: 'y', speed: 0.7, pivot: piv });
  },
  drill(b) {
    lattice(b, 5.5, 1.1, 0.35, 6, 4);
    b.add('hull', G.chamfer(3.0, 0.5, 3.0, 0.12), { p: [0, 0.25, 0] });
    b.add('metal', G.cyl(0.18, 0.18, 5.0, 8), { p: [0, 3.0, 0] }, { axis: 'y', speed: 4 });
    b.add('hull', G.chamfer(0.9, 0.6, 0.9, 0.06), { p: [0, 4.0, 0] }, { bob: 0.6, bobSpeed: 0.6 });
    b.add('glow', G.cyl(0.6, 0.6, 0.06, b.seg(14)), { p: [0, 0.52, 0] });
    b.add('accent', G.sphere(0.12, 8, 6), { p: [0, 5.6, 0] });
    b.add('win', G.chamfer(1.0, 0.9, 0.8, 0.06), { p: [1.6, 0.95, 1.0] });
  },

  // ------------------------------------------------------------ Planetary
  reactor(b) {
    // tokamak: torus vessel, magnet coils and a visible plasma ring
    b.add('hull', G.chamfer(5.2, 0.6, 5.2, 0.2), { p: [0, 0.3, 0] });
    b.add('hull', G.torus(1.7, 0.75, b.seg(14), b.seg(40)), { p: [0, 1.6, 0], r: [PI / 2, 0, 0] });
    b.add('accent', G.torus(1.7, 0.28, 8, b.seg(40)), { p: [0, 2.05, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 1.5 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * PI * 2;
      b.add('metal', G.torus(0.85, 0.12, 4, 12), { p: [Math.cos(a) * 1.7, 1.6, Math.sin(a) * 1.7], r: [0, -a + PI / 2, 0] });
    }
    b.add('metal', G.cyl(0.55, 0.6, 2.4, b.seg(14)), { p: [0, 1.8, 0] });
    b.add('glow', G.cyl(0.56, 0.56, 0.08, b.seg(14)), { p: [0, 3.0, 0] });
    pipe(b, [[2.4, 1.2, 0], [3.0, 2.2, 0.8], [2.0, 3.0, 1.6]], 0.14);
  },
  city(b) {
    // arcology: cluster of tapered towers bridged together, crowned by light
    const towers: [number, number, number, number][] = [[0, 0, 0.9, 9], [1.6, 0.4, 0.6, 6.5], [-1.3, 0.9, 0.55, 5.4], [0.5, -1.5, 0.6, 7.2], [-1.0, -1.2, 0.45, 4.2], [1.4, 1.7, 0.4, 3.6]];
    for (const [x, z, r, h] of towers) {
      b.add('win', G.cyl(r * 0.62, r, h, 6), { p: [x, h / 2, z] });
      b.add('metal', G.cyl(r * 0.25, r * 0.5, h * 0.18, 6), { p: [x, h + h * 0.09, z] });
      b.add('glow', G.cyl(r * 0.64, r * 0.64, 0.08, 6), { p: [x, h * 0.72, z] });
    }
    b.add('accent', G.cyl(0.04, 0.04, 2.6, 4), { p: [0, 10.4, 0] });
    pipe(b, [[0, 5, 0], [1.6, 4.4, 0.4]], 0.12, 'hull');
    pipe(b, [[0, 4.0, 0], [-1.3, 3.6, 0.9]], 0.12, 'hull');
    pipe(b, [[0, 6.0, 0], [0.5, 5.6, -1.5]], 0.12, 'hull');
    b.add('hull', G.cyl(2.8, 3.0, 0.4, 6), { p: [0, 0.2, 0] });
  },
  tower(b) {
    // atmosphere/terraforming tower: needle with rings and beacon
    b.add('hull', G.lathe([[1.6, 0], [1.2, 0.8], [0.5, 2.5], [0.35, 6.5], [0.2, 9]], b.seg(10)), {});
    for (let i = 0; i < 4; i++) b.add(i === 3 ? 'glow' : 'metal', G.torus(0.9 - i * 0.15, 0.06, 4, b.seg(24)), { p: [0, 3 + i * 1.6, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 0.4 * (i % 2 ? 1 : -1) });
    b.add('accent', G.sphere(0.3, 10, 8), { p: [0, 9.2, 0] });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2;
      pipe(b, [[Math.cos(a) * 2.2, 0, Math.sin(a) * 2.2], [Math.cos(a) * 1.0, 1.6, Math.sin(a) * 1.0], [Math.cos(a) * 0.45, 3.4, Math.sin(a) * 0.45]], 0.1, 'metal');
    }
  },
  dome(b) {
    // habitat dome: glass hemisphere over a ring of buildings
    b.add('hull', G.cyl(2.6, 2.8, 0.5, b.seg(20)), { p: [0, 0.25, 0] });
    b.add('accent', G.torus(2.62, 0.06, 4, b.seg(36)), { p: [0, 0.5, 0], r: [PI / 2, 0, 0] });
    b.add('glass', G.hemi(2.5, b.seg(24), b.seg(10)), { p: [0, 0.5, 0], s: [1, 0.75, 1] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      const h = 0.6 + (i % 3) * 0.35;
      b.add('win', G.chamfer(0.5, h, 0.5, 0.04), { p: [Math.cos(a) * 1.2, 0.5 + h / 2, Math.sin(a) * 1.2] });
    }
    b.add('win', G.cyl(0.35, 0.5, 1.4, 8), { p: [0, 1.2, 0] });
    for (let i = 0; i < 4; i++) b.add('metal', G.torus(2.5 - 0.02 * i, 0.03, 3, b.seg(24), PI), { p: [0, 0.5, 0], r: [0, (i / 4) * PI, 0], s: [1, 0.75, 1] });
  },

  // ------------------------------------------------------------ Orbital
  satellite(b) {
    // communications satellite: bus with foil wrap, deployable solar wings, high-gain dish, thrusters
    b.add('hull', G.chamfer(0.85, 1.0, 0.85, 0.08), {});
    b.add('accent', G.chamfer(0.88, 0.25, 0.88, 0.04), { p: [0, -0.2, 0] });
    for (const sx of [-1, 1]) {
      b.add('metal', G.box(0.5, 0.05, 0.05), { p: [sx * 0.68, 0, 0] });
      for (let k = 0; k < 3; k++) {
        b.add('metal', G.box(0.6, 0.85, 0.03), { p: [sx * (1.0 + k * 0.64), 0, 0] });
        b.add('glass', G.box(0.56, 0.8, 0.035), { p: [sx * (1.0 + k * 0.64), 0, 0.01] });
      }
    }
    b.add('metal', G.lathe([[0.02, 0], [0.45, 0.18], [0.55, 0.24]], b.seg(14)), { p: [0, 0.55, 0.15], r: [-0.35, 0, 0] });
    b.add('metal', G.cyl(0.02, 0.02, 0.45, 4), { p: [0, 0.85, 0.32], r: [-0.35, 0, 0] });
    b.add('glow', G.sphere(0.05, 6, 4), { p: [0, 1.06, 0.4] });
    for (const [x, z] of [[0.35, 0.35], [-0.35, -0.35]] as const) b.add('glow', G.cone(0.06, 0.14, 6), { p: [x, -0.62, z], r: [PI, 0, 0] });
    // upgrades: 2 second dish, 4 laser link turret
    b.add('metal', G.lathe([[0.02, 0], [0.25, 0.1], [0.3, 0.13]], 10), { p: [0, -0.5, -0.3], r: [PI + 0.4, 0, 0] }, undefined, 2);
    b.add('accent', G.cyl(0.06, 0.08, 0.35, 8), { p: [0.3, 0.6, -0.3] }, { axis: 'y', speed: 0.8, pivot: [0.3, 0, -0.3] }, 4);
  },
  shipyard(b) {
    // open orbital dock frame with a hull under construction and welding sparks
    for (const x of [-2.4, -0.8, 0.8, 2.4]) b.add('metal', G.torus(1.3, 0.08, 4, 4), { p: [x, 1.4, 0], r: [0, PI / 2, PI / 4] });
    for (const [y, z] of [[0.5, 0.9], [0.5, -0.9], [2.3, 0.9], [2.3, -0.9]] as const) b.add('metal', G.box(5.2, 0.08, 0.08), { p: [0, y, z] });
    b.add('hull', G.lathe([[0.0, -2.2], [0.5, -1.6], [0.7, 0], [0.6, 1.4], [0.3, 2.0], [0.0, 2.1]], b.seg(12)), { p: [0, 1.4, 0], r: [0, 0, PI / 2] });
    b.add('glow', G.sphere(0.08, 6, 4), { p: [0.6, 2.1, 0.5] }, { bob: 0.1, bobSpeed: 9 });
    b.add('glow', G.sphere(0.08, 6, 4), { p: [-0.9, 0.7, -0.6] }, { bob: 0.1, bobSpeed: 7 });
    b.add('win', G.chamfer(0.8, 0.8, 0.8, 0.06), { p: [-2.9, 1.4, 0] });
  },
  ship(b) {
    b.add('hull', G.lathe([[0, -1.6], [0.35, -1.2], [0.5, 0], [0.42, 0.9], [0.18, 1.6], [0, 1.8]], b.seg(10)), { r: [0, 0, -PI / 2] });
    for (const s of [-1, 1]) b.add('metal', G.chamfer(0.9, 0.08, 0.5, 0.02), { p: [-0.5, 0, s * 0.6], r: [0, s * 0.3, 0] });
    b.add('glow', G.cyl(0.3, 0.2, 0.2, 10), { p: [-1.7, 0, 0], r: [0, 0, PI / 2] });
    b.add('accent', G.sphere(0.06, 6, 4), { p: [1.0, 0.3, 0] });
  },
  elevator(b) {
    // space elevator anchor: stepped ground station, tether in a lattice sheath,
    // climbers riding up and down, counterweight hub high above
    b.add('hull', G.lathe([[3.2, 0], [3.0, 0.4], [2.3, 0.7], [1.4, 1.6], [0.9, 3.2], [0.7, 3.6]], b.seg(20)), {});
    b.add('win', G.cyl(2.35, 2.35, 0.35, b.seg(20)), { p: [0, 0.85, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      pipe(b, [[Math.cos(a) * 3.0, 0.2, Math.sin(a) * 3.0], [Math.cos(a) * 1.3, 2.8, Math.sin(a) * 1.3], [Math.cos(a) * 0.4, 4.6, Math.sin(a) * 0.4]], 0.07);
      b.add('glow', G.box(0.12, 0.05, 0.12), { p: [Math.cos(a) * 3.05, 0.42, Math.sin(a) * 3.05] });
    }
    b.add('metal', G.cyl(0.32, 0.32, 0.8, b.seg(10)), { p: [0, 4.0, 0] });
    lattice(b, 34, 0.32, 0.22, 16, 3);
    b.add('glow', G.cyl(0.06, 0.06, 40, 6), { p: [0, 23, 0] });
    // climbers: one going up, one coming down (bobbing along the tether)
    for (const [y, sp, ph] of [[12, 0.22, 0], [18, 0.22, PI]] as const) {
      b.add('metal', G.chamfer(0.9, 0.9, 0.9, 0.08), { p: [0, y + Math.sin(ph) * 0, 0] }, { bob: 7, bobSpeed: sp });
      b.add('accent', G.torus(0.7, 0.05, 4, 16), { p: [0, y, 0], r: [PI / 2, 0, 0] }, { bob: 7, bobSpeed: sp });
    }
    // counterweight hub with a turning ring
    b.add('hull', G.sphere(0.9, b.seg(14), b.seg(10)), { p: [0, 42, 0] });
    b.add('metal', G.torus(1.6, 0.1, 6, b.seg(28)), { p: [0, 42, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 0.3, pivot: [0, 42, 0] });
    // upgrades: 2 second climber lane, 3 ground radar, 5 hub solar wings
    b.add('metal', G.cyl(0.05, 0.05, 30, 4), { p: [0.55, 19, 0] }, undefined, 2);
    b.add('metal', G.chamfer(0.5, 0.6, 0.5, 0.05), { p: [0.55, 15, 0] }, { bob: 9, bobSpeed: 0.3 }, 2);
    b.add('metal', G.cone(0.6, 0.3, b.seg(12)), { p: [2.6, 1.2, 0], r: [PI / 2.4, 0, 0] }, { axis: 'y', speed: 0.6, pivot: [2.6, 0, 0] }, 3);
    for (const sx of [-1, 1]) b.add('metal', G.box(3.0, 0.04, 1.0), { p: [sx * 2.6, 42, 0] }, undefined, 5);
  },
  mirror(b) {
    // orbital solar mirror: segmented hexagonal reflector on a gimballed truss, tracking slowly
    const track = { axis: 'y' as const, speed: 0.12, pivot: [0, 0, 0] as [number, number, number] };
    // reflector stands in the x/y plane (faces +z); the whole dish slowly tracks around y
    const face: [number, number, number] = [PI / 2, 0, 0];
    b.add('metal', G.prism(6, 2.1, 0.06), { r: face }, track);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2 + PI / 6;
      b.add('glass', G.prism(6, 0.6, 0.04), { p: [Math.cos(a) * 1.12, Math.sin(a) * 1.12, 0.05], r: face }, track);
    }
    b.add('glass', G.prism(6, 0.6, 0.04), { p: [0, 0, 0.05], r: face }, track);
    b.add('accent', G.torus(2.1, 0.05, 3, 6), { r: [0, 0, PI / 6] }, track);
    // truss spine and gimbal
    b.add('metal', G.box(0.12, 0.12, 2.2), { p: [0, -0.2, -1.1] });
    b.add('metal', G.torus(0.55, 0.06, 6, b.seg(20)), { p: [0, 0, -0.35], r: [0, PI / 2, 0] }, { axis: 'z', speed: 0.2, pivot: [0, 0, -0.35] });
    b.add('hull', G.chamfer(0.6, 0.6, 0.7, 0.06), { p: [0, -0.2, -2.2] });
    b.add('glow', G.cyl(0.12, 0.12, 0.08, 8), { p: [0, -0.2, -2.6], r: [PI / 2, 0, 0] });
    // upgrades: 2 radiator fins, 4 secondary focusing mirror
    for (const sx of [-1, 1]) b.add('metal', G.box(1.2, 0.03, 0.5), { p: [sx * 0.95, -0.2, -2.2] }, undefined, 2);
    b.add('glass', G.prism(6, 0.5, 0.04), { p: [0, 1.4, 0.9], r: [0.6, 0, 0] }, track, 4);
  },
  station(b) {
    // spinning habitat ring with spokes, docking core and solar wings
    b.add('win', G.cyl(0.5, 0.5, 2.6, b.seg(12)), { r: [0, 0, 0] });
    b.add('hull', G.torus(2.4, 0.32, b.seg(10), b.seg(40)), { r: [PI / 2, 0, 0] }, { axis: 'y', speed: 0.35, pivot: [0, 0, 0] });
    b.add('glow', G.torus(2.4, 0.08, 4, b.seg(40)), { p: [0, -0.3, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 0.35, pivot: [0, 0, 0] });
    for (let i = 0; i < 4; i++) b.add('metal', G.box(4.6, 0.1, 0.1), { r: [0, (i / 4) * PI, 0] }, { axis: 'y', speed: 0.35, pivot: [0, 0, 0] });
    for (const y of [-1.8, 1.8]) {
      b.add('metal', G.box(0.08, 0.08, 3.6), { p: [0, y, 0] });
      b.add('accent', G.box(0.9, 0.03, 1.4), { p: [0, y, 1.4] });
      b.add('accent', G.box(0.9, 0.03, 1.4), { p: [0, y, -1.4] });
    }
    b.add('glow', G.sphere(0.12, 8, 6), { p: [0, 1.4, 0] });
  },

  // ------------------------------------------------------------ Interstellar
  relay(b) {
    b.add('hull', G.cyl(0.4, 0.8, 4.4, b.seg(8)), { p: [0, 2.2, 0] });
    b.add('metal', G.lathe([[0.05, 0], [1.3, 0.45], [1.4, 0.5]], b.seg(18)), { p: [0, 4.5, 0], r: [0.6, 0, 0] }, { axis: 'y', speed: 0.3, pivot: [0, 4.5, 0] });
    b.add('accent', G.sphere(0.18, 8, 6), { p: [0, 5.2, 0.6] }, { axis: 'y', speed: 0.3, pivot: [0, 5.2, 0] });
    b.add('glass', G.torus(1.0, 0.03, 3, b.seg(28)), { p: [0, 2.6, 0], r: [PI / 2, 0, 0] }, { bob: 1.2, bobSpeed: 1.2 });
    b.add('hull', G.cyl(1.4, 1.6, 0.5, 8), { p: [0, 0.25, 0] });
  },
  ark(b) {
    // generation ship: long spine with counter-rotating habitat drums
    b.add('metal', G.cyl(0.25, 0.25, 9, 8), { r: [0, 0, PI / 2] });
    for (const x of [-2.2, 0, 2.2]) {
      b.add('win', G.cyl(1.2, 1.2, 1.4, b.seg(16)), { p: [x, 0, 0], r: [0, 0, PI / 2] }, { axis: 'x', speed: x === 0 ? -0.4 : 0.4, pivot: [x, 0, 0] });
      b.add('accent', G.torus(1.22, 0.05, 4, b.seg(24)), { p: [x + 0.7, 0, 0], r: [0, PI / 2, 0] });
    }
    b.add('hull', G.lathe([[0, 0], [0.9, 0.4], [1.0, 1.2], [0.6, 1.8], [0, 2]], b.seg(10)), { p: [4.4, 0, 0], r: [0, 0, -PI / 2] });
    b.add('glow', G.cyl(0.9, 0.5, 0.5, b.seg(12)), { p: [-4.8, 0, 0], r: [0, 0, PI / 2] });
  },

  // ------------------------------------------------------------ Galactic
  swarm(b) {
    // Dyson swarm collector: hexagonal light-sail with a cell grid, rim truss,
    // power converter hub and a microwave emitter pointed back to the receivers
    b.add('metal', G.prism(6, 1.1, 0.05), { r: [PI / 2, 0, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      b.add('glass', G.prism(3, 0.52, 0.03), { p: [Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.035], r: [PI / 2, 0, a + PI / 2] });
      b.add('metal', G.box(1.08, 0.025, 0.025), { p: [Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0.04], r: [0, 0, a] });
    }
    b.add('accent', G.torus(1.1, 0.03, 3, 6), { r: [0, 0, PI / 6] });
    b.add('hull', G.chamfer(0.36, 0.36, 0.42, 0.04), { p: [0, 0, -0.26] });
    b.add('metal', G.cone(0.14, 0.3, 8), { p: [0, 0, -0.62], r: [-PI / 2, 0, 0] });
    b.add('glow', G.sphere(0.06, 6, 4), { p: [0, 0, -0.8] }, { bob: 0.02, bobSpeed: 3 });
    // attitude thrusters
    for (const a of [0, PI]) b.add('metal', G.cyl(0.03, 0.03, 0.2, 5), { p: [Math.cos(a) * 1.05, Math.sin(a) * 1.05, -0.05], r: [PI / 2, 0, 0] });
    // upgrades: 3 secondary sail ring, 5 relay laser
    b.add('glass', G.torus(1.35, 0.06, 3, 6), { r: [0, 0, PI / 6] }, { axis: 'z', speed: 0.15 }, 3);
    b.add('accent', G.cyl(0.03, 0.03, 0.6, 5), { p: [0.25, 0, -0.55], r: [PI / 2, 0, 0] }, undefined, 5);
  },
  lifter(b) {
    b.add('hull', G.torus(2.0, 0.35, b.seg(10), b.seg(32)), { r: [PI / 2, 0, 0] });
    b.add('glass', G.cone(1.9, 6, b.seg(20)), { p: [0, -3.2, 0], r: [PI, 0, 0] });
    for (let i = 0; i < 6; i++) b.add('metal', G.chamfer(0.5, 0.8, 0.5, 0.05), { p: [Math.cos((i / 6) * PI * 2) * 2.0, 0.4, Math.sin((i / 6) * PI * 2) * 2.0] });
    b.add('accent', G.torus(2.0, 0.08, 4, b.seg(32)), { p: [0, -0.2, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 1 });
  },
  collector(b) {
    // open lattice funnel collecting dark matter, glowing focus
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * PI * 2;
      pipe(b, [[Math.cos(a) * 3, 4, Math.sin(a) * 3], [Math.cos(a) * 1.2, 2, Math.sin(a) * 1.2], [Math.cos(a) * 0.4, 0.6, Math.sin(a) * 0.4]], 0.07);
    }
    for (const [y, r] of [[4, 3], [2.8, 2.0], [1.6, 1.0]] as const) b.add('accent', G.torus(r, 0.05, 4, b.seg(32)), { p: [0, y, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 0.5 / r });
    b.add('glow', G.ico(0.4, 1), { p: [0, 0.9, 0] }, { axis: 'y', speed: 1.2 });
    b.add('hull', G.cyl(0.8, 1.0, 0.6, 8), { p: [0, 0.3, 0] });
  },
  brain(b) {
    // matrioshka brain: nested partial shells around a computing core
    b.add('accent', G.ico(0.9, 2), {}, { axis: 'y', speed: 0.3 });
    b.add('hull', G.sphere(1.7, b.seg(24), b.seg(14)), {}, { axis: 'y', speed: 0.1 });
    b.add('glass', G.sphere(2.6, b.seg(28), b.seg(16)), {}, { axis: 'y', speed: -0.07 });
    for (let i = 0; i < 3; i++) b.add('metal', G.torus(3.0 + i * 0.4, 0.05, 4, b.seg(40)), { r: [PI / 2 + i * 0.5, i, 0] }, { axis: 'y', speed: 0.2 + i * 0.1 });
  },

  // ------------------------------------------------------------ Quantum
  ring(b) {
    // accelerator / containment ring: magnets around a vacuum torus
    b.add('hull', G.torus(3.2, 0.28, b.seg(8), b.seg(48)), { p: [0, 0.6, 0], r: [PI / 2, 0, 0] });
    b.add('glow', G.torus(3.2, 0.07, 4, b.seg(48)), { p: [0, 0.6, 0], r: [PI / 2, 0, 0] });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * PI * 2;
      b.add('metal', G.chamfer(0.7, 0.9, 0.7, 0.08), { p: [Math.cos(a) * 3.2, 0.6, Math.sin(a) * 3.2], r: [0, -a, 0] });
    }
    b.add('accent', G.sphere(0.12, 8, 6), { p: [3.2, 0.6, 0] }, { axis: 'y', speed: 3.5, pivot: [0, 0.6, 0] });
    b.add('accent', G.sphere(0.12, 8, 6), { p: [-3.2, 0.6, 0] }, { axis: 'y', speed: -3.5, pivot: [0, 0.6, 0] });
    b.add('win', G.chamfer(1.2, 1.0, 1.2, 0.08), { p: [0, 0.5, 0] });
  },
  qcomp(b) {
    // dilution-refrigerator "chandelier": tiered gold plates inside a cryostat
    const plates = [[1.3, 4.6], [1.05, 3.7], [0.85, 2.9], [0.65, 2.2], [0.45, 1.6]] as const;
    for (const [r, y] of plates) b.add('metal', G.cyl(r, r, 0.12, b.seg(20)), { p: [0, y, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      pipe(b, [[Math.cos(a) * 1.1, 4.6, Math.sin(a) * 1.1], [Math.cos(a) * 0.7, 3.0, Math.sin(a) * 0.7], [Math.cos(a) * 0.35, 1.6, Math.sin(a) * 0.35]], 0.035);
    }
    b.add('accent', G.cyl(0.18, 0.18, 0.4, 12), { p: [0, 1.25, 0] });
    b.add('glass', G.cyl(1.5, 1.5, 4.4, b.seg(24), true), { p: [0, 2.9, 0] });
    b.add('hull', G.torus(2.1, 0.2, 6, 4), { p: [0, 5.3, 0], r: [Math.PI / 2, 0, Math.PI / 4] });
    b.add('hull', G.box(4.2, 0.25, 0.3), { p: [0, 5.3, 0], r: [0, Math.PI / 4, 0] });
    b.add('hull', G.box(4.2, 0.25, 0.3), { p: [0, 5.3, 0], r: [0, -Math.PI / 4, 0] });
    for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]] as const) b.add('hull', G.box(0.18, 5.3, 0.18), { p: [x, 2.65, z] });
    b.add('glow', G.cyl(1.2, 1.2, 0.05, b.seg(20)), { p: [0, 5.0, 0] });
  },
  singularity(b) {
    // contained black hole: dark sphere, accretion ring, field cage
    b.add('hull', G.sphere(0.9, b.seg(20), b.seg(14)), { p: [0, 3, 0] });
    b.add('accent', G.torus(1.5, 0.22, 4, b.seg(48)), { p: [0, 3, 0], r: [PI / 2 + 0.25, 0, 0], s: [1, 1, 0.2] }, { axis: 'y', speed: 1.6, pivot: [0, 3, 0] });
    b.add('glow', G.torus(1.05, 0.05, 4, b.seg(40)), { p: [0, 3, 0], r: [PI / 2 + 0.25, 0, 0] });
    for (let i = 0; i < 3; i++) b.add('metal', G.torus(2.1, 0.06, 4, b.seg(40)), { p: [0, 3, 0], r: [i * 1.05, 0.4, 0] }, { axis: 'y', speed: 0.15 });
    b.add('hull', G.lathe([[2.2, 0], [1.8, 0.4], [0.6, 0.8], [0.4, 1.3]], b.seg(16)), {});
  },
  clock(b) {
    // chrono accelerator: nested rotating rings with glowing hands
    b.add('hull', G.lathe([[2.0, 0], [1.6, 0.5], [0.5, 1.0], [0.4, 1.6]], b.seg(16)), {});
    for (let i = 0; i < 4; i++) b.add(i % 2 ? 'metal' : 'accent', G.torus(2.4 - i * 0.45, i % 2 ? 0.09 : 0.05, 4, b.seg(48)), { p: [0, 3.4, 0] }, { axis: 'z', speed: (i % 2 ? -1 : 1) * (0.3 + i * 0.4), pivot: [0, 3.4, 0] });
    b.add('glow', G.box(0.06, 1.6, 0.06), { p: [0, 4.2, 0.1] }, { axis: 'z', speed: 0.8, pivot: [0, 3.4, 0] });
    b.add('glow', G.box(0.08, 1.0, 0.08), { p: [0, 3.9, 0.15] }, { axis: 'z', speed: 0.13, pivot: [0, 3.4, 0] });
    b.add('accent', G.sphere(0.18, 10, 8), { p: [0, 3.4, 0.15] });
  },
  loom(b) {
    // temporal loom: twin pylons strung with glowing threads, shuttle crossing
    for (const x of [-2.2, 2.2]) {
      b.add('hull', G.lathe([[0.7, 0], [0.5, 0.5], [0.35, 5], [0.5, 5.4], [0.2, 5.8]], b.seg(10)), { p: [x, 0, 0] });
      b.add('glow', G.sphere(0.2, 8, 6), { p: [x, 5.8, 0] });
    }
    for (let i = 0; i < 7; i++) b.add(i % 2 ? 'accent' : 'glow', G.cyl(0.025, 0.025, 4.4, 4), { p: [0, 1.2 + i * 0.6, (i % 3 - 1) * 0.15], r: [0, 0, PI / 2] });
    b.add('metal', G.chamfer(0.5, 0.4, 0.5, 0.06), { p: [0, 2.9, 0.35] }, { axis: 'z', speed: 0.9, pivot: [0, 3.1, 0.35] });
  },

  // ------------------------------------------------------------ Dimensional
  portal(b) {
    // standing gate: ring frame, swirling event surface, ramp
    b.add('hull', G.torus(2.2, 0.35, b.seg(10), b.seg(36)), { p: [0, 2.6, 0] });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * PI * 2;
      b.add('metal', G.chamfer(0.5, 0.5, 0.9, 0.06), { p: [Math.cos(a) * 2.3, 2.6 + Math.sin(a) * 2.3, 0], r: [0, 0, a] });
    }
    b.add('glass', G.cyl(1.9, 1.9, 0.02, b.seg(32)), { p: [0, 2.6, 0], r: [PI / 2, 0, 0] }, { axis: 'z', speed: 1.5, pivot: [0, 2.6, 0] });
    b.add('accent', G.torus(1.6, 0.05, 4, b.seg(32)), { p: [0, 2.6, 0], s: [1, 1, 1] }, { axis: 'z', speed: -2, pivot: [0, 2.6, 0] });
    b.add('glow', G.torus(1.0, 0.04, 4, b.seg(24)), { p: [0, 2.6, 0] }, { axis: 'z', speed: 3, pivot: [0, 2.6, 0] });
    b.add('hull', G.chamfer(3.6, 0.4, 2.4, 0.12), { p: [0, 0.2, 0] });
  },
  tesseract(b) {
    // projected hypercube: outer frame, counter-rotating inner cube, diagonals
    const frame = (s: number, slot: 'metal' | 'glow' | 'accent', speed: number, y: number) => {
      const e = s / 2;
      const r = 0.06 * s;
      for (const [x, z] of [[-e, -e], [e, -e], [-e, e], [e, e]] as const) {
        b.add(slot, G.box(r, s, r), { p: [x, y, z] }, { axis: 'y', speed, pivot: [0, y, 0] });
        b.add(slot, G.box(s, r, r), { p: [0, y + (x > 0 ? e : -e), z] }, { axis: 'y', speed, pivot: [0, y, 0] });
        b.add(slot, G.box(r, r, s), { p: [x, y + (z > 0 ? e : -e), 0] }, { axis: 'y', speed, pivot: [0, y, 0] });
      }
    };
    frame(3.2, 'metal', 0.25, 2.8);
    frame(1.6, 'glow', -0.6, 2.8);
    b.add('glass', G.box(1.5, 1.5, 1.5), { p: [0, 2.8, 0] }, { axis: 'y', speed: -0.6, pivot: [0, 2.8, 0] });
    b.add('accent', G.octa(0.3), { p: [0, 2.8, 0] }, { axis: 'y', speed: 1.5 });
  },
  spire(b) {
    // twisted spire: stacked, progressively rotated prisms with a light crown
    const n = 9;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const r = 1.2 * (1 - t) + 0.15;
      b.add(i % 3 === 2 ? 'win' : 'hull', G.prism(3, r, 0.9), { p: [0, 0.45 + i * 0.85, 0], r: [0, t * PI * 1.4, 0] });
    }
    b.add('accent', G.octa(0.35), { p: [0, 8.6, 0], s: [1, 2.2, 1] }, { axis: 'y', speed: 0.8, bob: 0.2, bobSpeed: 1 });
    b.add('glow', G.torus(0.8, 0.04, 4, b.seg(24)), { p: [0, 7.6, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 1, bob: 0.3, bobSpeed: 0.7 });
  },
  bubble(b) {
    b.add('glass', G.sphere(2.4, b.seg(28), b.seg(18)), { p: [0, 2.6, 0] });
    b.add('accent', G.torus(0.8, 0.25, 4, b.seg(28)), { p: [0, 2.6, 0], r: [PI / 2 + 0.4, 0, 0], s: [1, 1, 0.15] }, { axis: 'y', speed: 0.4, pivot: [0, 2.6, 0] });
    b.add('glow', G.sphere(0.25, 10, 8), { p: [0, 2.6, 0] });
    b.add('metal', G.torus(2.5, 0.06, 4, b.seg(40)), { p: [0, 2.6, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: -0.1 });
  },
  mirrorInf(b) {
    // infinity mirror: two facing gates on a stepped plinth; between them nested
    // reflections recede into the depth, counter-rotating
    b.add('hull', G.lathe([[3.0, 0], [2.8, 0.3], [2.2, 0.45], [1.6, 0.9]], b.seg(24)), { s: [1, 1, 1.25] });
    for (const z of [-1.3, 1.3]) {
      b.add('hull', G.torus(2.2, 0.22, 8, b.seg(40)), { p: [0, 3.0, z] });
      b.add('metal', G.torus(2.45, 0.06, 4, b.seg(40)), { p: [0, 3.0, z] });
      b.add('glass', G.cyl(2.0, 2.0, 0.03, b.seg(40)), { p: [0, 3.0, z], r: [PI / 2, 0, 0] });
      // gate pylons
      for (const sx of [-1, 1]) b.add('metal', G.chamfer(0.35, 2.4, 0.35, 0.05), { p: [sx * 2.2, 1.3, z] });
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * PI * 2;
        b.add('accent', G.box(0.12, 0.12, 0.12), { p: [Math.cos(a) * 2.2, 3.0 + Math.sin(a) * 2.2, z * 1.08] });
      }
    }
    for (let i = 0; i < 7; i++) b.add('glow', G.torus(1.9 - i * 0.24, 0.025, 3, b.seg(36)), { p: [0, 3.0, -1.1 + i * 0.37] }, { axis: 'z', speed: 0.3 * (i % 2 ? 1 : -1), pivot: [0, 3.0, 0] });
    b.add('glow', G.sphere(0.18, b.seg(12), b.seg(8)), { p: [0, 3.0, 0] }, { bob: 0.15, bobSpeed: 0.8 });
    // upgrades: 2 floating shards, 4 third gate ring, 5 halo
    for (let k = 0; k < 4; k++) b.add('glass', G.octa(0.2), { p: [Math.cos(k * 1.6) * 3.0, 4.6 + k * 0.2, Math.sin(k * 1.6) * 1.5] }, { bob: 0.3, bobSpeed: 0.6 + k * 0.1 }, 2);
    b.add('metal', G.torus(1.4, 0.08, 6, b.seg(32)), { p: [0, 3.0, 0], r: [0, PI / 2, 0] }, { axis: 'y', speed: 0.25, pivot: [0, 3.0, 0] }, 4);
    b.add('accent', G.torus(3.0, 0.04, 3, b.seg(48)), { p: [0, 3.0, 0], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 0.1, pivot: [0, 3.0, 0] }, 5);
  },

  // ------------------------------------------------------------ vehicles (traffic between districts)
  'veh-drone'(b) {
    // cargo quadcopter: chamfered body, four rotor arms with spinning blades, landing skids
    b.add('hull', G.chamfer(0.9, 0.32, 1.3, 0.08), { p: [0, 0.32, 0] });
    b.add('win', G.chamfer(0.6, 0.16, 0.4, 0.04), { p: [0, 0.52, 0.38] });
    for (const [x, z] of [[0.75, 0.75], [-0.75, 0.75], [0.75, -0.75], [-0.75, -0.75]] as const) {
      b.add('metal', G.box(Math.hypot(x, z), 0.06, 0.1), { p: [x / 2, 0.42, z / 2], r: [0, Math.atan2(z, x) * -1, 0] });
      b.add('metal', G.cyl(0.07, 0.07, 0.14, 6), { p: [x, 0.47, z] });
      b.add('glass', G.cyl(0.38, 0.38, 0.02, b.seg(14)), { p: [x, 0.55, z] }, { axis: 'y', speed: 26, pivot: [x, 0.55, z] });
    }
    for (const x of [0.32, -0.32]) b.add('metal', G.box(0.05, 0.05, 1.2), { p: [x, 0.05, 0] });
    b.add('glow', G.box(0.5, 0.04, 0.04), { p: [0, 0.3, -0.66] });
  },
  'veh-shuttle'(b) {
    // shuttle: lifting body, swept wings, twin engines glowing at the rear
    b.add('hull', G.cyl(0.25, 0.42, 1.8, b.seg(10)), { p: [0, 0, 0], r: [PI / 2, 0, 0] });
    b.add('win', G.sphere(0.27, b.seg(10), b.seg(6)), { p: [0, 0.08, 0.86], s: [1, 0.7, 1.3] });
    b.add('metal', G.prism(3, 0.95, 0.06), { p: [0, -0.05, -0.25], r: [0, PI / 2, 0], s: [1.6, 1, 1] });
    for (const x of [0.28, -0.28]) {
      b.add('metal', G.cyl(0.13, 0.15, 0.5, b.seg(8)), { p: [x, 0, -0.85], r: [PI / 2, 0, 0] });
      b.add('glow', G.cyl(0.1, 0.1, 0.05, b.seg(8)), { p: [x, 0, -1.11], r: [PI / 2, 0, 0] });
    }
    b.add('metal', G.box(0.05, 0.42, 0.4), { p: [0, 0.3, -0.62] });
  },
  'veh-skiff'(b) {
    // field skiff: faceted hull inside a rotating stabiliser ring
    b.add('hull', G.octa(0.55), { p: [0, 0, 0], s: [0.8, 0.6, 1.6] });
    b.add('glow', G.octa(0.18), { p: [0, 0, 0.75] });
    b.add('accent', G.torus(0.72, 0.035, 4, b.seg(24)), { p: [0, 0, -0.1] }, { axis: 'z', speed: 2.2, pivot: [0, 0, -0.1] });
    b.add('metal', G.box(1.5, 0.04, 0.16), { p: [0, 0, -0.35] });
  },
};

export function hasModel(kind: string): boolean {
  return !!MODELS[kind];
}

/** ground-standing kinds (eras 1–4): they get the shared site upgrades below */
const GROUND = new Set(['cell', 'extractor', 'capacitor', 'lab', 'vent', 'assembler', 'drone', 'dynamo', 'furnace', 'powerplant', 'refinery', 'conveyor', 'crystal', 'pylon', 'factory', 'excavator', 'server', 'core', 'robot', 'drill', 'reactor', 'city', 'tower', 'dome']);

/**
 * Visible modernisation of a ground site (stages 1–5, see kit `add(..., stage)`):
 * 1 floodlight posts, 2 storage tanks, 3 relay mast with beacon, 4 annex with
 * lit windows, 5 lit perimeter and a second mast. Placed on the corners of the
 * model's own footprint, so neighbours in a district never intersect.
 */
function siteUpgrades(b: ModelBuilder): void {
  const bb = b.bounds();
  const x0 = bb.min.x, x1 = bb.max.x, z0 = bb.min.z, z1 = bb.max.z;
  const w = x1 - x0, d = z1 - z0;
  const s = Math.max(0.6, Math.min(1.4, Math.min(w, d) / 3));
  const H = Math.max(1.5, bb.max.y);
  // 1: floodlight posts on two corners
  for (const [x, z] of [[x0, z0], [x1, z1]] as const) {
    b.add('metal', G.cyl(0.04 * s, 0.05 * s, 1.4 * s, 6), { p: [x, 0.7 * s, z] }, undefined, 1);
    b.add('glow', G.box(0.22 * s, 0.08 * s, 0.12 * s), { p: [x, 1.42 * s, z] }, undefined, 1);
  }
  // 2: twin storage tanks with a connecting pipe
  const tx = x1 - 0.25 * s, tz = z0 + 0.25 * s;
  b.add('hull', G.cyl(0.22 * s, 0.22 * s, 0.7 * s, b.seg(12)), { p: [tx, 0.35 * s, tz] }, undefined, 2);
  b.add('hull', G.cyl(0.22 * s, 0.22 * s, 0.7 * s, b.seg(12)), { p: [tx - 0.5 * s, 0.35 * s, tz] }, undefined, 2);
  b.add('metal', G.hemi(0.22 * s, b.seg(12), 4), { p: [tx, 0.7 * s, tz] }, undefined, 2);
  b.add('metal', G.hemi(0.22 * s, b.seg(12), 4), { p: [tx - 0.5 * s, 0.7 * s, tz] }, undefined, 2);
  b.add('metal', G.box(0.5 * s, 0.05 * s, 0.05 * s), { p: [tx - 0.25 * s, 0.55 * s, tz] }, undefined, 2);
  // 3: relay mast with dish and beacon
  const mx = x0 + 0.15 * s, mz = z1 - 0.15 * s, mh = Math.min(4.5, H * 0.85);
  b.add('metal', G.cyl(0.035 * s, 0.06 * s, mh, 6), { p: [mx, mh / 2, mz] }, undefined, 3);
  b.add('metal', G.cone(0.22 * s, 0.12 * s, b.seg(10)), { p: [mx, mh * 0.8, mz], r: [PI / 2.4, 0, 0] }, { axis: 'y', speed: 0.4, pivot: [mx, 0, mz] }, 3);
  b.add('accent', G.sphere(0.07 * s, 8, 6), { p: [mx, mh + 0.05, mz] }, undefined, 3);
  // 4: annex block with lit windows and a roof unit
  const ax = x0 + 0.45 * s, az = z0 + 0.35 * s;
  b.add('win', G.chamfer(0.8 * s, 0.75 * s, 0.6 * s, 0.05 * s), { p: [ax, 0.375 * s, az] }, undefined, 4);
  b.add('metal', G.box(0.3 * s, 0.14 * s, 0.25 * s), { p: [ax + 0.1 * s, 0.82 * s, az] }, undefined, 4);
  b.add('metal', G.cyl(0.08 * s, 0.08 * s, 0.03 * s, 10), { p: [ax + 0.1 * s, 0.9 * s, az] }, { axis: 'y', speed: 6, pivot: [ax + 0.1 * s, 0, az] }, 4);
  // 5: lit perimeter strips and a second, taller mast
  b.add('accent', G.box(w * 0.9, 0.03, 0.05), { p: [(x0 + x1) / 2, 0.03, z1] }, undefined, 5);
  b.add('accent', G.box(w * 0.9, 0.03, 0.05), { p: [(x0 + x1) / 2, 0.03, z0] }, undefined, 5);
  b.add('metal', G.cyl(0.035 * s, 0.07 * s, mh * 1.3, 6), { p: [x1 - 0.12 * s, mh * 0.65, z1 - 0.12 * s] }, undefined, 5);
  b.add('glow', G.sphere(0.08 * s, 8, 6), { p: [x1 - 0.12 * s, mh * 1.3 + 0.05, z1 - 0.12 * s] }, undefined, 5);
}

/** models that carry their own, hand-placed upgrade parts */
const OWN_STAGES = new Set(['elevator', 'mirror', 'satellite', 'swarm', 'mirrorInf', 'veh-drone', 'veh-shuttle', 'veh-skiff']);

/**
 * Visible modernisation of space and exotic structures (stages 1–5): 1 navigation
 * lights, 2 radiator panels, 3 communication dish, 4 docking module, 5 lit halo.
 * Attached to the side of the model's bounds.
 */
function orbitalUpgrades(b: ModelBuilder): void {
  const bb = b.bounds();
  const c = bb.getCenter(new THREE.Vector3());
  const sz = bb.getSize(new THREE.Vector3());
  const R = Math.max(sz.x, sz.z) / 2;
  const s = Math.max(0.5, Math.min(1.6, R / 2));
  for (const [x, z] of [[bb.min.x, bb.min.z], [bb.max.x, bb.max.z], [bb.min.x, bb.max.z]] as const) b.add('glow', G.sphere(0.07 * s, 6, 4), { p: [x, bb.max.y, z] }, undefined, 1);
  for (const sx of [-1, 1]) {
    b.add('metal', G.box(0.06 * s, 0.06 * s, 0.6 * s), { p: [c.x + sx * (sz.x / 2 + 0.2 * s), c.y, c.z] }, undefined, 2);
    b.add('metal', G.box(0.7 * s, 0.03, 0.9 * s), { p: [c.x + sx * (sz.x / 2 + 0.6 * s), c.y, c.z] }, undefined, 2);
  }
  b.add('metal', G.lathe([[0.02, 0], [0.32 * s, 0.12 * s], [0.38 * s, 0.16 * s]], b.seg(12)), { p: [c.x, bb.max.y + 0.05, c.z + sz.z * 0.3], r: [-0.4, 0, 0] }, { axis: 'y', speed: 0.3, pivot: [c.x, 0, c.z + sz.z * 0.3] }, 3);
  b.add('hull', G.cyl(0.22 * s, 0.22 * s, 0.9 * s, b.seg(10)), { p: [c.x, c.y, bb.min.z - 0.4 * s], r: [PI / 2, 0, 0] }, undefined, 4);
  b.add('accent', G.torus(0.24 * s, 0.03 * s, 4, b.seg(12)), { p: [c.x, c.y, bb.min.z - 0.86 * s] }, undefined, 4);
  b.add('accent', G.torus(R * 1.08 + 0.2, 0.03 * s, 3, b.seg(40)), { p: [c.x, bb.min.y + sz.y * 0.5, c.z], r: [PI / 2, 0, 0] }, { axis: 'y', speed: 0.2, pivot: [c.x, 0, c.z] }, 5);
}

export function buildModel(kind: string, detail = 1): THREE.BufferGeometry {
  const b = new ModelBuilder(detail);
  (MODELS[kind] ?? MODELS.core!)(b);
  if (detail >= 0.5 && !OWN_STAGES.has(kind)) { if (GROUND.has(kind)) siteUpgrades(b); else orbitalUpgrades(b); }
  return b.build(true);
}

