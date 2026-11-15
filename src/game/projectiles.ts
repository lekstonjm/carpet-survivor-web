import * as THREE from 'three';
import { CFG } from '../config';
import { DEG, segmentPointDistance } from '../math';
import { hdrBoost } from '../render/hdr';
import type { Enemy } from './enemies';
import type { Game } from './game';

interface Projectile {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  damage: number;
  travelled: number;
  pierceLeft: number;
  homing: boolean;
  target: Enemy | null;
  retarget: number;
  hit: Set<Enemy>;
  color: [number, number, number];
}

const CAPACITY = 512;
const NORMAL_COLOR: [number, number, number] = [1.0, 0.5, 0.1];
const HOMING_COLOR: [number, number, number] = [0.3, 1.0, 0.55];
/** Multiplicateur de couleur (HDR) qui fait rayonner les boules via le bloom */
const EMISSIVE_BOOST = 12;


/** Tirs du tapis: salve en éventail, perforation et tir guidé. Rendu instancié (un seul appel de dessin). */
export class Projectiles {
  readonly mesh: THREE.InstancedMesh;
  private list: Projectile[] = [];
  private shotCount = 0;
  private cooldown = 0;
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

  /** Tir automatique droit devant le tapis, à la cadence du sort */
  autoFire(dt: number, game: Game): void {
    this.cooldown -= dt;
    if (this.cooldown > 0) return;
    this.cooldown = CFG.spell.cooldown * game.stats.cooldownMult;
    this.fire(game);
  }

  private fire(game: Game): void {
    const { player: p, stats } = game;
    const fx = p.forwardX;
    const fy = p.forwardY;
    const originX = p.x + fx * 100;
    const originY = p.y + fy * 100;
    const damage = CFG.spell.damage * stats.damageMult;

    // Salve en éventail: 1 projectile de base + les projectiles supplémentaires débloqués
    const count = 1 + stats.extraProjectiles;
    for (let i = 0; i < count; i++) {
      const angle = (i - (count - 1) * 0.5) * CFG.spell.pierceSpreadDeg * DEG;
      const dx = fx * Math.cos(angle) - fy * Math.sin(angle);
      const dy = fx * Math.sin(angle) + fy * Math.cos(angle);
      this.add(originX, originY, p.z, dx, dy, 0, damage, stats.pierce, false);
    }

    // Tir guidé: un projectile supplémentaire une fois sur N, tiré droit devant puis qui se corrige
    if (stats.homing > 0) {
      this.shotCount += 1;
      if (this.shotCount % stats.homingInterval === 0) {
        this.add(originX, originY, p.z, fx, fy, 0, damage, stats.pierce, true);
      }
    }
  }

  private add(
    x: number, y: number, z: number, dx: number, dy: number, dz: number,
    damage: number, pierce: number, homing: boolean,
  ): void {
    if (this.list.length >= CAPACITY) return;
    this.list.push({
      x, y, z, dx, dy, dz, damage, travelled: 0, pierceLeft: pierce, homing, target: null, retarget: 0,
      hit: new Set(), color: homing ? HOMING_COLOR : NORMAL_COLOR,
    });
  }

