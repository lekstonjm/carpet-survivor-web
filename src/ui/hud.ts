import type { Upgrade } from '../game/stats';

const EDGES = ['top', 'bottom', 'left', 'right'] as const;
export type EdgeName = (typeof EDGES)[number];

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Élément #${id} introuvable`);
  return node as T;
}

/** Interface en HTML/CSS par-dessus le canvas: HUD, indicateur de menace, écrans de choix, début et fin */
export class Hud {
  private readonly timeEl = el('time');
  private readonly difficultyEl = el('difficulty');
  private readonly bannerEl = el('banner');
  private readonly messageEl = el('message');
  private readonly levelEl = el('level');
  private readonly xpFill = el('xp-fill');
  private readonly hpFill = el('hp-fill');
  private readonly hitFlash = el('hit-flash');
  private readonly threat = Object.fromEntries(EDGES.map((e) => [e, el(`threat-${e}`)])) as Record<EdgeName, HTMLElement>;

  private bannerTimer = 0;
  private messageTimer = 0;
  private shownSeconds = -1;
  private shownDifficulty = '';

  private readonly startOverlay = el('overlay-start');
  private readonly choiceOverlay = el('overlay-choice');
  private readonly overOverlay = el('overlay-over');

  setTime(seconds: number): void {
    const total = Math.max(0, Math.floor(seconds));
    if (total === this.shownSeconds) return;
    this.shownSeconds = total;
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    this.timeEl.textContent = `${m}:${s}`;
  }

  setDifficulty(anger: number): void {
    const text = `Colère x${anger.toFixed(1)}`;
    if (text !== this.shownDifficulty) {
      this.shownDifficulty = text;
      this.difficultyEl.textContent = text;
    }
  }

  setLevel(level: number, xpPercent: number): void {
    this.levelEl.textContent = `Niv. ${level}`;
    this.xpFill.style.width = `${(xpPercent * 100).toFixed(1)}%`;
    this.xpFill.classList.toggle('full', xpPercent >= 1);
  }

  /**
   * Flèche vers une balise: angle en radians par rapport à la direction du tapis (0 = droit devant, positif =
   * à droite), distance en uu. null la masque.
   */
  setCompass(angle: number | null, distance: number): void {
    const compass = el('compass');
    if (angle === null) {
      compass.classList.remove('show');
      return;
    }
    compass.classList.add('show');
    (compass.querySelector('.arrow') as HTMLElement).style.transform = `rotate(${angle.toFixed(3)}rad)`;
    (compass.querySelector('.dist') as HTMLElement).textContent = `Point ${Math.round(distance / 100)} m`;
  }

  /** Cinématique: bandes noires en haut et en bas, interface de jeu estompée */
  setCinematic(on: boolean): void {
    document.body.classList.toggle('cinematic', on);
  }

  /** Barre de vie du boss (null: masquée) */
  setBoss(name: string | null, fraction: number): void {
    const boss = el('boss');
    if (!name) {
      boss.classList.remove('show');
      return;
    }
    boss.classList.add('show');
    (boss.querySelector('.name') as HTMLElement).textContent = name;
    (boss.querySelector('.fill') as HTMLElement).style.width = `${(Math.max(0, Math.min(1, fraction)) * 100).toFixed(1)}%`;
  }

  setHp(hp: number, maxHp: number): void {
    this.hpFill.style.width = `${Math.max(0, (hp / maxHp) * 100).toFixed(1)}%`;
  }

  flashHit(): void {
    this.hitFlash.classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => this.hitFlash.classList.remove('on')));
  }

  /** Annonce de vague, avec fondu */
  banner(text: string, seconds = 3): void {
    this.bannerEl.textContent = text;
    this.bannerEl.classList.add('show');
    this.bannerTimer = seconds;
  }

  /** Message court au-dessus de la barre d'XP */
  message(text: string, seconds = 3.5): void {
    this.messageEl.textContent = text;
    this.messageEl.classList.add('show');
    this.messageTimer = seconds;
  }

  /** À appeler à chaque image: gère l'extinction des messages temporaires */
  tick(dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.remove('show');
    }
    if (this.messageTimer > 0) {
      this.messageTimer -= dt;
      if (this.messageTimer <= 0) this.messageEl.classList.remove('show');
    }
  }

  /** Teinte un bord de l'écran. alpha = 0 éteint le bord; pulse = menace très proche. */
  setThreat(edge: EdgeName, rgb: [number, number, number], alpha: number, pulse: boolean): void {
    const node = this.threat[edge];
    if (alpha <= 0.01) {
      node.classList.remove('on', 'pulse');
      return;
    }
    node.style.setProperty('--r', String(Math.round(rgb[0] * 255)));
    node.style.setProperty('--g', String(Math.round(rgb[1] * 255)));
    node.style.setProperty('--b', String(Math.round(rgb[2] * 255)));
    node.style.setProperty('--a', alpha.toFixed(3));
    node.classList.add('on');
    node.classList.toggle('pulse', pulse);
  }

  // ---------- Écrans ----------

  showStart(bestSeconds: number): void {
    const best = el('best');
    if (bestSeconds > 0) {
      const m = Math.floor(bestSeconds / 60);
      const s = Math.floor(bestSeconds % 60);
      best.textContent = `Meilleur temps : ${m}:${String(s).padStart(2, '0')}`;
    } else {
      best.textContent = '';
    }
    this.startOverlay.classList.remove('hidden');
  }

  onStart(handler: () => void): void {
    el('btn-start').addEventListener('click', () => {
      this.startOverlay.classList.add('hidden');
      handler();
    });
  }

  /** Écran de choix (balise). Appelle onPick avec l'amélioration choisie, ou onSkip. */
  showChoices(
    title: string, options: Upgrade[], preview: (u: Upgrade) => string,
    onPick: (u: Upgrade) => void, onSkip: () => void,
  ): void {
    el('choice-title').textContent = title;
    const list = el('choice-list');
    list.replaceChildren();

    for (const option of options) {
      const button = document.createElement('button');
      button.className = 'choice';
      const name = document.createElement('b');
      name.textContent = option.name;
      const description = document.createElement('span');
      description.textContent = option.description;
      // Effet chiffré de ce choix, par rapport à ce qu'on a déjà
      const effect = document.createElement('em');
      effect.textContent = preview(option);
      button.append(name, description, effect);
      button.addEventListener('click', () => {
        this.hideChoices();
        onPick(option);
      });
      list.appendChild(button);
    }

    const skip = el('choice-skip');
    skip.onclick = () => {
      this.hideChoices();
      onSkip();
    };
    this.choiceOverlay.classList.remove('hidden');
  }

  hideChoices(): void {
    this.choiceOverlay.classList.add('hidden');
  }

  /** Masque l'écran d'accueil et l'écran de fin (saut de chapitre du menu de debug) */
  hideOverlays(): void {
    this.startOverlay.classList.add('hidden');
    this.overOverlay.classList.add('hidden');
    this.hideChoices();
  }

  showGameOver(text: string, onRestart: () => void): void {
    el('over-stats').textContent = text;
    const button = el('btn-restart');
    button.onclick = () => {
      this.overOverlay.classList.add('hidden');
      onRestart();
    };
    this.overOverlay.classList.remove('hidden');
  }

  resetTransient(): void {
    this.bannerEl.classList.remove('show');
    this.messageEl.classList.remove('show');
    this.bannerTimer = this.messageTimer = 0;
    for (const edge of EDGES) this.setThreat(edge, [1, 1, 1], 0, false);
  }
}
