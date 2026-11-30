import { describe, expect, it } from 'vitest';
import { CFG } from '../src/config';
import { groundHeight, noiseHeight, shrineForChunk, vertexHeight } from '../src/terrain/heightfield';
import { findArcPairs } from '../src/game/arcs';
import { CUT_MOVE, cinematicPose, cutsceneWeight } from '../src/game/cutscene';
import { BIOMES } from '../src/game/biomes';
import { impactTrauma } from '../src/game/feedback';
import { pointAlongPath } from '../src/game/worm';
import { bezier, coreDamageFactor } from '../src/game/octopus';
import { orbChaseSpeed } from '../src/game/orbs';
import { pickBehavior } from '../src/game/enemies';
import { Progression } from '../src/game/progression';
import { satellitePositions } from '../src/game/satellites';
import { SeparationGrid } from '../src/game/separation';
import { novaFrontHits, shrineWave } from '../src/game/shrines';
import { BASE_BONUSES, SHRINE_POOL, SKILLS, Stats } from '../src/game/stats';
import { ARC, BOMBER, CORAL, DEFAULT_SCHEDULE, FAST, GRUNT, PEBBLE, TANK, WORM_HEAD, biomeVariant, roleOf, calmAnger, getScaling, isLull, waveAt, wavePhase, waveStartTime } from '../src/game/waves';
import { mulberry32, segmentPointDistance } from '../src/math';
import { blastCraterRadius, columnBaseHeight, columnHeight, craterPattern, voxelGroundHeight, Wounds } from '../src/terrain/voxel';

describe('terrain', () => {
  it('est déterministe et continu entre deux chunks voisins', () => {
    expect(noiseHeight(3.25, -7.5)).toBe(noiseHeight(3.25, -7.5));
    // le sommet de bord de droite du chunk 0 est le sommet de gauche du chunk 1
    const res = CFG.terrain.resolution;
    for (let iy = 0; iy <= res; iy++) {
      expect(vertexHeight(0, 4, res, iy)).toBeCloseTo(vertexHeight(1, 4, 0, iy), 6);
    }
  });

  it('a un relief non plat et borné', () => {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < 400; i++) {
      const h = noiseHeight(i * 0.37, i * 0.21);
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
    expect(max - min).toBeGreaterThan(200);
    expect(min).toBeGreaterThan(-0.5 * CFG.terrain.heightScale);
    expect(max).toBeLessThan(1.2 * CFG.terrain.heightScale);
  });

  it('groundHeight vaut la hauteur des sommets aux nœuds du maillage', () => {
    const step = CFG.terrain.chunkSize / CFG.terrain.resolution;
    for (const [cx, cy, ix, iy] of [[0, 0, 0, 0], [2, -3, 5, 3], [-4, 1, 7, 2]]) {
      const x = cx * CFG.terrain.chunkSize + ix * step;
      const y = cy * CFG.terrain.chunkSize + iy * step;
      expect(groundHeight(x, y)).toBeCloseTo(vertexHeight(cx, cy, ix, iy), 4);
    }
  });

  it('groundHeight interpole dans le bon triangle (diagonale i10-i01)', () => {
    const size = CFG.terrain.chunkSize;
    const res = CFG.terrain.resolution;
    const step = size / res;
    const h00 = vertexHeight(1, 1, 2, 2);
    const h10 = vertexHeight(1, 1, 3, 2);
    const h01 = vertexHeight(1, 1, 2, 3);
    const h11 = vertexHeight(1, 1, 3, 3);
    const x0 = size + 2 * step;
    const y0 = size + 2 * step;
    // milieu de la diagonale i10-i01: moyenne des deux sommets de la diagonale
    expect(groundHeight(x0 + step / 2, y0 + step / 2)).toBeCloseTo((h10 + h01) / 2, 4);
    // centre du triangle (i00, i10, i01): moyenne des trois sommets
    expect(groundHeight(x0 + step / 3, y0 + step / 3)).toBeCloseTo((h00 + h10 + h01) / 3, 4);
    // centre du triangle (i10, i01, i11)
    expect(groundHeight(x0 + (2 * step) / 3, y0 + (2 * step) / 3)).toBeCloseTo((h10 + h01 + h11) / 3, 4);
  });

  it('place les autels de façon déterministe, loin de l’origine', () => {
    expect(shrineForChunk(0, 0)).toBeNull();
    expect(shrineForChunk(1, -1)).toBeNull();

    let count = 0;
    const total = 80 * 80;
    for (let cx = -40; cx < 40; cx++) {
      for (let cy = -40; cy < 40; cy++) {
        const a = shrineForChunk(cx, cy);
        expect(shrineForChunk(cx, cy)).toEqual(a);
        if (a) {
          count++;
          expect(a.x / CFG.terrain.chunkSize).toBeGreaterThanOrEqual(cx);
          expect(a.x / CFG.terrain.chunkSize).toBeLessThan(cx + 1);
        }
      }
    }
    // ~2,5 % des chunks
    expect(count / total).toBeGreaterThan(0.012);
    expect(count / total).toBeLessThan(0.04);
  });
});

