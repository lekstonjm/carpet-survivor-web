import type { Game } from './game';

interface Point { x: number; y: number; z: number }

/** Ce que le jeu attend d'un boss (Ver des profondeurs, Pieuvre des abysses…) */
export interface Boss {
  /** Nom affiché au-dessus de sa barre de vie */
  readonly name: string;
  readonly alive: boolean;
  /** Sa barre de vie est-elle affichée? (pas pendant le rassemblement) */
  readonly showBar: boolean;
  /** PV restants du point faible, 0..1 */
  readonly health: number;
  /** Son apparition est terminée (fin du spectacle de la cinématique) */
  readonly introDone: boolean;
  /** Point à cadrer pendant la cinématique */
  framing(game: Game): Point;
  update(dt: number, game: Game): void;
}
