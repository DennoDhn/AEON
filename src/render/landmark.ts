/**
 * Legendary objects: megaprojects that stand in the world and grow stage by
 * stage. Each stage is one finished segment (scene materials, animated); the
 * stage under construction appears as a hologram whose height follows the
 * real contribution progress of that stage. Built procedurally from the same
 * kit as the buildings.
 */
import * as THREE from 'three';
import { G, holoMaterial, ModelBuilder, type SharedUniforms } from './kit';

export interface LandmarkState { id: string; name: string; stage: number; stages: number; frac: number }

type SegFn = (b: ModelBuilder, i: number, n: number) => void;

// prettier-ignore
const SEG: Record<string, SegFn> = {
  // Kontinentales Stromnetz: giant pylons marching out, cables between them
  p_grid: (b, i) => {
    const x = i * 16;
    for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const)
      b.add('metal', G.cyl(0.18, 0.32, 22, 6), { p: [x + dx * 0.55, 11, dz * 0.55], r: [dz * 0.07, 0, -dx * 0.07] });
    for (let k = 0; k < 5; k++) b.add('metal', G.box(3.2 - k * 0.45, 0.22, 3.2 - k * 0.45), { p: [x, 3 + k * 4, 0] });
    b.add('hull', G.box(9, 0.6, 0.8), { p: [x, 21, 0] });
    b.add('accent', G.sphere(0.45, 10, 8), { p: [x - 4.2, 20.3, 0] });
    b.add('accent', G.sphere(0.45, 10, 8), { p: [x + 4.2, 20.3, 0] });
    if (i > 0) b.add('glow', G.tube([[x - 11.8, 20.3, 0], [x - 8, 17.4, 0], [x - 4.2, 20.3, 0]], 0.1, 16, 4));
  },
  // Archiv der Menschheit: stacked crystal tiers of a spire
  p_archive: (b, i, n) => {
    const r = 7 - i * 1.1, y = i * 8.5;
    b.add('hull', G.cyl(r * 0.8, r, 2.2, 8), { p: [0, y + 1.1, 0] });
    b.add('glass', G.octa(r * 0.75), { p: [0, y + 5.5, 0], s: [1, 1.25, 1] }, { axis: 'y', speed: 0.15 });
    b.add('accent', G.torus(r * 0.95, 0.12, 4, 40), { p: [0, y + 2.4, 0], r: [Math.PI / 2, 0, 0] });
    if (i === n - 1) b.add('glow', G.cone(0.9, 9, 8), { p: [0, y + 12, 0] });
  },
  // Globale Wetterkontrolle: a mast with counter-rotating climate rings
  p_weather: (b, i, n) => {
    b.add('metal', G.cyl(1.4 - i * 0.18, 1.6 - i * 0.18, 9, 10), { p: [0, i * 9 + 4.5, 0] });
    b.add('accent', G.torus(9 - i * 0.8, 0.35, 6, 48), { p: [0, i * 9 + 7, 0], r: [Math.PI / 2, 0, 0] }, { axis: 'y', speed: i % 2 ? -0.35 : 0.35, pivot: [0, 0, 0] });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + i * 0.4;
      b.add('hull', G.box(0.4, 0.4, 8 - i * 0.8), { p: [Math.cos(a) * (4.5 - i * 0.4), i * 9 + 7, Math.sin(a) * (4.5 - i * 0.4)], r: [0, -a + Math.PI / 2, 0] });
    }
    if (i === n - 1) b.add('glow', G.cyl(0.6, 0.6, 40, 8, true), { p: [0, i * 9 + 28, 0] }, { bob: 0.4, bobSpeed: 0.8 });
  },
  // Galaktisches Leuchtfeuer: a tapering tower; the last stage lights the beam
  p_beacon: (b, i, n) => {
    const r = 5 - i * 0.6, y = i * 9;
    b.add('hull', G.cyl(r * 0.85, r, 9, 6), { p: [0, y + 4.5, 0] });
    b.add('accent', G.torus(r * 1.05, 0.2, 4, 6), { p: [0, y + 8.6, 0], r: [Math.PI / 2, 0, 0] });
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; b.add('glow', G.box(0.25, 6, 0.25), { p: [Math.cos(a) * r * 0.95, y + 4.5, Math.sin(a) * r * 0.95] }); }
    if (i === n - 1) { b.add('glow', G.cyl(0.8, 1.6, 120, 10, true), { p: [0, y + 69, 0] }); b.add('accent', G.ico(2.6, 1), { p: [0, y + 11, 0] }, { axis: 'y', speed: 0.8 }); }
  },
  // Dimensionsnexus: nested portal rings on different axes around a core
  p_nexus: (b, i) => {
    const R = 6 + i * 3.2;
    const ax = (['x', 'y', 'z'] as const)[i % 3];
    b.add('accent', G.torus(R, 0.35 + i * 0.05, 6, 64), { p: [0, 26, 0], r: [i * 0.6, i * 0.9, 0] }, { axis: ax, speed: 0.12 + 0.05 * (i % 2), pivot: [0, 26, 0] });
    if (i === 0) { b.add('glow', G.ico(3, 2), { p: [0, 26, 0] }, { axis: 'y', speed: 0.6 }); b.add('metal', G.cyl(1, 4, 14, 8), { p: [0, 7, 0] }); }
  },
};

export const LANDMARK_IDS = Object.keys(SEG);
export function hasLandmark(id: string): boolean { return id in SEG; }

/** one megastructure: finished segments + the hologram of the stage in progress */
export class Landmark {
  group = new THREE.Group();
  private segs: THREE.Mesh[] = [];
  private holo: THREE.Mesh | null = null;
  private holoMat: THREE.Material;
  private key = '';
  height = 20;

  constructor(public id: string, private mats: THREE.Material[], u: SharedUniforms, private detail: number, color: THREE.ColorRepresentation) {
    this.holoMat = holoMaterial(u, color, 1.4);
  }

  private seg(i: number, n: number): THREE.BufferGeometry {
    const b = new ModelBuilder(this.detail);
    SEG[this.id]!(b, i, n);
    return b.build();
  }

  set(st: LandmarkState): void {
    const key = `${st.stage}|${st.stages}|${st.frac.toFixed(2)}`;
    if (key === this.key) return;
    this.key = key;
    while (this.segs.length < st.stage) {
      const m = new THREE.Mesh(this.seg(this.segs.length, st.stages), this.mats);
      m.castShadow = true;
      this.segs.push(m);
      this.group.add(m);
    }
    while (this.segs.length > st.stage) { const m = this.segs.pop()!; m.geometry.dispose(); this.group.remove(m); }
    // stage under construction: hologram rising with the real progress
    const building = st.stage < st.stages;
    if (building) {
      if (!this.holo || this.holo.userData.i !== st.stage) {
        if (this.holo) { this.holo.geometry.dispose(); this.group.remove(this.holo); }
        this.holo = new THREE.Mesh(this.seg(st.stage, st.stages), this.holoMat);
        this.holo.userData.i = st.stage;
        this.group.add(this.holo);
      }
      this.holo.scale.set(1, Math.max(0.05, 0.15 + 0.85 * st.frac), 1);
    } else if (this.holo) { this.holo.geometry.dispose(); this.group.remove(this.holo); this.holo = null; }
    const bb = new THREE.Box3().setFromObject(this.group);
    this.height = Math.max(8, bb.isEmpty() ? 8 : bb.max.y - this.group.position.y);
  }

  dispose(): void {
    for (const m of this.segs) m.geometry.dispose();
    this.holo?.geometry.dispose();
    this.holoMat.dispose();
  }
}
