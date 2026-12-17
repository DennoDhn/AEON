/**
 * Dev tool: standalone turntable preview of a single procedural building model
 * (own small renderer, own canvas) – shows hi/lo LOD, the moving parts and the
 * era palette without touching the game world or the save game.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ERAS } from '../content/eras';
import { disposeObject, materialSet, sharedUniforms } from './kit';
import { buildModel, MODELS } from './models';

export const MODEL_KINDS = Object.keys(MODELS);

export class ModelPreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
  private u = sharedUniforms();
  private mesh: THREE.Mesh | null = null;
  private mats: THREE.Material[] = [];
  private raf = 0;
  private t0 = performance.now();
  private size = 1;
  private center = new THREE.Vector3();
  private grid: THREE.GridHelper;
  tris = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene.background = new THREE.Color('#05070c');
    const key = new THREE.DirectionalLight('#ffffff', 2.2);
    key.position.set(3, 5, 2);
    this.scene.add(key, new THREE.HemisphereLight('#9fc4ff', '#0a0a12', 0.6));
    this.grid = new THREE.GridHelper(1, 12, 0x24405c, 0x14202e);
    this.scene.add(this.grid);
    this.u.uWindows.value = 1;
    const loop = () => {
      if (!canvas.isConnected) { this.dispose(); return; } // panel closed → free the GL context
      this.raf = requestAnimationFrame(loop);
      const t = (performance.now() - this.t0) / 1000;
      this.u.uTime.value = t;
      const r = this.size * 2.8;
      this.camera.position.set(this.center.x + Math.cos(t * 0.35) * r, this.center.y + this.size * 0.7, this.center.z + Math.sin(t * 0.35) * r);
      this.camera.lookAt(this.center);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) { this.renderer.setSize(w, h, false); this.camera.aspect = w / Math.max(1, h); this.camera.updateProjectionMatrix(); }
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  /**
   * @param level modernisation level (upgrade parts appear from their stage on)
   * @param build construction still to go (1 = just started, 0 = finished: scaffold hidden)
   */
  show(kind: string, era: number, detail = 1, level = 0, build = 0): void {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
    for (const m of this.mats) m.dispose();
    const p = ERAS[Math.max(0, Math.min(11, era - 1))]!.palette;
    this.mats = materialSet(this.u, { hull: '#2a3140', metal: '#8a94a8', glow: p.glow, glass: p.accent, accent: p.accent });
    const geo = buildModel(kind, detail);
    geo.computeBoundingSphere();
    const bs = geo.boundingSphere!;
    this.size = Math.max(0.05, bs.radius);
    this.center.copy(bs.center);
    this.grid.scale.setScalar(this.size * 3);
    geo.computeBoundingBox();
    this.grid.position.y = geo.boundingBox!.min.y;
    this.camera.near = this.size * 0.02; this.camera.far = this.size * 40; this.camera.updateProjectionMatrix();
    this.tris = (geo.index ? geo.index.count : geo.attributes.position!.count) / 3;
    // one instance with the same per-instance attribute the world uses (level, construction)
    geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(new Float32Array([level, build]), 2));
    const im = new THREE.InstancedMesh(geo, this.mats, 1);
    im.setMatrixAt(0, new THREE.Matrix4());
    im.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh = im;
    this.scene.add(this.mesh);
  }

  private disposed = false;
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    disposeObject(this.scene);
    for (const m of this.mats) m.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
