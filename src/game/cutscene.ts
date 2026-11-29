/**
 * Cinématique d'apparition d'un boss: tout se fige (tapis, rochers, tirs, chrono), la caméra quitte le tapis pour
 * cadrer le boss qui surgit, puis revient derrière le tapis avant que le jeu reparte.
 */
export interface Vec3 { x: number; y: number; z: number }

export type CutscenePhase = 'in' | 'hold' | 'out';

/** Durée du glissement de caméra à l'aller et au retour (s) */
export const CUT_MOVE = 1.1;

/**
 * Cadrage de la cinématique: la caméra se place du côté du tapis, en retrait et en hauteur par rapport au boss,
 * et regarde le boss. Fonction pure, testée.
 */
export function cinematicPose(focus: Vec3, player: Vec3, distance = 2600, height = 1100): { pos: Vec3; target: Vec3 } {
  let dx = player.x - focus.x;
  let dy = player.y - focus.y;
  const l = Math.hypot(dx, dy);
  if (l < 1) { dx = 1; dy = 0; } else { dx /= l; dy /= l; }
  return {
    pos: { x: focus.x + dx * distance, y: focus.y + dy * distance, z: focus.z + height },
    target: { x: focus.x, y: focus.y, z: focus.z + 350 },
  };
}

/** Poids de la caméra de cinématique (0 = caméra de jeu, 1 = cadrage du boss), adouci. Fonction pure, testée. */
export function cutsceneWeight(phase: CutscenePhase, t: number): number {
  const s = Math.min(1, Math.max(0, t / CUT_MOVE));
  const ease = s * s * (3 - 2 * s);
  if (phase === 'in') return ease;
  if (phase === 'out') return 1 - ease;
  return 1;
}

export class Cutscene {
  phase: CutscenePhase = 'in';
  t = 0;
  private elapsed = 0;
  private holdAfterDone: number;
  /** Le spectacle est terminé (le boss a fini d'apparaître): il se fige pendant que la caméra revient */
  settled = false;

  /**
   * focus: point à cadrer (peut suivre le boss); done: le spectacle est terminé (le boss a surgi);
   * maxHold: durée maximale du cadrage, au cas où.
   */
  constructor(
    readonly focus: () => Vec3, private readonly done: () => boolean, private readonly maxHold = 9,
    /** Cadrage: recul et hauteur de la caméra par rapport au point cadré (plus grands pour un gros boss) */
    readonly distance = 2600, readonly height = 1100,
    /** Temps passé sur le boss une fois son apparition terminée */
    holdAfterDone = 1.2,
  ) {
    this.holdAfterDone = holdAfterDone;
  }

  /** Avance la cinématique; renvoie false quand elle est terminée */
  update(dt: number): boolean {
    this.t += dt;
    this.elapsed += dt;
    if (this.phase === 'in' && this.t >= CUT_MOVE) {
      this.phase = 'hold';
      this.t = 0;
    } else if (this.phase === 'hold') {
      if (this.settled || this.done() || this.elapsed > this.maxHold) {
        this.settled = true;
        this.holdAfterDone -= dt;
      }
      if (this.holdAfterDone <= 0) {
        this.phase = 'out';
        this.t = 0;
      }
    } else if (this.phase === 'out' && this.t >= CUT_MOVE) {
      return false;
    }
    return true;
  }

  get weight(): number {
    return cutsceneWeight(this.phase, this.t);
  }
}
