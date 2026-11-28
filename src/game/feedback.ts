/**
 * Retours physiques des chocs: tremblement de caméra (« trauma » qui s'estompe), arrêt sur image bref sur les gros
 * impacts, vibration du téléphone. Le tremblement est atténué si l'appareil demande moins d'animations.
 */

/** Trauma apporté par un choc de force `strength` (0..1) à `distance`, nul au-delà de `radius`. Fonction pure, testée. */
export function impactTrauma(strength: number, distance: number, radius: number): number {
  if (distance >= radius) return 0;
  const k = 1 - distance / radius;
  return strength * k * k;
}

const MAX_OFFSET = 150; // uu, à trauma 1
const MAX_ROLL = 0.06; // radians, à trauma 1
const DECAY = 1.6; // trauma perdu par seconde
const VIBRATE_GAP = 90; // ms minimum entre deux vibrations

export class Feedback {
  private trauma = 0;
  private freezeLeft = 0;
  private time = 0;
  private lastVibrate = 0;
  private readonly scale: number;

  constructor() {
    const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.scale = reduced ? 0.35 : 1;
  }

  /** Secousse directe (0..1, cumulable, plafonnée à 1) */
  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Choc à une position: la secousse diminue avec la distance au tapis */
  impact(strength: number, distance: number, radius: number): void {
    this.shake(impactTrauma(strength, distance, radius));
  }

  /** Arrêt sur image: le jeu se fige `seconds` (le plus long l'emporte) */
  freeze(seconds: number): void {
    this.freezeLeft = Math.max(this.freezeLeft, seconds);
  }

  /** Vibration du téléphone, si l'appareil le permet (limitée en fréquence) */
  vibrate(ms: number): void {
    const now = performance.now();
    if (now - this.lastVibrate < VIBRATE_GAP) return;
    this.lastVibrate = now;
    try {
      navigator.vibrate?.(Math.round(ms));
    } catch {
      // non disponible (ordinateur, navigateur qui refuse): sans importance
    }
  }

  /** Temps de jeu de cette image: 0 pendant un arrêt sur image */
  gameDelta(dt: number): number {
    if (this.freezeLeft > 0) {
      this.freezeLeft -= dt;
      return 0;
    }
    return dt;
  }

  /** Décalage de caméra pour cette image: [droite, haut, roulis] */
  update(dt: number): [number, number, number] {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - DECAY * dt);
    // Puissance 1,5: les petits chocs restent perceptibles, les gros dominent
    const t = this.trauma ** 1.5 * this.scale;
    if (t <= 0) return [0, 0, 0];
    // Bruit lisse: sommes de sinus à fréquences sans rapport simple
    const n = (a: number, b: number): number => Math.sin(this.time * a) * 0.6 + Math.sin(this.time * b + 1.3) * 0.4;
    return [MAX_OFFSET * t * n(47, 71), MAX_OFFSET * t * n(53, 37), MAX_ROLL * t * n(29, 61)];
  }

  /** La vibration est-elle disponible sur cet appareil? (absente sur iPhone) */
  get canVibrate(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  /** Atténuation des secousses demandée par l'appareil (réglage « réduire les animations ») */
  get reducedMotion(): boolean {
    return this.scale < 1;
  }

  reset(): void {
    this.trauma = 0;
    this.freezeLeft = 0;
  }
}
