import { BIOMES, CHAPTERS } from '../game/biomes';
import type { Game } from '../game/game';

/**
 * Menu de debug (?debug dans l'adresse, ou 5 touches sur le titre de l'écran d'accueil): sauter au début ou au boss d'un chapitre, vie infinie, tir létal,
 * barre d'XP pleine. Le jeu est en pause tant que le menu est ouvert.
 */
export function setupDebugMenu(game: Game): { setVisible: (visible: boolean) => void } {
  const button = document.createElement('button');
  button.id = 'btn-debug';
  button.textContent = 'Debug';
  document.body.appendChild(button);

  const overlay = document.createElement('div');
  overlay.id = 'overlay-debug';
  overlay.className = 'overlay hidden';
  const panel = document.createElement('div');
  panel.className = 'panel debug';
  overlay.appendChild(panel);
  document.body.appendChild(overlay);

  const close = (): void => {
    overlay.classList.add('hidden');
    game.setPaused(false);
  };

  const action = (label: string, run: () => void, disabled = false): HTMLButtonElement => {
    const b = document.createElement('button');
    b.className = 'secondary';
    b.textContent = label;
    b.disabled = disabled;
    b.addEventListener('click', run);
    return b;
  };

  const toggle = (label: string, get: () => boolean, set: (v: boolean) => void): HTMLButtonElement => {
    const b = action('', () => {
      set(!get());
      refresh();
    });
    const refresh = (): void => {
      b.textContent = `${label} : ${get() ? 'oui' : 'non'}`;
      b.classList.toggle('on', get());
    };
    refresh();
    return b;
  };

  const render = (): void => {
    panel.replaceChildren();
    const title = document.createElement('h2');
    title.textContent = 'Debug';
    panel.appendChild(title);

    CHAPTERS.forEach((chapter, i) => {
      const row = document.createElement('div');
      row.className = 'debug-row';
      const name = document.createElement('span');
      name.textContent = `${i + 1}. ${chapter.name}`;
      const ready = i < BIOMES.length;
      row.append(
        name,
        action('Début', () => { game.debugJump(i, false); close(); }, !ready),
        action(`Boss : ${chapter.boss}`, () => { game.debugJump(i, true); close(); }, !ready),
      );
      panel.appendChild(row);
    });

    const cheats = document.createElement('div');
    cheats.className = 'debug-row';
    cheats.append(
      toggle('Vie infinie', () => game.cheats.invincible, (v) => { game.cheats.invincible = v; }),
      toggle('Tir létal', () => game.cheats.lethal, (v) => { game.cheats.lethal = v; }),
      action('Barre pleine', () => { game.debugFillXp(); close(); }, game.state === 'ready'),
    );
    // Diagnostic des retours: vibration disponible? secousses réduites par l'appareil?
    const fb = game.feedback;
    const info = document.createElement('p');
    info.className = 'debug-info';
    info.textContent = `Vibration : ${fb.canVibrate ? 'disponible' : 'non prise en charge par cet appareil'}`
      + ` · Secousses : ${fb.reducedMotion ? 'atténuées (réglage « réduire les animations »)' : 'normales'}`;
    const tests = document.createElement('div');
    tests.className = 'debug-row';
    tests.append(
      action('Tester la vibration', () => fb.vibrate(400), !fb.canVibrate),
      action('Tester la secousse', () => { close(); fb.shake(1); fb.freeze(0.25); }),
    );
    panel.append(cheats, info, tests, action('Fermer', close));
  };

  button.addEventListener('click', () => {
    render();
    overlay.classList.remove('hidden');
    game.setPaused(true);
  });

  return {
    setVisible: (visible: boolean) => {
      button.style.display = visible ? '' : 'none';
      if (!visible) close();
    },
  };
}
