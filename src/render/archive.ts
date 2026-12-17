/**
 * Physical archive: an artefact displayed at a site stands there in a small
 * pavilion (plinth, columns, ring roof) with the object floating above it in
 * the colour of its rarity. Built from the shared kit and scene materials;
 * the floating object is the only own material (soft emissive, not neon).
 */
import * as THREE from 'three';
import { G, ModelBuilder } from './kit';

export interface ShrineState { id: string; color: string; shape: string; rarity: number }

export class Shrine {
  group = new THREE.Group();
  private base: THREE.Mesh;
  private gem: THREE.Mesh | null = null;
  private gemMat: THREE.MeshStandardMaterial;
  private key = '';
  height = 13;

  constructor(mats: THREE.Material[], detail: number) {
    const b = new ModelBuilder(detail);
    const s = b.seg(8);
    b.add('hull', G.cyl(4.6, 5.2, 1.2, 8), { p: [0, 0.6, 0] });
    b.add('metal', G.cyl(3.6, 4.2, 0.8, 8), { p: [0, 1.6, 0] });
    b.add('accent', G.torus(3.9, 0.12, 4, s * 4), { p: [0, 2.05, 0], r: [Math.PI / 2, 0, 0] });
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.add('metal', G.cyl(0.22, 0.28, 8, 6), { p: [Math.cos(a) * 3.6, 6, Math.sin(a) * 3.6] });
      b.add('win', G.box(0.5, 0.5, 0.5), { p: [Math.cos(a) * 3.6, 2.4, Math.sin(a) * 3.6] });
    }
    b.add('hull', G.torus(3.8, 0.45, 6, s * 4), { p: [0, 10.2, 0], r: [Math.PI / 2, 0, 0] });
    b.add('glass', G.cyl(0.9, 1.3, 0.5, 8), { p: [0, 2.3, 0] });
    this.base = new THREE.Mesh(b.build(), mats);
    this.base.castShadow = true;
    this.base.receiveShadow = true;
    this.group.add(this.base);
    this.gemMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.35, emissive: '#000000', emissiveIntensity: 0.55, flatShading: true });
  }

  set(st: ShrineState | null): void {
    const key = st ? `${st.id}|${st.shape}|${st.color}` : '';
    if (key === this.key) return;
    this.key = key;
    if (this.gem) { this.gem.geometry.dispose(); this.group.remove(this.gem); this.gem = null; }
    this.group.visible = !!st;
    if (!st) return;
    const geo: THREE.BufferGeometry =
      st.shape === 'ring' ? new THREE.TorusGeometry(1.5, 0.45, 8, 24)
        : st.shape === 'cube' ? new THREE.BoxGeometry(2, 2, 2)
          : st.shape === 'spire' ? new THREE.ConeGeometry(1, 3.6, 6)
            : st.shape === 'shard' ? new THREE.OctahedronGeometry(1.6, 0).scale(0.7, 1.4, 0.7)
              : st.shape === 'key' ? new THREE.CylinderGeometry(0.35, 0.35, 3.4, 6).rotateZ(Math.PI / 2)
                : new THREE.IcosahedronGeometry(1.4, 1);
    const c = new THREE.Color(st.color);
    this.gemMat.color.copy(c);
    this.gemMat.emissive.copy(c).multiplyScalar(0.35 + 0.08 * st.rarity);
    this.gem = new THREE.Mesh(geo, this.gemMat);
    this.gem.position.y = 6.2;
    this.group.add(this.gem);
  }

  update(t: number): void {
    if (!this.gem) return;
    this.gem.rotation.y = t * 0.5;
    this.gem.rotation.x = Math.sin(t * 0.37) * 0.25;
    this.gem.position.y = 6.2 + Math.sin(t * 1.1) * 0.35;
  }

  dispose(): void {
    this.base.geometry.dispose();
    this.gem?.geometry.dispose();
    this.gemMat.dispose();
  }
}
