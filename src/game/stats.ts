import { CFG } from '../config';

export type StatKey =
  | 'moveSpeed' | 'fireRate' | 'damage' | 'pickup'
  | 'extraProjectiles' | 'pierce' | 'nova' | 'homing' | 'satellite';

export interface Upgrade {
  id: string;
  name: string;
  description: string;
  stat: StatKey;
  /** Bonus additif en fraction (0.15 = +15%) pour les stats de base, nombre de niveaux pour les compétences */
  bonus: number;
}

/** Un de ces bonus est tiré au sort à chaque niveau gagné (jamais deux fois de suite le même) */
export const LEVEL_BONUSES: Upgrade[] = [
  { id: 'speed', name: 'Vol plus rapide', description: '+10% de vitesse de vol', stat: 'moveSpeed', bonus: 0.10 },
  { id: 'rate', name: 'Tir rapide', description: '+12% de cadence de tir', stat: 'fireRate', bonus: 0.12 },
  { id: 'power', name: 'Puissance', description: '+20% de dégâts', stat: 'damage', bonus: 0.20 },
  { id: 'magnet', name: 'Aimant', description: "+15% de rayon de ramassage d'XP", stat: 'pickup', bonus: 0.15 },
];

/** Compétences proposées aux autels */
export const SKILLS: Upgrade[] = [
  { id: 'multishot', name: 'Tirs multiples', description: '+1 projectile en éventail', stat: 'extraProjectiles', bonus: 1 },
  { id: 'pierce', name: 'Tirs perforants', description: 'Les tirs traversent 1 ennemi de plus', stat: 'pierce', bonus: 1 },
  {
    id: 'satellite', name: 'Satellite', stat: 'satellite', bonus: 1,
    description: 'Un satellite tourne autour du tapis et détruit les ennemis qu\'il touche (niveau +1: un satellite de plus)',
  },
  {
    id: 'nova', name: 'Nova', stat: 'nova', bonus: 1,
    description: 'Onde de choc autour du tapis (niveau +1: plus fréquente, plus large)',
  },
];

/** Bonus cumulés du joueur: les autres systèmes lisent les multiplicateurs effectifs ici */
export class Stats {
  moveSpeedBonus = 0;
  fireRateBonus = 0;
  damageBonus = 0;
  pickupBonus = 0;
  extraProjectiles = 0;
  pierce = 0;
  nova = 0;
  /** Le tir guidé n'est plus une compétence: il est actif dès le départ */
  homing = CFG.spell.baseHomingLevel;
  satellite = 0;

  apply(upgrade: Upgrade): void {
    switch (upgrade.stat) {
      case 'moveSpeed': this.moveSpeedBonus += upgrade.bonus; break;
      case 'fireRate': this.fireRateBonus += upgrade.bonus; break;
      case 'damage': this.damageBonus += upgrade.bonus; break;
      case 'pickup': this.pickupBonus += upgrade.bonus; break;
      case 'extraProjectiles': this.extraProjectiles += Math.max(1, Math.round(upgrade.bonus)); break;
      case 'pierce': this.pierce += Math.max(1, Math.round(upgrade.bonus)); break;
      case 'nova': this.nova += Math.max(1, Math.round(upgrade.bonus)); break;
      case 'homing': this.homing += Math.max(1, Math.round(upgrade.bonus)); break;
      case 'satellite': this.satellite += Math.max(1, Math.round(upgrade.bonus)); break;
    }
  }

  get speedMult(): number { return 1 + this.moveSpeedBonus; }
  get cooldownMult(): number { return 1 / (1 + this.fireRateBonus); }
  get damageMult(): number { return 1 + this.damageBonus; }
  get pickupRadius(): number { return CFG.progression.basePickupRadius * (1 + this.pickupBonus); }

  /** Un tir sur N est guidé: 5 au niveau 1, 4 au niveau 2... jusqu'à 2 */
  get homingInterval(): number { return Math.max(2, 6 - this.homing); }
}
