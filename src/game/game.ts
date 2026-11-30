import * as THREE from 'three';
import { CFG, type Quality } from '../config';
import { clamp } from '../math';
import { Particles } from '../render/particles';
import type { GameRenderer } from '../render/renderer';
import { Terrain } from '../terrain/terrain';
import type { Hud } from '../ui/hud';
import type { Input } from '../ui/input';
import { EnemyManager, type Enemy } from './enemies';
import { blastCraterRadius } from '../terrain/voxel';
import { Arcs } from './arcs';
import { BIOMES } from './biomes';
import { Water } from '../render/water';
import { Feedback } from './feedback';
import { Cutscene, cinematicPose } from './cutscene';
import { Worm } from './worm';
import { Octopus } from './octopus';
import type { Boss } from './boss';
import { Debris } from './debris';
import { Orbs } from './orbs';
import { Player } from './player';
import { Progression } from './progression';
import { Projectiles } from './projectiles';
import { Satellites } from './satellites';
import { Shrines } from './shrines';
import { SHRINE_POOL, Stats, type Upgrade } from './stats';
import { calmAnger, roleOf, waveStartTime } from './waves';

export type GameState = 'ready' | 'playing' | 'shrine' | 'over' | 'paused';

const BEST_KEY = 'carpet-survivor-best';

function loadBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(seconds: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(Math.floor(seconds)));
  } catch {
    // stockage indisponible (navigation privée): on ignore
  }
}

/** Orchestre une partie: monde, entités, règles, interface */
export class Game {
  state: GameState = 'ready';
  runTime = 0;
  kills = 0;
  stats = new Stats();
  progression = new Progression();

  readonly terrain: Terrain;
  readonly player: Player;
  readonly enemies = new EnemyManager();
  readonly projectiles = new Projectiles();
  readonly satellites = new Satellites();
  readonly arcs = new Arcs();
  readonly debris = new Debris();
  /** Tremblements, arrêts sur image, vibrations */
  readonly feedback = new Feedback();
  /** Boss en cours (Ver des profondeurs) */
  boss: Boss | null = null;
  /** Cinématique en cours (apparition d'un boss): le jeu est figé, la caméra cadre le boss */
  cutscene: Cutscene | null = null;
  /** Mer (visible quand le biome en a une) */
  readonly water = new Water();
  /** Triches du menu de debug (?debug): elles survivent aux nouvelles parties */
  readonly cheats = { invincible: false, lethal: false };
  /** Biome courant, et transformation en cours vers le suivant (t < 0: attente avant qu'elle commence) */
  biomeIndex = 0;
  private biomeChange: { to: number; t: number; fromSea: number } | null = null;
  readonly orbs = new Orbs();
  readonly shrines: Shrines;
  readonly particles: Particles;

  private novaTimer = 0;
  /** Colère de la terre (« Colère x… »): renforce les rochers; monte avec le temps et les rochers tués */
  angerLevel = 1;
  /** Teinte du ciel (0..1), lissée, qui suit la colère */
  private skyAnger = 0;
  private threatTimer = 0;
  private cameraReady = false;
  private readonly cameraPos = new THREE.Vector3();
  private readonly cameraTarget = new THREE.Vector3();
  private readonly cineTarget = new THREE.Vector3();