describe('terrain cubique', () => {
  const b = CFG.terrain.blockSize;

  it('découpe le relief en colonnes de blocs entiers, qui suivent le relief lisse', () => {
    let levels = new Set<number>();
    for (let i = 0; i < 300; i++) {
      const h = columnBaseHeight(i * 3, -i * 2);
      expect(Math.abs(h / b - Math.round(h / b))).toBeLessThan(1e-9); // multiple d'un bloc
      levels.add(h);
      const smooth = noiseHeight(((i * 3 + 0.5) * b) / CFG.terrain.chunkSize, ((-i * 2 + 0.5) * b) / CFG.terrain.chunkSize);
      expect(Math.abs(h - smooth)).toBeLessThanOrEqual(b / 2 + 1e-6);
    }
    expect(levels.size).toBeGreaterThan(3); // un vrai relief en marches
  });

  it('donne la même hauteur partout sur le dessus d’une colonne', () => {
    const bx = 37;
    const by = -12;
    const h = columnHeight(bx, by);
    expect(voxelGroundHeight(bx * b + 1, by * b + 1)).toBe(h);
    expect(voxelGroundHeight(bx * b + b - 1, by * b + b / 2)).toBe(h);
  });

  it('creuse un bloc par arrachement, jusqu’à la profondeur maximale', () => {
    const wounds = new Wounds();
    const base = columnHeight(5, 7);
    expect(wounds.dig(5, 7)).toBe(true);
    expect(columnHeight(5, 7, wounds)).toBe(base - b);
    for (let i = 0; i < 10; i++) wounds.dig(5, 7);
    expect(columnHeight(5, 7, wounds)).toBe(base - CFG.terrain.maxWoundDepth * b);
    expect(wounds.dig(5, 7)).toBe(false);
    expect(columnHeight(6, 7, wounds)).toBe(columnHeight(6, 7)); // la voisine est intacte
    expect(wounds.depthAt(-5, -7)).toBe(0); // les coordonnées négatives ne se confondent pas
  });
});

