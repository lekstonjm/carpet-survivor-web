import * as THREE from 'three';
import { CFG } from '../config';
import { rand } from '../math';
import type { Boss } from './boss';
import type { Enemy } from './enemies';
import type { Game } from './game';
import { GRUNT, WORM_BODY, WORM_HEAD, getScaling } from './waves';

interface Point { x: number; y: number; z: number }

/**
 * Point situé à `distance` le long d'un chemin (points du plus récent au plus ancien), interpolé.
 * Au-delà du bout du chemin, renvoie son dernier point. Fonction pure, testée.
 */
export function pointAlongPath(path: readonly Point[], distance: number): Point {
  if (path.length === 0) return { x: 0, y: 0, z: 0 };
  let left = distance;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (seg >= left && seg > 0) {
      const t = left / seg;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
    }
    left -= seg;
  }
  return { ...path[path.length - 1] };
}

type WormState = 'gathering' | 'surface' | 'diving' | 'under' | 'rising' | 'dead';

const COLOR: [number, number, number] = [1.0, 0.35, 0.12];
const DUST: [number, number, number] = [0.85, 0.62, 0.35];
const PATH_STEP = 40;
const ROCK = new THREE.Color(0x4a2622);

/**
 * Le Ver des profondeurs: des rochers convergent et s'agglomèrent, puis il surgit du sol. Il chasse le tapis en
 * ondulant, plonge sous terre et ressurgit dessous en creusant des cratères. Chaque segment détruit retombe en
 * Motte; détruire la tête effondre tout le ver.
 */
export class Worm implements Boss {
  readonly name = WORM_HEAD.name;
  state: WormState = 'gathering';
  head: Enemy | null = null;
  segments: Enemy[] = [];
  private readonly path: Point[] = [];
  private timer: number;
  private gatherTick = 0;
  /** Point de rassemblement (où le ver surgit) */
  readonly origin: Point;
  private dir: Point = { x: 0, y: 0, z: 1 };
  private readonly speed: number;
  private contactCooldown = 0;
  /** Après le surgissement: il se dresse au-dessus de son trou avant de chasser */
  private towerTimer = 0;
  /** Répit sans dégâts de contact après qu'il s'est dressé */
  private graceTimer = 0;
  private firstRise = true;
  private wave = 0;

  constructor(game: Game, readonly number: number) {
    const b = CFG.boss;
    const p = game.player;
    // Sur le côté (gauche ou droite) et un peu en avant: on le voit surgir sans qu'il fonce droit sur le tapis
    const side = Math.random() < 0.5 ? -1 : 1;
    const ox = p.x + p.rightX * side * b.gatherDistance + p.forwardX * 1200;
    const oy = p.y + p.rightY * side * b.gatherDistance + p.forwardY * 1200;
    this.origin = { x: ox, y: oy, z: game.terrain.heightAt(ox, oy) };
    this.timer = b.gatherTime;
    this.speed = b.speed + 100 * (number - 1);
  }

  get alive(): boolean { return this.state !== 'dead'; }

  /** Point à cadrer pendant la cinématique: le rassemblement, puis le milieu de la partie sortie du corps */
  framing(game: Game): Point {
    if (!this.head || this.state === 'gathering') return this.origin;
    const h = this.head;
    const ground = game.terrain.surfaceAt(h.x, h.y);
    const mid = this.segments[Math.floor(this.segments.length / 3)] ?? h;
    return { x: (h.x + mid.x) / 2, y: (h.y + mid.y) / 2, z: Math.max(ground, (Math.max(h.z, ground) + Math.max(mid.z, ground)) / 2) };
  }

  get showBar(): boolean { return this.state !== 'gathering'; }

  /** Apparition terminée: il est sorti du sol et s'est dressé */
  get introDone(): boolean { return (this.state === 'surface' && !this.towering) || !this.alive; }