  constructor(
    private readonly gr: GameRenderer,
    readonly hud: Hud,
    private readonly input: Input,
    quality: Quality,
  ) {
    this.terrain = new Terrain(quality.viewDistance, quality.chunkBuildsPerFrame);
    this.player = new Player(this.terrain);
    this.shrines = new Shrines(() => this);
    this.particles = new Particles(quality.maxParticles);

    this.terrain.onChunkLoaded = (cx, cy) => this.shrines.onChunkLoaded(cx, cy);
    this.terrain.onChunkUnloaded = (cx, cy) => this.shrines.onChunkUnloaded(cx, cy);

    this.enemies.onWaveStart = (wave, index) => this.hud.banner(`Vague ${index + 1} : ${wave.type.name}`, 3);
    // Terre en colère: chaque rocher s'arrache du sol, laissant un trou et une gerbe de poussière
    this.enemies.onEmerge = (x, y, scale) => {
      if (!this.terrain.voxel) return null;
      // Cratère d'impact proportionnel au rocher: rayon 1 + taille (Fast 1,6, Grunt 2, Tank 3), avec des blocs projetés
      const big = scale >= 1.5;
      const ground = this.terrain.crater(x, y, 1 + scale, 1 + Math.round(scale), (bx, by, top, color) => {
        this.debris.throwBlock(bx, by, top, x, y, color);
      });
      // Sous la mer: gerbe d'écume à la surface; à terre: poussière du biome
      const sea = this.terrain.seaLevel;
      if (ground < sea) this.particles.burst(x, y, sea + 10, [0.85, 0.95, 1], big ? 30 : 18, big ? 1200 : 900, 110, 0.9, 1.6);
      else this.particles.burst(x, y, ground + 20, this.terrain.biome.dust, big ? 26 : 16, big ? 1000 : 750, 120, 0.8, 1.2);
      return ground;
    };
    // Vague de boss: les rochers se rassemblent en boss du biome (Ver au désert, Pieuvre en mer), un seul à la fois
    this.enemies.onBossWave = (boss) => {
      if (this.boss?.alive) return;
      const current: Boss = this.biomeIndex === 1 ? new Octopus(this, boss) : new Worm(this, boss);
      this.boss = current;
      this.hud.banner(this.biomeIndex === 1 ? 'La mer bouillonne…' : 'La terre se rassemble…', 3);
      // Cinématique: on cadre le rassemblement puis la tête qui surgit, jusqu'à ce que le ver soit sorti du sol
      this.startCutscene(new Cutscene(
        () => current.framing(this),
        // Fini quand il s'est dressé au-dessus de son trou
        () => current.introDone,
        12, 2600, 1000, 1.2,
      ));
    };
    this.enemies.onPhase = (phase) => {
      if (phase === 'surge') this.hud.banner('La terre se déchaîne !', 2.5);
      else if (phase === 'lull') this.hud.banner('Accalmie : la terre reprend son souffle', 2.5);
      // Le début de vague (montée) est annoncé par onWaveStart, avec son rocher
    };

    const scene = gr.scene;
    scene.add(
      this.terrain.group, this.enemies.group, this.projectiles.mesh, this.satellites.mesh, this.arcs.mesh, this.orbs.mesh,
      this.shrines.group, this.particles.points, this.debris.mesh, this.player.object, this.water.mesh,
    );

    gr.setViewDistance(quality.viewDistance);
    this.terrain.preload(0, 0, 2);
    this.syncHud();
    this.hud.showStart(loadBest());
  }

  start(): void {
    this.state = 'playing';
  }

  /** Nouvelle partie: remet tout à zéro */
  reset(): void {
    this.terrain.clear();
    this.shrines.clear();
    this.enemies.clear();
    this.projectiles.clear();
    this.satellites.clear();
    this.arcs.clear();
    this.orbs.clear();
    this.particles.clear();
    this.debris.clear();
    this.boss = null;
    this.cutscene = null;
    this.hud.setCinematic(false);
    this.hud.setBoss(null, 0);
    this.feedback.reset();
    this.biomeIndex = 0;
    this.enemies.biome = 0;
    this.biomeChange = null;
    this.water.level = -Infinity;
    this.gr.setPalette(BIOMES[0], BIOMES[0], 1);

    this.stats = new Stats();
    this.progression = new Progression();
    this.player.reset(this.terrain);
    this.runTime = 0;
    this.kills = 0;
    this.novaTimer = 0;
    this.angerLevel = 1;
    this.skyAnger = 0;
    this.gr.setAnger(0);
    this.threatTimer = 0;
    this.cameraReady = false;

    this.hud.resetTransient();
    this.terrain.preload(0, 0, 2);
    this.syncHud();
    this.state = 'playing';
  }