describe('cratères', () => {
  it('creuse une cuvette pleine, plus profonde au centre, avec un bourrelet autour', () => {
    const crater = craterPattern(3, 3, 1, mulberry32(2));
    const at = new Map(crater.map(([dx, dy, d]) => [`${dx},${dy}`, d]));
    expect(at.get('0,0')).toBe(3); // centre au plus profond
    // Pleine: toutes les colonnes nettement à l'intérieur sont creusées, sans trou
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.hypot(dx, dy) <= 2.2) expect(at.get(`${dx},${dy}`)).toBeGreaterThan(0);
      }
    }
    // La profondeur diminue vers le bord
    expect(at.get('2,0')!).toBeLessThanOrEqual(at.get('1,0')!);
    // Bourrelet relevé au-delà du rayon
    expect(crater.some(([dx, dy, d]) => d === -1 && Math.hypot(dx, dy) > 3)).toBe(true);
    expect(crater.every(([dx, dy, d]) => d > 0 || Math.hypot(dx, dy) > 2.7)).toBe(true);
  });

  it('fait des cratères plus grands pour les gros rochers', () => {
    const dug = (r: number) => craterPattern(r, 1 + Math.round(r - 1), 0.75, mulberry32(5)).filter(([, , d]) => d > 0).length;
    expect(dug(1.6)).toBeGreaterThanOrEqual(5); // Fast
    expect(dug(2)).toBeGreaterThan(dug(1.6)); // Grunt
    expect(dug(3)).toBeGreaterThan(dug(2) * 1.8); // Tank
  });

  it('creuse sous une explosion de Magma, moins en altitude, pas du tout trop haut', () => {
    const { craterRadius, craterReach } = CFG.bomber;
    expect(blastCraterRadius(0, craterRadius, craterReach)).toBeCloseTo(craterRadius, 6);
    expect(blastCraterRadius(-50, craterRadius, craterReach)).toBeCloseTo(craterRadius, 6); // sous le sol: comme au ras
    expect(blastCraterRadius(500, craterRadius, craterReach)).toBeLessThan(craterRadius);
    expect(blastCraterRadius(500, craterRadius, craterReach)).toBeGreaterThan(blastCraterRadius(900, craterRadius, craterReach));
    expect(blastCraterRadius(1400, craterRadius, craterReach)).toBe(0);
  });

  it('relève et creuse le sol dans des bornes', () => {
    const wounds = new Wounds();
    const base = columnHeight(9, 9);
    expect(wounds.raise(9, 9)).toBe(true);
    expect(columnHeight(9, 9, wounds)).toBe(base + b0());
    for (let i = 0; i < 5; i++) wounds.raise(9, 9);
    expect(columnHeight(9, 9, wounds)).toBe(base + CFG.terrain.maxRaise * b0());
    for (let i = 0; i < 20; i++) wounds.dig(9, 9);
    expect(columnHeight(9, 9, wounds)).toBe(base - CFG.terrain.maxWoundDepth * b0());
  });
});

const b0 = (): number => CFG.terrain.blockSize;

describe('progression', () => {
  it('remplit la barre sans monter de niveau tout seul', () => {
    const p = new Progression();
    expect(p.xpToNext).toBe(5);
    expect(p.addXp(4)).toBe(false);
    expect(p.addXp(30)).toBe(true); // vient de se remplir
    expect(p.full).toBe(true);
    expect(p.xp).toBe(5); // plafonnée
    expect(p.level).toBe(1);
    expect(p.addXp(10)).toBe(false); // déjà pleine
  });

  it('ne passe de niveau qu’à une balise, barre pleine', () => {
    const p = new Progression();
    p.consume();
    expect(p.level).toBe(1); // barre pas pleine: rien
    p.addXp(5);
    p.consume();
    expect(p.level).toBe(2);
    expect(p.xp).toBe(0);
    expect(p.xpToNext).toBeCloseTo(5 * 1.35, 6);
  });
});

