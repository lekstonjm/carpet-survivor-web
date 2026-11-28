import './style.css';
import { detectQuality } from './config';
import { Game } from './game/game';
import { GameRenderer } from './render/renderer';
import { setBloomEnabled } from './render/hdr';
import { Hud } from './ui/hud';
import { Input } from './ui/input';
import { setupDebugMenu } from './ui/debug';

const stage = document.getElementById('stage');
if (!stage) throw new Error('#stage introuvable');

const quality = detectQuality();
setBloomEnabled(quality.bloom);
const renderer = new GameRenderer(stage, quality);
const hud = new Hud();
const input = new Input(stage);
const game = new Game(renderer, hud, input, quality);
hud.onStart(() => {
  // Application installée ou plein écran: on verrouille le paysage (ailleurs, le navigateur refuse sans bruit)
  const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  orientation?.lock?.('landscape').catch(() => {});
  game.start();
});

// Téléphone en portrait: pause (l'écran « Tourne ton téléphone » s'affiche par-dessus, en CSS)
const portrait = matchMedia('(orientation: portrait) and (pointer: coarse)');
portrait.addEventListener('change', () => {
  if (portrait.matches) input.releaseAll();
});

// Réglages de l'écran d'accueil: mode de pilotage (2 sticks ou 1 stick à vitesse auto) et côté du gaz
const modeButton = document.getElementById('btn-mode');
const handButton = document.getElementById('btn-hand');
const helpDrive = document.getElementById('help-drive');
const helpOther = document.getElementById('help-other');
const helpKeys = document.getElementById('help-keys');
function showControls(): void {
  const single = input.mode === 'single';
  const right = input.driveHand === 'right';
  if (modeButton) modeButton.textContent = single ? 'Commandes : 1 stick, vitesse auto' : 'Commandes : 2 sticks';
  if (handButton) {
    handButton.textContent = `Gaz et direction : à ${right ? 'droite' : 'gauche'}`;
    handButton.style.display = single ? 'none' : '';
  }
  if (single) {
    if (helpDrive) helpDrive.innerHTML = '<b>Un stick</b>, n\'importe où : tourner / monter / descendre';
    if (helpOther) helpOther.innerHTML = 'Le tapis vole toujours à pleine vitesse';
    if (helpKeys) helpKeys.innerHTML = 'Clavier : <b>A D</b> ou <b>← →</b> tourner, <b>W S</b> ou <b>↑ ↓</b> altitude';
  } else {
    if (helpDrive) helpDrive.innerHTML = `<b>Stick ${right ? 'droit' : 'gauche'}</b> : avancer / reculer / tourner`;
    if (helpOther) helpOther.innerHTML = `<b>Stick ${right ? 'gauche' : 'droit'}</b> : glisser / monter / descendre`;
    if (helpKeys) helpKeys.innerHTML = 'Clavier : <b>W S</b> avancer, <b>A D</b> tourner, <b>← →</b> glisser, <b>↑ ↓</b> altitude';
  }
}
modeButton?.addEventListener('click', () => {
  input.mode = input.mode === 'single' ? 'twin' : 'single';
  showControls();
});
handButton?.addEventListener('click', () => {
  input.driveHand = input.driveHand === 'right' ? 'left' : 'right';
  showControls();
});
showControls();

// Boucle de jeu: pas de temps plafonné pour qu'un onglet en veille ne provoque pas de saut
let last = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.frame(portrait.matches ? 0 : dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Crochets de test et de debug, activés par ?debug
if (new URLSearchParams(location.search).has('debug')) {
  (window as unknown as { __game: Game }).__game = game;
  setupDebugMenu(game);
}

// PWA: le service worker rend le jeu installable et jouable hors ligne (production uniquement)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // pas bloquant: le jeu fonctionne sans
    });
  });
}
