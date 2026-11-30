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
  /** Rôle (Mottes, Silex, Granit, Magma, Magnétite) dont ce rocher est la variante de biome; absent = son id */
  role?: string;
  /** Particularité de la variante de biome */
  trait?: Trait;
}

/**
 * Particularités des rochers de la Mer:
 * - dive: plonge sous l'eau (intouchable), file et resurgit plus près
 * - school: apparaît en banc qui suit son meneur
 * - regen: se régénère s'il n'est pas achevé
 * - geyser: en explosant, projette le tapis en l'air
 * - current: tire un éclair vertical jusqu'à la mer sous lui
 */
export type Trait = 'dive' | 'school' | 'regen' | 'geyser' | 'current';

/** Un type de vague: un seul type de rocher, sa cadence et son plafond */
export interface WaveEntry {
  type: EnemyType;
  /** Secondes entre deux groupes, à pleine pression (divisée par la pression du moment) */
  interval: number;
  perInterval: number;
  /** Plafond de rochers de ce type en vie (0 = illimité), doublé pendant une déferlante */
  maxAlive: number;
  /** Les ennemis apparaissent par deux, côte à côte, et restent groupés */
  pairs?: boolean;
}

/**
 * Rythme d'une vague, répété sans fin à partir de firstWave:
 * - montée (build s): la pression part de buildFloor et monte en courbe (lente puis rapide) jusqu'à 1;
 * - déferlante (surge s): apparitions surgeBase fois plus rapides, + surgeGrowth à chaque vague (au plus surgeMax);
 * - accalmie (lull s): aucune nouvelle apparition, le temps de nettoyer et de ramasser.
 */
export interface Pacing {
  firstWave: number;
  build: number;
  surge: number;
  lull: number;
  buildFloor: number;
  surgeBase: number;
  surgeGrowth: number;
  surgeMax: number;
  /** À chaque tour complet de la rotation, les vagues sont plus denses de cette fraction */
  cycleGrowth: number;
}

export type WavePhase = 'build' | 'surge' | 'lull';

export interface WaveMoment {
  /** Numéro de la vague (0 = première); -1 avant la première */
  index: number;
  phase: WavePhase;
  /** Avancement dans la phase, 0..1 */
  progress: number;
  /** Multiplicateur de cadence d'apparition (0 pendant une accalmie) */
  intensity: number;
}

export interface Scaling {
  health: number;
  damage: number;
  speed: number;
  xp: number;
}