describe('stats', () => {
  it('cumule les bonus de base', () => {
    const s = new Stats();
    s.apply({ id: 'a', name: '', description: '', stat: 'damage', bonus: 0.2 });
    s.apply({ id: 'a', name: '', description: '', stat: 'damage', bonus: 0.2 });
    expect(s.damageMult).toBeCloseTo(1.4, 6);
    s.apply({ id: 'r', name: '', description: '', stat: 'fireRate', bonus: 0.25 });
    expect(s.cooldownMult).toBeCloseTo(0.8, 6);
  });

  it('propose bonus de base et compétences aux balises, sans tir guidé', () => {
    expect(SHRINE_POOL).toHaveLength(BASE_BONUSES.length + SKILLS.length);
    expect(SHRINE_POOL.some((k) => k.id === 'homing')).toBe(false);
    expect(new Set(SHRINE_POOL.map((k) => k.id)).size).toBe(SHRINE_POOL.length);
  });

  it('affiche l’effet chiffré de chaque amélioration par rapport à l’existant', () => {
    const s = new Stats();
    const power = BASE_BONUSES.find((k) => k.id === 'power')!;
    const multishot = SKILLS.find((k) => k.id === 'multishot')!;
    const vitality = BASE_BONUSES.find((k) => k.id === 'vitality')!;
    expect(s.preview(power)).toBe('aucun → +35 %');
    s.apply(power);
    expect(s.preview(power)).toBe('+35 % → +70 %');
    expect(s.damageMult).toBeCloseTo(1.35, 6);
    expect(s.preview(multishot)).toBe('Nouvelle compétence');
    s.apply(multishot);
    expect(s.preview(multishot)).toBe('Niveau 1 → 2');
    expect(s.preview(vitality)).toBe('PV max 100 → 125');
    s.apply(vitality);
    expect(s.bonusHp).toBe(25);
    expect(s.preview(vitality)).toBe('PV max 125 → 150');
  });

  it('ajoute un satellite par niveau de la compétence', () => {
    const s = new Stats();
    const satellite = SKILLS.find((k) => k.id === 'satellite')!;
    expect(s.satellite).toBe(0);
    s.apply(satellite);
    s.apply(satellite);
    expect(s.satellite).toBe(2);
  });
});

describe('balises', () => {
  it('envoie des vagues plus grosses avec le niveau, plafonnées', () => {
    expect(shrineWave(1, mulberry32(1))).toHaveLength(3);
    expect(shrineWave(5, mulberry32(1))).toHaveLength(7);
    expect(shrineWave(50, mulberry32(1))).toHaveLength(CFG.shrine.waveMaxCount);
    // pas de tank au niveau 1
    expect(shrineWave(1, mulberry32(4)).some((t) => t.id === 'tank')).toBe(false);
  });

  it('touche le tapis quand le front de la nova passe sur lui', () => {
    expect(novaFrontHits(1000, 980, 1010, 50)).toBe(true);
    expect(novaFrontHits(1000, 500, 520, 50)).toBe(false); // pas encore arrivée
    expect(novaFrontHits(1000, 1300, 1320, 50)).toBe(false); // déjà passée
    expect(novaFrontHits(1000, 900, 1100, 0)).toBe(true); // grand pas (image lente): pas de trou
  });
});

