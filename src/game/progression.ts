import { CFG } from '../config';

/**
 * XP et niveaux. Tuer des ennemis remplit la barre d'XP, qui se bloque une fois pleine:
 * on ne monte de niveau (et on ne choisit une amélioration) qu'en touchant une balise ouverte.
 */
export class Progression {
  level = 1;
  xp = 0;

  get xpToNext(): number {
    return CFG.progression.baseXpToLevel * CFG.progression.xpGrowth ** (this.level - 1);
  }

  get percent(): number {
    return Math.min(1, Math.max(0, this.xp / this.xpToNext));
  }

  /** Barre pleine: les balises sont ouvertes */
  get full(): boolean {
    return this.xp >= this.xpToNext;
  }

  /** Ajoute de l'XP (plafonnée à la barre pleine). Renvoie true si la barre vient de se remplir. */
  addXp(amount: number): boolean {
    if (this.full) return false;
    this.xp = Math.min(this.xpToNext, this.xp + amount);
    return this.full;
  }

  /** Passage de niveau à une balise: vide la barre */
  consume(): void {
    if (!this.full) return;
    this.level += 1;
    this.xp = 0;
  }
}
