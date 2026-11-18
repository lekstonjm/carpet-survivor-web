/**
 * Répulsion entre ennemis, en 1/d²: deux ennemis proches se repoussent violemment, l'effet s'éteint vite avec la
 * distance. Pour rester rapide, les ennemis sont rangés dans une grille horizontale dont les cases font la taille
 * de la portée: chacun ne teste que les 9 cases autour de lui, et chaque paire n'est calculée qu'une fois.
 */
export interface Body {
  x: number;
  y: number;
  z: number;
  /** Accélération accumulée, remise à zéro par apply() */
  ax: number;
  ay: number;
  az: number;
  /** Rayon de collision: fixe la distance minimale prise en compte */
  hitRadius: number;
}

export interface SeparationParams {
  /** Constante du potentiel: accélération = strength / d² */
  strength: number;
  /** Au-delà de cette distance, aucune répulsion */
  cutoff: number;
  /** Accélération maximale par paire (évite les éjections absurdes quand deux ennemis se superposent) */
  maxAccel: number;
}

const cellKey = (cx: number, cy: number): number => ((cx & 0xffff) << 16) | (cy & 0xffff);

export class SeparationGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly pool: number[][] = [];

  apply(bodies: readonly Body[], params: SeparationParams): void {
    const { strength, cutoff, maxAccel } = params;
    const cutoff2 = cutoff * cutoff;

    // Rangement dans la grille, en recyclant les tableaux d'une image à l'autre
    for (const list of this.cells.values()) {
      list.length = 0;
      this.pool.push(list);
    }
    this.cells.clear();
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      b.ax = b.ay = b.az = 0;
      const k = cellKey(Math.floor(b.x / cutoff), Math.floor(b.y / cutoff));
      let list = this.cells.get(k);
      if (!list) {
        list = this.pool.pop() ?? [];
        this.cells.set(k, list);
      }
      list.push(i);
    }

    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      const cx = Math.floor(a.x / cutoff);
      const cy = Math.floor(a.y / cutoff);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const list = this.cells.get(cellKey(cx + ox, cy + oy));
          if (!list) continue;
          for (const j of list) {
            if (j <= i) continue; // chaque paire une seule fois
            const b = bodies[j];
            let dx = a.x - b.x;
            let dy = a.y - b.y;
            let dz = a.z - b.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= cutoff2) continue;

            let d = Math.sqrt(d2);
            if (d < 1e-3) {
              // Superposés: on choisit une direction au hasard
              const ang = Math.random() * Math.PI * 2;
              dx = Math.cos(ang); dy = Math.sin(ang); dz = 0; d = 1;
            }
            const minD = 0.5 * (a.hitRadius + b.hitRadius);
            const eff = Math.max(d, minD);
            const accel = Math.min(maxAccel, strength / (eff * eff));
            const ux = dx / d;
            const uy = dy / d;
            const uz = dz / d;
            a.ax += ux * accel; a.ay += uy * accel; a.az += uz * accel;
            b.ax -= ux * accel; b.ay -= uy * accel; b.az -= uz * accel;
          }
        }
      }
    }
  }
}
