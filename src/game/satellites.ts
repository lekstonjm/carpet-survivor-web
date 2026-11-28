import * as THREE from 'three';
import { CFG } from '../config';
import { DEG } from '../math';
import { hdrBoost } from '../render/hdr';
import type { Game } from './game';

const CAPACITY = 16;
const COLOR: [number, number, number] = [0.75, 0.45, 1.0];
const EMISSIVE_BOOST = 10;

/** Positions horizontales des satellites, répartis régulièrement sur l'orbite (fonction pure, testée) */
export function satellitePositions(count: number, phase: number, cx: number, cy: number, radius: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const a = phase + (i / count) * Math.PI * 2;
    out.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
  }
  return out;
}

/** Compétence Satellite: des boules qui tournent autour du tapis et détruisent les ennemis qu'elles touchent */
export class Satellites {
  readonly mesh: THREE.InstancedMesh;
  private phase = 0;
  private trailTimer = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
      CAPACITY,
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  update(dt: number, game: Game): void {
    const count = Math.min(CAPACITY, game.stats.satellite);
    this.mesh.count = count;
    if (count <= 0) return;

    const c = CFG.satellite;
    const p = game.player;
    this.phase = (this.phase + c.angularSpeedDeg * DEG * dt) % (Math.PI * 2);
    const positions = satellitePositions(count, this.phase, p.x, p.y, c.orbitRadius);

    this.trailTimer -= dt;
    const emitTrail = this.trailTimer <= 0;
    if (emitTrail) this.trailTimer = 0.03;

    const boost = hdrBoost(EMISSIVE_BOOST);
    this.color.setRGB(COLOR[0] * boost, COLOR[1] * boost, COLOR[2] * boost);

    for (let i = 0; i < count; i++) {
      const [sx, sy] = positions[i];
      const sz = p.z;

      for (const enemy of game.enemies.list) {
        if (!enemy.alive) continue;
        if (Math.hypot(enemy.x - sx, enemy.y - sy, enemy.z - sz) <= enemy.hitRadius + c.hitRadius) {
          if (enemy.controlled) {
            // Un boss résiste: le satellite le ronge au lieu de l'effacer
            if (Math.random() < dt * 8) game.particles.burst(sx, sy, sz, COLOR, 4, 300, 50, 0.3);
            if (enemy.takeDamage(CFG.boss.satelliteDps * dt)) game.killEnemy(enemy, true);
            continue;
          }
          game.particles.burst(sx, sy, sz, COLOR, 10, 450, 80, 0.4);
          game.killEnemy(enemy, true);
        }
      }

      if (emitTrail) game.particles.burst(sx, sy, sz, COLOR, 1, 40, 45, 0.3, 4);

      this.matrix.makeScale(c.visualRadius, c.visualRadius, c.visualRadius);
      this.matrix.setPosition(sx, sy, sz);
      this.mesh.setMatrixAt(i, this.matrix);
      this.mesh.setColorAt(i, this.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear(): void {
    this.phase = 0;
    this.trailTimer = 0;
    this.mesh.count = 0;
  }
}
