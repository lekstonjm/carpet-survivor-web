import * as THREE from 'three';
import { CFG } from '../config';
import { DEG, rand } from '../math';
import { hdrBoost } from '../render/hdr';
import { SeparationGrid, type Body } from './separation';
import type { Game } from './game';
import {
  DEFAULT_SCHEDULE, biomeVariant, getScaling, roleOf, waveAt, wavePhase,
  type EnemyType, type Scaling, type Schedule, type WaveEntry, type WavePhase,
} from './waves';

const ENEMY_GEOMETRY = new THREE.BoxGeometry(100, 100, 100);
/** Veines lumineuses le long des arêtes du rocher (légèrement en saillie pour ne pas scintiller) */
const VEIN_GEOMETRY = new THREE.EdgesGeometry(new THREE.BoxGeometry(102, 102, 102));
const VEIN_MATERIALS = new Map<string, THREE.LineBasicMaterial>();

function veinMaterial(type: EnemyType): THREE.LineBasicMaterial {
  let m = VEIN_MATERIALS.get(type.id);
  if (!m) {
    const b = hdrBoost(6);
    m = new THREE.LineBasicMaterial({ color: new THREE.Color(type.color[0] * b, type.color[1] * b, type.color[2] * b), fog: false });
    VEIN_MATERIALS.set(type.id, m);
  }
  return m;
}
const SPAWN_POP_DURATION = 0.35;
const KICK_COLOR: [number, number, number] = [1, 0.85, 0.6];
const FOAM: [number, number, number] = [0.85, 0.95, 1];
/** Galets: profondeur de plongée sous la surface, durée sous l'eau, et intervalle entre deux plongées */
const DIVE_DEPTH = 260;
const DIVE_TIME = 1.4;
/** Corail: délai sans coup avant de se régénérer, et part des PV max regagnée par seconde */
const REGEN_DELAY = 2;
const REGEN_RATE = 0.25;

/**
 * Styles de vol, tirés au hasard à l'apparition de chaque ennemi:
 * - seek: fonce sur le tapis en dérivant un peu
 * - weave: zigzague de part et d'autre de la ligne droite
 * - flank: contourne par le côté puis plonge
 * - intercept: vise l'endroit où sera le tapis
 * - orbit: tourne autour du tapis puis charge brusquement
 */
export type Behavior = 'seek' | 'weave' | 'flank' | 'intercept' | 'orbit';

const BEHAVIOR_WEIGHTS: Record<string, [Behavior, number][]> = {
  grunt: [['seek', 2], ['weave', 3], ['flank', 2], ['intercept', 2], ['orbit', 1]],
  fast: [['weave', 3], ['intercept', 3], ['orbit', 3], ['flank', 1]],
  tank: [['seek', 3], ['weave', 2], ['flank', 2]],
  bomber: [['intercept', 3], ['seek', 2], ['weave', 2]],
  arc: [['flank', 2], ['weave', 2], ['orbit', 2], ['seek', 1]],
};

/** Réactivité: plus elle est haute, plus l'ennemi change vite de direction */
const AGILITY: Record<string, number> = { grunt: 3, fast: 5, tank: 1.5, bomber: 3.5, arc: 3 };

export function pickBehavior(typeId: string, random: () => number = Math.random): Behavior {
  const table = BEHAVIOR_WEIGHTS[typeId] ?? BEHAVIOR_WEIGHTS.grunt;
  const total = table.reduce((sum, [, w]) => sum + w, 0);
  let r = random() * total;
  for (const [behavior, w] of table) {
    r -= w;
    if (r < 0) return behavior;
  }
  return table[table.length - 1][0];
}

