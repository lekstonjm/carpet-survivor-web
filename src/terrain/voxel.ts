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
    const k = columnKey(bx, by);
    const d = this.depth.get(k) ?? 0;
    if (d >= CFG.terrain.maxWoundDepth) return false;
    // Mémoire bornée: au-delà, on oublie les plus anciennes blessures (ordre d'insertion d'une Map)
    if (d === 0 && this.depth.size >= CFG.terrain.maxWounds) {
      const oldest = this.depth.keys().next().value;
      if (oldest !== undefined) this.depth.delete(oldest);
    }
    this.depth.set(k, d + 1);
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
 * Colonnes arrachées quand un rocher s'envole: la colonne centrale (creusée de `centerDepth` blocs) et les colonnes
 * voisines à moins de `radius` blocs, chacune avec la probabilité `chance` (cratère irrégulier). Fonction pure, testée.
 * Renvoie la liste [dx, dy, profondeur] relative à la colonne centrale.
 */
export function craterPattern(
  radius: number, centerDepth: number, chance: number, random: () => number = Math.random,
): [number, number, number][] {
  const out: [number, number, number][] = [[0, 0, centerDepth]];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx === 0 && dy === 0) continue;
      const d = Math.hypot(dx, dy);
      if (d > radius + 0.5) continue;
      // Plus on s'éloigne, moins la colonne a de chances de sauter
      if (random() < chance * (1 - (d - 1) / (radius + 1))) out.push([dx, dy, 1]);
    }
  }
  return out;
}