describe('ennemis', () => {
  it('ne s’éjectent que sous le seuil, avec un coup plus fort au contact', () => {
    const body = (x: number) => ({ x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hitRadius: 50, kickCooldown: 0 });
    const params = { triggerGap: 100, impulse: 1000, closeBoost: 2, cooldown: 0.3, cellSize: 400 };
    const grid = new SeparationGrid();

    const far = [body(0), body(201)]; // surfaces à 101 > seuil de 100
    expect(grid.apply(far, params, 0.016)).toBe(0);
    expect(far[0].vx).toBe(0);

    const edge = [body(0), body(199)]; // juste sous le seuil: coup de base, symétrique
    expect(grid.apply(edge, params, 0.016)).toBe(1);
    expect(edge[0].vx).toBeCloseTo(-1000 * (1 + 1 / 100), 6);
    expect(edge[1].vx).toBeCloseTo(-edge[0].vx, 6);

    const touching = [body(0), body(100)]; // surfaces en contact: coup doublé
    grid.apply(touching, params, 0.016);
    expect(touching[1].vx).toBeCloseTo(2000, 6);
  });

  it('attend la fin du délai avant de rééjecter la même paire', () => {
    const body = (x: number) => ({ x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hitRadius: 50, kickCooldown: 0 });
    const params = { triggerGap: 100, impulse: 1000, closeBoost: 2, cooldown: 0.3, cellSize: 400 };
    const grid = new SeparationGrid();
    const pair = [body(0), body(150)];
    expect(grid.apply(pair, params, 0.1)).toBe(1);
    expect(grid.apply(pair, params, 0.1)).toBe(0); // reste 0,2 s
    expect(grid.apply(pair, params, 0.1)).toBe(0); // reste 0,1 s
    expect(grid.apply(pair, params, 0.15)).toBe(1);
  });

  it('trouve les mêmes paires que le calcul de toutes les paires', () => {
    const rnd = mulberry32(9);
    const bodies = Array.from({ length: 120 }, () => ({
      x: (rnd() - 0.5) * 3000, y: (rnd() - 0.5) * 3000, z: rnd() * 300,
      vx: 0, vy: 0, vz: 0, hitRadius: 30 + rnd() * 94, kickCooldown: 0,
    }));
    const params = { ...CFG.enemyMotion };
    let expected = 0;
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < a.hitRadius + b.hitRadius + params.triggerGap) expected++;
      }
    }
    // Délai nul: chaque paire sous le seuil donne une impulsion, aucune n'est ratée par la grille
    expect(new SeparationGrid().apply(bodies, { ...params, cooldown: 0 }, 0.016)).toBe(expected);
    expect(expected).toBeGreaterThan(5);
  });

  it('varie les styles de vol', () => {
    const rnd = mulberry32(5);
    const seen = new Set(Array.from({ length: 200 }, () => pickBehavior('grunt', rnd)));
    expect(seen.size).toBe(5);
    const tanks = new Set(Array.from({ length: 200 }, () => pickBehavior('tank', rnd)));
    expect(tanks.has('orbit')).toBe(false);
  });
});

describe('ennemis spéciaux', () => {
  it('relie les Arcs proches deux à deux, pas ceux trop loin', () => {
    const p = (x: number, y = 0) => ({ x, y, z: 0 });
    expect(findArcPairs([p(0), p(500), p(5000)], 1100)).toEqual([[0, 1]]);
    expect(findArcPairs([p(0), p(500), p(900)], 1100)).toEqual([[0, 1], [0, 2], [1, 2]]);
    expect(findArcPairs([p(0)], 1100)).toEqual([]);
  });

  it('tue toujours une Motte ou un Silex d’une seule balle, quelle que soit la colère', () => {
    for (const t of [GRUNT, FAST]) {
      expect(t.fixedHp).toBe(true);
      expect(t.hp).toBeLessThanOrEqual(CFG.spell.damage);
    }
    expect(TANK.fixedHp).toBeFalsy(); // les autres rochers durcissent avec la colère
  });

  it('fait entrer Magma et Magnétite (par paires) dans le calendrier', () => {
    const arc = DEFAULT_SCHEDULE.rotation.find((w) => w.type === ARC)!;
    expect(BOMBER.explosive).toBe(true);
    expect(ARC.electric).toBe(true);
    expect(DEFAULT_SCHEDULE.rotation.some((w) => w.type === BOMBER)).toBe(true);
    expect(arc.pairs).toBe(true);
  });

  it('débloque les types dans les vagues des balises selon le niveau', () => {
    const rnd = mulberry32(3);
    const at = (level: number) => new Set(Array.from({ length: 80 }, () => shrineWave(level, rnd)).flat().map((t) => t.id));
    expect([...at(1)]).toEqual(['grunt']);
    expect(at(2).has('tank')).toBe(true);
    expect(at(2).has('bomber')).toBe(false);
    expect(at(3).has('bomber')).toBe(true);
    expect(at(3).has('fast')).toBe(false);
    expect(at(4).has('fast')).toBe(true);
  });
});