  // ---------- Boucle ----------

  frame(dt: number): void {
    if (this.state === 'playing') {
      const gameDt = this.feedback.gameDelta(dt);
      if (gameDt > 0) this.simulate(gameDt);
    }
    this.hud.tick(dt);
    this.updateCamera(dt);
    this.gr.render();
  }

  private startCutscene(cut: Cutscene): void {
    this.cutscene = cut;
    this.input.releaseAll();
    this.hud.setCinematic(true);
  }

  /** Pendant une cinématique: seul le spectacle bouge (le boss, la mer, les particules, les débris) */
  private simulateCutscene(dt: number): void {
    const cut = this.cutscene!;
    // Une fois apparu, le boss se fige jusqu'à la reprise: il ne profite pas de la cinématique pour approcher
    if (this.boss && !cut.settled) {
      this.boss.update(dt, this);
      if (!this.boss.alive) this.boss = null;
    }
    this.terrain.update(this.player.x, this.player.y);
    this.water.update(dt, this.player.x, this.player.y);
    this.particles.setScale(this.gr.pointScale);
    this.particles.update(dt);
    this.debris.update(dt);
    if (!cut.update(dt)) {
      this.cutscene = null;
      this.hud.setCinematic(false);
    }
    this.syncHud();
  }

  private simulate(dt: number): void {
    if (this.cutscene) {
      this.simulateCutscene(dt);
      return;
    }
    this.runTime += dt;

    // La colère monte avec le temps (et avec chaque rocher tué, voir killEnemy)
    this.angerLevel += (CFG.anger.perMinute / 60) * dt;
    // Plus sombre pendant une déferlante, plus clair pendant une accalmie
    const phase = this.enemies.phase;
    const target = Math.min(1, Math.min(1, (this.angerLevel - 1) / 3) * (phase === 'lull' ? 0.55 : phase === 'surge' ? 1.35 : 1) + (phase === 'surge' ? 0.15 : 0));
    this.skyAnger += (target - this.skyAnger) * Math.min(1, dt * 0.6);
    this.gr.setAnger(this.skyAnger);

    this.player.update(dt, this.input.read(), this.stats, this.terrain);
    this.terrain.update(this.player.x, this.player.y);

    this.projectiles.autoFire(dt, this);
    this.projectiles.update(dt, this);
    this.enemies.update(dt, this);
    this.satellites.update(dt, this);
    if (this.boss) {
      this.boss.update(dt, this);
      if (!this.boss.alive) this.boss = null;
    }
    this.arcs.update(dt, this);
    this.orbs.update(dt, this);
    this.updateNova(dt);
    this.shrines.update(dt, this);

    this.updateBiome(dt);
    this.water.update(dt, this.player.x, this.player.y);

    this.particles.setScale(this.gr.pointScale);
    this.particles.update(dt);
    this.debris.update(dt);

    this.threatTimer += dt;
    if (this.threatTimer >= CFG.threat.refreshInterval) {
      this.threatTimer = 0;
      this.updateThreat();
    }
    this.syncHud();
  }

  private syncHud(): void {
    this.hud.setTime(this.runTime);
    this.hud.setDifficulty(this.angerLevel);
    this.hud.setBoss(this.boss?.showBar ? this.boss.name : null, this.boss?.health ?? 0);
    this.hud.setHp(this.player.hp, this.player.maxHp);
    this.hud.setLevel(this.progression.level, this.progression.percent);

    // Barre pleine: une flèche indique la balise ouverte la plus proche
    const target = this.progression.full ? this.shrines.nearestUnused(this.player.x, this.player.y) : null;
    if (target) {
      const p = this.player;
      const dx = target.x - p.x;
      const dy = target.y - p.y;
      const ahead = dx * p.forwardX + dy * p.forwardY;
      const side = dx * p.rightX + dy * p.rightY;
      this.hud.setCompass(Math.atan2(side, ahead), Math.hypot(dx, dy));
    } else {
      this.hud.setCompass(null, 0);
    }
  }

