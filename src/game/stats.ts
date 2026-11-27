import { CFG } from '../config';

export type StatKey =
  | 'moveSpeed' | 'fireRate' | 'damage' | 'pickup'
  | 'extraProjectiles' | 'pierce' | 'nova' | 'satellite' | 'vitality';

export interface Upgrade {
  id: string;
  name: string;
  description: string;
  stat: StatKey;
  /** Bonus additif en fraction (0.15 = +15%) pour les stats de base, nombre de niveaux pour les compétences */
  bonus: number;
}

/** Bonus de base, proposés aux balises avec les compétences */
export const BASE_BONUSES: Upgrade[] = [
  { id: 'speed', name: 'Vol plus rapide', description: '+15 % de vitesse de vol', stat: 'moveSpeed', bonus: 0.15 },
  { id: 'rate', name: 'Tir rapide', description: '+25 % de cadence de tir', stat: 'fireRate', bonus: 0.25 },
  { id: 'power', name: 'Puissance', description: '+35 % de dégâts, tirs plus gros', stat: 'damage', bonus: 0.35 },
  { id: 'magnet', name: 'Aimant', description: "+40 % de rayon de ramassage d'XP", stat: 'pickup', bonus: 0.40 },
  { id: 'vitality', name: 'Vitalité', description: '+25 PV max, et soigne entièrement', stat: 'vitality', bonus: 25 },
];

/** Compétences proposées aux balises */
export const SKILLS: Upgrade[] = [
  { id: 'multishot', name: 'Tirs multiples', description: '+1 projectile en éventail', stat: 'extraProjectiles', bonus: 1 },
  { id: 'pierce', name: 'Tirs perforants', description: 'Les tirs traversent 1 ennemi de plus', stat: 'pierce', bonus: 1 },
  {
    id: 'satellite', name: 'Satellite', stat: 'satellite', bonus: 1,
    description: 'Un satellite tourne autour du tapis et pulvérise les rochers qu\'il touche',
  },
  {
    id: 'nova', name: 'Nova', stat: 'nova', bonus: 1,
    description: 'Onde de choc régulière autour du tapis, plus fréquente et plus large à chaque niveau',
  },
];

/** Tout ce qu'une balise peut proposer: on en tire 3 au hasard */
export const SHRINE_POOL: Upgrade[] = [...BASE_BONUSES, ...SKILLS];

/** Bonus cumulés du joueur: les autres systèmes lisent les multiplicateurs effectifs ici */
export class Stats {
  moveSpeedBonus = 0;
  fireRateBonus = 0;
  damageBonus = 0;
  pickupBonus = 0;
  extraProjectiles = 0;
  pierce = 0;
  nova = 0;
  satellite = 0;
  /** PV max gagnés */
  bonusHp = 0;
  /** Nombre de fois que chaque amélioration a été choisie */
  private readonly picks = new Map<string, number>();

  /** Combien de fois cette amélioration a déjà été choisie */
  timesPicked(upgrade: Upgrade): number {
    return this.picks.get(upgrade.id) ?? 0;
  }

  apply(upgrade: Upgrade): void {
    this.picks.set(upgrade.id, this.timesPicked(upgrade) + 1);
    switch (upgrade.stat) {
      case 'moveSpeed': this.moveSpeedBonus += upgrade.bonus; break;
      case 'fireRate': this.fireRateBonus += upgrade.bonus; break;
      case 'damage': this.damageBonus += upgrade.bonus; break;
      case 'pickup': this.pickupBonus += upgrade.bonus; break;
      case 'extraProjectiles': this.extraProjectiles += Math.max(1, Math.round(upgrade.bonus)); break;
      case 'pierce': this.pierce += Math.max(1, Math.round(upgrade.bonus)); break;
      case 'nova': this.nova += Math.max(1, Math.round(upgrade.bonus)); break;
      case 'satellite': this.satellite += Math.max(1, Math.round(upgrade.bonus)); break;
      case 'vitality': this.bonusHp += upgrade.bonus; break;
    }
  }

  /** Ce que l'amélioration change, en clair: « +25 % → +50 % », « niveau 1 → 2 », « PV max 100 → 125 » */
  preview(upgrade: Upgrade): string {
    const pct = (v: number): string => `+${Math.round(v * 100)} %`;
    const fraction = (current: number): string => `${current > 0 ? pct(current) : 'aucun'} → ${pct(current + upgrade.bonus)}`;
    switch (upgrade.stat) {
      case 'moveSpeed': return fraction(this.moveSpeedBonus);
      case 'fireRate': return fraction(this.fireRateBonus);
      case 'damage': return fraction(this.damageBonus);
      case 'pickup': return fraction(this.pickupBonus);
      case 'vitality': {
        const max = CFG.player.maxHp + this.bonusHp;
        return `PV max ${max} → ${max + upgrade.bonus}`;
      }
      default: {
        const level = this.timesPicked(upgrade);
        return level === 0 ? 'Nouvelle compétence' : `Niveau ${level} → ${level + 1}`;
      }
    }
  }

  get speedMult(): number { return 1 + this.moveSpeedBonus; }
  get cooldownMult(): number { return 1 / (1 + this.fireRateBonus); }
  get damageMult(): number { return 1 + this.damageBonus; }
  get pickupRadius(): number { return CFG.progression.basePickupRadius * (1 + this.pickupBonus); }
}
