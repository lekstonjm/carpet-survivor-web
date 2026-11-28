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

const CALM_COLOR = new THREE.Color(0.12, 0.85, 0.42);

/** Hauteur du nœud d'énergie (le point d'acupuncture) au-dessus du sol */
const KNOT_HEIGHT = 420;
const KNOT_GEOMETRY = new THREE.OctahedronGeometry(150, 0);
const BEAM_GEOMETRY = new THREE.CylinderGeometry(22, 22, 8000, 8, 1, true).rotateX(Math.PI / 2);
const RING_GEOMETRY = new THREE.RingGeometry(150, 260, 32);
const NOVA_GEOMETRY = new THREE.SphereGeometry(1, 32, 16);

// Aiguille d'acupuncture: tige fine et longue, manche enroulé, petite boule au sommet
const NEEDLE_LENGTH = 1300;
const NEEDLE_SHAFT = new THREE.CylinderGeometry(4, 10, NEEDLE_LENGTH, 8).rotateX(Math.PI / 2);
const NEEDLE_HANDLE = new THREE.CylinderGeometry(24, 24, 280, 10).rotateX(Math.PI / 2);
const NEEDLE_TOP = new THREE.SphereGeometry(34, 12, 8);
const NEEDLE_DROP = 0.55; // durée de la plantation (s)
/** L'aiguille plantée traverse le nœud et s'enfonce dans le sol */
const NEEDLE_REST_Z = KNOT_HEIGHT - 200;

function buildNeedle(): THREE.Group {
  const gold = new THREE.MeshLambertMaterial({ color: 0xf2d27a, emissive: 0x5a4210 });
  const copper = new THREE.MeshLambertMaterial({ color: 0xc8823c, emissive: 0x3a1e08 });
  const needle = new THREE.Group();
  const shaft = new THREE.Mesh(NEEDLE_SHAFT, gold);
  shaft.position.z = NEEDLE_LENGTH / 2;
  const handle = new THREE.Mesh(NEEDLE_HANDLE, copper);
  handle.position.z = NEEDLE_LENGTH + 140;
  const top = new THREE.Mesh(NEEDLE_TOP, gold);
  top.position.z = NEEDLE_LENGTH + 300;
  needle.add(shaft, handle, top);
  return needle;
}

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

/**
 * Point d'acupuncture de la terre: un nœud d'énergie qui flotte au-dessus du sol, sous un faisceau. Rouge (douleur)
 * tant que la barre n'est pas pleine, bleu quand il est ouvert. Y planter l'aiguille le calme: elle tombe du ciel,
 * traverse le nœud, et le point devient vert jade et paisible.
 */
class Shrine {
  readonly group = new THREE.Group();
  readonly knot: THREE.Mesh;
  readonly beam: THREE.Mesh;
  readonly ring: THREE.Mesh;
  readonly nova: THREE.Mesh;
  readonly needle = buildNeedle();
  used: boolean;
  inside = false;
  engaged = false;
  private open: boolean | null = null;
  private phase = Math.random() * 6;
  private needleTime = -1; // < 0: aiguille pas en cours de plantation

  // Défense: chaque point a sa propre cadence de nova
  readonly novaBaseInterval = rand(CFG.shrine.novaIntervalMin, CFG.shrine.novaIntervalMax);
  novaTimer = 0;
  novaRadius = -1; // < 0: pas d'onde en cours
  novaHit = false;
  waveTimer = 0;
  readonly spawned: Enemy[] = [];

  constructor(readonly site: ShrineSite, public z: number, used: boolean) {
    this.used = used;
    this.novaTimer = this.nextNovaDelay();

    // Nœud, faisceau et anneau additifs, couleur HDR pour le halo
    this.knot = new THREE.Mesh(KNOT_GEOMETRY, new THREE.MeshBasicMaterial({ fog: false }));
    this.knot.position.z = KNOT_HEIGHT;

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
    this.nova.position.z = KNOT_HEIGHT;
    this.nova.visible = false;

    this.needle.visible = false;
    this.group.add(this.knot, this.beam, this.ring, this.nova, this.needle);
    this.group.position.set(site.x, site.y, z);
    if (used) {
      this.needle.visible = true;
      this.needle.position.z = NEEDLE_REST_Z - NEEDLE_LENGTH;
      this.setCalmLook();
    }
  }

  get centerZ(): number { return this.z + KNOT_HEIGHT; }

  nextNovaDelay(): number {
    return this.novaBaseInterval * rand(0.75, 1.25);
  }

  private setKnotColor(c: THREE.Color, boost: number): void {
    const b = hdrBoost(boost);
    (this.knot.material as THREE.MeshBasicMaterial).color.setRGB(c.r * b, c.g * b, c.b * b);
  }

  /** Rouge quand la barre d'XP n'est pas pleine, bleu quand on peut y planter une aiguille */
  setOpen(open: boolean): void {
    if (this.used || this.open === open) return;
    this.open = open;
    const c = open ? OPEN_COLOR : CLOSED_COLOR;
    // Rouge moins poussé: au-delà, le halo le fait virer au blanc rosé
    const boost = hdrBoost(open ? 4 : 2.2);
    const glow = new THREE.Color(c.r * boost, c.g * boost, c.b * boost);
    (this.beam.material as THREE.MeshBasicMaterial).color.copy(glow);
    (this.ring.material as THREE.MeshBasicMaterial).color.copy(glow);
    this.setKnotColor(c, open ? 3 : 2);
  }