  /** Il se dresse au-dessus de son trou, juste après avoir surgi */
  get towering(): boolean { return this.towerTimer > 0; }

  /** PV restants de la tête, 0..1 (pour la barre du boss) */
  get health(): number {
    if (!this.head) return 1;
    return Math.max(0, this.head.hp / this.head.maxHp);
  }

  update(dt: number, game: Game): void {
    if (this.state === 'dead') return;
    if (this.state === 'gathering') {
      this.gather(dt, game);
      return;
    }

    // Parties détruites: un segment tombé redevient une Motte; la tête tombée effondre tout le ver
    if (this.head && !this.head.alive) {
      this.collapse(game);
      return;
    }
    const scaling = getScaling(game.enemies.scheduleData, game.angerLevel);
    for (const seg of this.segments) {
      if (!seg.alive) game.enemies.spawnLoose(GRUNT, scaling, seg.x, seg.y, seg.z);
    }
    this.segments = this.segments.filter((s) => s.alive);

    this.steer(dt, game);
    this.layBody();
    this.hurtOnContact(dt, game);
  }

  /** Des rochers s'arrachent tout autour et filent vers le point de rassemblement, puis le ver surgit */
  private gather(dt: number, game: Game): void {
    const o = this.origin;
    this.timer -= dt;
    this.gatherTick -= dt;
    if (this.gatherTick <= 0) {
      this.gatherTick = 0.12;
      const a = rand(0, Math.PI * 2);
      const r = rand(900, 2600);
      const qx = o.x + Math.cos(a) * r;
      const qy = o.y + Math.sin(a) * r;
      const qz = game.terrain.heightAt(qx, qy);
      game.terrain.crater(qx, qy, 1, 1, (bx, by, top, c) => game.debris.throwBlock(bx, by, top, qx, qy, c));
      game.particles.stream(qx, qy, qz + 60, o.x, o.y, o.z + 250, COLOR, 10, 80, 0.9);
      // Grondement qui monte pendant le rassemblement
      game.feedback.impact(0.06 + 0.08 * (1 - Math.max(0, this.timer) / CFG.boss.gatherTime), game.distanceToPlayer(o.x, o.y, o.z), 8000);
    }
    if (this.timer > 0) return;

    // Surgissement: grand cratère, la tête sort du sol, les segments suivent depuis les profondeurs
    game.terrain.crater(o.x, o.y, 5.5, 4, (bx, by, top, c) => game.debris.throwBlock(bx, by, top, o.x, o.y, c));
    game.particles.burst(o.x, o.y, o.z + 100, DUST, 40, 1400, 160, 1.0, 1.2);
    game.particles.burst(o.x, o.y, o.z + 100, COLOR, 30, 1100, 120, 0.8, 6);
    game.feedback.impact(0.9, game.distanceToPlayer(o.x, o.y, o.z), 8000);
    game.feedback.vibrate(220);
    const b = CFG.boss;
    const scaling = getScaling(game.enemies.scheduleData, game.angerLevel);
    const startZ = game.terrain.heightAt(o.x, o.y) - 250;
    this.head = game.enemies.addControlled(WORM_HEAD, scaling, o.x, o.y, startZ, b.headHp * scaling.health * (1 + 0.3 * (this.number - 1)));
    const count = b.segments + b.segmentsPerBoss * (this.number - 1);
    for (let k = 0; k < count; k++) {
      this.segments.push(game.enemies.addControlled(WORM_BODY, scaling, o.x, o.y, startZ - (k + 1) * b.spacing, b.segmentHp * scaling.health));
    }
    // Chemin initial: droit vers le bas, pour que les segments sortent du sol l'un après l'autre
    for (let d = 0; d <= (count + 2) * b.spacing; d += PATH_STEP) this.path.push({ x: o.x, y: o.y, z: startZ - d });
    this.dir = { x: 0, y: 0, z: 1 };
    this.state = 'rising';
    game.hud.banner(`${WORM_HEAD.name} !`, 2.5);
  }

