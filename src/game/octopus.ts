import * as THREE from 'three';
import { CFG } from '../config';
import { rand } from '../math';
import type { Boss } from './boss';
import type { Enemy } from './enemies';
import type { Game } from './game';
import { GRUNT, OCTO_ARM, OCTO_CORE, getScaling } from './waves';

interface Point { x: number; y: number; z: number }

/**
 * Point d'une courbe de Bézier quadratique (base, point de contrôle, bout) à t ∈ [0, 1]. Fonction pure, testée:
 * chaque tentacule suit une telle courbe, de sa base sur le noyau jusqu'à son bout.
 */
export function bezier(a: Point, c: Point, b: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
    z: u * u * a.z + 2 * u * t * c.z + t * t * b.z,
  };
}

/** Le noyau encaisse moins tant que ses tentacules sont intacts: 30 % s'ils le sont tous, 100 % s'ils sont coupés */
export function coreDamageFactor(intact: number): number {
  return 0.3 + 0.7 * (1 - Math.min(1, Math.max(0, intact)));
}

type ArmMode = 'sway' | 'reach' | 'raise' | 'slam' | 'recover';

interface Arm {
  angle: number;
  segments: Enemy[];
  tip: Point;
  mode: ArmMode;
  timer: number;
  slamAt: Point;
  phase: number;
}

const ARMS = 8;
const SEGMENTS = 9;
const ARM_LENGTH = 2300;
const CORE_RADIUS = 420;
const FLOAT = 320; // le noyau flotte à cette hauteur au-dessus de l'eau
const KEEP_AWAY = 2600; // distance que le noyau garde avec le tapis
const COLOR: [number, number, number] = [0.95, 0.3, 0.9];
const FOAM: [number, number, number] = [0.85, 0.95, 1];
const ROCK = new THREE.Color(0x3a2448);

type State = 'gathering' | 'rising' | 'fight' | 'dead';

/**
 * La Pieuvre des abysses: l'eau bouillonne, puis un noyau géant émerge et flotte, entouré de huit tentacules de cubes
 * qui ondulent. L'un après l'autre, ils attaquent: ils cherchent à saisir le tapis, ou se lèvent et s'abattent là où il
 * était, dans une gerbe d'écume. Trancher un segment coupe le tentacule; le noyau, protégé par ses tentacules,
 * n'encaisse vraiment qu'une fois désarmé. Le détruire effondre toute la pieuvre.
 */
export class Octopus implements Boss {
  readonly name = OCTO_CORE.name;
  state: State = 'gathering';
  core: Enemy | null = null;
  readonly arms: Arm[] = [];
  readonly origin: Point;
  private timer = CFG.boss.gatherTime;
  private tick = 0;
  private introTimer = 2.2;
  private attackTimer = 2.5;
  private contactCooldown = 0;
  private graceTimer = 0;
  private coreHp = 0;
  private time = 0;
  attacks = 0;

  constructor(game: Game, readonly number: number) {
    const p = game.player;
    const side = Math.random() < 0.5 ? -1 : 1;
    const ox = p.x + p.rightX * side * 3800 + p.forwardX * 1200;
    const oy = p.y + p.rightY * side * 3800 + p.forwardY * 1200;
    this.origin = { x: ox, y: oy, z: game.terrain.surfaceAt(ox, oy) };
  }

  get alive(): boolean { return this.state !== 'dead'; }
  get showBar(): boolean { return this.state !== 'gathering'; }
  get introDone(): boolean { return (this.state === 'fight' && this.introTimer <= 0) || !this.alive; }

  get health(): number {
    if (!this.core) return 1;
    return Math.max(0, this.core.hp / this.core.maxHp);
  }

  /** Part des segments de tentacules encore en place, 0..1 */
  get intact(): number {
    return this.arms.reduce((n, a) => n + a.segments.length, 0) / (ARMS * SEGMENTS);
  }

  framing(game: Game): Point {
    if (!this.core) return { x: this.origin.x, y: this.origin.y, z: this.origin.z + 200 };
    return { x: this.core.x, y: this.core.y, z: Math.max(this.core.z, game.terrain.surfaceAt(this.core.x, this.core.y)) + 300 };
  }