  // ---------- Événements de jeu ----------

  hitEnemy(enemy: Enemy, damage: number, x: number, y: number, z: number, color: [number, number, number]): void {
    this.particles.burst(x, y, z, color, 8, 350, 70, 0.35);
    if (enemy.takeDamage(damage)) this.killEnemy(enemy, true);
  }

  killEnemy(enemy: Enemy, dropXp: boolean): void {
    if (!enemy.alive) return;
    enemy.alive = false;
    this.kills += 1;
    // Un Granit qui tombe: petit arrêt sur image et secousse
    if (roleOf(enemy.type) === 'tank' && dropXp) {
      // C'est ta victoire: secousse franche quelle que soit la distance, et vrai arrêt sur image
      this.feedback.freeze(0.1);
      this.feedback.shake(0.4);
      this.feedback.vibrate(60);
      this.particles.burst(enemy.x, enemy.y, enemy.z, enemy.color, 30, 1300, 140, 0.7, 8);
    }

    const size = enemy.type.scale;
    this.particles.burst(enemy.x, enemy.y, enemy.z, enemy.color, 16, 600 * size, 90 * size, 0.55);
    if (dropXp) {
      this.orbs.spawn(enemy.x, enemy.y, enemy.z, enemy.xp);
      // Chaque rocher abattu attise la colère de la terre
      this.angerLevel += CFG.anger.perKill;
      // Tué par le joueur: il se soigne, davantage s'il était au contact
      const c = CFG.player;
      const p = this.player;
      const close = Math.hypot(enemy.x - p.x, enemy.y - p.y, enemy.z - p.z) <= c.closeKillRange;
      if (this.state === 'playing' && p.heal(close ? c.healCloseKill : c.healPerKill) > 0 && close) {
        this.particles.burst(p.x, p.y, p.z, [0.3, 1, 0.45], 5, 300, 40, 0.35, 5);
      }
    }
    // Un Bomber abattu explose aussi, mais sans blesser le tapis: seulement les ennemis autour
    if (enemy.type.explosive) this.explode(enemy, false);
  }

  /** Un Bomber se fait exploser (mèche ou contact): l'explosion blesse le tapis s'il est dans le rayon */
  detonate(enemy: Enemy): void {
    if (!enemy.alive) return;
    enemy.alive = false;
    this.explode(enemy, true);
  }

  private explode(enemy: Enemy, hurtsPlayer: boolean): void {
    const b = CFG.bomber;
    const geyser = enemy.type.trait === 'geyser';
    const color: [number, number, number] = geyser ? [0.6, 0.9, 1] : [1, 0.5, 0.1];
    this.particles.burst(enemy.x, enemy.y, enemy.z, color, 40, 1400, 140, 0.7, 8);
    if (geyser) this.geyserBurst(enemy, hurtsPlayer);
    this.particles.ring(enemy.x, enemy.y, enemy.z, color, 48, b.radius * 2.9, 120, 0.45);
    const blastDistance = this.distanceToPlayer(enemy.x, enemy.y, enemy.z);
    this.feedback.impact(0.7, blastDistance, 3500);
    if (blastDistance < 2000) this.feedback.vibrate(90);

    // L'onde de choc creuse le sol sous l'explosion: grand cratère au ras du sol, rien si elle a lieu trop haut
    const ground = this.terrain.heightAt(enemy.x, enemy.y);
    const craterRadius = blastCraterRadius(enemy.z - ground, b.craterRadius, b.craterReach);
    if (craterRadius > 0 && this.terrain.voxel) {
      this.terrain.crater(enemy.x, enemy.y, craterRadius, craterRadius >= 2 ? 3 : 2, (bx, by, top, c) => {
        this.debris.throwBlock(bx, by, top, enemy.x, enemy.y, c);
      });
      this.particles.burst(enemy.x, enemy.y, ground + 30, [0.85, 0.62, 0.35], 18, 900, 120, 0.8, 1.2);
    }

    const p = this.player;
    if (hurtsPlayer && Math.hypot(p.x - enemy.x, p.y - enemy.y, p.z - enemy.z) <= b.radius + p.radius) {
      this.damagePlayer(enemy.damage);
    }
    // Réaction en chaîne: les ennemis dans le rayon encaissent (et les Bombers qui meurent explosent à leur tour).
    // Ces morts-là ne lâchent pas de bulle d'XP: seuls les coups du joueur en rapportent.
    for (const other of [...this.enemies.list]) {
      if (!other.alive) continue;
      if (Math.hypot(other.x - enemy.x, other.y - enemy.y, other.z - enemy.z) <= b.radius + other.hitRadius) {
        this.particles.burst(other.x, other.y, other.z, color, 8, 350, 70, 0.35);
        if (other.takeDamage(b.enemyDamage)) this.killEnemy(other, false);
      }
    }
  }

