import type { MoveInput } from '../game/player';

interface StickState {
  pointerId: number | null;
  originX: number;
  originY: number;
  x: number; // -1..1, droite positive
  y: number; // -1..1, haut positif
  el: HTMLElement;
  knob: HTMLElement;
}

const STICK_RADIUS = 60; // pixels de course du stick
const HAND_KEY = 'carpet-survivor-drive-hand';

const MODE_KEY = 'carpet-survivor-control-mode';

/**
 * Mode de pilotage:
 * - twin: deux sticks (gaz et direction d'un côté, glisser et altitude de l'autre)
 * - single: un seul stick, n'importe où sur l'écran; le tapis vole toujours à pleine vitesse,
 *   le stick ne règle que la direction (gauche/droite) et l'altitude (haut/bas)
 */
export type ControlMode = 'twin' | 'single';

function loadMode(): ControlMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'single' ? 'single' : 'twin';
  } catch {
    return 'twin';
  }
}

/** Côté du stick « gaz et direction » (avancer/reculer et tourner); l'autre stick glisse et règle l'altitude */
export type DriveHand = 'left' | 'right';

function loadHand(): DriveHand {
  try {
    return localStorage.getItem(HAND_KEY) === 'left' ? 'left' : 'right';
  } catch {
    return 'right';
  }
}

function createStick(parent: HTMLElement, right: boolean): StickState {
  const el = document.createElement('div');
  el.className = `stick${right ? ' right' : ''}`;
  el.style.display = 'none';
  const knob = document.createElement('div');
  knob.className = 'knob';
  el.appendChild(knob);
  parent.appendChild(el);
  return { pointerId: null, originX: 0, originY: 0, x: 0, y: 0, el, knob };
}

/**
 * Commandes: deux sticks virtuels flottants, un par moitié d'écran. L'un fait avancer/reculer et tourner
 * (gaz et direction), l'autre glisser et monter/descendre; le côté du premier se règle (droitier par défaut).
 * Le clavier fonctionne en même temps sur ordinateur.
 */
export class Input {
  private readonly left: StickState;
  private readonly right: StickState;
  private readonly keys = new Set<string>();
  /** Côté du stick gaz et direction, mémorisé d'une partie à l'autre */
  private hand: DriveHand = loadHand();

  private controlMode: ControlMode = loadMode();

  get mode(): ControlMode { return this.controlMode; }

  set mode(mode: ControlMode) {
    this.controlMode = mode;
    this.releaseAll();
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      // stockage indisponible: le réglage vaut pour cette session
    }
  }

  get driveHand(): DriveHand { return this.hand; }

  set driveHand(hand: DriveHand) {
    this.hand = hand;
    try {
      localStorage.setItem(HAND_KEY, hand);
    } catch {
      // stockage indisponible (navigation privée): le réglage vaut pour cette session
    }
  }

  constructor(private readonly surface: HTMLElement) {
    this.left = createStick(surface, false);
    this.right = createStick(surface, true);

    surface.addEventListener('pointerdown', (e) => this.onDown(e));
    surface.addEventListener('pointermove', (e) => this.onMove(e));
    surface.addEventListener('pointerup', (e) => this.onUp(e));
    surface.addEventListener('pointercancel', (e) => this.onUp(e));
    surface.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.releaseAll());
  }

  private stickAt(clientX: number): StickState {
    // Un seul stick: il apparaît là où on pose le doigt, sur tout l'écran
    if (this.controlMode === 'single') return this.right;
    const rect = this.surface.getBoundingClientRect();
    return clientX - rect.left < rect.width / 2 ? this.left : this.right;
  }

  private onDown(e: PointerEvent): void {
    const stick = this.stickAt(e.clientX);
    if (stick.pointerId !== null) return;
    stick.pointerId = e.pointerId;
    stick.originX = e.clientX;
    stick.originY = e.clientY;
    stick.x = 0;
    stick.y = 0;
    const rect = this.surface.getBoundingClientRect();
    stick.el.style.left = `${e.clientX - rect.left}px`;
    stick.el.style.top = `${e.clientY - rect.top}px`;
    stick.el.style.display = 'block';
    stick.knob.style.transform = 'translate(0, 0)';
    this.surface.setPointerCapture?.(e.pointerId);
  }

  private onMove(e: PointerEvent): void {
    for (const stick of [this.left, this.right]) {
      if (stick.pointerId !== e.pointerId) continue;
      let dx = e.clientX - stick.originX;
      let dy = e.clientY - stick.originY;
      const len = Math.hypot(dx, dy);
      if (len > STICK_RADIUS) {
        dx = (dx / len) * STICK_RADIUS;
        dy = (dy / len) * STICK_RADIUS;
      }
      stick.x = dx / STICK_RADIUS;
      stick.y = -dy / STICK_RADIUS;
      stick.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    }
  }

  private onUp(e: PointerEvent): void {
    for (const stick of [this.left, this.right]) {
      if (stick.pointerId !== e.pointerId) continue;
      stick.pointerId = null;
      stick.x = 0;
      stick.y = 0;
      stick.el.style.display = 'none';
    }
  }

  releaseAll(): void {
    for (const stick of [this.left, this.right]) {
      stick.pointerId = null;
      stick.x = 0;
      stick.y = 0;
      stick.el.style.display = 'none';
    }
    this.keys.clear();
  }

  private axis(positive: string[], negative: string[]): number {
    const p = positive.some((k) => this.keys.has(k));
    const n = negative.some((k) => this.keys.has(k));
    return (p ? 1 : 0) - (n ? 1 : 0);
  }

  /** Position physique des touches: WASD fonctionne aussi sur AZERTY (ZQSD) */
  read(): MoveInput {
    const clamp1 = (v: number): number => Math.max(-1, Math.min(1, v));
    if (this.controlMode === 'single') {
      // Vitesse automatique: toujours plein gaz; le stick (ou le clavier) tourne et règle l'altitude
      return {
        forward: 1,
        strafe: 0,
        turn: clamp1(this.right.x + this.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft'])),
        rise: clamp1(this.right.y + this.axis(['KeyW', 'ArrowUp', 'Space'], ['KeyS', 'ArrowDown', 'ShiftLeft'])),
      };
    }
    // Stick de conduite: avancer/reculer et tourner (comme une voiture); l'autre: glisser et monter/descendre
    const drive = this.hand === 'right' ? this.right : this.left;
    const other = this.hand === 'right' ? this.left : this.right;
    return {
      forward: clamp1(drive.y + this.axis(['KeyW'], ['KeyS'])),
      turn: clamp1(drive.x + this.axis(['KeyD'], ['KeyA'])),
      strafe: clamp1(other.x + this.axis(['ArrowRight', 'KeyE'], ['ArrowLeft', 'KeyQ'])),
      rise: clamp1(other.y + this.axis(['ArrowUp', 'Space'], ['ArrowDown', 'ShiftLeft'])),
    };
  }
}
