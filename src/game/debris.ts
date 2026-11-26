import * as THREE from 'three';
import { CFG } from '../config';

interface Piece {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  spinX: number;
  spinY: number;
  size: number;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

const CAPACITY = 240;
const GRAVITY = 2600;

/**
 * Débris de terre: des blocs arrachés qui sont projetés en l'air en tournoyant, retombent et disparaissent.
 * Purement visuels (aucune collision). Rendu instancié: un seul appel de dessin.
 */
export class Debris {
  readonly mesh: THREE.InstancedMesh;
  private list: Piece[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      CAPACITY,
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  /** Projette un bloc arraché depuis le dessus d'une colonne (x, y, z), en s'éloignant du centre (cx, cy) */
  throwBlock(x: number, y: number, z: number, cx: number, cy: number, color: THREE.Color): void {
    if (this.list.length >= CAPACITY) this.list.shift();
    const b = CFG.terrain.blockSize;
    const dx = x - cx;
    const dy = y - cy;
    const d = Math.hypot(dx, dy) || 1;
    const out = 250 + Math.random() * 450;
    const life = 0.9 + Math.random() * 0.6;
    this.list.push({
      x, y, z,
      vx: (dx / d) * out + (Math.random() - 0.5) * 300,
      vy: (dy / d) * out + (Math.random() - 0.5) * 300,
      vz: 900 + Math.random() * 900,
      rx: Math.random() * 6, ry: Math.random() * 6,
      spinX: (Math.random() - 0.5) * 14, spinY: (Math.random() - 0.5) * 14,
      size: b * (0.45 + Math.random() * 0.35),
      life, maxLife: life,
      color: color.clone().multiplyScalar(0.85 + Math.random() * 0.3),
    });
  }

  update(dt: number): void {
    let write = 0;
    for (const p of this.list) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vz -= GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += p.spinX * dt;
      p.ry += p.spinY * dt;
      this.list[write++] = p;
    }
    this.list.length = write;

    this.mesh.count = this.list.length;
    for (let i = 0; i < this.list.length; i++) {
      const p = this.list[i];
      // Rétrécit en fin de vie au lieu de disparaître d'un coup
      const s = p.size * Math.min(1, (p.life / p.maxLife) * 3);
      this.euler.set(p.rx, p.ry, 0);
      this.quat.setFromEuler(this.euler);
      this.matrix.compose(this.pos.set(p.x, p.y, p.z), this.quat, this.scale.set(s, s, s));
      this.mesh.setMatrixAt(i, this.matrix);
      this.mesh.setColorAt(i, p.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  get count(): number { return this.list.length; }

  clear(): void {
    this.list = [];
    this.mesh.count = 0;
  }
}
