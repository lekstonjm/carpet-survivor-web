import { describe, expect, it } from 'vitest';
import { CFG } from '../src/config';
import { groundHeight, noiseHeight, shrineForChunk, vertexHeight } from '../src/terrain/heightfield';
import { Progression } from '../src/game/progression';
import { satellitePositions } from '../src/game/satellites';
import { SKILLS, Stats } from '../src/game/stats';
import { DEFAULT_SCHEDULE, getScaling, isWaveActive } from '../src/game/waves';
import { mulberry32, segmentPointDistance } from '../src/math';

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

describe('progression', () => {
  it('monte de niveau avec une XP croissante et un bonus par niveau', () => {
    const p = new Progression(mulberry32(1));
    expect(p.xpToNext).toBe(5);
    expect(p.addXp(4)).toHaveLength(0);
    expect(p.addXp(1)).toHaveLength(1);
    expect(p.level).toBe(2);
    expect(p.xpToNext).toBeCloseTo(5 * 1.35, 6);
  });

  it('enchaîne plusieurs niveaux d’un coup', () => {
    const p = new Progression(mulberry32(2));
    const gained = p.addXp(30);
    expect(gained.length).toBeGreaterThanOrEqual(3);
    expect(p.level).toBe(1 + gained.length);
  });

  it('ne tire jamais deux fois de suite le même bonus', () => {
    const p = new Progression(mulberry32(3));
    let last = '';
    for (let i = 0; i < 300; i++) {
      const [bonus] = p.addXp(p.xpToNext);
      expect(bonus.id).not.toBe(last);
      last = bonus.id;
    }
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

  it('active le tir guidé dès le départ et règle sa fréquence', () => {
    const s = new Stats();
    expect(SKILLS.some((k) => k.id === 'homing')).toBe(false); // n'est plus une compétence d'autel
    expect(s.homing).toBe(1);
    expect(s.homingInterval).toBe(5);
    for (let i = 0; i < 10; i++) s.apply({ id: 'h', name: '', description: '', stat: 'homing', bonus: 1 });
    expect(s.homingInterval).toBe(2);
  });

  it('ajoute un satellite par niveau de la compétence', () => {
    const s = new Stats();
    const satellite = SKILLS.find((k) => k.id === 'satellite')!;
    expect(s.satellite).toBe(0);
    s.apply(satellite);
    s.apply(satellite);
    expect(s.satellite).toBe(2);
    expect(SKILLS).toHaveLength(4);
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
  it('monte la difficulté avec le temps', () => {
    const t0 = getScaling(DEFAULT_SCHEDULE, 0);
    const t60 = getScaling(DEFAULT_SCHEDULE, 60);
    expect(t0.health).toBe(1);
    expect(t60.health).toBeCloseTo(1.6, 6);
    expect(t60.damage).toBeCloseTo(1.3, 6);
    expect(t60.xp).toBeCloseTo(1.25, 6);
  });

  it('active les vagues selon leur plage de temps', () => {
    const [grunt, , tank] = DEFAULT_SCHEDULE.waves;
    expect(isWaveActive(grunt, 4)).toBe(false);
    expect(isWaveActive(grunt, 5)).toBe(true);
    expect(isWaveActive(tank, 89)).toBe(false);
    expect(isWaveActive(tank, 5000)).toBe(true);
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
