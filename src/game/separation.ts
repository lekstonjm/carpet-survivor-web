/**
 * Répulsion entre ennemis par impulsions: rien tant qu'ils sont à distance, puis, dès que deux ennemis passent sous
 * un seuil de distance (entre leurs surfaces), ils reçoivent chacun un grand coup de vitesse dans des directions
 * opposées. Le pilotage des ennemis amortit ensuite ce coup, ce qui donne un rebond sec plutôt qu'une poussée molle.
 *
 * Pour rester rapide, les ennemis sont rangés dans une grille horizontale dont les cases sont au moins aussi grandes
 * que le seuil le plus large: chacun ne teste que les 9 cases autour de lui, et chaque paire n'est calculée qu'une fois.
 */
export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Rayon de collision: le seuil se mesure entre les surfaces */
  hitRadius: number;
  /** Temps restant avant de pouvoir être éjecté à nouveau (évite les rebonds en rafale) */
  kickCooldown: number;
}

export interface SeparationParams {
  /** Distance entre surfaces sous laquelle l'impulsion se déclenche */
  triggerGap: number;
  /** Coup de vitesse donné à chacun des deux ennemis (uu/s), à la limite du seuil */
  impulse: number;
  /** Multiplicateur de l'impulsion quand les deux ennemis se touchent (interpolé selon la proximité) */
  closeBoost: number;
  /** Délai avant qu'un ennemi éjecté puisse l'être de nouveau (s) */
  cooldown: number;
  /** Taille des cases de la grille: au moins triggerGap + 2 × le plus grand rayon de collision */
  cellSize: number;
}

const cellKey = (cx: number, cy: number): number => ((cx & 0xffff) << 16) | (cy & 0xffff);

export class SeparationGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly pool: number[][] = [];

  /**
   * Décompte les délais, puis éjecte les paires trop proches. onKick reçoit le point de contact (pour les étincelles).
   * Renvoie le nombre d'impulsions données.
   */
  apply(
    bodies: readonly Body[], params: SeparationParams, dt: number,
    onKick?: (x: number, y: number, z: number) => void,
  ): number {
    const { triggerGap, impulse, closeBoost, cooldown, cellSize } = params;

    // Rangement dans la grille, en recyclant les tableaux d'une image à l'autre
    for (const list of this.cells.values()) {
      list.length = 0;
      this.pool.push(list);
    }
    this.cells.clear();
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.kickCooldown > 0) b.kickCooldown -= dt;
      const k = cellKey(Math.floor(b.x / cellSize), Math.floor(b.y / cellSize));
      let list = this.cells.get(k);
      if (!list) {
        list = this.pool.pop() ?? [];
        this.cells.set(k, list);
      }
      list.push(i);
    }

    let kicks = 0;
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      const cx = Math.floor(a.x / cellSize);
      const cy = Math.floor(a.y / cellSize);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const list = this.cells.get(cellKey(cx + ox, cy + oy));
          if (!list) continue;
          for (const j of list) {
            if (j <= i) continue; // chaque paire une seule fois
            const b = bodies[j];
            // Les deux viennent d'être éjectés: on les laisse s'écarter
            if (a.kickCooldown > 0 && b.kickCooldown > 0) continue;

            const contact = a.hitRadius + b.hitRadius;
            const trigger = contact + triggerGap;
            let dx = a.x - b.x;
            let dy = a.y - b.y;
            let dz = a.z - b.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= trigger * trigger) continue;

            let d = Math.sqrt(d2);
            if (d < 1e-3) {
              // Superposés: on choisit une direction horizontale au hasard
              const ang = Math.random() * Math.PI * 2;
              dx = Math.cos(ang); dy = Math.sin(ang); dz = 0; d = 1;
            }
            // Plus ils sont proches, plus le coup est fort
            const closeness = Math.min(1, Math.max(0, (trigger - d) / triggerGap));
            const kick = impulse * (1 + (closeBoost - 1) * closeness);
            const ux = dx / d;
            const uy = dy / d;
            const uz = dz / d;
            a.vx += ux * kick; a.vy += uy * kick; a.vz += uz * kick;
            b.vx -= ux * kick; b.vy -= uy * kick; b.vz -= uz * kick;
            a.kickCooldown = cooldown;
            b.kickCooldown = cooldown;
            kicks++;
            onKick?.((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
          }
        }
      }
    }
    return kicks;
  }
}