  /**
   * Geyser (rocher de la Mer): une colonne d'eau jaillit de la surface sous lui, et le souffle projette le tapis en
   * l'air et au loin s'il est assez proche.
   */
  private geyserBurst(enemy: Enemy, hurtsPlayer: boolean): void {
    const g = CFG.geyser;
    const base = this.terrain.surfaceAt(enemy.x, enemy.y);
    for (let k = 0; k < 6; k++) {
      this.particles.burst(enemy.x, enemy.y, base + k * 220, [0.85, 0.95, 1], 14, 500 + 150 * k, 70, 0.9, 1.6);
    }
    const p = this.player;
    const dx = p.x - enemy.x;
    const dy = p.y - enemy.y;
    const d = Math.hypot(dx, dy, p.z - enemy.z);
    if (!hurtsPlayer || d > g.pushRadius) return;
    const k = 1 - d / g.pushRadius;
    const flat = Math.hypot(dx, dy) || 1;
    p.vx += (dx / flat) * g.push * k;
    p.vy += (dy / flat) * g.push * k;
    p.vz += g.lift * k;
    this.feedback.shake(0.35 * k);
  }

  /**
   * Transformation du monde vers le biome suivant: la mer monte de seaStart jusqu'à son niveau (ou redescend), le
   * ciel glisse vers celui du nouveau biome, le sol est repeint au début puis à la fin.
   */
  private updateBiome(dt: number): void {
    const change = this.biomeChange;
    if (!change) return;
    const b = CFG.biome;
    const from = BIOMES[this.biomeIndex];
    const to = BIOMES[change.to];
    const wasWaiting = change.t < 0;
    change.t += dt / b.transition;
    if (change.t < 0) return;
    if (wasWaiting) {
      this.hud.banner(to.seaLevel !== null ? 'La terre pleure… la mer monte' : `La terre se transforme…`, 3.5);
      this.terrain.repaint(to, this.terrain.seaLevel);
    }
    const t = Math.min(1, change.t);
    const ease = t * t * (3 - 2 * t);
    this.gr.setPalette(from, to, ease);
    const target = to.seaLevel ?? b.seaStart;
    const level = change.fromSea + (target - change.fromSea) * ease;
    this.terrain.seaLevel = level > b.seaStart + 1 ? level : -Infinity;
    this.water.level = this.terrain.seaLevel;
    this.shrines.liftAbove(this.terrain.seaLevel);
    this.feedback.shake(0.05 * dt * 60 * (1 - t)); // grondement pendant la transformation
    if (t >= 1) {
      this.biomeIndex = change.to;
      this.enemies.biome = change.to;
      this.biomeChange = null;
      this.terrain.repaint(to, this.terrain.seaLevel);
      this.hud.banner(`${this.biomeIndex + 1}. ${to.name}`, 3);
    }
  }

