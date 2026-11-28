import * as THREE from 'three';
import { WATER_SHALLOW } from '../game/biomes';

const SIZE = 36000;
const SEGMENTS = 60; // facettes de 600 uu: houle en facettes, dans le style des blocs
const STEP = SIZE / SEGMENTS;

/**
 * Mer: un grand plan à facettes qui ondule doucement, centré sur le tapis (aligné sur sa grille pour que la houle ne
 * « glisse » pas quand on avance). Visible seulement quand le biome a un niveau de mer.
 */
export class Water {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly base: Float32Array;
  private time = 0;
  level = -Infinity;

  constructor() {
    this.geometry = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
    this.base = Float32Array.from(this.geometry.attributes.position.array as Float32Array);
    this.mesh = new THREE.Mesh(this.geometry, new THREE.MeshPhongMaterial({
      color: WATER_SHALLOW, transparent: true, opacity: 0.82, shininess: 90, specular: 0x9fd6e0, flatShading: true,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 1;
  }

  update(dt: number, x: number, y: number): void {
    this.mesh.visible = Number.isFinite(this.level);
    if (!this.mesh.visible) return;
    this.time += dt;
    const cx = Math.round(x / STEP) * STEP;
    const cy = Math.round(y / STEP) * STEP;
    this.mesh.position.set(cx, cy, this.level);

    // Houle: quelques ondes croisées, calculées en coordonnées du monde
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const t = this.time;
    for (let i = 0; i < arr.length; i += 3) {
      const wx = this.base[i] + cx;
      const wy = this.base[i + 1] + cy;
      arr[i + 2] = 28 * Math.sin(wx * 0.0011 + t * 1.1) + 18 * Math.sin(wy * 0.0017 - t * 1.4) + 10 * Math.sin((wx + wy) * 0.0023 + t * 2.1);
    }
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}
