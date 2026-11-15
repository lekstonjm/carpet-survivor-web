import * as THREE from 'three';
import { CFG } from '../config';
import { groundHeight, vertexHeight } from './heightfield';

interface Chunk {
  cx: number;
  cy: number;
  mesh: THREE.Mesh;
}

const key = (cx: number, cy: number): string => `${cx},${cy}`;

const SAND_LOW = new THREE.Color(0xb98a4e);
const SAND_HIGH = new THREE.Color(0xf0cf8e);

/** Construit le maillage d'un chunk: mêmes sommets et même triangulation que dans Unreal */
function buildChunkGeometry(cx: number, cy: number): THREE.BufferGeometry {
  const { chunkSize, resolution, heightScale } = CFG.terrain;
  const verts = resolution + 1;
  const step = chunkSize / resolution;

  const positions = new Float32Array(verts * verts * 3);
  const colors = new Float32Array(verts * verts * 3);
  const color = new THREE.Color();

  for (let iy = 0; iy <= resolution; iy++) {
    for (let ix = 0; ix <= resolution; ix++) {
      const i = iy * verts + ix;
      const h = vertexHeight(cx, cy, ix, iy, resolution, heightScale);
      positions[i * 3] = cx * chunkSize + ix * step;
      positions[i * 3 + 1] = cy * chunkSize + iy * step;
      positions[i * 3 + 2] = h;

      // Teinte de sable: plus claire sur les crêtes, avec une petite variation par sommet
      const height01 = THREE.MathUtils.clamp((h / heightScale + 0.3) / 1.0, 0, 1);
      const grain = 0.94 + 0.12 * (Math.sin((cx * resolution + ix) * 12.9898 + (cy * resolution + iy) * 78.233) * 0.5 + 0.5);
      color.copy(SAND_LOW).lerp(SAND_HIGH, height01).multiplyScalar(grain);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
  }

  // Même diagonale (i10-i01) que groundHeight(); ordre inversé par rapport à Unreal car Three.js est main droite
  const indices: number[] = [];
  for (let iy = 0; iy < resolution; iy++) {
    for (let ix = 0; ix < resolution; ix++) {
      const i00 = iy * verts + ix;
      const i10 = i00 + 1;
      const i01 = i00 + verts;
      const i11 = i01 + 1;
      indices.push(i00, i10, i01);
      indices.push(i10, i11, i01);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Monde infini en chunks, chargés autour du joueur par ordre de proximité */
export class Terrain {
  readonly group = new THREE.Group();
  private readonly chunks = new Map<string, Chunk>();
  private queue: Array<[number, number]> = [];
  private lastCx = Number.MAX_SAFE_INTEGER;
  private lastCy = Number.MAX_SAFE_INTEGER;
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

  onChunkLoaded: (cx: number, cy: number) => void = () => {};
  onChunkUnloaded: (cx: number, cy: number) => void = () => {};

  constructor(
    private readonly viewDistance: number,
    private readonly buildsPerFrame: number,
  ) {}

  /** Hauteur du sol en (x, y) */
  heightAt(x: number, y: number): number {
    return groundHeight(x, y);
  }

  get loadedCount(): number { return this.chunks.size; }
  get pendingCount(): number { return this.queue.length; }

  /** Charge d'un coup toute la zone autour d'un point (démarrage, tests) */
  preload(x: number, y: number, radiusChunks = 2): void {
    const pcx = Math.floor(x / CFG.terrain.chunkSize);
    const pcy = Math.floor(y / CFG.terrain.chunkSize);
    for (let dy = -radiusChunks; dy <= radiusChunks; dy++) {
      for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
        this.load(pcx + dx, pcy + dy);
      }
    }
  }

  update(x: number, y: number): void {
    const size = CFG.terrain.chunkSize;
    const pcx = Math.floor(x / size);
    const pcy = Math.floor(y / size);

    if (pcx !== this.lastCx || pcy !== this.lastCy) {
      this.lastCx = pcx;
      this.lastCy = pcy;
      this.refresh(pcx, pcy);
    }

    for (let n = 0; n < this.buildsPerFrame && this.queue.length > 0; n++) {
      const [cx, cy] = this.queue.shift()!;
      this.load(cx, cy);
    }
  }

  private refresh(pcx: number, pcy: number): void {
    const d = this.viewDistance;

    // Décharge les chunks hors de portée
    for (const chunk of [...this.chunks.values()]) {
      if (Math.abs(chunk.cx - pcx) > d || Math.abs(chunk.cy - pcy) > d) {
        this.unload(chunk);
      }
    }

    // Met en file ceux qui manquent, du plus proche au plus lointain (sans doublon)
    const wanted: Array<[number, number]> = [];
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        const cx = pcx + dx;
        const cy = pcy + dy;
        if (!this.chunks.has(key(cx, cy))) wanted.push([cx, cy]);
      }
    }
    wanted.sort((a, b) => (Math.abs(a[0] - pcx) + Math.abs(a[1] - pcy)) - (Math.abs(b[0] - pcx) + Math.abs(b[1] - pcy)));
    this.queue = wanted;
  }

  private load(cx: number, cy: number): void {
    if (this.chunks.has(key(cx, cy))) return;
    const mesh = new THREE.Mesh(buildChunkGeometry(cx, cy), this.material);
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    this.chunks.set(key(cx, cy), { cx, cy, mesh });
    this.onChunkLoaded(cx, cy);
  }

  private unload(chunk: Chunk): void {
    this.group.remove(chunk.mesh);
    chunk.mesh.geometry.dispose();
    this.chunks.delete(key(chunk.cx, chunk.cy));
    this.onChunkUnloaded(chunk.cx, chunk.cy);
  }

  clear(): void {
    for (const chunk of [...this.chunks.values()]) this.unload(chunk);
    this.queue = [];
    this.lastCx = Number.MAX_SAFE_INTEGER;
    this.lastCy = Number.MAX_SAFE_INTEGER;
  }
}
