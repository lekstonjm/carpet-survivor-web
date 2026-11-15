# Carpet Survivor — version web / mobile

Survivor-like de tapis volant qui se joue dans le navigateur, sur téléphone comme sur ordinateur, et s'installe
comme une application (PWA). C'est le pendant web du projet Unreal
[`carpet-survivor`](https://github.com/lekstonjm/carpet-survivor): mêmes règles (voir
[`docs/GAME_RULES.md`](docs/GAME_RULES.md)), mais écrit avec Three.js pour pouvoir itérer sans compiler Unreal.

## Jouer

- **Mobile**: stick gauche = avancer / reculer / glisser, stick droit = tourner / monter / descendre. Le tapis tire
  tout seul, droit devant.
- **Clavier**: `WASD` (ou ZQSD) pour bouger, `← →` pour tourner, `↑ ↓` pour l'altitude.

Paramètres d'URL: `?q=low|medium|high` force la qualité graphique, `?debug` expose `window.__game` pour les tests.

## Développer

```bash
npm install
npm run dev        # serveur local, accessible sur le réseau (test sur téléphone)
npm run typecheck  # vérification TypeScript
npm test           # tests de la logique (terrain, progression, vagues...)
npm run build      # build de production dans dist/
npm run icons      # régénère les icônes PWA
```

Stack: TypeScript, Vite, Three.js (rendu WebGL2 avec bloom), Vitest.

## Organisation

```
src/config.ts            valeurs de jeu et réglages de qualité
src/terrain/             bruit du terrain (pur, testé) et chunks Three.js
src/game/                règles: joueur, ennemis et vagues, tirs, XP, autels, stats
src/render/              scène, caméra, bloom, particules
src/ui/                  HUD en HTML/CSS, commandes tactiles et clavier
tests/                   tests de la logique pure
docs/GAME_RULES.md       règles de jeu partagées avec la version Unreal
```

## Publication

Le workflow [`docs/ci-deploy.yml.example`](docs/ci-deploy.yml.example) (à copier dans `.github/workflows/ci-deploy.yml`; le jeton GitHub doit avoir la permission `workflow`) vérifie le typage, lance les tests et construit le
site à chaque envoi sur `main`. La publication sur GitHub Pages s'active avec la variable de dépôt
`ENABLE_PAGES=true` (et Pages réglé sur « GitHub Actions »).