  /** Plante l'aiguille: elle tombe du ciel puis le point s'apaise */
  plant(): void {
    this.used = true;
    this.needle.visible = true;
    this.needleTime = 0;
    this.beam.visible = false;
    this.nova.visible = false;
  }

  /** Point apaisé: nœud vert jade, plus petit, anneau discret, plus de faisceau */
  private setCalmLook(): void {
    this.beam.visible = false;
    this.nova.visible = false;
    this.knot.scale.setScalar(0.6);
    // Peu poussé: au-delà, le halo fait virer le vert au blanc
    this.setKnotColor(CALM_COLOR, 1.15);
    const ring = this.ring.material as THREE.MeshBasicMaterial;
    const b = hdrBoost(0.9);
    ring.color.setRGB(CALM_COLOR.r * b, CALM_COLOR.g * b, CALM_COLOR.b * b);
    ring.opacity = 0.35;
  }

  /** Renvoie true à l'instant où l'aiguille touche le nœud (pour l'effet d'apaisement) */
  animate(dt: number): boolean {
    this.phase += dt * 2.5;
    this.knot.rotation.z += dt * (this.used ? 0.4 : 1.6);
    this.knot.position.z = KNOT_HEIGHT + 30 * Math.sin(this.phase * 0.7);

    if (this.used) {
      if (this.needleTime < 0) return false;
      // Chute de l'aiguille, accélérée, jusqu'à sa position plantée
      this.needleTime += dt;
      const t = Math.min(1, this.needleTime / NEEDLE_DROP);
      const restZ = NEEDLE_REST_Z - NEEDLE_LENGTH;
      this.needle.position.z = restZ + 4000 * (1 - t * t);
      if (t >= 1) {
        this.needleTime = -1;
        this.setCalmLook();
        return true;
      }
      return false;
    }

    (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.1 * Math.sin(this.phase);
    // Avertissement avant une nova: l'anneau grossit et le nœud clignote et enfle
    const warn = this.engaged && this.novaRadius < 0 && this.novaTimer < CFG.shrine.novaWarning;
    if (warn) {
      const k = 1 - this.novaTimer / CFG.shrine.novaWarning;
      this.ring.scale.setScalar(1 + 1.5 * k);
      const flash = Math.sin(this.phase * 12) > 0;
      this.setKnotColor(flash ? new THREE.Color(1, 0.9, 0.8) : CLOSED_COLOR, flash ? 4 : 2);
      this.knot.scale.setScalar(1 + 0.5 * k);
    } else {
      this.ring.scale.setScalar(1 + 0.06 * Math.sin(this.phase * 1.3));
      this.knot.scale.setScalar(1 + 0.08 * Math.sin(this.phase * 2));
      if (this.open !== null) this.setKnotColor(this.open ? OPEN_COLOR : CLOSED_COLOR, this.open ? 3 : 2);
    }
    return false;
  }

  dispose(): void {
    (this.knot.material as THREE.Material).dispose();
    (this.beam.material as THREE.Material).dispose();
    (this.ring.material as THREE.Material).dispose();
    (this.nova.material as THREE.Material).dispose();
    this.needle.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose();
    });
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

  /** La mer monte: les points d'acupuncture restent à sa surface */
  liftAbove(level: number): void {
    for (const shrine of this.active.values()) {
      if (shrine.z < level) {
        shrine.z = level;
        shrine.group.position.z = level;
      }
    }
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

    const z = this.game().terrain.surfaceAt(site.x, site.y);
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
      if (shrine.animate(dt)) {
        // L'aiguille vient de se planter: la terre s'apaise autour du point
        const calm: [number, number, number] = [CALM_COLOR.r, CALM_COLOR.g, CALM_COLOR.b];
        game.particles.ring(shrine.site.x, shrine.site.y, shrine.centerZ, calm, 64, 2600, 120, 0.9);
        game.particles.burst(shrine.site.x, shrine.site.y, shrine.centerZ, calm, 30, 900, 110, 0.8, 6);
        game.hud.banner('La terre s\'apaise…', 2);
        game.feedback.impact(0.45, game.distanceToPlayer(shrine.site.x, shrine.site.y, shrine.centerZ), 5000);
        game.feedback.vibrate(100);
      }
      if (shrine.used) continue;

      // Seule la distance horizontale compte: le joueur traverse le faisceau à n'importe quelle altitude
      const flat = Math.hypot(p.x - shrine.site.x, p.y - shrine.site.y);

      this.updateDefense(dt, game, shrine, flat <= c.defenseRange);

      const inside = flat <= c.activationRadius;
      // Une seule tentative à chaque entrée dans la zone, pour ne pas rouvrir l'écran en boucle
      if (inside && !shrine.inside) {
        if (open) {
          game.openShrine(() => {
            this.usedKeys.add(k);
            shrine.plant();
          });
        } else {
          game.hud.message("Point fermé : remplis d'abord ta barre", 2.5);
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
      game.hud.banner('La terre protège ce point !', 2);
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

    const scaling = getScaling(game.enemies.scheduleData, game.angerLevel);
    for (const type of shrineWave(level).slice(0, room)) {
      const a = rand(0, Math.PI * 2);
      // Assez loin du pilier pour que le cratère d'arrachement ne le déchausse pas
      const r = rand(650, 1100);
      const x = shrine.site.x + Math.cos(a) * r;
      const y = shrine.site.y + Math.sin(a) * r;
      const z = game.terrain.surfaceAt(x, y) + rand(300, 1300);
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