  private steer(dt: number, game: Game): void {
    const b = CFG.boss;
    const head = this.head!;
    const p = game.player;
    const ground = game.terrain.heightAt(head.x, head.y);
    this.wave += dt;

    // Cible selon l'état
    let tx: number;
    let ty: number;
    let tz: number;
    let turnBoost = 1;
    switch (this.state) {
      case 'surface':
        if (this.towerTimer > 0) {
          // Il se dresse, très haut au-dessus de son trou, puis fond sur le tapis
          this.towerTimer -= dt;
          if (this.towerTimer <= 0) this.graceTimer = 2;
          tx = this.origin.x + this.dir.x * 300;
          ty = this.origin.y + this.dir.y * 300;
          tz = ground + 2400;
          turnBoost = 1.6;
          break;
        }
        tx = p.x + p.vx * 0.6;
        ty = p.y + p.vy * 0.6;
        // Altitude bornée: il ondule autour de celle du tapis sans s'envoler
        tz = Math.min(ground + 1800, Math.max(ground + 250, p.z + 180 * Math.sin(this.wave * 1.7)));
        this.timer -= dt;
        if (this.timer <= 0) this.state = 'diving';
        break;
      case 'diving':
        tx = head.x + this.dir.x * 900;
        ty = head.y + this.dir.y * 900;
        tz = ground - 1000;
        turnBoost = 1.8;
        break;
      case 'under':
        tx = p.x;
        ty = p.y;
        tz = game.terrain.heightAt(p.x, p.y) - 700;
        turnBoost = 1.5;
        this.timer -= dt;
        if (this.timer <= 0) this.state = 'rising';
        break;
      default: // rising
        if (this.firstRise) {
          // Premier surgissement: droit vers le haut, au-dessus de son trou
          tx = this.origin.x;
          ty = this.origin.y;
          tz = ground + 2400;
        } else {
          tx = p.x;
          ty = p.y;
          tz = p.z + 500;
        }
        turnBoost = 2.2;
    }

    // Rotation limitée de la direction vers la cible: grands arcs, ondulation
    const dx = tx - head.x;
    const dy = ty - head.y;
    const dz = tz - head.z;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const want = { x: dx / dl, y: dy / dl, z: dz / dl };
    const dot = Math.min(1, Math.max(-1, this.dir.x * want.x + this.dir.y * want.y + this.dir.z * want.z));
    // Loin du tapis ou après l'avoir dépassé: virage plus sec pour revenir à la charge
    if (Math.hypot(head.x - p.x, head.y - p.y) > 2500 || dot < 0.2) turnBoost = Math.max(turnBoost, 2.2);
    const angle = Math.acos(dot);
    const max = (b.turnRateDeg * turnBoost * Math.PI) / 180 * dt;
    const k = angle <= max ? 1 : max / angle;
    let nx = this.dir.x + (want.x - this.dir.x) * k;
    let ny = this.dir.y + (want.y - this.dir.y) * k;
    let nz = this.dir.z + (want.z - this.dir.z) * k;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    this.dir = { x: nx, y: ny, z: nz };

    const wasAbove = head.z > ground;
    const speed = this.speed * (this.state === 'under' ? 1.2 : 1);
    const x = head.x + nx * speed * dt;
    const y = head.y + ny * speed * dt;
    let z = head.z + nz * speed * dt;
    const groundAfter = game.terrain.heightAt(x, y);
    // Butées d'altitude: pas plus de 2600 au-dessus du sol, pas plus de 1000 dessous (sinon il s'égare)
    const top = groundAfter + 2600;
    const bottom = groundAfter - 1000;
    if (z > top || z < bottom) {
      z = Math.min(top, Math.max(bottom, z));
      this.dir.z *= 0.3;
    }
    const isAbove = z > groundAfter;

    // Traversée du sol: cratère et projection de blocs à l'entrée comme à la sortie
    if (wasAbove !== isAbove) {
      const radius = isAbove ? 4 : 3.2;
      game.terrain.crater(x, y, radius, 2, (bx, by, top, c) => game.debris.throwBlock(bx, by, top, x, y, c));
      game.particles.burst(x, y, groundAfter + 60, DUST, 26, 1100, 130, 0.8, 1.2);
      // Le sol tremble quand il plonge ou ressurgit
      const d = game.distanceToPlayer(x, y, groundAfter);
      game.feedback.impact(isAbove ? 0.7 : 0.45, d, 5000);
      if (d < 2500) game.feedback.vibrate(isAbove ? 150 : 90);
      if (!isAbove && this.state === 'diving') {
        this.state = 'under';
        this.timer = b.underTime;
      } else if (isAbove && this.state === 'rising') {
        this.state = 'surface';
        this.timer = b.surfaceTime;
        if (this.firstRise) {
          this.firstRise = false;
          this.towerTimer = 2;
          this.timer += 2;
        }
      }
    }

    head.place(x, y, z, Math.atan2(ny, nx), -Math.asin(nz));
    const last = this.path[0];
    if (!last || Math.hypot(x - last.x, y - last.y, z - last.z) >= PATH_STEP) {
      this.path.unshift({ x, y, z });
      const keep = Math.ceil(((this.segments.length + 3) * b.spacing) / PATH_STEP) + 4;
      if (this.path.length > keep) this.path.length = keep;
    }
  }

