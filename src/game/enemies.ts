import * as THREE from 'three';
import { CFG } from '../config';
import { DEG, rand } from '../math';
import type { Game } from './game';
import {
  DEFAULT_SCHEDULE, getScaling, isWaveActive,
  type EnemyType, type Scaling, type Schedule, type WaveEntry,
} from './waves';

const ENEMY_GEOMETRY = new THREE.BoxGeometry(100, 100, 100);
const SPAWN_POP_DURATION = 0.35;

export class Enemy {
  alive = true;
  hp: number;
  readonly maxHp: number;
  readonly speed: number;
  readonly damage: number;
  readonly xp: number;
  readonly hitRadius: number;
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly baseColor: THREE.Color;
  private readonly baseEmissive: THREE.Color;
  private readonly targetScale: number;
  private age = 0;
  private flash = 0;

  constructor(
    readonly type: EnemyType,
    scaling: Scaling,
    public x: number, public y: number, public z: number,
  ) {
    this.maxHp = type.hp * scaling.health;
    this.hp = this.maxHp;
    this.speed = type.speed * scaling.speed;
    this.damage = type.damage * scaling.damage;
    this.xp = type.xp * scaling.xp;
    this.targetScale = type.scale;
    // Un cube de 100 uu a un rayon englobant de ~87; on garde une tolérance un peu plus serrée
    this.hitRadius = 62 * type.scale;

    this.baseColor = new THREE.Color(type.color[0], type.color[1], type.color[2]);
    this.baseEmissive = this.baseColor.clone().multiplyScalar(0.28);
    this.material = new THREE.MeshLambertMaterial({ color: this.baseColor, emissive: this.baseEmissive.clone() });
    this.mesh = new THREE.Mesh(ENEMY_GEOMETRY, this.material);
    this.mesh.scale.setScalar(this.targetScale * 0.2);
    this.syncMesh();
  }

  get color(): [number, number, number] { return this.type.color; }

  /** Replace l'ennemi en gardant ses PV et rejoue l'animation d'apparition */
  respawn(x: number, y: number, z: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.age = 0;
    this.mesh.scale.setScalar(this.targetScale * 0.2);
    this.syncMesh();
  }

  /** Renvoie true si l'ennemi meurt */
  takeDamage(amount: number): boolean {
    this.hp -= amount;
    if (this.hp <= 0) return true;
    this.flash = 0.08;
    return false;
  }

  update(dt: number, game: Game): void {
    this.age += dt;
    if (this.age < SPAWN_POP_DURATION) {
      this.mesh.scale.setScalar(this.targetScale * (0.2 + 0.8 * (this.age / SPAWN_POP_DURATION)));
    } else if (this.mesh.scale.x !== this.targetScale) {
      this.mesh.scale.setScalar(this.targetScale);
    }

    // Les ennemis foncent en ligne droite vers le tapis, hauteur comprise
    const p = game.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dz = p.z - this.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    this.x += (dx / dist) * this.speed * dt;
    this.y += (dy / dist) * this.speed * dt;
    this.z += (dz / dist) * this.speed * dt;

    // Ne jamais passer sous le sol
    const minZ = game.terrain.heightAt(this.x, this.y) + CFG.spawner.minGroundClearance;
    if (this.z < minZ) this.z = minZ;

    this.mesh.rotation.z = Math.atan2(dy, dx);

    // Clignotement blanc quand l'ennemi encaisse un tir sans mourir
    if (this.flash > 0) {
      this.flash -= dt;
      if (this.flash > 0) this.material.emissive.setRGB(1, 1, 1);
      else this.material.emissive.copy(this.baseEmissive);
    }
    this.syncMesh();
  }

  private syncMesh(): void {
    this.mesh.position.set(this.x, this.y, this.z);
  }

  dispose(): void {
    this.material.dispose();
  }
}

interface WaveState {
  nextSpawn: number;
  announced: boolean;
}

/** Calendrier de vagues chronométrées, apparition devant le joueur et recyclage des ennemis distancés */
export class EnemyManager {
  readonly group = new THREE.Group();
  list: Enemy[] = [];
  private schedule: Schedule = DEFAULT_SCHEDULE;
  private waveStates: WaveState[] = [];
  private recycleTimer = 0;

  /** Appelé quand une vague démarre (bannière d'annonce) */
  onWaveStart: (wave: WaveEntry) => void = () => {};

  get scheduleData(): Schedule { return this.schedule; }