describe('bulles d’XP', () => {
  it('rattrapent toujours le tapis, même à pleine vitesse, et de plus en plus vite', () => {
    const fast = CFG.player.maxSpeed * 2; // tapis avec de gros bonus de vitesse
    expect(orbChaseSpeed(fast, 0)).toBeGreaterThan(fast);
    expect(orbChaseSpeed(fast, 1)).toBeGreaterThan(orbChaseSpeed(fast, 0));
    // Partie à 800 uu derrière un tapis qui file à pleine vitesse: rattrapée en moins d'une seconde
    let gap = 800;
    let t = 0;
    const dt = 1 / 60;
    while (gap > CFG.progression.orbCollectDistance && t < 5) {
      gap -= (orbChaseSpeed(fast, t) - fast) * dt;
      t += dt;
    }
    expect(t).toBeLessThan(1);
  });
});

describe('retours', () => {
  it('secoue fort tout près, de moins en moins avec la distance, plus du tout au-delà du rayon', () => {
    expect(impactTrauma(0.6, 0, 2800)).toBeCloseTo(0.6, 6);
    expect(impactTrauma(0.6, 1400, 2800)).toBeCloseTo(0.15, 6); // à mi-rayon: un quart
    expect(impactTrauma(0.6, 2000, 2800)).toBeLessThan(impactTrauma(0.6, 1000, 2800));
    expect(impactTrauma(0.6, 2800, 2800)).toBe(0);
    expect(impactTrauma(0.6, 9000, 2800)).toBe(0);
  });
});

describe('cinématique de boss', () => {
  it('cadre le boss depuis le côté du tapis, en retrait et en hauteur', () => {
    const { pos, target } = cinematicPose({ x: 0, y: 0, z: 100 }, { x: 5000, y: 0, z: 900 });
    expect(pos.x).toBeGreaterThan(0); // du côté du tapis
    expect(pos.x).toBeLessThan(5000); // entre le boss et le tapis
    expect(pos.z).toBeGreaterThan(100); // en hauteur
    expect(target.x).toBe(0); // regarde le boss
  });

  it('glisse doucement vers le cadrage puis en revient', () => {
    expect(cutsceneWeight('in', 0)).toBe(0);
    expect(cutsceneWeight('in', CUT_MOVE / 2)).toBeCloseTo(0.5, 6);
    expect(cutsceneWeight('in', CUT_MOVE)).toBe(1);
    expect(cutsceneWeight('hold', 3)).toBe(1);
    expect(cutsceneWeight('out', 0)).toBe(1);
    expect(cutsceneWeight('out', CUT_MOVE)).toBe(0);
  });
});

describe('satellites', () => {
  it('répartit les satellites régulièrement sur l’orbite', () => {
    const pos = satellitePositions(4, 0, 100, 200, 380);
    expect(pos).toHaveLength(4);
    for (const [x, y] of pos) expect(Math.hypot(x - 100, y - 200)).toBeCloseTo(380, 6);
    expect(pos[0][0]).toBeCloseTo(480, 6);
    expect(pos[2][0]).toBeCloseTo(-280, 6); // à l'opposé du premier
  });
});

