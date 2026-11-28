import * as THREE from 'three';
import { CFG } from '../config';
import { clamp, DEG, lerp, moveToward, moveToward2D } from '../math';
import type { Stats } from './stats';
import type { Terrain } from '../terrain/terrain';

export interface MoveInput {
  /** -1 (arrière) .. 1 (avant) */
  forward: number;
  /** -1 (gauche) .. 1 (droite) */
  strafe: number;
  /** -1 (descendre) .. 1 (monter) */
  rise: number;
  /** -1 (gauche) .. 1 (droite) */
  turn: number;
}

function buildCarpet(): THREE.Group {
  const carpet = new THREE.Group();

  const border = new THREE.Mesh(
    new THREE.BoxGeometry(250, 170, 8),
    new THREE.MeshLambertMaterial({ color: 0xe0b04a, emissive: 0x3a2a06 }),
  );
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(212, 132, 10),
    new THREE.MeshLambertMaterial({ color: 0xb3262e, emissive: 0x3a0608 }),
  );
  body.position.z = 2;
  const medallion = new THREE.Mesh(
    new THREE.BoxGeometry(58, 58, 11),
    new THREE.MeshLambertMaterial({ color: 0xe0b04a, emissive: 0x3a2a06 }),
  );
  medallion.rotation.z = Math.PI / 4;
  medallion.position.z = 3;

  // Franges à l'arrière
  const fringeMaterial = new THREE.MeshLambertMaterial({ color: 0xf2e2b0 });
  for (let i = -5; i <= 5; i++) {
    const tassel = new THREE.Mesh(new THREE.BoxGeometry(26, 6, 4), fringeMaterial);
    tassel.position.set(-138, i * 14, 0);
    carpet.add(tassel);
  }

  carpet.add(border, body, medallion);
  return carpet;
}

/** Le tapis volant: vol inertiel (accélération/décélération), altitude bornée par rapport au relief */
export class Player {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  yaw = 0;
  hp: number = CFG.player.maxHp;
  /** PV max: augmentés par la Vitalité */
  maxHp: number = CFG.player.maxHp;
  readonly radius = CFG.player.radius;

  readonly object = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private pitch = 0;
  private roll = 0;

  constructor(terrain: Terrain) {
    this.tilt.add(buildCarpet());
    this.object.add(this.tilt);
    this.reset(terrain);
  }

  reset(terrain: Terrain): void {
    this.x = 0;
    this.y = 0;
    this.z = terrain.surfaceAt(0, 0) + CFG.player.startAltitude;
    this.vx = this.vy = this.vz = 0;
    this.yaw = 0;
    this.maxHp = CFG.player.maxHp;
    this.hp = this.maxHp;
    this.pitch = this.roll = 0;
    this.syncObject();
  }

  /** Direction horizontale du tapis */
  get forwardX(): number { return Math.cos(this.yaw); }
  get forwardY(): number { return Math.sin(this.yaw); }
  /** Droite du tapis (Z vers le haut, main droite: la droite est à -Y quand on regarde vers +X) */
  get rightX(): number { return Math.sin(this.yaw); }
  get rightY(): number { return -Math.cos(this.yaw); }

  update(dt: number, input: MoveInput, stats: Stats, terrain: Terrain): void {
    const p = CFG.player;
    const speedMult = stats.speedMult;
    const maxSpeed = p.maxSpeed * speedMult;
    const accel = p.acceleration * speedMult;

    // Direction: un stick vers la droite tourne le tapis vers la droite (yaw décroissant, vu de dessus)
    // Courbe de rotation: précise près du centre du stick, virage serré stick à fond
    const t = input.turn;
    const turnRate = p.turnRateDeg * t + (p.turnRateFullDeg - p.turnRateDeg) * t * t * t;
    this.yaw -= turnRate * DEG * dt;

    const wantX = (this.forwardX * input.forward + this.rightX * input.strafe) * maxSpeed;
    const wantY = (this.forwardY * input.forward + this.rightY * input.strafe) * maxSpeed;
    const moving = Math.abs(input.forward) + Math.abs(input.strafe) > 0.02;
    [this.vx, this.vy] = moveToward2D(this.vx, this.vy, wantX, wantY, (moving ? accel : p.deceleration) * dt);

    const wantZ = input.rise * maxSpeed * p.riseSpeedRatio;
    this.vz = moveToward(this.vz, wantZ, (Math.abs(input.rise) > 0.02 ? accel : p.deceleration) * dt);

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    // Altitude bornée par rapport au relief: jamais sous le sol, jamais au-dessus du plafond de vol
    const ground = terrain.surfaceAt(this.x, this.y);
    const minZ = ground + p.altitudeMin;
    const maxZ = ground + p.altitudeMax;
    if (this.z < minZ) {
      this.z = minZ;
      if (this.vz < 0) this.vz = 0;
    } else if (this.z > maxZ) {
      this.z = maxZ;
      if (this.vz > 0) this.vz = 0;
    }

    // Inclinaison visuelle uniquement: ne modifie pas la direction de vol
    const k = Math.min(1, dt * 5);
    this.pitch = lerp(this.pitch, clamp(input.forward, -1, 1) * p.tiltDeg * DEG, k);
    this.roll = lerp(this.roll, clamp(input.strafe + input.turn * 0.5, -1, 1) * p.tiltDeg * DEG, k);
    this.syncObject();
  }

  private syncObject(): void {
    this.object.position.set(this.x, this.y, this.z);
    this.object.rotation.z = this.yaw;
    this.tilt.rotation.y = this.pitch; // nez vers le bas quand on avance
    this.tilt.rotation.x = this.roll; // aile droite vers le bas quand on va à droite
  }

  /** Rend des PV, sans dépasser le maximum. Renvoie les PV réellement rendus. */
  heal(amount: number): number {
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  /** Renvoie true si le tapis est détruit */
  takeDamage(amount: number): boolean {
    this.hp = Math.max(0, this.hp - amount);
    return this.hp <= 0;
  }
}