  count(typeId?: string): number {
    if (!typeId) return this.list.length;
    let n = 0;
    for (const e of this.list) if (e.type.id === typeId) n++;
    return n;
  }

  update(dt: number, game: Game): void {
    this.updateWaves(game);

    this.recycleTimer += dt;
    if (this.recycleTimer >= CFG.spawner.recycleInterval) {
      this.recycleTimer = 0;
      this.recycleDistant(game);
    }

    for (const enemy of this.list) {
      if (!enemy.alive) continue;
      enemy.update(dt, game);
      // Contact avec le tapis: dégâts, et l'ennemi disparaît sans laisser d'XP
      const d = Math.hypot(game.player.x - enemy.x, game.player.y - enemy.y, game.player.z - enemy.z);
      if (d < enemy.hitRadius + game.player.radius) {
        game.damagePlayer(enemy.damage);
        game.killEnemy(enemy, false);
      }
    }
    this.sweepDead();
  }

  private updateWaves(game: Game): void {
    const waves = this.schedule.waves;
    if (this.waveStates.length !== waves.length) {
      this.waveStates = waves.map(() => ({ nextSpawn: -1, announced: false }));
    }

    const now = game.runTime;
    const scaling = getScaling(this.schedule, now);

    waves.forEach((wave, i) => {
      const state = this.waveStates[i];
      if (!isWaveActive(wave, now)) {
        state.nextSpawn = -1;
        return;
      }
      // Une vague qui vient de démarrer produit son premier groupe tout de suite
      if (state.nextSpawn < 0) {
        state.nextSpawn = now;
        if (!state.announced) {
          state.announced = true;
          this.onWaveStart(wave);
        }
      }
      if (now >= state.nextSpawn) {
        for (let k = 0; k < wave.perInterval; k++) this.spawn(wave, scaling, game);
        state.nextSpawn = now + Math.max(wave.interval, 0.05);
      }
    });
  }

  private spawn(wave: WaveEntry, scaling: Scaling, game: Game): void {
    if (this.list.length >= CFG.spawner.maxEnemies) return;
    if (wave.maxAlive > 0 && this.count(wave.type.id) >= wave.maxAlive) return;

    const [x, y, z] = this.spawnLocation(wave.type, game);
    const enemy = new Enemy(wave.type, scaling, x, y, z);
    this.list.push(enemy);
    this.group.add(enemy.mesh);
  }

  /** Position d'apparition: le plus souvent dans l'arc devant le joueur, à une hauteur tirée au hasard au-dessus du sol */
  spawnLocation(type: EnemyType, game: Game): [number, number, number] {
    const s = CFG.spawner;
    const p = game.player;

    let angle = rand(0, Math.PI * 2);
    if (Math.hypot(p.vx, p.vy) > 100 && Math.random() < s.forwardBias) {
      angle = Math.atan2(p.vy, p.vx) + rand(-s.forwardHalfAngleDeg, s.forwardHalfAngleDeg) * DEG;
    }
    const radius = rand(s.radiusMin, s.radiusMax);
    const x = p.x + Math.cos(angle) * radius;
    const y = p.y + Math.sin(angle) * radius;

    const minH = type.heightMin !== undefined && type.heightMax !== undefined ? type.heightMin : s.heightMin;
    const maxH = type.heightMin !== undefined && type.heightMax !== undefined ? type.heightMax : s.heightMax;
    return [x, y, game.terrain.heightAt(x, y) + rand(Math.min(minH, maxH), Math.max(minH, maxH))];
  }

  /** Les ennemis laissés loin derrière sont replacés devant le joueur, avec leurs PV actuels */
  private recycleDistant(game: Game): void {
    const p = game.player;
    const limit = CFG.spawner.despawnDistance;
    for (const enemy of this.list) {
      if (!enemy.alive) continue;
      if (Math.hypot(enemy.x - p.x, enemy.y - p.y) > limit) {
        const [x, y, z] = this.spawnLocation(enemy.type, game);
        enemy.respawn(x, y, z);
      }
    }
  }

  /** Retire les ennemis morts (appelé après chaque mise à jour) */
  sweepDead(): void {
    if (!this.list.some((e) => !e.alive)) return;
    this.list = this.list.filter((enemy) => {
      if (enemy.alive) return true;
      this.group.remove(enemy.mesh);
      enemy.dispose();
      return false;
    });
  }

  clear(): void {
    for (const enemy of this.list) {
      this.group.remove(enemy.mesh);
      enemy.dispose();
    }
    this.list = [];
    this.waveStates = [];
    this.recycleTimer = 0;
  }
}
