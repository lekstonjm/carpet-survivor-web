/**
 * Valeurs de jeu, reprises de la version Unreal (unités = unités Unreal, 1 uu = 1 cm).
 * Les règles sont décrites dans docs/GAME_RULES.md: toute modification ici doit y rester cohérente.
 */
export const CFG = {
  terrain: {
    chunkSize: 2048,
    resolution: 8,
    heightScale: 1500,
    shrineChance: 0.025,
    shrineMinChunkDistance: 2,
    shrineSeed: 1337,
    // Terrain cubique (par défaut; ?terrain=lisse dans l'adresse pour revenir au relief lisse)
    blockSize: 128, // taille d'un bloc: 16 × 16 colonnes par chunk
    maxWoundDepth: 4, // blocs qu'on peut arracher au plus à une même colonne
    maxRaise: 2, // blocs dont une colonne peut être relevée (bourrelets des cratères)
    maxWounds: 20000, // colonnes modifiées gardées en mémoire
    emergeTime: 0.55, // durée pendant laquelle un rocher s'arrache du sol
    craterRimChance: 0.75, // probabilité qu'une colonne du pourtour soit relevée (bourrelet)
    craterDebrisChance: 0.6, // probabilité qu'une colonne creusée projette un bloc en l'air
  },

  player: {
    maxHp: 100,
    maxSpeed: 2000,
    acceleration: 2000,
    deceleration: 1500,
    riseSpeedRatio: 0.75, // vitesse verticale par rapport à la vitesse de vol
    turnRateDeg: 110, // degrés par seconde: pente de la rotation près du centre du stick
    turnRateFullDeg: 230, // degrés par seconde stick à fond (courbe: précis au centre, virage serré à fond)
    altitudeMin: 100, // hauteur au-dessus du sol
    altitudeMax: 2000,
    radius: 90,
    tiltDeg: 15,
    startAltitude: 900,
    // Soins « à la Doom »: on se soigne en tuant, plus encore au contact
    healPerKill: 1, // PV rendus par ennemi tué par le joueur
    healCloseKill: 3, // PV rendus si l'ennemi meurt à moins de closeKillRange du tapis
    closeKillRange: 900,
    healOnLevel: 40, // PV rendus en passant de niveau à une balise
  },

  spell: {
    damage: 1,
    speed: 5000,
    cooldown: 0.5,
    range: 6000,
    visualRadius: 16,
    hitRadius: 40, // tolérance de collision, plus généreuse que la taille visible
    pierceSpreadDeg: 10, // éventail des tirs multiples
    homingSearchRadius: 4000,
    homingTurnRateDeg: 270,
  },

  nova: {
    baseInterval: 4,
    baseRadius: 700,
    radiusPerLevel: 150,
    baseDamage: 2,
  },

  satellite: {
    orbitRadius: 380, // distance horizontale au centre du tapis
    angularSpeedDeg: 200, // degrés par seconde
    hitRadius: 60, // tolérance de collision en plus du rayon de l'ennemi
    visualRadius: 38,
  },

  shrine: {
    activationRadius: 450, // distance horizontale pour toucher la balise
    defenseRange: 3500, // la balise se défend quand le tapis est plus près que ça (horizontalement)
    firstWaveDelay: 1,
    waveIntervalMin: 7,
    waveIntervalMax: 11,
    waveBaseCount: 2, // ennemis par vague = 2 + niveau du joueur
    waveMaxCount: 12,
    maxAlivePerShrine: 6, // + 2 par niveau
    novaIntervalMin: 3, // chaque balise tire sa propre cadence de nova dans cette plage
    novaIntervalMax: 7,
    novaWarning: 0.9, // clignotement avant la nova
    novaSpeed: 1600, // vitesse du front de l'onde
    novaMaxRadius: 2400,
    novaThickness: 150,
    novaDamage: 25,
  },

  progression: {
    baseXpToLevel: 5,
    xpGrowth: 1.35,
    basePickupRadius: 800,
    orbAttractSpeed: 1800,
    orbCollectDistance: 150,
    orbGravity: 2500, // les bulles tombent au sol
    orbRestHeight: 40, // hauteur de repos au-dessus du sol
    orbLifetime: 8, // secondes avant extinction (si elles ne sont pas aimantées)
  },

  spawner: {
    radiusMin: 2000,
    radiusMax: 4000,
    despawnDistance: 7000,
    forwardBias: 0.85,
    forwardHalfAngleDeg: 100,
    heightMin: 200,
    heightMax: 1500,
    maxEnemies: 60,
    minGroundClearance: 80,
    recycleInterval: 0.5,
  },

  enemyMotion: {
    // Répulsion par impulsions: sous triggerGap (entre surfaces), chaque ennemi reçoit un coup de vitesse opposé
    triggerGap: 160,
    impulse: 3000, // uu/s à la limite du seuil
    closeBoost: 2.5, // jusqu'à 2,5× quand ils se touchent
    cooldown: 0.35, // un ennemi éjecté ne peut l'être de nouveau qu'après ce délai
    cellSize: 420, // ≥ triggerGap + 2 × rayon du Tank (124)
    maxEnemySpeed: 0.92, // aucun rocher ne vole plus vite que cette fraction de la vitesse de base du tapis
    maxSpeedFactor: 5, // vitesse max (éjections comprises) en multiple de la vitesse de l'ennemi
  },

  anger: {
    // Colère de la terre (« Colère x… »): part de 1, monte avec le temps et avec les rochers tués, baisse avec les aiguilles
    perMinute: 0.45,
    perKill: 0.016, // par rocher tué par le joueur
    needleCalm: 0.75, // baisse à chaque aiguille plantée (jamais sous 1)
  },

  biome: {
    delay: 2.5, // après l'effondrement d'un boss, avant que le monde se transforme
    transition: 12, // durée de la transformation (montée de la mer, ciel)
    seaStart: -900, // la mer part d'ici (sous tous les creux) et monte jusqu'au niveau du biome
  },

  boss: {
    every: 5, // une vague sur 5 est une vague de boss: 4 vagues puis le boss, ~5 min par biome
    gatherTime: 3, // rassemblement des rochers avant que le ver surgisse
    gatherDistance: 3500, // le ver surgit à cette distance sur le côté du tapis (un peu en avant)
    segments: 12, // segments du premier ver
    segmentsPerBoss: 4, // segments en plus à chaque nouveau ver
    spacing: 280, // distance entre deux segments le long du corps (ils se chevauchent: corps continu)
    speed: 1250, // vitesse de la tête (+100 par ver)
    turnRateDeg: 75, // virage maximal de la tête (ondulation, grands arcs)
    surfaceTime: 7, // durée en surface avant de replonger
    underTime: 2.2, // durée sous terre avant de ressurgir
    headHp: 45, // PV de base de la tête (x colère)
    segmentHp: 6, // PV de base d'un segment (x colère)
    contactCooldown: 0.6, // délai entre deux dégâts de contact
    satelliteDps: 14, // dégâts par seconde d'un satellite sur une partie du ver (il ne l'efface pas d'un coup)
    calm: 1.0, // colère apaisée quand le ver s'effondre
  },

  waves: {
    openingBurst: 3, // groupes lâchés d'un coup quand une vague démarre
  },

  bomber: {
    fuseRange: 500, // s'amorce à cette distance du tapis
    fuseTime: 0.7, // clignote puis explose
    radius: 550, // rayon de l'explosion
    enemyDamage: 6, // dégâts aux autres ennemis (réaction en chaîne entre Bombers)
    craterRadius: 3.2, // rayon (en blocs) du cratère creusé par une explosion au ras du sol
    craterReach: 1500, // au-delà de cette hauteur au-dessus du sol, l'explosion ne creuse plus
  },

  geyser: {
    pushRadius: 1100, // le souffle d'un Geyser projette le tapis jusqu'à cette distance
    push: 2600, // vitesse donnée au tapis, à l'opposé du Geyser (au centre)
    lift: 2200, // vitesse vers le haut (au centre)
  },

  arc: {
    range: 1100, // deux Arcs plus proches que ça sont reliés par un arc électrique
    hitRadius: 45, // épaisseur dangereuse de l'arc, en plus du rayon du tapis
    tick: 0.25, // un choc toutes les 0,25 s tant que le tapis touche un arc
    cohesion: 650, // distance au-delà de laquelle un Arc se rapproche de son partenaire
    pillarHeight: 1000, // une Perle à moins de cette hauteur au-dessus de la mer y tire un éclair vertical
  },

  threat: {
    range: 4000,
    maxAlpha: 0.8,
    pulseThreshold: 0.65,
    refreshInterval: 0.08,
  },

  camera: {
    fov: 70,
    distance: 1100,
    height: 620,
    lookAhead: 700,
    lag: 6,
  },
} as const;

