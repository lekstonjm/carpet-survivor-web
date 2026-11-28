import * as THREE from 'three';
import { CFG, detectTerrainMode } from '../config';
import { groundHeight, vertexHeight } from './heightfield';
import { columnHeight, craterPattern, voxelGroundHeight, Wounds } from './voxel';
import { BIOMES, type Biome } from '../game/biomes';

interface Chunk {
  cx: number;
  cy: number;
  mesh: THREE.Mesh;
}

const key = (cx: number, cy: number): string => `${cx},${cy}`;

const SAND_LOW = BIOMES[0].sandLow;
const SAND_HIGH = BIOMES[0].sandHigh;
const SIDE_SHADE = 0.78;

/**
 * Maillage cubique d'un chunk: le dessus de chaque colonne, plus les flancs là où la colonne voisine est plus basse
 * (seules les faces visibles sont construites). Un seul maillage par chunk.
 */
function buildVoxelGeometry(cx: number, cy: number, wounds: Wounds, biome: Biome, seaLevel: number): THREE.BufferGeometry {
  const { chunkSize, blockSize, heightScale } = CFG.terrain;
  const n = Math.round(chunkSize / blockSize);
  const bx0 = cx * n;
  const by0 = cy * n;

  // Hauteurs des colonnes du chunk et de leur bordure (pour les flancs au bord du chunk)
  const h = new Float32Array((n + 2) * (n + 2));
  const at = (ix: number, iy: number): number => h[(iy + 1) * (n + 2) + (ix + 1)];
  for (let iy = -1; iy <= n; iy++) {
    for (let ix = -1; ix <= n; ix++) h[(iy + 1) * (n + 2) + (ix + 1)] = columnHeight(bx0 + ix, by0 + iy, wounds);
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();

  const quad = (
    ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx2: number, cy2: number, cz: number, dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number, c: THREE.Color,
  ): void => {
    const i = positions.length / 3;
    positions.push(ax, ay, az, bx, by, bz, cx2, cy2, cz, dx, dy, dz);
    for (let k = 0; k < 4; k++) {
      normals.push(nx, ny, nz);
      colors.push(c.r, c.g, c.b);
    }
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };

  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const top = at(ix, iy);
      const x0 = (bx0 + ix) * blockSize;
      const y0 = (by0 + iy) * blockSize;
      const x1 = x0 + blockSize;
      const y1 = y0 + blockSize;

      // Teinte de sable selon l'altitude, avec un grain par colonne; terre sombre dans les blessures
      const height01 = THREE.MathUtils.clamp((top / heightScale + 0.3) / 1.0, 0, 1);
      const grain = 0.93 + 0.14 * (Math.sin((bx0 + ix) * 12.9898 + (by0 + iy) * 78.233) * 0.5 + 0.5);
      const depth = wounds.depthAt(bx0 + ix, by0 + iy);
      if (top < seaLevel - 10) {
        // Fond marin: de plus en plus sombre avec la profondeur
        const under = Math.min(1, (seaLevel - top) / 900);
        color.copy(biome.shore).lerp(biome.seabed, 0.5 + 0.5 * under).multiplyScalar(grain * (1 - 0.35 * under));
      } else if (top < seaLevel + blockSize * 1.2) {
        // Rivage: sable mouillé au ras de l'eau
        color.copy(biome.shore).multiplyScalar(grain);
      } else if (depth > 0) {
        const deep = CFG.terrain.maxWoundDepth > 1 ? (depth - 1) / (CFG.terrain.maxWoundDepth - 1) : 0;
        color.copy(biome.wound).lerp(biome.woundDeep, deep).multiplyScalar(grain);
      }
      else color.copy(biome.sandLow).lerp(biome.sandHigh, height01).multiplyScalar(grain);

      // Dessus (normale vers le haut, sens trigonométrique vu d'en haut)
      quad(x0, y0, top, x1, y0, top, x1, y1, top, x0, y1, top, 0, 0, 1, color);

      // Flancs vers les voisins plus bas
      const side = color.clone().multiplyScalar(SIDE_SHADE);
      const east = at(ix + 1, iy);
      if (east < top) quad(x1, y0, east, x1, y1, east, x1, y1, top, x1, y0, top, 1, 0, 0, side);
      const west = at(ix - 1, iy);
      if (west < top) quad(x0, y1, west, x0, y0, west, x0, y0, top, x0, y1, top, -1, 0, 0, side);
      const north = at(ix, iy + 1);
      if (north < top) quad(x1, y1, north, x0, y1, north, x0, y1, top, x1, y1, top, 0, 1, 0, side);
      const south = at(ix, iy - 1);
      if (south < top) quad(x0, y0, south, x1, y0, south, x1, y0, top, x0, y0, top, 0, -1, 0, side);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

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
  /** Terrain cubique (par défaut) ou relief lisse */
  readonly voxel = detectTerrainMode() === 'voxel';
  /** Blocs arrachés par les rochers en colère */
  readonly wounds = new Wounds();
  /** Biome courant (couleurs du sol) */
  biome: Biome = BIOMES[0];
  /** Niveau de la mer (-Infinity: pas d'eau) */
  seaLevel = -Infinity;
  /** Niveau de mer utilisé pour colorer le sol (mis à jour aux reconstructions) */
  private colorSeaLevel = -Infinity;
  private readonly dirty = new Set<string>();

  onChunkLoaded: (cx: number, cy: number) => void = () => {};
  onChunkUnloaded: (cx: number, cy: number) => void = () => {};

  constructor(
    private readonly viewDistance: number,
    private readonly buildsPerFrame: number,
  ) {}

  /** Hauteur du sol en (x, y) */
  /** Surface sur laquelle on vole et où les choses se posent: le sol, ou la mer si elle le recouvre */
  surfaceAt(x: number, y: number): number {
    return Math.max(this.heightAt(x, y), this.seaLevel);
  }

  /** Change de biome / de niveau de mer pour la couleur du sol: tous les chunks chargés sont reconstruits */
  repaint(biome: Biome, seaLevel: number): void {
    this.biome = biome;
    this.colorSeaLevel = seaLevel;
    for (const k of this.chunks.keys()) this.dirty.add(k);
  }

  heightAt(x: number, y: number): number {
    return this.voxel ? voxelGroundHeight(x, y, this.wounds) : groundHeight(x, y);
  }

  /**
   * Arrache un bloc du sol en (x, y) (terrain cubique seulement). Le chunk concerné, et son voisin si la colonne est
   * au bord, sont reconstruits à l'image suivante. Renvoie true si le sol a changé.
   */
  dig(x: number, y: number): boolean {
    return this.reshape(x, y, 1);
  }

  /** Relève le sol d'un bloc en (x, y) (bourrelet de cratère). Renvoie true si le sol a changé. */
  raise(x: number, y: number): boolean {
    return this.reshape(x, y, -1);
  }

  private reshape(x: number, y: number, delta: 1 | -1): boolean {
    if (!this.voxel) return false;
    const { blockSize, chunkSize } = CFG.terrain;
    const bx = Math.floor(x / blockSize);
    const by = Math.floor(y / blockSize);
    if (!(delta > 0 ? this.wounds.dig(bx, by) : this.wounds.raise(bx, by))) return false;
    const n = Math.round(chunkSize / blockSize);
    const cx = Math.floor(bx / n);
    const cy = Math.floor(by / n);
    this.dirty.add(key(cx, cy));
    const lx = bx - cx * n;
    const ly = by - cy * n;
    if (lx === 0) this.dirty.add(key(cx - 1, cy));
    if (lx === n - 1) this.dirty.add(key(cx + 1, cy));
    if (ly === 0) this.dirty.add(key(cx, cy - 1));
    if (ly === n - 1) this.dirty.add(key(cx, cy + 1));
    return true;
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

    // Chunks à reconstruire après des blessures
    for (const k of this.dirty) {
      const chunk = this.chunks.get(k);
      if (!chunk) continue;
      chunk.mesh.geometry.dispose();
      chunk.mesh.geometry = this.buildGeometry(chunk.cx, chunk.cy);
    }
    this.dirty.clear();
  }

  /**
   * Cratère d'impact autour de (x, y): cuvette pleine, bourrelet relevé autour. onBlock reçoit le centre et le
   * dessus d'une partie des blocs arrachés (avant arrachement) et leur couleur, pour projeter des débris.
   * Renvoie la hauteur du sol au centre, avant.
   */
  crater(
    x: number, y: number, radius: number, centerDepth: number,
    onBlock?: (bx: number, by: number, top: number, color: THREE.Color) => void,
  ): number {
    const t = CFG.terrain;
    const b = t.blockSize;
    const ground = this.heightAt(x, y);
    if (!this.voxel) return ground;
    const cbx = Math.floor(x / b);
    const cby = Math.floor(y / b);
    const color = new THREE.Color();
    for (const [dx, dy, depth] of craterPattern(radius, centerDepth, t.craterRimChance)) {
      const px = (cbx + dx + 0.5) * b;
      const py = (cby + dy + 0.5) * b;
      if (depth < 0) {
        this.raise(px, py);
        continue;
      }
      const top = this.heightAt(px, py);
      let dug = 0;
      for (let k = 0; k < depth; k++) if (this.dig(px, py)) dug++;
      // Un bloc projeté par colonne (pas tous: le cratère d'un Tank en ferait des dizaines)
      if (dug > 0 && onBlock && Math.random() < t.craterDebrisChance) {
        const height01 = THREE.MathUtils.clamp((top / t.heightScale + 0.3) / 1.0, 0, 1);
        color.copy(this.biome.sandLow).lerp(this.biome.sandHigh, height01);
        onBlock(px, py, top - b / 2, color);
      }
    }
    return ground;
  }

  private buildGeometry(cx: number, cy: number): THREE.BufferGeometry {
    return this.voxel ? buildVoxelGeometry(cx, cy, this.wounds, this.biome, this.colorSeaLevel) : buildChunkGeometry(cx, cy);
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
    const mesh = new THREE.Mesh(this.buildGeometry(cx, cy), this.material);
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
    this.wounds.clear();
    this.dirty.clear();
    this.biome = BIOMES[0];
    this.seaLevel = -Infinity;
    this.colorSeaLevel = -Infinity;
    this.lastCx = Number.MAX_SAFE_INTEGER;
    this.lastCy = Number.MAX_SAFE_INTEGER;
  }
}