export interface Schedule {
  /** Une vague = un seul type de rocher, dans cet ordre, en boucle */
  rotation: WaveEntry[];
  /** Rythme des vagues: montée, déferlante, accalmie */
  pacing: Pacing;
  /** Effet de la colère: +x par point de colère au-dessus de 1 */
  hpPerAnger: number;
  damagePerAnger: number;
  speedPerAnger: number;
  xpPerAnger: number;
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

/** Les rochers de la Mer: les mêmes rôles, une autre matière et une particularité chacun */
export const PEBBLE: EnemyType = {
  ...GRUNT, id: 'pebble', role: 'grunt', name: 'Galets', color: [0.15, 0.4, 1.0], rock: 0x55636a, trait: 'dive',
  heightMin: 150, heightMax: 500,
};
export const NACRE: EnemyType = {
  ...FAST, id: 'nacre', role: 'fast', name: 'Nacre', color: [0.3, 1.0, 0.55], rock: 0xd8d0c8, trait: 'school', scale: 0.5,
};
export const CORAL: EnemyType = {
  ...TANK, id: 'coral', role: 'tank', name: 'Corail', color: [1.0, 0.35, 0.3], rock: 0xc04a3c, trait: 'regen',
};
export const GEYSER: EnemyType = {
  ...BOMBER, id: 'geyser', role: 'bomber', name: 'Geysers', color: [0.4, 0.85, 1.0], rock: 0x1f3e4c, trait: 'geyser',
  damage: 20,
};
export const PEARL: EnemyType = {
  ...ARC, id: 'pearl', role: 'arc', name: 'Perles', color: [0.85, 0.45, 1.0], rock: 0xe8e4ee, trait: 'current',
  heightMin: 300, heightMax: 800,
};

/** Variantes par biome (index du biome → rôle → rocher); le Désert garde les rochers de base */
const VARIANTS: Record<number, Record<string, EnemyType>> = {
  1: { grunt: PEBBLE, fast: NACRE, tank: CORAL, bomber: GEYSER, arc: PEARL },
};

/** Rôle d'un rocher (le sien, ou celui dont il est la variante) */
export function roleOf(type: EnemyType): string {
  return type.role ?? type.id;
}

/** Le rocher du biome `biome` qui tient le rôle de `type` (lui-même s'il n'a pas de variante). Fonction pure, testée. */
export function biomeVariant(type: EnemyType, biome: number): EnemyType {
  return VARIANTS[biome]?.[roleOf(type)] ?? type;
}

/**
 * Calendrier: une vague toutes les 60 s (33 s de montée, 12 s de déferlante, 15 s d'accalmie), chacune d'un seul
 * type de rocher, du plus simple au plus dur: Mottes, Granit, Magnétite, Magma, Silex. Puis la rotation recommence,
 * plus dense à chaque tour.
 */
/** Le Ver des profondeurs: une tête et des segments, assemblés de rochers (pas dans les vagues ordinaires) */
export const WORM_HEAD: EnemyType = {
  id: 'worm-head', name: 'Ver des profondeurs', color: [1.0, 0.3, 0.12], rock: 0x3a1c1a, hp: 45, speed: 1250, damage: 30,
  xp: 20, scale: 5.5,
};
export const WORM_BODY: EnemyType = {
  id: 'worm-body', name: 'Ver des profondeurs', color: [0.95, 0.35, 0.15], rock: 0x4a2622, hp: 6, speed: 1250, damage: 15,
  xp: 2, scale: 4,
};

/** La Pieuvre des abysses: un noyau qui flotte et huit tentacules de cubes (boss de la Mer) */
export const OCTO_CORE: EnemyType = {
  id: 'octo-core', name: 'Pieuvre des abysses', color: [1.0, 0.2, 0.75], rock: 0x2e1a3a, hp: 120, speed: 300, damage: 30,
  xp: 30, scale: 7,
};
export const OCTO_ARM: EnemyType = {
  id: 'octo-arm', name: 'Pieuvre des abysses', color: [0.45, 0.15, 0.75], rock: 0x3a2448, hp: 5, speed: 300, damage: 18,
  xp: 2, scale: 2.4,
};

export const DEFAULT_SCHEDULE: Schedule = {
  rotation: [
    { type: GRUNT, interval: 1.2, perInterval: 1, maxAlive: 0 },
    { type: TANK, interval: 3, perInterval: 1, maxAlive: 8 },
    { type: ARC, interval: 5, perInterval: 1, maxAlive: 10, pairs: true },
    { type: BOMBER, interval: 2, perInterval: 1, maxAlive: 8 },
    { type: FAST, interval: 1.4, perInterval: 1, maxAlive: 0 },
  ],
  pacing: {
    firstWave: 5,
    build: 33,
    surge: 12,
    lull: 15,
    buildFloor: 0.35,
    surgeBase: 2.6,
    surgeGrowth: 0.25,
    surgeMax: 4,
    cycleGrowth: 0.35,
  },
  hpPerAnger: 0.6,
  damagePerAnger: 0.5,
  speedPerAnger: 0.08,
  xpPerAnger: 0.42,
};

/**
 * La vague numéro `index`: une vague sur `bossEvery` est une vague de boss (boss = numéro du boss, 1, 2…);
 * les autres suivent la rotation, plus denses à chaque tour. Fonction pure, testée.
 */
export function waveAt(
  schedule: Schedule, index: number, bossEvery = 6,
): { entry: WaveEntry; cycle: number; density: number; boss: number } {
  const n = schedule.rotation.length;
  const i = Math.max(0, index);
  const boss = (i + 1) % bossEvery === 0 ? (i + 1) / bossEvery : 0;
  const regular = i - Math.floor((i + 1) / bossEvery); // vagues ordinaires déjà passées
  const cycle = Math.floor(regular / n);
  return { entry: schedule.rotation[regular % n], cycle, density: 1 + schedule.pacing.cycleGrowth * cycle, boss };
}

/** Début de la vague numéro `index`, en secondes */
export function waveStartTime(schedule: Schedule, index: number): number {
  const p = schedule.pacing;
  return p.firstWave + index * (p.build + p.surge + p.lull);
}

/** Où en est-on du rythme des vagues à l'instant `seconds` (fonction pure, testée) */
export function wavePhase(schedule: Schedule, seconds: number): WaveMoment {
  const p = schedule.pacing;
  if (seconds < p.firstWave) return { index: -1, phase: 'lull', progress: 0, intensity: 0 };
  const period = p.build + p.surge + p.lull;
  const elapsed = seconds - p.firstWave;
  const index = Math.floor(elapsed / period);
  const local = elapsed - index * period;
  if (local < p.build) {
    const progress = local / p.build;
    // Montée non linéaire: lente au début, puis de plus en plus pressante
    return { index, phase: 'build', progress, intensity: p.buildFloor + (1 - p.buildFloor) * progress * progress };
  }
  if (local < p.build + p.surge) {
    const progress = (local - p.build) / p.surge;
    return { index, phase: 'surge', progress, intensity: Math.min(p.surgeMax, p.surgeBase + p.surgeGrowth * index) };
  }
  return { index, phase: 'lull', progress: (local - p.build - p.surge) / p.lull, intensity: 0 };
}

/** Accalmie en cours: pas de nouvelle apparition */
export function isLull(schedule: Schedule, seconds: number): boolean {
  return wavePhase(schedule, seconds).phase === 'lull';
}

/** Renforcement des rochers selon la colère de la terre (1 = calme) */
export function getScaling(schedule: Schedule, anger: number): Scaling {
  const a = Math.max(0, anger - 1);
  return {
    health: 1 + schedule.hpPerAnger * a,
    damage: 1 + schedule.damagePerAnger * a,
    speed: 1 + schedule.speedPerAnger * a,
    xp: 1 + schedule.xpPerAnger * a,
  };
}

/** Colère après avoir planté une aiguille: elle baisse, sans jamais passer sous 1 */
export function calmAnger(anger: number, calm: number): number {
  return Math.max(1, anger - calm);
}

