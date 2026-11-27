import * as THREE from 'three';
import { CFG } from '../config';
import { rand } from '../math';
import { hdrBoost } from '../render/hdr';
import { shrineForChunk, type ShrineSite } from '../terrain/heightfield';
import type { Enemy } from './enemies';
import type { Game } from './game';
import { BOMBER, FAST, GRUNT, TANK, getScaling, type EnemyType } from './waves';

const OPEN_COLOR = new THREE.Color(0.3, 0.8, 1.0);
const CLOSED_COLOR = new THREE.Color(1.0, 0.04, 0.02);
const NOVA_COLOR: [number, number, number] = [1.0, 0.25, 0.15];

const PILLAR_HEIGHT = 800;
const PILLAR_GEOMETRY = new THREE.CylinderGeometry(75, 90, PILLAR_HEIGHT, 12).rotateX(Math.PI / 2);
const BEAM_GEOMETRY = new THREE.CylinderGeometry(22, 22, 8000, 8, 1, true).rotateX(Math.PI / 2);
const RING_GEOMETRY = new THREE.RingGeometry(150, 260, 32);
const NOVA_GEOMETRY = new THREE.SphereGeometry(1, 32, 16);

/** Composition d'une vague de défense selon le niveau du joueur (fonction pure, testée) */
export function shrineWave(level: number, random: () => number = Math.random): EnemyType[] {
  // Types débloqués avec le niveau, dans l'ordre de difficulté: Grunt, Tank (2), Bomber (3), Fast (4)
  const c = CFG.shrine;
  const count = Math.min(c.waveMaxCount, c.waveBaseCount + level);
  const tankChance = level >= 2 ? Math.min(0.3, 0.08 * (level - 1)) : 0;
  const bomberChance = level >= 3 ? 0.12 : 0;
  const fastChance = level >= 4 ? Math.min(0.3, 0.1 * (level - 3)) : 0;
  const out: EnemyType[] = [];
  for (let i = 0; i < count; i++) {
    const r = random();
    if (r < tankChance) out.push(TANK);
    else if (r < tankChance + bomberChance) out.push(BOMBER);
    else if (r < tankChance + bomberChance + fastChance) out.push(FAST);
    else out.push(GRUNT);
  }
  return out;
}

/**
 * Une onde de nova touche le tapis quand son front (sphère qui grandit) passe sur lui.
 * prevRadius/radius: rayon au début et à la fin de l'image, pour ne rien rater à faible fréquence d'image.
 */
export function novaFrontHits(distance: number, prevRadius: number, radius: number, thickness: number): boolean {
  return distance >= prevRadius - thickness && distance <= radius + thickness;
}

class Shrine {
  readonly group = new THREE.Group();
  readonly pillarMaterial: THREE.MeshLambertMaterial;
  readonly beam: THREE.Mesh;
  readonly ring: THREE.Mesh;
  readonly nova: THREE.Mesh;
  used: boolean;
  inside = false;
  engaged = false;
  private open: boolean | null = null;
  private phase = Math.random() * 6;

  // Défense: chaque balise a sa propre cadence de nova
  readonly novaBaseInterval = rand(CFG.shrine.novaIntervalMin, CFG.shrine.novaIntervalMax);
  novaTimer = 0;
  novaRadius = -1; // < 0: pas d'onde en cours
  novaHit = false;
  waveTimer = 0;
  readonly spawned: Enemy[] = [];

