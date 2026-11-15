import { CFG } from '../config';
import { LEVEL_BONUSES, type Upgrade } from './stats';

/** XP et niveaux. Chaque niveau gagné renvoie un bonus de base tiré au sort. */
export class Progression {
  level = 1;
  xp = 0;
  private lastBonusIndex = -1;

  constructor(private readonly random: () => number = Math.random) {}

  get xpToNext(): number {
    return CFG.progression.baseXpToLevel * CFG.progression.xpGrowth ** (this.level - 1);
  }

  get percent(): number {
    return Math.min(1, Math.max(0, this.xp / this.xpToNext));
  }

  /** Ajoute de l'XP et renvoie les bonus gagnés (un par niveau franchi) */
  addXp(amount: number): Upgrade[] {
    this.xp += amount;
    const gained: Upgrade[] = [];
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level += 1;
      gained.push(this.rollBonus());
    }
    return gained;
  }

  /** Tirage au sort sans retomber deux fois de suite sur le même bonus */
  private rollBonus(): Upgrade {
    const n = LEVEL_BONUSES.length;
    let index = Math.floor(this.random() * n);
    if (n > 1 && index === this.lastBonusIndex) {
      index = (index + 1 + Math.floor(this.random() * (n - 1))) % n;
    }
    this.lastBonusIndex = index;
    return LEVEL_BONUSES[index];
  }
}