export class Enemy implements Body {
  alive = true;
  vx = 0;
  vy = 0;
  vz = 0;
  kickCooldown = 0;
  readonly behavior: Behavior;
  /** Arcs: l'autre ennemi de la paire, qu'il essaie de garder à portée */
  partner: Enemy | null = null;
  /** Bombers: temps restant avant l'explosion (< 0: pas amorcé) */
  fuse = -1;
  /** Galets: sous l'eau (intouchable, ne blesse pas) */
  submerged = false;
  /** Nacre: meneur du banc, et place dans le banc */
  leader: Enemy | null = null;
  private readonly schoolX = rand(-300, 300);
  private readonly schoolY = rand(-300, 300);
  private diveTimer = rand(1.5, 3.5);
  private sinceHit = 0;
  /** Partie d'un boss: position pilotée de l'extérieur (pas de vol autonome, pas de répulsion, pas de recyclage) */
  controlled = false;
  // Paramètres tirés au hasard: deux ennemis du même style ne volent pas pareil
  private readonly side = Math.random() < 0.5 ? -1 : 1;
  private readonly weaveFreq = rand(1.2, 2.6);
  private readonly weaveAmp = rand(0.6, 1.3);
  private readonly flankAngle = rand(45, 90) * DEG;
  private readonly orbitRadius = rand(900, 1500);
  private readonly bobFreq = rand(0.6, 1.4);
  private readonly bobAmp = rand(0.15, 0.35);
  private readonly wanderPhase = rand(0, Math.PI * 2);
  private diving = false;
  private orbitTimer = rand(2, 4.5);
  private dashTimer = 0;
  hp: number;
  readonly maxHp: number;
  readonly speed: number;
  readonly damage: number;
  readonly xp: number;
  hitRadius: number;
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly baseColor: THREE.Color;
  private readonly baseEmissive: THREE.Color;
  private targetScale: number;
  private age = 0;
  /** Arrachement du sol: temps restant, et hauteurs de départ (dans le trou) et d'arrivée */
  private emerge = 0;
  private emergeFrom = 0;
  private emergeTo = 0;
  private flash = 0;

  constructor(
    readonly type: EnemyType,
    scaling: Scaling,
    public x: number, public y: number, public z: number,
  ) {
    this.maxHp = type.fixedHp ? type.hp : type.hp * scaling.health;
    this.hp = this.maxHp;
    // Jamais plus rapide que le tapis: on peut toujours semer un rocher
    this.speed = Math.min(type.speed * scaling.speed, CFG.player.maxSpeed * CFG.enemyMotion.maxEnemySpeed);
    this.damage = type.damage * scaling.damage;
    this.xp = type.xp * scaling.xp;
    this.targetScale = type.scale;
    // Un cube de 100 uu a un rayon englobant de ~87; on garde une tolérance un peu plus serrée
    this.hitRadius = 62 * type.scale;

    // Rocher en colère: la pierre de sa matière, une lueur de sa couleur, des veines lumineuses aux arêtes
    this.baseColor = new THREE.Color(type.rock);
    this.baseEmissive = new THREE.Color(type.color[0], type.color[1], type.color[2]).multiplyScalar(0.12);
    this.material = new THREE.MeshLambertMaterial({ color: this.baseColor, emissive: this.baseEmissive.clone() });
    this.mesh = new THREE.Mesh(ENEMY_GEOMETRY, this.material);
    this.mesh.add(new THREE.LineSegments(VEIN_GEOMETRY, veinMaterial(type)));
    this.mesh.scale.setScalar(this.targetScale * 0.2);
    this.behavior = pickBehavior(roleOf(type));
    this.syncMesh();
  }

  get color(): [number, number, number] { return this.type.color; }

  /** Replace l'ennemi en gardant ses PV et rejoue l'animation d'apparition */
  respawn(x: number, y: number, z: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.age = 0;
    this.vx = this.vy = this.vz = 0;
    this.diving = false;
    this.dashTimer = 0;
    this.fuse = -1;
    this.submerged = false;
    this.material.emissive.copy(this.baseEmissive);
    this.mesh.scale.setScalar(this.targetScale * 0.2);
    this.syncMesh();
  }

  /** Renvoie true si l'ennemi meurt */
  takeDamage(amount: number): boolean {
    this.hp -= amount;
    this.sinceHit = 0;
    if (this.hp <= 0) return true;
    this.flash = 0.08;
    return false;
  }

  /** Le rocher part du sol (groundZ) et s'élève jusqu'à sa hauteur d'apparition avant de chasser */
  riseFrom(groundZ: number): void {
    this.emerge = CFG.terrain.emergeTime;
    this.emergeTo = this.z;
    this.emergeFrom = groundZ - 40 * this.type.scale;
    this.z = this.emergeFrom;
    this.vx = this.vy = this.vz = 0;
    this.syncMesh();
  }