  /** Passe immédiatement au biome `index` (sans transformation): sol, mer, ciel */
  private setBiomeNow(index: number): void {
    const biome = BIOMES[index];
    this.biomeIndex = index;
    this.enemies.biome = index;
    this.biomeChange = null;
    this.terrain.seaLevel = biome.seaLevel ?? -Infinity;
    this.water.level = this.terrain.seaLevel;
    this.terrain.repaint(biome, this.terrain.seaLevel);
    this.gr.setPalette(biome, biome, 1);
    this.shrines.liftAbove(this.terrain.seaLevel);
  }

  /**
   * Debug: nouvelle partie qui démarre au début du chapitre `chapter` (0 = Désert), ou directement à sa vague de boss.
   * Le temps, la colère et le biome sont réglés comme si on y était arrivé en jouant.
   */
  debugJump(chapter: number, boss: boolean): void {
    this.reset();
    this.hud.hideOverlays();
    const every = CFG.boss.every;
    const wave = chapter * every + (boss ? every - 1 : 0);
    this.runTime = waveStartTime(this.enemies.scheduleData, wave);
    this.angerLevel = 1 + 0.75 * (this.runTime / 60);
    this.setBiomeNow(Math.min(chapter, BIOMES.length - 1));
    this.hud.banner(`${chapter + 1}. ${BIOMES[Math.min(chapter, BIOMES.length - 1)].name}`, 2.5);
    this.syncHud();
  }

  /** Debug: remplit la barre d'XP (les points d'acupuncture s'ouvrent) */
  debugFillXp(): void {
    this.collectXp(this.progression.xpToNext);
  }

  /** Debug: met en pause (menu ouvert) ou reprend */
  setPaused(paused: boolean): void {
    if (paused && this.state === 'playing') {
      this.state = 'paused';
      this.input.releaseAll();
    } else if (!paused && this.state === 'paused') {
      this.state = 'playing';
    }
  }

  /** Un boss vient de tomber: la terre s'apaise nettement */
  bossDefeated(banner = 'Le ver s\'effondre !'): void {
    // Puis le monde se transforme vers le biome suivant (s'il existe)
    if (this.biomeIndex + 1 < BIOMES.length && !this.biomeChange) {
      const start = Number.isFinite(this.terrain.seaLevel) ? this.terrain.seaLevel : CFG.biome.seaStart;
      this.biomeChange = { to: this.biomeIndex + 1, t: -CFG.biome.delay / CFG.biome.transition, fromSea: start };
    }
    this.feedback.freeze(0.25);
    this.feedback.shake(1);
    this.feedback.vibrate(300);
    this.angerLevel = calmAnger(this.angerLevel, CFG.boss.calm);
    this.hud.banner(banner, 3);
    this.hud.message(`La terre s'apaise : la colère retombe à x${this.angerLevel.toFixed(1)}`, 4);
  }

  /** Distance au tapis (pour doser les secousses des chocs lointains) */
  distanceToPlayer(x: number, y: number, z: number): number {
    return Math.hypot(x - this.player.x, y - this.player.y, z - this.player.z);
  }

  damagePlayer(amount: number): void {
    if (this.state !== 'playing') return;
    if (this.cheats.invincible) return;
    this.hud.flashHit();
    // Plus le coup est fort, plus ça secoue; les gros coups figent un instant
    this.feedback.shake(Math.min(0.7, Math.max(0.25, amount / 40)));
    this.feedback.vibrate(amount >= 20 ? 140 : 70);
    if (amount >= 20) this.feedback.freeze(0.08);
    if (this.player.takeDamage(amount)) this.gameOver();
  }

  collectXp(value: number): void {
    if (this.progression.addXp(value)) {
      this.hud.message('Barre pleine ! Les points d\'acupuncture s\'ouvrent : va y planter une aiguille', 4);
    }
  }

