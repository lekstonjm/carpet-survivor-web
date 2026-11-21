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
 * Commandes: deux sticks virtuels flottants (moitié gauche = déplacement, moitié droite = direction et altitude)
 * et le clavier pour le bureau. Les deux sources sont fusionnées.
 */
export class Input {
  private readonly left: StickState;
  private readonly right: StickState;
  private readonly keys = new Set<string>();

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
    return {
      forward: clamp1(this.left.y + this.axis(['KeyW'], ['KeyS'])),
      // Stick gauche: avancer/reculer et tourner (comme une voiture); stick droit: glisser et monter/descendre
      turn: clamp1(this.left.x + this.axis(['KeyD'], ['KeyA'])),
      strafe: clamp1(this.right.x + this.axis(['ArrowRight', 'KeyE'], ['ArrowLeft', 'KeyQ'])),
      rise: clamp1(this.right.y + this.axis(['ArrowUp', 'Space'], ['ArrowDown', 'ShiftLeft'])),
    };
  }
}