  constructor(readonly site: ShrineSite, readonly z: number, used: boolean) {
    this.used = used;
    this.novaTimer = this.nextNovaDelay();

    this.pillarMaterial = new THREE.MeshLambertMaterial({ color: 0xcfe8ff });
    const pillar = new THREE.Mesh(PILLAR_GEOMETRY, this.pillarMaterial);
    pillar.position.z = PILLAR_HEIGHT / 2;

    // Faisceau et anneau additifs, couleur HDR pour le halo
    this.beam = new THREE.Mesh(BEAM_GEOMETRY, new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
    this.beam.position.z = 4000;

    this.ring = new THREE.Mesh(RING_GEOMETRY, new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
    this.ring.position.z = 18;

    const b = hdrBoost(3);
    this.nova = new THREE.Mesh(NOVA_GEOMETRY, new THREE.MeshBasicMaterial({
      color: new THREE.Color(NOVA_COLOR[0] * b, NOVA_COLOR[1] * b, NOVA_COLOR[2] * b),
      transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
    this.nova.position.z = PILLAR_HEIGHT / 2;
    this.nova.visible = false;

    this.group.add(pillar, this.beam, this.ring, this.nova);
    this.group.position.set(site.x, site.y, z);
    if (used) this.setUsedLook();
  }

  get centerZ(): number { return this.z + PILLAR_HEIGHT / 2; }

  nextNovaDelay(): number {
    return this.novaBaseInterval * rand(0.75, 1.25);
  }

  /** Rouge quand la barre d'XP n'est pas pleine, bleu quand on peut l'utiliser */
  setOpen(open: boolean): void {
    if (this.used || this.open === open) return;
    this.open = open;
    const c = open ? OPEN_COLOR : CLOSED_COLOR;
    // Rouge moins poussé: au-delà, le halo le fait virer au blanc rosé
    const boost = hdrBoost(open ? 4 : 2.2);
    const glow = new THREE.Color(c.r * boost, c.g * boost, c.b * boost);
    (this.beam.material as THREE.MeshBasicMaterial).color.copy(glow);
    (this.ring.material as THREE.MeshBasicMaterial).color.copy(glow);
    this.pillarMaterial.emissive.copy(c).multiplyScalar(0.5);
    this.pillarMaterial.color.set(open ? 0xcfe8ff : 0xff6a5a);
  }

  setUsedLook(): void {
    this.pillarMaterial.color.setRGB(0.3, 0.3, 0.3);
    this.pillarMaterial.emissive.setRGB(0, 0, 0);
    this.beam.visible = false;
    this.ring.visible = false;
    this.nova.visible = false;
  }

  animate(dt: number): void {
    if (this.used) return;
    this.phase += dt * 2.5;
    (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.1 * Math.sin(this.phase);

    // Avertissement avant une nova: l'anneau grossit et le pilier clignote
    const warn = this.engaged && this.novaRadius < 0 && this.novaTimer < CFG.shrine.novaWarning;
    if (warn) {
      const k = 1 - this.novaTimer / CFG.shrine.novaWarning;
      this.ring.scale.setScalar(1 + 1.5 * k);
      const flash = Math.sin(this.phase * 12) > 0 ? 1 : 0.2;
      this.pillarMaterial.emissive.setRGB(flash, flash * 0.3, flash * 0.2);
    } else {
      this.ring.scale.setScalar(1 + 0.06 * Math.sin(this.phase * 1.3));
      if (this.open !== null) this.pillarMaterial.emissive.copy(this.open ? OPEN_COLOR : CLOSED_COLOR).multiplyScalar(0.5);
    }
  }

  dispose(): void {
    this.pillarMaterial.dispose();
    (this.beam.material as THREE.Material).dispose();
    (this.ring.material as THREE.Material).dispose();
    (this.nova.material as THREE.Material).dispose();
  }
}

const key = (cx: number, cy: number): string => `${cx},${cy}`;

/**
 * Balises réparties dans le monde (une par chunk concerné), chargées et déchargées avec le terrain.
 * Fermées (rouges) tant que la barre d'XP n'est pas pleine. Tant qu'elles n'ont pas servi, elles se défendent
 * quand le tapis approche: vagues d'ennemis selon le niveau du joueur et novas qui font très mal.
 */
export class Shrines {
  readonly group = new THREE.Group();
  private readonly active = new Map<string, Shrine>();
  private readonly usedKeys = new Set<string>();

  constructor(private readonly game: () => Game) {}

  get activeCount(): number { return this.active.size; }

  /** Balise visible la plus proche (pour les tests et le debug) */
  nearest(x: number, y: number): ShrineSite | null {
    let best: ShrineSite | null = null;
    let bestD = Infinity;
    for (const s of this.active.values()) {
      const d = Math.hypot(s.site.x - x, s.site.y - y);
      if (d < bestD) { bestD = d; best = s.site; }
    }
    return best;
  }

  /** Balise pas encore utilisée la plus proche, parmi celles chargées */
  nearestUnused(x: number, y: number): ShrineSite | null {
    let best: ShrineSite | null = null;
    let bestD = Infinity;
    for (const s of this.active.values()) {
      if (s.used) continue;
      const d = Math.hypot(s.site.x - x, s.site.y - y);
      if (d < bestD) { bestD = d; best = s.site; }
    }
    return best;
  }

  onChunkLoaded(cx: number, cy: number): void {
    const site = shrineForChunk(cx, cy);
    if (!site) return;
    const k = key(cx, cy);
    if (this.active.has(k)) return;

    const z = this.game().terrain.heightAt(site.x, site.y);
    const shrine = new Shrine(site, z, this.usedKeys.has(k));
    this.active.set(k, shrine);
    this.group.add(shrine.group);
  }

  onChunkUnloaded(cx: number, cy: number): void {
    const k = key(cx, cy);
    const shrine = this.active.get(k);
    if (!shrine) return;
    this.group.remove(shrine.group);
    shrine.dispose();
    this.active.delete(k);
  }

  update(dt: number, game: Game): void {
    const c = CFG.shrine;
    const p = game.player;
    const open = game.progression.full;

    for (const [k, shrine] of this.active) {
      shrine.setOpen(open);
      shrine.animate(dt);
      if (shrine.used) continue;

      // Seule la distance horizontale compte: le joueur traverse le faisceau à n'importe quelle altitude
      const flat = Math.hypot(p.x - shrine.site.x, p.y - shrine.site.y);

      this.updateDefense(dt, game, shrine, flat <= c.defenseRange);

      const inside = flat <= c.activationRadius;
      // Une seule tentative à chaque entrée dans la zone, pour ne pas rouvrir l'écran en boucle
      if (inside && !shrine.inside) {
        if (open) {
          game.openShrine(() => {
            shrine.used = true;
            this.usedKeys.add(k);
            shrine.setUsedLook();
          });
        } else {
          game.hud.message("Balise fermée : remplis d'abord ta barre d'XP", 2.5);
        }
      }
      shrine.inside = inside;
    }
  }

  private updateDefense(dt: number, game: Game, shrine: Shrine, inRange: boolean): void {
    const c = CFG.shrine;
    const p = game.player;

    // L'onde en cours continue de s'étendre même si le joueur s'éloigne
    if (shrine.novaRadius >= 0) {
      const prev = shrine.novaRadius;
      shrine.novaRadius += c.novaSpeed * dt;
      const d = Math.hypot(p.x - shrine.site.x, p.y - shrine.site.y, p.z - shrine.centerZ);
      if (!shrine.novaHit && novaFrontHits(d, prev, shrine.novaRadius, c.novaThickness + p.radius)) {
        shrine.novaHit = true;
        game.damagePlayer(c.novaDamage);
        game.particles.burst(p.x, p.y, p.z, NOVA_COLOR, 24, 700, 100, 0.6);
      }
      const t = shrine.novaRadius / c.novaMaxRadius;
      if (t >= 1) {
        shrine.novaRadius = -1;
        shrine.nova.visible = false;
      } else {
        shrine.nova.scale.setScalar(Math.max(1, shrine.novaRadius));
        (shrine.nova.material as THREE.MeshBasicMaterial).opacity = 0.35 * (1 - t);
      }
    }

    if (!inRange) {
      shrine.engaged = false;
      return;
    }
    if (!shrine.engaged) {
      shrine.engaged = true;
      shrine.waveTimer = c.firstWaveDelay;
      shrine.novaTimer = Math.max(shrine.novaTimer, c.novaWarning + 0.5);
      game.hud.banner('La balise se défend !', 2);
    }

    // Nova
    shrine.novaTimer -= dt;
    if (shrine.novaTimer <= 0 && shrine.novaRadius < 0) {
      shrine.novaTimer = shrine.nextNovaDelay();
      shrine.novaRadius = 0;
      shrine.novaHit = false;
      shrine.nova.visible = true;
      game.particles.ring(shrine.site.x, shrine.site.y, shrine.centerZ, NOVA_COLOR, 64, c.novaSpeed * 2.5, 130, c.novaMaxRadius / c.novaSpeed);
    }

    // Vagues d'ennemis
    shrine.waveTimer -= dt;
    if (shrine.waveTimer <= 0) {
      shrine.waveTimer = rand(c.waveIntervalMin, c.waveIntervalMax);
      this.spawnWave(game, shrine);
    }
  }

  private spawnWave(game: Game, shrine: Shrine): void {
    const c = CFG.shrine;
    // Plafond par balise: on ne relance pas une vague complète si la précédente est encore là
    for (let i = shrine.spawned.length - 1; i >= 0; i--) if (!shrine.spawned[i].alive) shrine.spawned.splice(i, 1);
    const level = game.progression.level;
    const room = c.maxAlivePerShrine + 2 * level - shrine.spawned.length;
    if (room <= 0) return;

    const scaling = getScaling(game.enemies.scheduleData, game.runTime);
    for (const type of shrineWave(level).slice(0, room)) {
      const a = rand(0, Math.PI * 2);
      // Assez loin du pilier pour que le cratère d'arrachement ne le déchausse pas
      const r = rand(650, 1100);
      const x = shrine.site.x + Math.cos(a) * r;
      const y = shrine.site.y + Math.sin(a) * r;
      const z = game.terrain.heightAt(x, y) + rand(300, 1300);
      const enemy = game.enemies.spawnAt(type, scaling, x, y, z);
      if (!enemy) break;
      shrine.spawned.push(enemy);
      game.particles.burst(x, y, z, CLOSED_COLOR.toArray() as [number, number, number], 6, 300, 60, 0.4);
    }
  }

  clear(): void {
    for (const shrine of this.active.values()) {
      this.group.remove(shrine.group);
      shrine.dispose();
    }
    this.active.clear();
    this.usedKeys.clear();
  }
}
