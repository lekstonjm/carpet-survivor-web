# Règles de jeu

Ce document décrit les règles de Carpet Survivor. Il sert de référence commune entre cette version web et la
version Unreal (`lekstonjm/carpet-survivor`): quand une règle change dans l'une, on la met à jour ici et dans l'autre.

Unités = unités Unreal (1 uu = 1 cm). Les valeurs numériques vivent dans [`src/config.ts`](../src/config.ts) et
[`src/game/waves.ts`](../src/game/waves.ts).

## Le tapis

- Vol inertiel: vitesse max 2000, accélération 2000, décélération 1500.
- Commandes: avancer/reculer, glisser, tourner, monter/descendre.
- Altitude **relative au relief**: entre 100 et 2000 au-dessus du sol (jamais sous le sol).
- 100 PV. Un contact avec un ennemi inflige ses dégâts et détruit l'ennemi (sans XP).

## Le tir

- **Automatique**, droit devant le tapis, toutes les 0,5 s. Dégâts 1, vitesse 5000, portée 6000.
- Les bonus de cadence réduisent le délai, les bonus de dégâts multiplient les dégâts.
- **Tir guidé, actif dès le départ** (ce n'est plus une compétence): un projectile supplémentaire (vert) tiré 1 fois
  sur 5, qui se corrige vers l'ennemi le plus proche devant lui.

## Progression

- Les bulles d'XP lâchées par les ennemis tués par un tir ou une nova sont aimantées dans le rayon de ramassage
  (400 de base).
- Niveau suivant: 5 XP, puis ×1,35 à chaque niveau.
- **À chaque niveau**, un bonus de base tiré au sort s'applique automatiquement (jamais deux fois de suite le même):
  - Vol plus rapide +10 % · Tir rapide +12 % · Puissance +20 % · Aimant +15 %.

## Autels et compétences

- Des autels (pilier + faisceau lumineux) sont répartis dans le monde: environ 2,5 % des chunks, jamais à moins de
  2 chunks de l'origine, positions déterministes.
- Traverser la zone d'un autel (450 uu horizontalement, quelle que soit l'altitude) ouvre un choix de 3 compétences
  parmi 4, gratuit. L'autel s'éteint après usage; « Plus tard » ne le consomme pas.
- Compétences (cumulables):
  - **Tirs multiples**: +1 projectile en éventail (10° d'écart).
  - **Tirs perforants**: les tirs traversent 1 ennemi de plus.
  - **Satellite**: une boule violette tourne autour du tapis (rayon 380, 200°/s, à son altitude) et détruit les
    ennemis qu'elle touche, qui lâchent leur XP. Niveau +1: un satellite de plus, répartis régulièrement.
  - **Nova**: onde de choc autour du tapis toutes les 4 s (niveau +1: plus fréquente de 25 %, rayon +150), dégâts
    2 × niveau × bonus de dégâts, rayon de base 700.

## Ennemis et vagues

| Type | PV | Vitesse | Dégâts | XP | Taille | Hauteur d'apparition |
|---|---|---|---|---|---|---|
| Grunt (rouge) | 1 | 650 | 10 | 1 | 1 | 200 – 1500 |
| Fast (jaune) | 1 | 1100 | 5 | 1 | 0,6 | 100 – 600 |
| Tank (violet) | 5 | 400 | 25 | 5 | 2 | 800 – 1800 |

Calendrier (secondes depuis le début):

| Dès | Ennemi | Cadence | Plafond |
|---|---|---|---|
| 5 | Grunt | 1 toutes les 1,5 s | — |
| 45 | Fast | 1 toutes les 3 s | — |
| 90 | Tank | 1 toutes les 8 s | 3 en vie |
| 120 | Grunt | 3 toutes les 4 s | — |

- **Difficulté** par minute de jeu: PV +60 %, dégâts +30 %, vitesse +5 %, XP +25 %.
- Plafond global: 40 ennemis. Chaque ennemi apparaît à une hauteur tirée au hasard au-dessus du sol.
- Apparition à 2000–4000 du joueur, dans 85 % des cas dans l'arc de ±100° devant sa direction de vol.
- **Recyclage**: un ennemi à plus de 7000 du joueur est replacé devant lui (avec ses PV), jamais détruit.

## Interface

- Chrono, difficulté, barre de PV, niveau et barre d'XP, annonce de chaque nouvelle vague.
- **Indicateur de menace**: les bords de l'écran se teintent de la couleur des ennemis proches (moins de 4000) du
  côté d'où ils viennent; le bord pulse quand la menace est très proche.

## Monde

- Terrain infini en chunks de 2048 uu (grille 8×8), relief par bruit de gradient (port de
  `UGradientNoiseHeightCalculator`). La hauteur du sol est calculée avec la même triangulation que le maillage affiché.
