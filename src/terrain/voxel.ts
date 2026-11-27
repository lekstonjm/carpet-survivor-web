import { CFG } from '../config';
import { noiseHeight } from './heightfield';

/**
 * Terrain cubique: le relief est découpé en colonnes de blocs. Chaque colonne a la hauteur du relief lisse en son
 * centre, arrondie au bloc, moins les blocs arrachés par les rochers en colère (les « blessures » de la terre).
 * Module pur (sans Three.js): testable et utilisé à la fois par la physique et par le maillage.
 */

const blockSize = (): number => CFG.terrain.blockSize;

/** Clé numérique d'une colonne (pas de chaîne: ce calcul est appelé des milliers de fois par image) */
const columnKey = (bx: number, by: number): number => ((bx + 32768) & 0xffff) * 65536 + ((by + 32768) & 0xffff);

/** Hauteur d'origine d'une colonne, arrondie au bloc */
export function columnBaseHeight(bx: number, by: number): number {
  const b = blockSize();
  const size = CFG.terrain.chunkSize;
  const h = noiseHeight(((bx + 0.5) * b) / size, ((by + 0.5) * b) / size);
  return Math.round(h / b) * b;
}

/** Blocs arrachés par colonne. Gardés même quand le chunk est déchargé, pour que les cicatrices restent. */
export class Wounds {
  private readonly depth = new Map<number, number>();

  get size(): number { return this.depth.size; }

  depthAt(bx: number, by: number): number {
    return this.depth.get(columnKey(bx, by)) ?? 0;
  }

  /** Arrache un bloc de plus (jusqu'à la profondeur max). Renvoie true si la colonne a changé. */
  dig(bx: number, by: number): boolean {
    return this.change(bx, by, 1);
  }

  /** Relève la colonne d'un bloc (bourrelet de terre autour d'un cratère). Renvoie true si elle a changé. */
  raise(bx: number, by: number): boolean {
    return this.change(bx, by, -1);
  }

  /** Profondeur +1 (creuser) ou -1 (relever), bornée par maxWoundDepth et maxRaise */
  private change(bx: number, by: number, delta: 1 | -1): boolean {
    const k = columnKey(bx, by);
    const d = this.depth.get(k) ?? 0;
    const next = d + delta;
    if (next > CFG.terrain.maxWoundDepth || next < -CFG.terrain.maxRaise) return false;
    // Mémoire bornée: au-delà, on oublie les plus anciennes blessures (ordre d'insertion d'une Map)
    if (d === 0 && this.depth.size >= CFG.terrain.maxWounds) {
      const oldest = this.depth.keys().next().value;
      if (oldest !== undefined) this.depth.delete(oldest);
    }
    if (next === 0) this.depth.delete(k);
    else this.depth.set(k, next);
    return true;
  }

  clear(): void {
    this.depth.clear();
  }
}

/** Hauteur du dessus d'une colonne, blessures comprises */
export function columnHeight(bx: number, by: number, wounds?: Wounds): number {
  const base = columnBaseHeight(bx, by);
  return wounds ? base - wounds.depthAt(bx, by) * blockSize() : base;
}

/** Hauteur du sol en (x, y) sur le terrain cubique */
export function voxelGroundHeight(x: number, y: number, wounds?: Wounds): number {
  const b = blockSize();
  return columnHeight(Math.floor(x / b), Math.floor(y / b), wounds);
}

/**
 * Cratère d'impact quand un rocher s'envole: une cuvette pleine (toutes les colonnes à moins de `radius` blocs sont
 * creusées, plus profond au centre: `centerDepth` blocs) entourée d'un bourrelet de terre relevée d'un bloc.
 * Le bord est un peu irrégulier. Fonction pure, testée.
 * Renvoie la liste [dx, dy, profondeur] relative à la colonne centrale (profondeur -1: colonne relevée).
 */
export function craterPattern(
  radius: number, centerDepth: number, rimChance: number, random: () => number = Math.random,
): [number, number, number][] {
  const out: [number, number, number][] = [];
  const reach = Math.ceil(radius + 1);
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      // Distance un peu bruitée pour un bord moins géométrique (le centre reste toujours creusé)
      const d = Math.hypot(dx, dy) + (dx === 0 && dy === 0 ? 0 : (random() - 0.5) * 0.5);
      if (d <= radius) {
        const t = d / (radius + 0.5);
        out.push([dx, dy, Math.max(1, Math.round(centerDepth * (1 - t * t)))]);
      } else if (d <= radius + 1 && random() < rimChance) {
        out.push([dx, dy, -1]);
      }
    }
  }
  return out;
}

/**
 * Rayon (en blocs) du cratère creusé par une explosion à `height` au-dessus du sol: maximal au ras du sol,
 * de plus en plus petit en altitude, nul (pas de cratère) en dessous d'un bloc. Fonction pure, testée.
 */
export function blastCraterRadius(height: number, maxRadius: number, reach: number): number {
  const r = maxRadius * (1 - Math.max(0, height) / reach);
  return r >= 1 ? r : 0;
}