describe('vagues', () => {
  it('renforce les rochers avec la colère, la robustesse moins que la colère elle-même', () => {
    const calm = getScaling(DEFAULT_SCHEDULE, 1);
    expect(calm).toEqual({ health: 1, damage: 1, speed: 1, xp: 1 });
    const angry = getScaling(DEFAULT_SCHEDULE, 4);
    expect(angry.health).toBeCloseTo(1 + 0.6 * 3, 6); // Colère x4: PV x2,8 (et non x4)
    expect(angry.health).toBeLessThan(4);
    expect(angry.damage).toBeCloseTo(2.5, 6);
    expect(angry.speed).toBeCloseTo(1.24, 6);
  });

  it('apaise la colère à chaque aiguille, jamais sous le calme', () => {
    expect(calmAnger(3, CFG.anger.needleCalm)).toBeCloseTo(3 - CFG.anger.needleCalm, 6);
    expect(calmAnger(1.2, CFG.anger.needleCalm)).toBe(1);
    // Une minute de combat (temps + ~50 rochers) contre une aiguille: l'aiguille compte
    const minute = CFG.anger.perMinute + 50 * CFG.anger.perKill;
    expect(CFG.anger.needleCalm).toBeGreaterThan(minute / 2);
  });

  it('plafonne la vitesse des rochers sous celle du tapis', () => {
    const fastest = FAST.speed * getScaling(DEFAULT_SCHEDULE, 10).speed;
    expect(fastest).toBeGreaterThan(CFG.player.maxSpeed); // sans plafond, le Silex finirait plus rapide que le tapis
    expect(CFG.enemyMotion.maxEnemySpeed).toBeLessThan(1);
  });

  it('fait des vagues d’un seul rocher, puis une vague de boss, puis recommence en plus dense', () => {
    const at = (i: number) => waveAt(DEFAULT_SCHEDULE, i, 6);
    expect([0, 1, 2, 3, 4].map((i) => at(i).entry.type)).toEqual([GRUNT, TANK, ARC, BOMBER, FAST]);
    expect([0, 1, 2, 3, 4].every((i) => at(i).boss === 0)).toBe(true);
    expect(at(5).boss).toBe(1); // 6e vague: premier ver
    expect([6, 7, 8, 9, 10].map((i) => at(i).entry.type)).toEqual([GRUNT, TANK, ARC, BOMBER, FAST]);
    expect(at(11).boss).toBe(2);
    expect(at(0).density).toBe(1);
    expect(at(6).density).toBeGreaterThan(1); // deuxième tour plus dense
    // Chaque vague commence par une montée, juste après une accalmie (ou le début de partie)
    for (let i = 0; i < 6; i++) {
      const t = waveStartTime(DEFAULT_SCHEDULE, i);
      expect(wavePhase(DEFAULT_SCHEDULE, t).index).toBe(i);
      expect(wavePhase(DEFAULT_SCHEDULE, t).phase).toBe('build');
      expect(isLull(DEFAULT_SCHEDULE, t - 1)).toBe(true);
    }
  });

  it('rythme d’environ 5 minutes par biome: 4 vagues puis un boss', () => {
    const p = DEFAULT_SCHEDULE.pacing;
    const period = p.build + p.surge + p.lull;
    expect(CFG.boss.every).toBe(5);
    expect(waveAt(DEFAULT_SCHEDULE, 4, CFG.boss.every).boss).toBe(1);
    expect(period * CFG.boss.every).toBeGreaterThanOrEqual(240);
    expect(period * CFG.boss.every).toBeLessThanOrEqual(330);
  });

  it('enchaîne les biomes: le désert sans eau, puis la mer qui noie les creux', () => {
    expect(BIOMES[0].id).toBe('desert');
    expect(BIOMES[0].seaLevel).toBeNull();
    expect(BIOMES[1].id).toBe('sea');
    expect(BIOMES[1].seaLevel!).toBeGreaterThan(CFG.biome.seaStart);
  });

  it('place les segments du ver le long du chemin parcouru par la tête', () => {
    const path = [{ x: 0, y: 0, z: 0 }, { x: -100, y: 0, z: 0 }, { x: -100, y: -100, z: 0 }];
    expect(pointAlongPath(path, 0)).toEqual({ x: 0, y: 0, z: 0 });
    expect(pointAlongPath(path, 50).x).toBeCloseTo(-50, 6);
    const corner = pointAlongPath(path, 150);
    expect(corner.x).toBeCloseTo(-100, 6);
    expect(corner.y).toBeCloseTo(-50, 6);
    expect(pointAlongPath(path, 1000)).toEqual({ x: -100, y: -100, z: 0 }); // au-delà: bout du chemin
  });

  it('enchaîne montée (pression croissante, non linéaire), déferlante, puis accalmie', () => {
    const p = DEFAULT_SCHEDULE.pacing;
    const at = (wave: number, local: number) => wavePhase(DEFAULT_SCHEDULE, p.firstWave + wave * (p.build + p.surge + p.lull) + local);
    const early = at(0, 1);
    const mid = at(0, p.build / 2);
    const late = at(0, p.build - 1);
    expect(early.phase).toBe('build');
    expect(early.intensity).toBeCloseTo(p.buildFloor, 1);
    // Non linéaire: à mi-montée, on est encore bien sous la moyenne des deux bouts
    expect(mid.intensity).toBeLessThan((p.buildFloor + 1) / 2);
    expect(late.intensity).toBeGreaterThan(mid.intensity);
    expect(at(0, p.build + 1).phase).toBe('surge');
    expect(at(0, p.build + 1).intensity).toBeGreaterThan(late.intensity * 2);
    expect(at(0, p.build + p.surge + 1).phase).toBe('lull');
    expect(at(0, p.build + p.surge + 1).intensity).toBe(0);
    // Les déferlantes durcissent de vague en vague, plafonnées
    expect(at(3, p.build + 1).intensity).toBeGreaterThan(at(0, p.build + 1).intensity);
    expect(at(40, p.build + 1).intensity).toBe(p.surgeMax);
    // Avant la première vague: calme
    expect(wavePhase(DEFAULT_SCHEDULE, 0).index).toBe(-1);
  });

});