  update(dt: number, game: Game): void {
    if (this.state === 'dead') return;
    this.time += dt;
    if (this.state === 'gathering') {
      this.boil(dt, game);
      return;
    }
    const core = this.core!;
    if (!core.alive) {
      this.collapse(game);
      return;
    }
    this.protectCore();

    const surface = game.terrain.surfaceAt(core.x, core.y);
    if (this.state === 'rising') {
      // Émerge de l'eau jusqu'à sa hauteur de flottaison
      const target = surface + FLOAT;
      core.place(core.x, core.y, Math.min(target, core.z + 700 * dt), this.time * 0.15);
      if (core.z >= target - 1) this.state = 'fight';
    } else {
      this.introTimer -= dt;
      this.drift(dt, game, surface);
    }

    this.cutArms(game);
    this.moveArms(dt, game);
    if (this.state === 'fight' && this.introTimer <= 0) this.attack(dt, game);
    this.hurtOnContact(dt, game);
  }

  /** L'eau bouillonne au point d'apparition, de plus en plus fort, puis la pieuvre émerge */
  private boil(dt: number, game: Game): void {
    const o = this.origin;
    this.timer -= dt;
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.1;
      const k = 1 - Math.max(0, this.timer) / CFG.boss.gatherTime;
      const a = rand(0, Math.PI * 2);
      const r = rand(0, 1600 * (0.4 + k));
      game.particles.burst(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r, o.z + 20, FOAM, 6 + Math.round(10 * k), 600 + 500 * k, 90, 0.6, 1.6);
      game.feedback.impact(0.05 + 0.1 * k, game.distanceToPlayer(o.x, o.y, o.z), 8000);
    }
    if (this.timer > 0) return;

    // Émergence: grande gerbe d'écume, le noyau monte des profondeurs, les tentacules se déploient
    game.particles.burst(o.x, o.y, o.z + 50, FOAM, 60, 1800, 160, 1.1, 1.8);
    game.particles.ring(o.x, o.y, o.z + 30, FOAM, 72, 4200, 120, 0.9);
    game.feedback.impact(0.9, game.distanceToPlayer(o.x, o.y, o.z), 9000);
    game.feedback.vibrate(220);
    game.hud.banner(`${this.name} !`, 2.5);