  /** Change la taille d'une partie de boss (tentacules qui s'effilent) */
  setSize(scale: number): void {
    this.targetScale = scale;
    this.hitRadius = 62 * scale;
    this.mesh.scale.setScalar(scale);
  }

  /** Place une partie de boss (position et orientation imposées par le boss) */
  place(x: number, y: number, z: number, yaw: number, pitch = 0): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.mesh.rotation.set(0, pitch, yaw);
    this.syncMesh();
  }

  update(dt: number, game: Game): void {
    if (this.controlled) {
      // Partie de boss: seulement le clignotement quand elle encaisse
      this.mesh.scale.setScalar(this.targetScale);
      if (this.flash > 0) {
        this.flash -= dt;
        if (this.flash > 0) this.material.emissive.setRGB(1, 1, 1);
        else this.material.emissive.copy(this.baseEmissive);
      }
      return;
    }
    if (this.emerge > 0) {
      // S'arrache du sol: montée rapide qui ralentit en fin de course, en tournoyant
      this.emerge -= dt;
      const t = 1 - Math.max(0, this.emerge) / CFG.terrain.emergeTime;
      const ease = 1 - (1 - t) ** 3;
      const prevZ = this.z;
      this.z = this.emergeFrom + (this.emergeTo - this.emergeFrom) * ease;
      this.vz = (this.z - prevZ) / Math.max(dt, 1e-4);
      this.mesh.rotation.z += dt * 9;
      this.mesh.rotation.x = (1 - t) * 1.2;
      this.mesh.scale.setScalar(this.targetScale);
      this.syncMesh();
      if (this.emerge <= 0) this.mesh.rotation.x = 0;
      return;
    }
    this.age += dt;
    if (this.age < SPAWN_POP_DURATION) {
      this.mesh.scale.setScalar(this.targetScale * (0.2 + 0.8 * (this.age / SPAWN_POP_DURATION)));
    } else if (this.mesh.scale.x !== this.targetScale) {
      this.mesh.scale.setScalar(this.targetScale);
    }

    // Bomber: s'amorce près du tapis, ralentit, clignote puis explose
    if (this.type.explosive) {
      const p = game.player;
      if (this.fuse < 0 && Math.hypot(p.x - this.x, p.y - this.y, p.z - this.z) < CFG.bomber.fuseRange) {
        this.fuse = CFG.bomber.fuseTime;
      }
      if (this.fuse >= 0) {
        this.fuse -= dt;
        const on = Math.sin(this.fuse * 40) > 0;
        this.material.emissive.setRGB(on ? 1 : 0.4, on ? 1 : 0.1, on ? 1 : 0);
        this.mesh.scale.setScalar(this.targetScale * (1 + 0.25 * (1 - this.fuse / CFG.bomber.fuseTime)));
        if (this.fuse <= 0) {
          game.detonate(this);
          return;
        }
      }
    }

    // Direction voulue selon le style de vol, puis pilotage inertiel (qui amortit aussi les éjections entre ennemis)
    let [wx, wy, wz, speedFactor] = this.desiredDirection(dt, game);
    if (this.fuse >= 0) speedFactor *= 0.35;
    // Arcs: garder son partenaire à portée pour que l'arc électrique tienne
    if (this.partner) {
      if (!this.partner.alive) {
        this.partner = null;
      } else {
        const tx = this.partner.x - this.x;
        const ty = this.partner.y - this.y;
        const tz = this.partner.z - this.z;
        const d = Math.hypot(tx, ty, tz) || 1;
        const pull = d > CFG.arc.cohesion ? 0.9 : 0;
        if (pull > 0) {
          wx += (tx / d) * pull; wy += (ty / d) * pull; wz += (tz / d) * pull;
          const l = Math.hypot(wx, wy, wz) || 1;
          wx /= l; wy /= l; wz /= l;
        }
      }
    }
    const target = this.speed * speedFactor;
    // Nacre: suit son meneur, à sa place dans le banc
    if (this.leader) {
      if (!this.leader.alive) {
        this.leader = null;
      } else {
        const l = this.leader;
        const tx = l.x + this.schoolX - this.x;
        const ty = l.y + this.schoolY - this.y;
        const tz = l.z - this.z;
        const d = Math.hypot(tx, ty, tz) || 1;
        const lv = Math.hypot(l.vx, l.vy, l.vz) || 1;
        wx = l.vx / lv + (tx / d) * Math.min(1.5, d / 300);
        wy = l.vy / lv + (ty / d) * Math.min(1.5, d / 300);
        wz = l.vz / lv + (tz / d) * Math.min(1.5, d / 300);
        const n = Math.hypot(wx, wy, wz) || 1;
        wx /= n; wy /= n; wz /= n;
        speedFactor = d > 400 ? 1.2 : 1;
      }
    }
    const k = Math.min(1, (AGILITY[roleOf(this.type)] ?? 3) * dt);
    this.vx += (wx * target - this.vx) * k;
    this.vy += (wy * target - this.vy) * k;
    this.vz += (wz * target - this.vz) * k;

    // Les éjections peuvent dépasser la vitesse de croisière, mais pas indéfiniment
    const maxSpeed = this.speed * CFG.enemyMotion.maxSpeedFactor;
    const v = Math.hypot(this.vx, this.vy, this.vz);
    if (v > maxSpeed) {
      const f = maxSpeed / v;
      this.vx *= f; this.vy *= f; this.vz *= f;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    // Galets: plongent sous l'eau, filent, puis resurgissent
    if (this.type.trait === 'dive') this.dive(dt, game);
    // Corail: se régénère s'il n'est pas achevé
    if (this.type.trait === 'regen') {
      this.sinceHit += dt;
      if (this.sinceHit > REGEN_DELAY && this.hp < this.maxHp) {
        this.hp = Math.min(this.maxHp, this.hp + this.maxHp * REGEN_RATE * dt);
        if (this.flash <= 0) this.material.emissive.copy(this.baseEmissive).multiplyScalar(2 + Math.sin(this.age * 12));
      }
    }

    // Ne jamais passer sous le sol (ni sous l'eau, sauf un Galet qui plonge)
    const minZ = (this.submerged ? game.terrain.heightAt(this.x, this.y) + 60 : game.terrain.surfaceAt(this.x, this.y))
      + (this.submerged ? 0 : CFG.spawner.minGroundClearance);
    if (this.z < minZ) {
      this.z = minZ;
      if (this.vz < 0) this.vz = 0;
    }

    this.mesh.rotation.z = Math.atan2(this.vy, this.vx);

    // Clignotement blanc quand l'ennemi encaisse un tir sans mourir
    if (this.flash > 0 && this.fuse < 0) {
      this.flash -= dt;
      if (this.flash > 0) this.material.emissive.setRGB(1, 1, 1);
      else this.material.emissive.copy(this.baseEmissive);
    }
    this.syncMesh();
  }

  /** Galets: au-dessus de la mer et loin du tapis, plongent; resurgissent après DIVE_TIME, dans une gerbe d'écume */
  private dive(dt: number, game: Game): void {
    const sea = game.terrain.seaLevel;
    if (!Number.isFinite(sea)) {
      this.submerged = false;
      return;
    }
    const overSea = game.terrain.heightAt(this.x, this.y) < sea - DIVE_DEPTH;
    this.diveTimer -= dt;
    if (this.submerged) {
      // Reste sous la surface
      const want = sea - DIVE_DEPTH;
      this.z += (want - this.z) * Math.min(1, dt * 5);
      if (this.vz > 0) this.vz = 0;
      if (this.diveTimer <= 0 || !overSea) {
        this.submerged = false;
        this.diveTimer = rand(2.5, 4.5);
        this.z = sea + 40;
        this.vz = this.speed * 0.9;
        game.particles.burst(this.x, this.y, sea + 20, FOAM, 14, 800, 90, 0.6, 1.6);
      }
    } else if (this.diveTimer <= 0 && overSea) {
      const p = game.player;
      if (Math.hypot(p.x - this.x, p.y - this.y) > 900) {
        this.submerged = true;
        this.diveTimer = DIVE_TIME;
        game.particles.burst(this.x, this.y, sea + 20, FOAM, 10, 600, 80, 0.5, 1.6);
      } else {
        this.diveTimer = 0.5;
      }
    }
  }

  /** Direction unitaire voulue (x, y, z) et facteur de vitesse */
  private desiredDirection(dt: number, game: Game): [number, number, number, number] {
    const p = game.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dz = p.z - this.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const flat = Math.hypot(dx, dy) || 1;
    // Unitaire vers le tapis, et perpendiculaire horizontale (pour les écarts latéraux)
    let ux = dx / dist;
    let uy = dy / dist;
    let uz = dz / dist;
    const px = -dy / flat;
    const py = dx / flat;
    let speedFactor = 1;
    const t = this.age;

    switch (this.behavior) {
      case 'seek': {
        const w = 0.25 * Math.sin(t * 0.9 + this.wanderPhase);
        ux += px * w; uy += py * w;
        break;
      }
      case 'weave': {
        // Le zigzag s'atténue à l'approche pour finir par toucher
        const w = this.weaveAmp * Math.sin(t * this.weaveFreq * Math.PI + this.wanderPhase) * Math.min(1, dist / 800);
        ux += px * w; uy += py * w;
        break;
      }
      case 'flank': {
        if (dist < 1100) this.diving = true;
        if (!this.diving) {
          // Vise un point sur le côté du tapis
          const a = this.side * this.flankAngle;
          const ox = -dx / flat;
          const oy = -dy / flat;
          const tx = p.x + (ox * Math.cos(a) - oy * Math.sin(a)) * 900 - this.x;
          const ty = p.y + (ox * Math.sin(a) + oy * Math.cos(a)) * 900 - this.y;
          const l = Math.hypot(tx, ty, dz) || 1;
          ux = tx / l; uy = ty / l; uz = dz / l;
          speedFactor = 1.15;
        } else {
          speedFactor = 1.3;
        }
        break;
      }
      case 'intercept': {
        // Anticipe la position du tapis (plafonné pour ne pas viser trop loin)
        const lead = Math.min(1.5, dist / Math.max(1, this.speed));
        const tx = dx + p.vx * lead;
        const ty = dy + p.vy * lead;
        const tz = dz + p.vz * lead;
        const l = Math.hypot(tx, ty, tz) || 1;
        ux = tx / l; uy = ty / l; uz = tz / l;
        break;
      }
      case 'orbit': {
        if (this.dashTimer > 0) {
          // Charge: droit sur le tapis, beaucoup plus vite
          this.dashTimer -= dt;
          speedFactor = 1.9;
          if (this.dashTimer <= 0) this.orbitTimer = rand(2, 4);
        } else {
          // Tangente au cercle + rappel vers le rayon d'orbite
          const radial = (flat - this.orbitRadius) / this.orbitRadius;
          ux = px * this.side + (dx / flat) * radial * 2;
          uy = py * this.side + (dy / flat) * radial * 2;
          uz = dz / dist;
          speedFactor = 1.2;
          this.orbitTimer -= dt;
          if (this.orbitTimer <= 0 && flat < this.orbitRadius * 1.5) this.dashTimer = rand(1, 1.6);
        }
        break;
      }
    }

    // Ondulation verticale propre à chaque ennemi
    uz += this.bobAmp * Math.sin(t * this.bobFreq * Math.PI * 2 + this.wanderPhase);
    const l = Math.hypot(ux, uy, uz) || 1;
    return [ux / l, uy / l, uz / l, speedFactor];
  }

  private syncMesh(): void {
    this.mesh.position.set(this.x, this.y, this.z);
  }

  dispose(): void {
    this.material.dispose();
  }
}