  /** Chaque segment se place le long du chemin parcouru par la tête */
  private layBody(): void {
    const b = CFG.boss;
    const head = this.head!;
    const lead: Point = { x: head.x, y: head.y, z: head.z };
    const path = [lead, ...this.path];
    let prev = lead;
    this.segments.forEach((seg, k) => {
      const at = pointAlongPath(path, (k + 1) * b.spacing);
      seg.place(at.x, at.y, at.z, Math.atan2(prev.y - at.y, prev.x - at.x));
      prev = at;
    });
  }

  private hurtOnContact(dt: number, game: Game): void {
    if (game.cutscene) return; // pendant la cinématique, le tapis est hors jeu
    // Il se dresse, puis un court répit: il ne blesse pas tant qu'il n'a pas vraiment attaqué
    if (this.towerTimer > 0 || this.graceTimer > 0) {
      this.graceTimer -= dt;
      return;
    }
    this.contactCooldown -= dt;
    if (this.contactCooldown > 0) return;
    const p = game.player;
    for (const part of [this.head!, ...this.segments]) {
      if (Math.hypot(p.x - part.x, p.y - part.y, p.z - part.z) < part.hitRadius + p.radius) {
        game.damagePlayer(part.damage);
        game.particles.burst(p.x, p.y, p.z, COLOR, 18, 800, 90, 0.5, 6);
        this.contactCooldown = CFG.boss.contactCooldown;
        return;
      }
    }
  }

  /** La tête est tombée: tout le ver s'effondre en pluie de blocs, la terre s'apaise */
  private collapse(game: Game): void {
    for (const seg of this.segments) {
      if (!seg.alive) continue;
      for (let i = 0; i < 3; i++) game.debris.throwBlock(seg.x, seg.y, seg.z, seg.x + rand(-1, 1), seg.y + rand(-1, 1), ROCK);
      game.killEnemy(seg, true);
    }
    const h = this.head!;
    // Éclat modéré: avec les bulles et les débris, plus fort noierait l'écran dans le halo
    game.particles.burst(h.x, h.y, h.z, COLOR, 30, 1600, 150, 1.0, 3);
    game.particles.ring(h.x, h.y, h.z, COLOR, 48, 3500, 110, 0.7);
    game.bossDefeated();
    this.segments = [];
    this.state = 'dead';
  }
}