  private gameOver(): void {
    this.state = 'over';
    this.input.releaseAll();
    this.particles.burst(this.player.x, this.player.y, this.player.z, [1, 0.5, 0.2], 40, 900, 120, 0.9);

    const previousBest = loadBest();
    if (this.runTime > previousBest) saveBest(this.runTime);

    const m = Math.floor(this.runTime / 60);
    const s = Math.floor(this.runTime % 60);
    this.syncHud();
    this.hud.showGameOver(
      `Tenu ${m}:${String(s).padStart(2, '0')} · Niveau ${this.progression.level} · ${this.kills} ennemis`,
      () => this.reset(),
    );
  }

  /** Ouvre l'écran de choix d'une balise: une amélioration parmi trois tirées au hasard */
  openShrine(onCompleted: () => void): void {
    if (this.state !== 'playing') return;
    this.state = 'shrine';
    this.input.releaseAll();

    const pool = [...SHRINE_POOL];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const options = pool.slice(0, 3);

    this.hud.showChoices(
      'Aiguille plantée : choisis une amélioration',
      options,
      (u) => this.stats.preview(u),
      (skill: Upgrade) => {
        this.stats.apply(skill);
        this.progression.consume();
        this.player.heal(CFG.player.healOnLevel);
        // L'aiguille apaise la terre
        this.angerLevel = calmAnger(this.angerLevel, CFG.anger.needleCalm);
        if (skill.stat === 'vitality') {
          // Vitalité: PV max augmentés, et soin complet
          this.player.maxHp = CFG.player.maxHp + this.stats.bonusHp;
          this.player.hp = this.player.maxHp;
        }
        this.state = 'playing';
        this.hud.message(`Niveau ${this.progression.level} : ${skill.name} · la colère retombe à x${this.angerLevel.toFixed(1)}`, 3.5);
        onCompleted();
      },
      () => {
        // La balise reste intacte: le joueur pourra revenir
        this.state = 'playing';
      },
    );
  }

  // ---------- Compétence: nova ----------

  private updateNova(dt: number): void {
    const level = this.stats.nova;
    if (level <= 0) return;

    this.novaTimer += dt;
    const interval = CFG.nova.baseInterval / (1 + 0.25 * (level - 1));
    if (this.novaTimer < interval) return;
    this.novaTimer = 0;

    const radius = CFG.nova.baseRadius + CFG.nova.radiusPerLevel * (level - 1);
    const damage = CFG.nova.baseDamage * level * this.stats.damageMult;
    const p = this.player;

    for (const enemy of [...this.enemies.list]) {
      if (!enemy.alive) continue;
      if (Math.hypot(enemy.x - p.x, enemy.y - p.y, enemy.z - p.z) <= radius) {
        this.hitEnemy(enemy, damage, enemy.x, enemy.y, enemy.z, [0.3, 0.7, 1]);
      }
    }
    // Onde visible: anneau d'étincelles qui s'étend jusqu'à la portée de la nova
    this.particles.ring(p.x, p.y, p.z, [0.3, 0.7, 1], 56, radius * 2.9, 110, 0.5);
  }

  // ---------- Indicateur de menace sur les bords de l'écran ----------

  private updateThreat(): void {
    const t = CFG.threat;
    const p = this.player;
    const fx = p.forwardX;
    const fy = p.forwardY;
    const rx = p.rightX;
    const ry = p.rightY;

    // Pour chaque bord (haut, bas, gauche, droite): menace cumulée et somme pondérée des couleurs
    const intensity = [0, 0, 0, 0];
    const weights = [0, 0, 0, 0];
    const sums = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];

    for (const enemy of this.enemies.list) {
      if (!enemy.alive) continue;
      const dx = enemy.x - p.x;
      const dy = enemy.y - p.y;
      const dz = enemy.z - p.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist >= t.range) continue;

