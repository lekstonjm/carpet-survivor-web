/** Types d'ennemis, calendrier de vagues chronométrées et montée en difficulté */

export interface EnemyType {
  id: string;
  name: string;
  /** Couleur RGB 0..1, reprise par l'ennemi et par l'indicateur de menace */
  color: [number, number, number];
  hp: number;
  speed: number;
  damage: number;
  xp: number;
  /** Taille du cube, en proportion de 100 uu */
  scale: number;
  /** Plage de hauteur d'apparition au-dessus du sol; absente = plage du spawner */
  heightMin?: number;
  heightMax?: number;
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
  hpPerMinute: number;
  damagePerMinute: number;
  speedPerMinute: number;
  xpPerMinute: number;
}

export const GRUNT: EnemyType = {
  id: 'grunt', name: 'Grunt', color: [0.9, 0.2, 0.15], hp: 1, speed: 1150, damage: 10, xp: 1, scale: 1,
};
export const FAST: EnemyType = {
  id: 'fast', name: 'Fast', color: [0.95, 0.8, 0.1], hp: 1, speed: 1900, damage: 5, xp: 1, scale: 0.6,
  heightMin: 100, heightMax: 600,
};
export const TANK: EnemyType = {
  id: 'tank', name: 'Tank', color: [0.5, 0.2, 0.8], hp: 5, speed: 720, damage: 25, xp: 5, scale: 2,
  heightMin: 800, heightMax: 1800,
};

export const BOMBER: EnemyType = {
  id: 'bomber', name: 'Bomber', color: [1.0, 0.45, 0.05], hp: 2, speed: 1250, damage: 30, xp: 2, scale: 0.9,
  heightMin: 200, heightMax: 1200, explosive: true,
};
export const ARC: EnemyType = {
  id: 'arc', name: 'Arc', color: [0.3, 0.85, 1.0], hp: 3, speed: 1000, damage: 8, xp: 2, scale: 0.8,
  heightMin: 300, heightMax: 1200, electric: true,
};

export const DEFAULT_SCHEDULE: Schedule = {
  waves: [
    { start: 5, end: 0, type: GRUNT, interval: 1.5, perInterval: 1, maxAlive: 0 },
    { start: 45, end: 0, type: FAST, interval: 3, perInterval: 1, maxAlive: 0 },
    { start: 90, end: 0, type: TANK, interval: 8, perInterval: 1, maxAlive: 3 },
    { start: 120, end: 0, type: GRUNT, interval: 4, perInterval: 3, maxAlive: 0 },
    { start: 30, end: 0, type: BOMBER, interval: 5, perInterval: 1, maxAlive: 4 },
    { start: 60, end: 0, type: ARC, interval: 10, perInterval: 1, maxAlive: 6, pairs: true },
  ],
  hpPerMinute: 0.6,
  damagePerMinute: 0.3,
  speedPerMinute: 0.05,
  xpPerMinute: 0.25,
};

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