describe('maths', () => {
  it('mesure la distance point-segment', () => {
    const r = segmentPointDistance(0, 0, 0, 10, 0, 0, 5, 3, 0);
    expect(r.dist).toBeCloseTo(3, 6);
    expect(r.t).toBeCloseTo(0.5, 6);
    expect(segmentPointDistance(0, 0, 0, 10, 0, 0, 20, 0, 0).dist).toBeCloseTo(10, 6);
  });
});

describe('pieuvre', () => {
  it('suit une courbe de Bézier de la base au bout', () => {
    const a = { x: 0, y: 0, z: 0 };
    const c = { x: 100, y: 0, z: 200 };
    const b = { x: 200, y: 0, z: 0 };
    expect(bezier(a, c, b, 0)).toEqual(a);
    expect(bezier(a, c, b, 1)).toEqual(b);
    expect(bezier(a, c, b, 0.5)).toEqual({ x: 100, y: 0, z: 100 });
  });

  it('le noyau est protégé tant que ses tentacules sont intacts', () => {
    expect(coreDamageFactor(1)).toBeCloseTo(0.3);
    expect(coreDamageFactor(0)).toBeCloseTo(1);
    expect(coreDamageFactor(0.5)).toBeCloseTo(0.65);
  });
});

describe('rochers par biome', () => {
  it('la Mer remplace chaque rôle par sa variante, le Désert garde les rochers de base', () => {
    expect(biomeVariant(GRUNT, 0)).toBe(GRUNT);
    expect(biomeVariant(GRUNT, 1)).toBe(PEBBLE);
    expect(biomeVariant(TANK, 1)).toBe(CORAL);
    expect(biomeVariant(PEBBLE, 1)).toBe(PEBBLE);
    for (const t of [GRUNT, FAST, TANK, BOMBER, ARC]) {
      const v = biomeVariant(t, 1);
      expect(v).not.toBe(t);
      expect(roleOf(v)).toBe(t.id);
      // Même rôle: mêmes propriétés de combat que le rocher de base (explosif, électrique)
      expect(!!v.explosive).toBe(!!t.explosive);
      expect(!!v.electric).toBe(!!t.electric);
    }
  });

  it('les boss n\'ont pas de variante', () => {
    expect(biomeVariant(WORM_HEAD, 1)).toBe(WORM_HEAD);
  });
});
