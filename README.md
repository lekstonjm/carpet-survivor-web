# Carpet Survivor — version web / mobile

Survivor-like de tapis volant qui se joue dans le navigateur, sur téléphone comme sur ordinateur, et s'installe
comme une application (PWA). C'est le pendant web du projet Unreal
[`carpet-survivor`](https://github.com/lekstonjm/carpet-survivor): mêmes règles (voir
[`docs/GAME_RULES.md`](docs/GAME_RULES.md)), mais écrit avec Three.js pour pouvoir itérer sans compiler Unreal.

## Jouer

- **Mobile**: un stick pour avancer / reculer / tourner (à droite par défaut, réglable sur l'écran d'accueil),
  l'autre pour glisser / monter / descendre. Autre mode au choix: **1 stick, vitesse auto** (le tapis vole toujours
  à pleine vitesse, un seul stick n'importe où pour tourner et régler l'altitude). Le tapis tire tout seul, ses tirs
  sont guidés.
- **Clavier**: `W S` (ou Z S) pour avancer / reculer, `A D` (ou Q D) pour tourner, `← →` pour glisser, `↑ ↓` pour
  l'altitude.

Paramètres d'URL: `?q=low|medium|high` force la qualité graphique, `?terrain=lisse` remplace le terrain cubique par
l'ancien relief lisse, `?debug` affiche un menu de debug (aller au début ou au boss de chaque chapitre, vie infinie,
tir létal, barre d'XP pleine; le jeu est en pause tant qu'il est ouvert) et expose `window.__game` pour les tests.
Dans l'application installée (qui démarre sans paramètre), toucher 5 fois de suite le titre de l'écran d'accueil
active le menu de debug, de façon mémorisée; le même geste le désactive.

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
src/terrain/             bruit du terrain et terrain cubique (purs, testés), chunks Three.js
src/game/                règles: joueur, ennemis et vagues, tirs, XP, balises, stats
src/render/              scène, caméra, bloom, particules
src/ui/                  HUD en HTML/CSS, commandes tactiles et clavier
tests/                   tests de la logique pure
docs/GAME_RULES.md       règles de jeu partagées avec la version Unreal
```

## Publication

Le site est statique (dist/) et se déploie sur un Raspberry Pi via un exécuteur GitHub Actions auto-hébergé:
à chaque envoi sur `main`, le Pi vérifie le typage, lance les tests, construit le site et le met en ligne avec
[`scripts/deploy.sh`](scripts/deploy.sh) (bascule atomique, retour arrière possible). Mise en place complète
(workflow, dossier, nginx/Caddy, HTTPS): voir [`docs/DEPLOY_PI.md`](docs/DEPLOY_PI.md).

Il est aussi publié sur **GitHub Pages** (https://lekstonjm.github.io/carpet-survivor-web/) par le workflow
[`deploy-pages.yml`](.github/workflows/deploy-pages.yml), qui tourne sur les serveurs de GitHub à chaque envoi sur
`main` (ou à la demande): même vérification, même build. Réglage requis une fois: *Settings > Pages > Build and
deployment > Source* = « GitHub Actions ».