/** Calendrier de vagues chronométrées, apparition devant le joueur et recyclage des ennemis distancés */
export class EnemyManager {
  readonly group = new THREE.Group();
  list: Enemy[] = [];
  /** Biome en cours: les rochers qui apparaissent sont ses variantes */
  biome = 0;
  private schedule: Schedule = DEFAULT_SCHEDULE;
  /** Prochaine apparition de la vague en cours, et dernière vague annoncée */
  private nextSpawn = -1;
  private announcedWave = -1;
  private recycleTimer = 0;
  private readonly separation = new SeparationGrid();

  /** Appelé quand une vague démarre (bannière d'annonce) */
  /** Appelé au début de chaque vague, avec son type et son numéro */
  onWaveStart: (wave: WaveEntry, index: number) => void = () => {};
  /** Appelé au début d'une vague de boss, avec le numéro du boss (1, 2…) et celui de la vague */
  onBossWave: (boss: number, index: number) => void = () => {};
  /** Appelé à chaque changement de phase (montée, déferlante, accalmie), avec le numéro de vague */
  onPhase: (phase: WavePhase, index: number) => void = () => {};
  private phaseNow: WavePhase = 'lull';
  private phaseIndex = -1;
  private inLull = false;

  /** Phase en cours du rythme des vagues */
  get phase(): WavePhase { return this.phaseNow; }