  update(dt: number, game: Game): void {
    const s = CFG.spell;
    const enemies = game.enemies.list;
    let write = 0;

    for (let i = 0; i < this.list.length; i++) {
      const pr = this.list[i];
      if (pr.homing) this.steer(pr, dt, enemies);

      const step = s.speed * dt;
      const ex = pr.x + pr.dx * step;
      const ey = pr.y + pr.dy * step;
      const ez = pr.z + pr.dz * step;

      // Premier ennemi touché le long du segment parcouru (les ennemis déjà traversés sont ignorés)
      let victim: Enemy | null = null;
      let bestT = Infinity;
      for (const enemy of enemies) {
        if (!enemy.alive || pr.hit.has(enemy)) continue;
        const r = segmentPointDistance(pr.x, pr.y, pr.z, ex, ey, ez, enemy.x, enemy.y, enemy.z);
        if (r.dist <= enemy.hitRadius + s.hitRadius && r.t < bestT) {
          bestT = r.t;
          victim = enemy;
        }
      }

      let alive = true;
      if (victim) {
        game.hitEnemy(victim, pr.damage, pr.x + (ex - pr.x) * bestT, pr.y + (ey - pr.y) * bestT, pr.z + (ez - pr.z) * bestT, pr.color);
        if (pr.pierceLeft > 0) {
          // Perforation: seuls les ennemis sont traversés, le terrain arrête toujours le tir
          pr.pierceLeft -= 1;
          pr.hit.add(victim);
          pr.target = null;
        } else {
          alive = false;
        }
      }

      pr.x = ex;
      pr.y = ey;
      pr.z = ez;
      pr.travelled += step;

      if (alive && game.terrain.heightAt(pr.x, pr.y) > pr.z - 4) {
        game.particles.burst(pr.x, pr.y, pr.z, pr.color, 8, 350, 70, 0.35);
        alive = false;
      }
      if (alive && pr.travelled >= s.range) alive = false;

      if (alive) this.list[write++] = pr;
    }
    this.list.length = write;
    this.render();
  }

  /** Infléchit la trajectoire vers l'ennemi le plus proche devant le projectile */
  private steer(pr: Projectile, dt: number, enemies: Enemy[]): void {
    const s = CFG.spell;

    pr.retarget -= dt;
    if (!pr.target || !pr.target.alive || pr.retarget <= 0) {
      pr.retarget = 0.25;
      pr.target = null;
      let best = s.homingSearchRadius * s.homingSearchRadius;
      for (const enemy of enemies) {
        if (!enemy.alive || pr.hit.has(enemy)) continue;
        const tx = enemy.x - pr.x;
        const ty = enemy.y - pr.y;
        const tz = enemy.z - pr.z;
        const d2 = tx * tx + ty * ty + tz * tz;
        if (d2 < best && tx * pr.dx + ty * pr.dy + tz * pr.dz > 0) {
          best = d2;
          pr.target = enemy;
        }
      }
    }
    if (!pr.target) return;

    const tx = pr.target.x - pr.x;
    const ty = pr.target.y - pr.y;
    const tz = pr.target.z - pr.z;
    const len = Math.hypot(tx, ty, tz) || 1;
    const wx = tx / len;
    const wy = ty / len;
    const wz = tz / len;

    // Rotation limitée vers la direction voulue
    const dot = Math.min(1, Math.max(-1, pr.dx * wx + pr.dy * wy + pr.dz * wz));
    const angle = Math.acos(dot);
    const maxAngle = s.homingTurnRateDeg * DEG * dt;
    const k = angle <= maxAngle ? 1 : maxAngle / angle;
    let nx = pr.dx + (wx - pr.dx) * k;
    let ny = pr.dy + (wy - pr.dy) * k;
    let nz = pr.dz + (wz - pr.dz) * k;
    const nlen = Math.hypot(nx, ny, nz) || 1;
    nx /= nlen; ny /= nlen; nz /= nlen;
    pr.dx = nx; pr.dy = ny; pr.dz = nz;
  }

  private render(): void {
    this.mesh.count = this.list.length;
    const radius = CFG.spell.visualRadius;
    for (let i = 0; i < this.list.length; i++) {
      const pr = this.list[i];
      this.matrix.makeScale(radius, radius, radius);
      this.matrix.setPosition(pr.x, pr.y, pr.z);
      this.mesh.setMatrixAt(i, this.matrix);
      const boost = hdrBoost(EMISSIVE_BOOST);
      this.color.setRGB(pr.color[0] * boost, pr.color[1] * boost, pr.color[2] * boost);
      this.mesh.setColorAt(i, this.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear(): void {
    this.list = [];
    this.mesh.count = 0;
    this.shotCount = 0;
    this.cooldown = 0;
  }
}
