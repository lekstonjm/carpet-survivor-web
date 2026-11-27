/** Types d'ennemis, calendrier de vagues chronométrées et montée en difficulté */

export interface EnemyType {
  id: string;
  name: string;
  /** Couleur RGB 0..1 des veines lumineuses, reprise par l'indicateur de menace et les étincelles */
  color: [number, number, number];
  /** Matière du rocher (couleur de la pierre) */
  rock: number;
  hp: number;
  speed: number;
  damage: number;
  xp: number;
  /** Taille du cube, en proportion de 100 uu */
  scale: number;
  /** Plage de hauteur d'apparition au-dessus du sol; absente = plage du spawner */
  heightMin?: number;
  heightMax?: number;
  /** PV fixes: la colère ne les augmente pas (une balle tue toujours ce rocher) */
  fixedHp?: boolean;
  /** Explose (dégâts de zone) en mourant; s'amorce à l'approche du tapis */
  explosive?: boolean;
  /** Relie par un arc électrique les ennemis du même genre proches de lui */
  electric?: boolean;
}

export interface WaveEntry {
  /** Secondes depuis le début de la partie */
  start: number;
  /** 0 = jusqu'à la fin de la partie */
  end: number;
  type: EnemyType;
  interval: number;
  perInterval: number;
  /** Plafond d'ennemis de ce type en vie (0 = illimité) */
  maxAlive: number;
  /** Les ennemis apparaissent par deux, côte à côte, et restent groupés */
  pairs?: boolean;
}

export interface Scaling {
  health: number;
  damage: number;
  speed: number;
  xp: number;
}

export interface Schedule {
  waves: WaveEntry[];
  /** Accalmies [début, fin[ en secondes: aucune nouvelle apparition (les ennemis déjà là restent) */
  lulls: [number, number][];
  /** Après les vagues d'introduction: cycle sans fin d'assauts et d'accalmies, à partir de cycleStart */
  cycleStart: number;
  cycleAssault: number;
  cycleLull: number;
  hpPerMinute: number;
  damagePerMinute: number;
  speedPerMinute: number;
  xpPerMinute: number;
}

export const GRUNT: EnemyType = {
  id: 'grunt', name: 'Mottes', color: [0.9, 0.2, 0.15], rock: 0x8a5a3c, hp: 1, fixedHp: true, speed: 1150, damage: 10, xp: 1, scale: 1,
};
export const FAST: EnemyType = {
  id: 'fast', name: 'Silex', color: [0.95, 0.8, 0.1], rock: 0x5a5b62, hp: 1, fixedHp: true, speed: 1900, damage: 5, xp: 1, scale: 0.6,
  heightMin: 100, heightMax: 600,
};
export const TANK: EnemyType = {
  id: 'tank', name: 'Granit', color: [0.5, 0.2, 0.8], rock: 0x958e88, hp: 5, speed: 720, damage: 25, xp: 5, scale: 2,
  heightMin: 800, heightMax: 1800,
};

export const BOMBER: EnemyType = {
  id: 'bomber', name: 'Magma', color: [1.0, 0.45, 0.05], rock: 0x2e2622, hp: 2, speed: 1250, damage: 30, xp: 2, scale: 0.9,
  heightMin: 200, heightMax: 1200, explosive: true,
};
export const ARC: EnemyType = {
  id: 'arc', name: 'Magnétite', color: [0.3, 0.85, 1.0], rock: 0x3a4658, hp: 3, speed: 1000, damage: 8, xp: 2, scale: 0.8,
  heightMin: 300, heightMax: 1200, electric: true,
};

/**
 * Calendrier: un nouveau type d'ennemi toutes les 40 s, du plus simple au plus dur (Grunt, Tank, Arc, Bomber, Fast),
 * chaque fois précédé d'une accalmie de 10 s pour souffler et ramasser les bulles. Ensuite, cycle sans fin:
 * 30 s d'assaut avec tous les types, 10 s d'accalmie.
 */
export const DEFAULT_SCHEDULE: Schedule = {
  waves: [
    { start: 5, end: 0, type: GRUNT, interval: 1.5, perInterval: 1, maxAlive: 0 },
    { start: 45, end: 0, type: TANK, interval: 7, perInterval: 1, maxAlive: 3 },
    { start: 85, end: 0, type: ARC, interval: 10, perInterval: 1, maxAlive: 6, pairs: true },
    { start: 125, end: 0, type: BOMBER, interval: 5, perInterval: 1, maxAlive: 4 },
    { start: 165, end: 0, type: FAST, interval: 3, perInterval: 1, maxAlive: 0 },
    { start: 205, end: 0, type: GRUNT, interval: 4, perInterval: 3, maxAlive: 0 },
  ],
  lulls: [[35, 45], [75, 85], [115, 125], [155, 165], [195, 205]],
  cycleStart: 205,
  cycleAssault: 30,
  cycleLull: 10,
  hpPerMinute: 0.6,
  damagePerMinute: 0.3,
  speedPerMinute: 0.05,
  xpPerMinute: 0.25,
};

/** Accalmie en cours: pas de nouvelle apparition */
export function isLull(schedule: Schedule, seconds: number): boolean {
  for (const [from, to] of schedule.lulls) if (seconds >= from && seconds < to) return true;
  if (seconds < schedule.cycleStart) return false;
  const period = schedule.cycleAssault + schedule.cycleLull;
  return (seconds - schedule.cycleStart) % period >= schedule.cycleAssault;
}

export function getScaling(schedule: Schedule, seconds: number): Scaling {
  const minutes = Math.max(0, seconds) / 60;
  return {
    health: 1 + schedule.hpPerMinute * minutes,
    damage: 1 + schedule.damagePerMinute * minutes,
    speed: 1 + schedule.speedPerMinute * minutes,
    xp: 1 + schedule.xpPerMinute * minutes,
  };
}

export function isWaveActive(wave: WaveEntry, seconds: number): boolean {
  return seconds >= wave.start && (wave.end <= 0 || seconds < wave.end);
}