  /** Accalmie en cours (la terre reprend son souffle) */
  get lull(): boolean { return this.inLull; }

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

    // Répulsion par impulsions, avec une gerbe d'étincelles au point de contact (limitée par image)
    let sparks = 0;
    this.separation.apply(this.list.filter((e) => !e.controlled), CFG.enemyMotion, dt, (x, y, z) => {
      if (sparks++ < 6) game.particles.burst(x, y, z, KICK_COLOR, 6, 500, 50, 0.25);
    });

    for (const enemy of this.list) {
      if (!enemy.alive) continue;
      enemy.update(dt, game);
      if (!enemy.alive) continue; // un Bomber vient d'exploser
      if (enemy.controlled) continue; // les contacts avec un boss sont gérés par le boss
      // Contact avec le tapis: dégâts, et l'ennemi disparaît sans laisser d'XP (un Bomber explose)
      const d = Math.hypot(game.player.x - enemy.x, game.player.y - enemy.y, game.player.z - enemy.z);
      if (d < enemy.hitRadius + game.player.radius && !enemy.submerged) {
        if (enemy.type.explosive) {
          game.detonate(enemy);
        } else {
          game.damagePlayer(enemy.damage);
          game.killEnemy(enemy, false);
        }
      }
    }
    this.sweepDead();
  }

  private updateWaves(game: Game): void {
    const now = game.runTime;
    const scaling = getScaling(this.schedule, game.angerLevel);

    // Rythme: montée, déferlante, accalmie. Pas d'apparition pendant une accalmie.
    const moment = wavePhase(this.schedule, now);
    const changed = moment.phase !== this.phaseNow || moment.index !== this.phaseIndex;
    this.phaseNow = moment.phase;
    this.phaseIndex = moment.index;
    this.inLull = moment.phase === 'lull';
    if (changed && moment.index >= 0) {
      this.onPhase(moment.phase, moment.index);
      // La déferlante démarre d'un coup
      if (moment.phase === 'surge') this.nextSpawn = now;
    }
    if (this.inLull) return;

    // Une vague = un seul type de rocher, ou un boss (pas d'autres apparitions pendant sa vague)
    const { entry: base, density, boss } = waveAt(this.schedule, moment.index, CFG.boss.every);
    const entry = { ...base, type: biomeVariant(base.type, this.biome) };
    const surging = moment.phase === 'surge';
    if (boss > 0) {
      if (moment.index !== this.announcedWave) {
        this.announcedWave = moment.index;
        this.onBossWave(boss, moment.index);
      }
      return;
    }
    if (moment.index !== this.announcedWave) {
      this.announcedWave = moment.index;
      this.onWaveStart(entry, moment.index);
      // Vague marquée: une salve d'ouverture
      for (let g = 0; g < CFG.waves.openingBurst; g++) {
        for (let k = 0; k < entry.perInterval; k++) this.spawn(entry, scaling, game);
      }
      this.nextSpawn = now + entry.interval / Math.max(0.05, moment.intensity * density);
      return;
    }
    if (now >= this.nextSpawn) {
      for (let k = 0; k < entry.perInterval; k++) this.spawn(entry, scaling, game, surging);
      this.nextSpawn = now + entry.interval / Math.max(0.05, moment.intensity * density);
    }
  }

  private spawn(wave: WaveEntry, scaling: Scaling, game: Game, surging = false): void {
    if (this.list.length >= CFG.spawner.maxEnemies) return;
    // Pendant une déferlante, les plafonds par type sont doublés
    if (wave.maxAlive > 0 && this.count(wave.type.id) >= wave.maxAlive * (surging ? 2 : 1)) return;

    const [x, y, z] = this.spawnLocation(wave.type, game);
    const enemy = this.spawnAt(wave.type, scaling, x, y, z);
    // Nacre: un banc de trois autres qui suivent celui-ci
    if (enemy && enemy.type.trait === 'school') {
      for (let k = 0; k < 3; k++) {
        const fx = x + rand(-350, 350);
        const fy = y + rand(-350, 350);
        const mate = this.spawnAt(wave.type, scaling, fx, fy, Math.max(z, game.terrain.surfaceAt(fx, fy) + 150));
        if (mate) mate.leader = enemy;
      }
    }
    if (!enemy || !wave.pairs) return;

    // Deuxième ennemi de la paire, à côté du premier, perpendiculairement à la direction du tapis
    const p = game.player;
    const flat = Math.hypot(p.x - x, p.y - y) || 1;
    const gap = CFG.arc.cohesion * 0.8;
    const x2 = x - ((p.y - y) / flat) * gap;
    const y2 = y + ((p.x - x) / flat) * gap;
    const mate = this.spawnAt(wave.type, scaling, x2, y2, Math.max(z, game.terrain.surfaceAt(x2, y2) + 200));
    if (mate) {
      enemy.partner = mate;
      mate.partner = enemy;
    }
  }

  /**
   * Arrachement au sol: appelé à chaque apparition avec la position; arrache le bloc et renvoie la hauteur du sol
   * d'où part le rocher (null: apparition directe en l'air, sans arrachement).
   */
  onEmerge: ((x: number, y: number, scale: number) => number | null) | null = null;

  /** Fait apparaître un ennemi à un endroit précis (vagues des balises). Renvoie null si le plafond est atteint. */
  spawnAt(type: EnemyType, scaling: Scaling, x: number, y: number, z: number): Enemy | null {
    if (this.list.length >= CFG.spawner.maxEnemies) return null;
    type = biomeVariant(type, this.biome);
    const enemy = new Enemy(type, scaling, x, y, z);
    this.list.push(enemy);
    this.group.add(enemy.mesh);
    const ground = this.onEmerge?.(x, y, type.scale);
    if (ground !== null && ground !== undefined) enemy.riseFrom(ground);
    return enemy;
  }

  /** Fait apparaître un rocher en l'air, sans arrachement (segment de ver qui retombe en Motte). Hors plafond. */
  spawnLoose(type: EnemyType, scaling: Scaling, x: number, y: number, z: number): Enemy {
    type = biomeVariant(type, this.biome);
    const enemy = new Enemy(type, scaling, x, y, z);
    this.list.push(enemy);
    this.group.add(enemy.mesh);
    return enemy;
  }

  /** Ajoute une partie de boss (hors plafond d'ennemis, sans arrachement: le boss gère son apparition) */
  addControlled(type: EnemyType, scaling: Scaling, x: number, y: number, z: number, hp: number): Enemy {
    const enemy = new Enemy(type, scaling, x, y, z);
    enemy.controlled = true;
    enemy.hp = hp;
    (enemy as { maxHp: number }).maxHp = hp;
    this.list.push(enemy);
    this.group.add(enemy.mesh);
    return enemy;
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
    return [x, y, game.terrain.surfaceAt(x, y) + rand(Math.min(minH, maxH), Math.max(minH, maxH))];
  }

  /** Les ennemis laissés loin derrière sont replacés devant le joueur, avec leurs PV actuels */
  private recycleDistant(game: Game): void {
    const p = game.player;
    const limit = CFG.spawner.despawnDistance;
    for (const enemy of this.list) {
      if (!enemy.alive || enemy.controlled) continue;
      if (Math.hypot(enemy.x - p.x, enemy.y - p.y) > limit) {
        const [x, y, z] = this.spawnLocation(enemy.type, game);
        enemy.respawn(x, y, z);
        const ground = this.onEmerge?.(x, y, enemy.type.scale);
        if (ground !== null && ground !== undefined) enemy.riseFrom(ground);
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
    this.nextSpawn = -1;
    this.announcedWave = -1;
    this.recycleTimer = 0;
    this.inLull = false;
    this.phaseNow = 'lull';
    this.phaseIndex = -1;
  }
}