    const scaling = getScaling(game.enemies.scheduleData, game.angerLevel);
    const startZ = o.z - 900;
    const coreHp = OCTO_CORE.hp * scaling.health * (1 + 0.3 * Math.max(0, this.number - 2));
    this.core = game.enemies.addControlled(OCTO_CORE, scaling, o.x, o.y, startZ, coreHp);
    this.core.setSize(OCTO_CORE.scale);
    this.coreHp = coreHp;
    for (let i = 0; i < ARMS; i++) {
      const angle = (i / ARMS) * Math.PI * 2 + rand(-0.15, 0.15);
      const segments: Enemy[] = [];
      for (let k = 0; k < SEGMENTS; k++) {
        const seg = game.enemies.addControlled(OCTO_ARM, scaling, o.x, o.y, startZ, OCTO_ARM.hp * scaling.health);
        seg.setSize(OCTO_ARM.scale * (1 - 0.55 * (k / (SEGMENTS - 1))));
        segments.push(seg);
      }
      this.arms.push({
        angle, segments, tip: { x: o.x, y: o.y, z: startZ }, mode: 'sway', timer: 0,
        slamAt: { x: 0, y: 0, z: 0 }, phase: rand(0, Math.PI * 2),
      });
    }
    this.state = 'rising';
  }

  /** Le noyau dérive pour garder ses distances avec le tapis, en flottant sur l'eau */
  private drift(dt: number, game: Game, surface: number): void {
    const core = this.core!;
    const p = game.player;
    let dx = core.x - p.x;
    let dy = core.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    const tx = p.x + dx * KEEP_AWAY;
    const ty = p.y + dy * KEEP_AWAY;
    const mx = tx - core.x;
    const my = ty - core.y;
    const ml = Math.hypot(mx, my);
    const step = Math.min(ml, (380 + 60 * this.number) * dt);
    const nx = ml > 1 ? core.x + (mx / ml) * step : core.x;
    const ny = ml > 1 ? core.y + (my / ml) * step : core.y;
    const z = game.terrain.surfaceAt(nx, ny) + FLOAT + 60 * Math.sin(this.time * 1.3);
    core.place(nx, ny, Math.max(z, surface + 200), this.time * 0.15);
  }

  /** Le noyau n'encaisse qu'une partie des dégâts tant que ses tentacules le protègent */
  private protectCore(): void {
    const core = this.core!;
    if (core.hp < this.coreHp) {
      const lost = this.coreHp - core.hp;
      core.hp = this.coreHp - lost * coreDamageFactor(this.intact);
      if (core.hp <= 0) core.alive = core.alive && core.hp > 0;
    }
    this.coreHp = core.hp;
  }

  /** Un segment tranché coupe le tentacule: le morceau tombe à l'eau, le segment touché redevient une Motte */
  private cutArms(game: Game): void {
    const scaling = getScaling(game.enemies.scheduleData, game.angerLevel);
    for (const arm of this.arms) {
      const cut = arm.segments.findIndex((s) => !s.alive);
      if (cut < 0) continue;
      const lost = arm.segments.splice(cut);
      game.enemies.spawnLoose(GRUNT, scaling, lost[0].x, lost[0].y, lost[0].z);
      for (const seg of lost.slice(1)) {
        if (!seg.alive) continue;
        game.debris.throwBlock(seg.x, seg.y, seg.z, seg.x + rand(-1, 1), seg.y + rand(-1, 1), ROCK);
        game.killEnemy(seg, true);
      }
      game.particles.burst(lost[0].x, lost[0].y, lost[0].z, COLOR, 20, 900, 110, 0.6, 6);
      if (arm.segments.length === 0) game.hud.message('Un tentacule tranché !', 1.5);
    }
  }

  /** Base d'un tentacule, sur le pourtour du noyau */
  private base(arm: Arm): Point {
    const c = this.core!;
    return { x: c.x + Math.cos(arm.angle) * CORE_RADIUS, y: c.y + Math.sin(arm.angle) * CORE_RADIUS, z: c.z - 150 };
  }

  private moveArms(dt: number, game: Game): void {
    const p = game.player;
    for (const arm of this.arms) {
      if (arm.segments.length === 0) continue;
      const base = this.base(arm);
      const ox = Math.cos(arm.angle);
      const oy = Math.sin(arm.angle);
      let target: Point;
      let speed = 2.2; // poursuite du bout (fraction par seconde)
      arm.timer -= dt;
      switch (arm.mode) {
        case 'reach': {
          // Cherche à saisir le tapis
          target = { x: p.x + p.vx * 0.3, y: p.y + p.vy * 0.3, z: p.z };
          speed = 1.5;
          if (arm.timer <= 0) { arm.mode = 'recover'; arm.timer = 1; }
          break;
        }
        case 'raise': {
          // Se lève, très haut: l'avertissement avant de s'abattre
          target = { x: base.x + ox * 600, y: base.y + oy * 600, z: base.z + ARM_LENGTH * 0.95 };
          speed = 3;
          if (arm.timer <= 0) {
            arm.mode = 'slam';
            arm.slamAt = { x: p.x, y: p.y, z: game.terrain.surfaceAt(p.x, p.y) };
          }
          break;
        }
        case 'slam': {
          target = arm.slamAt;
          // S'abat très vite, en ligne droite
          const dx = target.x - arm.tip.x;
          const dy = target.y - arm.tip.y;
          const dz = target.z - arm.tip.z;
          const d = Math.hypot(dx, dy, dz);
          const step = 6000 * dt;
          if (d <= step) {
            arm.tip = { ...target };
            this.slamImpact(game, target);
            arm.mode = 'recover';
            arm.timer = 1.2;
          } else {
            arm.tip = { x: arm.tip.x + (dx / d) * step, y: arm.tip.y + (dy / d) * step, z: arm.tip.z + (dz / d) * step };
          }
          speed = 0;
          break;
        }
        default: {
          // Ondulation au repos (et retour après une attaque)
          const sway = Math.sin(this.time * 1.6 + arm.phase);
          const rise = 0.35 + 0.15 * Math.sin(this.time * 1.1 + arm.phase * 2);
          target = {
            x: base.x + ox * ARM_LENGTH * 0.65 - oy * 400 * sway,
            y: base.y + oy * ARM_LENGTH * 0.65 + ox * 400 * sway,
            z: base.z + ARM_LENGTH * rise,
          };
          if (arm.mode === 'recover' && arm.timer <= 0) arm.mode = 'sway';
        }
      }
      if (speed > 0) {
        const k = Math.min(1, speed * dt);
        arm.tip = { x: arm.tip.x + (target.x - arm.tip.x) * k, y: arm.tip.y + (target.y - arm.tip.y) * k, z: arm.tip.z + (target.z - arm.tip.z) * k };
      }
      // Le bout ne peut pas s'éloigner plus que la longueur du tentacule
      const tx = arm.tip.x - base.x;
      const ty = arm.tip.y - base.y;
      const tz = arm.tip.z - base.z;
      const tl = Math.hypot(tx, ty, tz);
      const reach = ARM_LENGTH * 0.97;
      if (tl > reach) arm.tip = { x: base.x + (tx / tl) * reach, y: base.y + (ty / tl) * reach, z: base.z + (tz / tl) * reach };

      // Les segments suivent une courbe: de la base, d'abord vers l'extérieur et le haut, puis vers le bout
      const ctrl = { x: base.x + ox * ARM_LENGTH * 0.35, y: base.y + oy * ARM_LENGTH * 0.35, z: base.z + ARM_LENGTH * 0.5 };
      let prev = base;
      arm.segments.forEach((seg, k) => {
        const at = bezier(base, ctrl, arm.tip, (k + 1) / SEGMENTS);
        seg.place(at.x, at.y, at.z, Math.atan2(at.y - prev.y, at.x - prev.x));
        prev = at;
      });
    }
  }

  /** Un tentacule à la fois (deux plus tard) passe à l'attaque */
  private attack(dt: number, game: Game): void {
    this.attackTimer -= dt;
    if (this.attackTimer > 0) return;
    this.attackTimer = Math.max(1.2, 2.4 - 0.25 * (this.number - 2));
    const ready = this.arms.filter((a) => a.mode === 'sway' && a.segments.length >= 3);
    if (ready.length === 0) return;
    // De préférence un tentacule tourné vers le tapis
    const p = game.player;
    const c = this.core!;
    const toward = Math.atan2(p.y - c.y, p.x - c.x);
    ready.sort((a, b) => Math.abs(angleDiff(a.angle, toward)) - Math.abs(angleDiff(b.angle, toward)));
    const arm = ready[Math.min(ready.length - 1, Math.floor(Math.random() * 2))];
    this.attacks++;
    if (Math.random() < 0.55) {
      arm.mode = 'raise';
      arm.timer = 0.9;
    } else {
      arm.mode = 'reach';
      arm.timer = 2.6;
    }
  }

  /** Un tentacule s'abat: gerbe d'écume (ou cratère sur une île), le tapis est touché s'il est dessous */
  private slamImpact(game: Game, at: Point): void {
    const ground = game.terrain.heightAt(at.x, at.y);
    if (ground >= game.terrain.seaLevel) {
      game.terrain.crater(at.x, at.y, 2.5, 2, (bx, by, top, c) => game.debris.throwBlock(bx, by, top, at.x, at.y, c));
    }
    game.particles.burst(at.x, at.y, at.z + 30, FOAM, 40, 1500, 140, 0.9, 1.8);
    game.particles.ring(at.x, at.y, at.z + 20, FOAM, 48, 2600, 110, 0.6);
    const p = game.player;
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    game.feedback.impact(0.7, game.distanceToPlayer(at.x, at.y, at.z), 4000);
    if (d < 2000) game.feedback.vibrate(110);
    if (!game.cutscene && d < 650 && p.z - at.z < 1000) {
      const scaling = getScaling(game.enemies.scheduleData, game.angerLevel);
      game.damagePlayer(OCTO_ARM.damage * 1.5 * scaling.damage);
    }
  }

  private hurtOnContact(dt: number, game: Game): void {
    if (game.cutscene) return;
    if (this.state !== 'fight' || this.introTimer > 0) return;
    if (this.graceTimer === 0) this.graceTimer = 2; // répit juste après l'émergence
    if (this.graceTimer > 0.001) {
      this.graceTimer = Math.max(0.001, this.graceTimer - dt);
      if (this.graceTimer > 0.001) return;
    }
    this.contactCooldown -= dt;
    if (this.contactCooldown > 0) return;
    const p = game.player;
    const parts = [this.core!, ...this.arms.flatMap((a) => a.segments)];
    for (const part of parts) {
      if (Math.hypot(p.x - part.x, p.y - part.y, p.z - part.z) < part.hitRadius + p.radius) {
        game.damagePlayer(part.damage);
        game.particles.burst(p.x, p.y, p.z, COLOR, 18, 800, 90, 0.5, 6);
        this.contactCooldown = CFG.boss.contactCooldown;
        return;
      }
    }
  }

  /** Le noyau détruit: toute la pieuvre s'effondre dans l'eau, la terre s'apaise */
  private collapse(game: Game): void {
    for (const arm of this.arms) {
      for (const seg of arm.segments) {
        if (!seg.alive) continue;
        game.debris.throwBlock(seg.x, seg.y, seg.z, seg.x + rand(-1, 1), seg.y + rand(-1, 1), ROCK);
        game.killEnemy(seg, true);
      }
      arm.segments = [];
    }
    const c = this.core!;
    game.particles.burst(c.x, c.y, c.z, COLOR, 30, 1700, 150, 1.0, 3);
    game.particles.burst(c.x, c.y, c.z - 200, FOAM, 50, 2000, 150, 1.1, 1.8);
    game.particles.ring(c.x, c.y, c.z, COLOR, 56, 3800, 110, 0.8);
    game.bossDefeated('La pieuvre sombre dans les abysses !');
    this.state = 'dead';
  }
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
