import * as THREE from 'three';
import { hdrBoost } from '../render/hdr';
import { shrineForChunk, type ShrineSite } from '../terrain/heightfield';
import type { Game } from './game';

const ACTIVATION_RADIUS = 450;
const SHRINE_COLOR = new THREE.Color(0.3, 0.8, 1.0);

const PILLAR_GEOMETRY = new THREE.CylinderGeometry(75, 90, 800, 12).rotateX(Math.PI / 2);
const BEAM_GEOMETRY = new THREE.CylinderGeometry(22, 22, 8000, 8, 1, true).rotateX(Math.PI / 2);
const RING_GEOMETRY = new THREE.RingGeometry(150, 260, 32);

class Shrine {
  readonly group = new THREE.Group();
  readonly pillarMaterial: THREE.MeshLambertMaterial;
  readonly beam: THREE.Mesh;
  readonly ring: THREE.Mesh;
  used: boolean;
  inside = false;
  private phase = Math.random() * 6;

  constructor(readonly site: ShrineSite, readonly z: number, used: boolean) {
    this.used = used;

    this.pillarMaterial = new THREE.MeshLambertMaterial({ color: 0xcfe8ff, emissive: SHRINE_COLOR.clone().multiplyScalar(0.5) });
    const pillar = new THREE.Mesh(PILLAR_GEOMETRY, this.pillarMaterial);
    pillar.position.z = 400;

    // Faisceau et anneau additifs, couleur HDR pour le halo
    const boost = hdrBoost(4);
    const glow = new THREE.Color(SHRINE_COLOR.r * boost, SHRINE_COLOR.g * boost, SHRINE_COLOR.b * boost);
    this.beam = new THREE.Mesh(BEAM_GEOMETRY, new THREE.MeshBasicMaterial({
      color: glow, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
    this.beam.position.z = 4000;

    this.ring = new THREE.Mesh(RING_GEOMETRY, new THREE.MeshBasicMaterial({
      color: glow, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
    this.ring.position.z = 18;

    this.group.add(pillar, this.beam, this.ring);
    this.group.position.set(site.x, site.y, z);
    if (used) this.setUsedLook();
  }

  setUsedLook(): void {
    this.pillarMaterial.color.setRGB(0.3, 0.3, 0.3);
    this.pillarMaterial.emissive.setRGB(0, 0, 0);
    this.beam.visible = false;
    this.ring.visible = false;
  }

  animate(dt: number): void {
    if (this.used) return;
    this.phase += dt * 2.5;
    (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.1 * Math.sin(this.phase);
    this.ring.scale.setScalar(1 + 0.06 * Math.sin(this.phase * 1.3));
  }

  dispose(): void {
    this.pillarMaterial.dispose();
    (this.beam.material as THREE.Material).dispose();
    (this.ring.material as THREE.Material).dispose();
  }
}

const key = (cx: number, cy: number): string => `${cx},${cy}`;

/** Autels statiques répartis dans le monde (un par chunk concerné), chargés et déchargés avec le terrain */
export class Shrines {
  readonly group = new THREE.Group();
  private readonly active = new Map<string, Shrine>();
  private readonly usedKeys = new Set<string>();

  constructor(private readonly game: () => Game) {}

  get activeCount(): number { return this.active.size; }

  /** Autels visibles, du plus proche au plus lointain (pour les tests et le debug) */
  nearest(x: number, y: number): ShrineSite | null {
    let best: ShrineSite | null = null;
    let bestD = Infinity;
    for (const s of this.active.values()) {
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
    for (const [k, shrine] of this.active) {
      shrine.animate(dt);
      if (shrine.used) continue;

      // Seule la distance horizontale compte: le joueur traverse le faisceau à n'importe quelle altitude
      const inside = Math.hypot(game.player.x - shrine.site.x, game.player.y - shrine.site.y) <= ACTIVATION_RADIUS;
      // Une seule tentative à chaque entrée dans la zone, pour ne pas rouvrir l'écran en boucle
      if (inside && !shrine.inside) {
        game.openShrine(() => {
          shrine.used = true;
          this.usedKeys.add(k);
          shrine.setUsedLook();
        });
      }
      shrine.inside = inside;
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
