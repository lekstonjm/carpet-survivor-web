/**
 * Les couleurs « lumineuses » sont multipliées au-delà de 1 pour déclencher le halo de bloom.
 * Sans bloom (qualité basse), ces valeurs virent au blanc: on les plafonne.
 */
let bloomEnabled = true;

export function setBloomEnabled(enabled: boolean): void {
  bloomEnabled = enabled;
}

export function hdrBoost(nominal: number): number {
  return bloomEnabled ? nominal : Math.min(nominal, 1.3);
}