      const flat = Math.hypot(dx, dy);
      if (flat < 1) continue;
      const ahead = (dx * fx + dy * fy) / flat;
      const side = (dx * rx + dy * ry) / flat;
      const proximity = 1 - dist / t.range;

      const shares = [Math.max(0, ahead), Math.max(0, -ahead), Math.max(0, -side), Math.max(0, side)];
      for (let i = 0; i < 4; i++) {
        const w = proximity * shares[i];
        intensity[i] += w;
        weights[i] += w;
        sums[i][0] += enemy.color[0] * w;
        sums[i][1] += enemy.color[1] * w;
        sums[i][2] += enemy.color[2] * w;
      }
    }

    const names = ['top', 'bottom', 'left', 'right'] as const;
    for (let i = 0; i < 4; i++) {
      if (weights[i] <= 1e-6) {
        this.hud.setThreat(names[i], [1, 1, 1], 0, false);
        continue;
      }
      const alpha = clamp(intensity[i], 0, 1) * t.maxAlpha;
      this.hud.setThreat(
        names[i],
        [sums[i][0] / weights[i], sums[i][1] / weights[i], sums[i][2] / weights[i]],
        alpha,
        alpha > t.maxAlpha * t.pulseThreshold,
      );
    }
  }

  // ---------- Caméra de poursuite ----------

  private updateCamera(dt: number): void {
    const c = CFG.camera;
    const p = this.player;
    const desiredX = p.x - p.forwardX * c.distance;
    const desiredY = p.y - p.forwardY * c.distance;
    const desiredZ = p.z + c.height;

    if (!this.cameraReady) {
      this.cameraPos.set(desiredX, desiredY, desiredZ);
      this.cameraTarget.set(p.x + p.forwardX * c.lookAhead, p.y + p.forwardY * c.lookAhead, p.z);
      this.cameraReady = true;
    } else {
      const k = 1 - Math.exp(-c.lag * dt);
      this.cameraPos.x += (desiredX - this.cameraPos.x) * k;
      this.cameraPos.y += (desiredY - this.cameraPos.y) * k;
      this.cameraPos.z += (desiredZ - this.cameraPos.z) * k;
      this.cameraTarget.x += (p.x + p.forwardX * c.lookAhead - this.cameraTarget.x) * k;
      this.cameraTarget.y += (p.y + p.forwardY * c.lookAhead - this.cameraTarget.y) * k;
      this.cameraTarget.z += (p.z - this.cameraTarget.z) * k;
    }

    // La caméra reste au-dessus du relief
    const minZ = this.terrain.surfaceAt(this.cameraPos.x, this.cameraPos.y) + 140;
    if (this.cameraPos.z < minZ) this.cameraPos.z = minZ;

    const camera = this.gr.camera;
    camera.position.copy(this.cameraPos);
    if (this.cutscene) {
      // Cinématique: la caméra glisse de sa place derrière le tapis vers le cadrage du boss, et en revient
      const w = this.cutscene.weight;
      this.gr.setFogClear(w);
      const pose = cinematicPose(this.cutscene.focus(), p, this.cutscene.distance, this.cutscene.height);
      const minCineZ = this.terrain.surfaceAt(pose.pos.x, pose.pos.y) + 300;
      camera.position.lerp({ x: pose.pos.x, y: pose.pos.y, z: Math.max(pose.pos.z, minCineZ) } as never, w);
      this.cineTarget.copy(this.cameraTarget).lerp(pose.target as never, w);
      camera.lookAt(this.cineTarget);
    } else {
      camera.lookAt(this.cameraTarget);
      this.gr.setFogClear(0);
    }
    // Tremblement des chocs, dans le repère de la caméra
    const [sx, sy, roll] = this.feedback.update(dt);
    if (sx !== 0 || sy !== 0) {
      camera.translateX(sx);
      camera.translateY(sy);
      camera.rotateZ(roll);
    }
  }
}