/** Forme du terrain: cubique par défaut, lisse avec ?terrain=lisse */
export function detectTerrainMode(): 'voxel' | 'smooth' {
  const forced = new URLSearchParams(globalThis.location?.search ?? '').get('terrain');
  return forced === 'lisse' || forced === 'smooth' ? 'smooth' : 'voxel';
}

/** Réglages qui dépendent de l'appareil */
export interface Quality {
  viewDistance: number; // en chunks
  chunkBuildsPerFrame: number;
  pixelRatioCap: number;
  bloom: boolean;
  bloomScale: number; // résolution relative du flou
  antialias: boolean;
  maxParticles: number;
}

export const QUALITY_PRESETS: Record<'low' | 'medium' | 'high', Quality> = {
  low: {
    viewDistance: 4, chunkBuildsPerFrame: 1, pixelRatioCap: 1, bloom: false, bloomScale: 0.5,
    antialias: false, maxParticles: 600,
  },
  medium: {
    viewDistance: 5, chunkBuildsPerFrame: 1, pixelRatioCap: 1.5, bloom: true, bloomScale: 0.5,
    antialias: false, maxParticles: 1200,
  },
  high: {
    viewDistance: 7, chunkBuildsPerFrame: 2, pixelRatioCap: 2, bloom: true, bloomScale: 0.75,
    antialias: true, maxParticles: 2500,
  },
};

export function detectQuality(): Quality {
  const forced = new URLSearchParams(globalThis.location?.search ?? '').get('q');
  if (forced === 'low' || forced === 'medium' || forced === 'high') return QUALITY_PRESETS[forced];

  const mobile = typeof navigator !== 'undefined'
    && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
      || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches));
  return mobile ? QUALITY_PRESETS.medium : QUALITY_PRESETS.high;
}
