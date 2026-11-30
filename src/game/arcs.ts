import * as THREE from 'three';
import { CFG } from '../config';
import { segmentPointDistance } from '../math';
import { hdrBoost } from '../render/hdr';
import type { Enemy } from './enemies';
import type { Game } from './game';

const MAX_ARCS = 24;
const POINTS = 10; // points par éclair
const STRANDS = 2; // deux éclairs superposés par arc, pour l'épaisseur
const COLOR: [number, number, number] = [0.45, 0.9, 1.0];

interface Point { x: number; y: number; z: number }

/** Paires de points plus proches que `range` (fonction pure, testée). Indices i < j. */
export function findArcPairs(points: readonly Point[], range: number): [number, number][] {
  const out: [number, number][] = [];
  const r2 = range * range;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dx = points[i].x - points[j].x;
      const dy = points[i].y - points[j].y;
      const dz = points[i].z - points[j].z;
      if (dx * dx + dy * dy + dz * dz < r2) out.push([i, j]);
    }
  }
  return out;
}

/**
 * Arcs électriques entre ennemis « Arc » proches: un éclair qui crépite entre les deux, et qui électrocute le tapis
 * s'il le traverse. Les Arcs sont peu nombreux (plafond de 6), donc toutes les paires sont testées.
 */
export class Arcs {
  readonly mesh: THREE.LineSegments;
  private readonly positions: Float32Array;
  private readonly geometry = new THREE.BufferGeometry();
  private tickTimer = 0;
  private sparkTimer = 0;
  /** Nombre d'arcs actifs à la dernière image (debug et tests) */
  count = 0;

  constructor() {
    // Chaque éclair = POINTS-1 segments, 2 sommets par segment
    this.positions = new Float32Array(2 * MAX_ARCS * STRANDS * (POINTS - 1) * 2 * 3);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    const b = hdrBoost(9);
    this.mesh = new THREE.LineSegments(this.geometry, new THREE.LineBasicMaterial({
      color: new THREE.Color(COLOR[0] * b, COLOR[1] * b, COLOR[2] * b),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    this.mesh.frustumCulled = false;
    this.geometry.setDrawRange(0, 0);
  }

  update(dt: number, game: Game): void {
    const c = CFG.arc;
    const nodes: Enemy[] = [];
    for (const e of game.enemies.list) if (e.alive && e.type.electric) nodes.push(e);
    const pairs = findArcPairs(nodes, c.range).slice(0, MAX_ARCS);
    this.count = pairs.length;

    // Les autres ennemis qui traversent un arc sont grillés (sans bulle d'XP)
    for (const [i, j] of pairs) {
      const a = nodes[i];
      const b = nodes[j];
      for (const e of game.enemies.list) {
        if (!e.alive || e.type.electric || e.controlled) continue;
        const r = segmentPointDistance(a.x, a.y, a.z, b.x, b.y, b.z, e.x, e.y, e.z);
        if (r.dist <= c.hitRadius + e.hitRadius) {
          game.particles.burst(e.x, e.y, e.z, COLOR, 12, 700, 60, 0.4, 8);
          game.killEnemy(e, false);
        }
      }
    }

    const p = game.player;
    let touching: Enemy | null = null;
    let v = 0;
    for (const [i, j] of pairs) {
      const a = nodes[i];
      const b = nodes[j];
      if (!touching) {
        const r = segmentPointDistance(a.x, a.y, a.z, b.x, b.y, b.z, p.x, p.y, p.z);
        if (r.dist <= c.hitRadius + p.radius) touching = a;
      }
      for (let s = 0; s < STRANDS; s++) v = this.writeBolt(v, a, b, s === 0 ? 70 : 35);
    }

    // Perles (Mer): chacune tire un éclair vertical jusqu'à la surface de l'eau sous elle
    const sea = game.terrain.seaLevel;
    if (Number.isFinite(sea)) {
      let pillars = 0;
      for (const e of nodes) {
        if (e.type.trait !== 'current' || pillars >= MAX_ARCS) continue;
        const ground = game.terrain.heightAt(e.x, e.y);
        if (ground >= sea || e.z - sea > c.pillarHeight) continue;
        pillars++;
        const foot = { x: e.x, y: e.y, z: sea };
        if (!touching) {
          const r = segmentPointDistance(e.x, e.y, e.z, foot.x, foot.y, foot.z, p.x, p.y, p.z);
          if (r.dist <= c.hitRadius + p.radius) touching = e;
        }
        for (let s = 0; s < STRANDS; s++) v = this.writeBolt(v, e, foot, s === 0 ? 50 : 25);
        if (Math.random() < 0.15) game.particles.burst(foot.x, foot.y, sea + 10, COLOR, 3, 400, 40, 0.25, 8);
      }
    }
    this.geometry.setDrawRange(0, v / 3);
    this.geometry.attributes.position.needsUpdate = true;

    // Électrocution: un choc à intervalle régulier tant que le tapis touche un arc
    this.tickTimer -= dt;
    this.sparkTimer -= dt;
    if (touching && game.state === 'playing') {
      if (this.sparkTimer <= 0) {
        this.sparkTimer = 0.05;
        game.particles.burst(p.x, p.y, p.z, COLOR, 4, 600, 40, 0.2, 8);
      }
      if (this.tickTimer <= 0) {
        this.tickTimer = c.tick;
        game.damagePlayer(touching.damage);
      }
    }
  }

  /** Écrit un éclair en zigzag aléatoire entre a et b (régénéré à chaque image: il crépite) */
  private writeBolt(v: number, a: Point, b: Point, jitter: number): number {
    const pos = this.positions;
    let px = a.x;
    let py = a.y;
    let pz = a.z;
    for (let k = 1; k < POINTS; k++) {
      const t = k / (POINTS - 1);
      // Écart maximal au milieu, nul aux extrémités
      const amp = k === POINTS - 1 ? 0 : jitter * Math.sin(Math.PI * t);
      const nx = a.x + (b.x - a.x) * t + (Math.random() * 2 - 1) * amp;
      const ny = a.y + (b.y - a.y) * t + (Math.random() * 2 - 1) * amp;
      const nz = a.z + (b.z - a.z) * t + (Math.random() * 2 - 1) * amp;
      pos[v++] = px; pos[v++] = py; pos[v++] = pz;
      pos[v++] = nx; pos[v++] = ny; pos[v++] = nz;
      px = nx; py = ny; pz = nz;
    }
    return v;
  }

  clear(): void {
    this.geometry.setDrawRange(0, 0);
    this.count = 0;
    this.tickTimer = 0;
    this.sparkTimer = 0;
  }
}
