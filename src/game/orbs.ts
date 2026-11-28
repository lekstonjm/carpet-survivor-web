import * as THREE from 'three';
import { CFG } from '../config';
import { hdrBoost } from '../render/hdr';
import type { Game } from './game';

interface Orb {
  x: number;
  y: number;
  z: number;
  vz: number;
  value: number;
  age: number;
  /** Temps depuis la capture par l'aimant (< 0: pas encore captée). Une bulle captée le reste. */
  pull: number;
}

const CAPACITY = 400;
const orbBlinkTime = 2.5;

/**
 * Vitesse d'une bulle captée: toujours plus rapide que le tapis (vitesse du tapis + vitesse d'aimant), et de plus
 * en plus rapide avec le temps de capture, pour qu'elle le rattrape même à pleine vitesse (fonction pure, testée).
 */
export function orbChaseSpeed(playerSpeed: number, pullTime: number): number {
  const base = CFG.progression.orbAttractSpeed;
  return playerSpeed + base * (1 + 3 * pullTime);
}

/**
 * Bulles d'XP lâchées par les ennemis: elles tombent au sol et s'éteignent au bout de quelques secondes (il faut aller
 * les chercher, même au milieu des ennemis). Une bulle qui entre dans le rayon de ramassage est captée: elle rattrape le tapis quoi qu'il arrive.
 */
export class Orbs {
  readonly mesh: THREE.InstancedMesh;
  private list: Orb[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
      CAPACITY,
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  get count(): number { return this.list.length; }

  spawn(x: number, y: number, z: number, value: number): void {
    // Au-delà de la capacité, on fusionne la valeur dans la plus ancienne bulle pour ne rien perdre
    if (this.list.length >= CAPACITY) {
      this.list[0].value += value;
      return;
    }
    this.list.push({ x, y, z, vz: 0, value, age: 0, pull: -1 });
  }

  update(dt: number, game: Game): void {
    const p = game.player;
    const pickupRadius = game.stats.pickupRadius;
    const collect = CFG.progression.orbCollectDistance;
    const { orbGravity, orbLifetime, orbRestHeight } = CFG.progression;

    let write = 0;
    for (let i = 0; i < this.list.length; i++) {
      const orb = this.list[i];
      orb.age += dt;

      const dx = p.x - orb.x;
      const dy = p.y - orb.y;
      const dz = p.z - orb.z;
      const dist = Math.hypot(dx, dy, dz);

      if (dist <= collect) {
        game.collectXp(orb.value);
        continue; // bulle consommée
      }
      if (orb.pull < 0 && dist <= pickupRadius) orb.pull = 0;
      if (orb.pull >= 0) {
        // Captée: elle file vers le tapis plus vite que lui, en accélérant, et ne peut plus s'éteindre
        orb.pull += dt;
        const speed = orbChaseSpeed(Math.hypot(p.vx, p.vy, p.vz), orb.pull);
        const step = speed * dt;
        if (step >= dist - collect) {
          game.collectXp(orb.value);
          continue; // rattrapée pendant cette image
        }
        orb.x += (dx / dist) * step;
        orb.y += (dy / dist) * step;
        orb.z += (dz / dist) * step;
        orb.vz = 0;
      } else {
        if (orb.age >= orbLifetime) {
          game.particles.burst(orb.x, orb.y, orb.z, [0.25, 0.7, 1.1], 5, 200, 30, 0.3, 3);
          continue; // éteinte
        }
        // Chute jusqu'au sol
        const ground = game.terrain.surfaceAt(orb.x, orb.y) + orbRestHeight;
        if (orb.z > ground) {
          orb.vz -= orbGravity * dt;
          orb.z = Math.max(ground, orb.z + orb.vz * dt);
        } else {
          orb.z = ground;
          orb.vz = 0;
        }
      }
      this.list[write++] = orb;
    }
    this.list.length = write;

    this.mesh.count = this.list.length;
    for (let i = 0; i < this.list.length; i++) {
      const orb = this.list[i];
      const pulse = 1 + 0.18 * Math.sin(orb.age * 8 + i);
      // Clignote de plus en plus vite avant de s'éteindre
      const left = orbLifetime - orb.age;
      const blink = left < orbBlinkTime && Math.sin(orb.age * (14 + 30 * (1 - left / orbBlinkTime))) < 0 ? 0.35 : 1;
      const size = (26 + Math.min(orb.value, 6) * 4) * pulse * blink;
      this.matrix.makeScale(size, size, size);
      this.matrix.setPosition(orb.x, orb.y, orb.z);
      this.mesh.setMatrixAt(i, this.matrix);
      // couleur HDR (> 1) pour déclencher le halo de bloom
      const boost = hdrBoost(4);
      this.color.setRGB(0.25 * boost, 0.7 * boost, 1.1 * boost);
      this.mesh.setColorAt(i, this.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear(): void {
    this.list = [];
    this.mesh.count = 0;
  }
}
