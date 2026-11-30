# Règles de jeu

Ce document décrit les règles de Carpet Survivor. Il sert de référence commune entre cette version web et la
version Unreal (`lekstonjm/carpet-survivor`): quand une règle change dans l'une, on la met à jour ici et dans l'autre.

Unités = unités Unreal (1 uu = 1 cm). Les valeurs numériques vivent dans [`src/config.ts`](../src/config.ts) et
[`src/game/waves.ts`](../src/game/waves.ts).

## Univers

- **La terre est en colère** et lance contre le joueur des rochers arrachés à son sol. Le joueur est un
  **guérisseur** sur un tapis volant: il ne la combat pas pour la détruire mais pour l'apaiser, en plantant des
  aiguilles sur ses **points d'acupuncture** (les balises).
- Les rochers (noms affichés): Grunt = **Mottes** (argile, veines rouges), Fast = **Silex** (pierre sombre, veines
  jaunes), Tank = **Granit** (pierre grise, veines violettes), Bomber = **Magma** (basalte noir, veines orange),
  Arc = **Magnétite** (pierre bleu sombre, veines cyan). Chaque rocher est un cube de sa matière, avec des veines
  lumineuses de sa couleur le long des arêtes.
- **Colère** (affichée « Colère x… », c'est la difficulté): part de x1 et **monte avec le temps** (+0,45 par minute)
  **et avec chaque rocher abattu par le joueur** (+0,016, soit environ +0,8 par minute de combat). **Chaque aiguille
  plantée l'apaise** de 0,75 (jamais sous x1): planter des aiguilles calme la partie. Le ciel, le fond et le brouillard
  virent au rouge brûlé et au pourpre quand elle monte (teinte maximale à Colère x4), s'assombrissent pendant les
  déferlantes et s'éclaircissent pendant les accalmies.
- Bannières: « La terre se soulève : *rochers* » au début d'une vague, « Accalmie : la terre reprend son souffle »,
  « La terre protège ce point ! » quand un point se défend, « La terre s'apaise… » quand une aiguille est plantée.

## Le tapis

- Vol inertiel: vitesse max 2000, accélération 2000, décélération 1500.
- Rotation en courbe: précise près du centre du stick (36°/s à 30 %, 70°/s à mi-course), virage serré stick à fond
  (230°/s).
- Commandes: un stick pour avancer/reculer et tourner (à droite par défaut, réglable sur l'écran d'accueil et
  mémorisé), l'autre pour glisser et monter/descendre.
- Mode **1 stick, vitesse auto** (au choix sur l'écran d'accueil, mémorisé): le tapis vole toujours à pleine vitesse,
  un seul stick posé n'importe où règle la direction (gauche/droite) et l'altitude (haut/bas); pas de glissement.
- Altitude **relative au relief**: entre 100 et 2000 au-dessus du sol (jamais sous le sol).
- 100 PV. Un contact avec un ennemi inflige ses dégâts et détruit l'ennemi (sans XP).
- **Soins « à la Doom »**: chaque ennemi tué par le joueur (tir, nova, satellite) rend 1 PV, et 3 PV s'il meurt à
  moins de 900 du tapis. Passer de niveau à une balise rend 40 PV. Les morts par explosion ou arc ne soignent pas.

## Le tir

- **Automatique**, toutes les 0,5 s. Dégâts 1, vitesse 5000, portée 6000.
- **Tous les tirs sont guidés**: ils partent droit devant (en éventail avec Tirs multiples) puis se corrigent vers
  l'ennemi le plus proche devant eux (270°/s, recherche à 4000).
- Les bonus de cadence réduisent le délai, les bonus de dégâts multiplient les dégâts.

## Progression

- Seuls les coups du joueur (tir, nova, satellite) font lâcher une bulle d'XP; les ennemis tués par une explosion
  ou un arc électrique n'en lâchent pas.
- Les bulles **tombent au sol** et s'y posent, puis **s'éteignent au bout de 8 s** (elles clignotent les 2,5
  dernières secondes): il faut aller les chercher, même au milieu des ennemis. Dans le rayon de ramassage (800 de
  base), elles sont captées: elles ne s'éteignent plus et rattrapent toujours le tapis (vitesse du tapis + 1800,
  de plus en plus vite avec le temps de capture), même s'il s'éloigne.
- L'XP remplit une barre (5 XP, puis ×1,35 à chaque niveau) qui **se bloque une fois pleine**. Rien n'est gagné
  automatiquement: on ne monte de niveau qu'en touchant une balise ouverte, ce qui vide la barre.

## Balises

- Des balises, les **points d'acupuncture** (nœud d'énergie flottant + faisceau lumineux), sont réparties dans le monde: environ 2,5 % des chunks, jamais à moins de
  2 chunks de l'origine, positions déterministes.
- **Fermées (rouges)** tant que la barre d'XP n'est pas pleine, **ouvertes (bleues)** quand elle l'est. Y passer barre
  pleine y **plante une aiguille**: une aiguille dorée tombe du ciel et traverse le nœud, qui devient vert jade et
  paisible (le faisceau s'éteint, onde d'apaisement). Barre
  pleine, une flèche sous le chrono indique la balise pas encore utilisée la plus proche, avec sa distance.
- Toucher une balise ouverte (450 uu horizontalement, quelle que soit l'altitude) ouvre un choix de 3 améliorations
  tirées parmi les bonus de base et les compétences, et fait passer au niveau suivant. La balise s'éteint après
  usage; « Plus tard » ne la consomme pas.
- **Défense**: tant qu'elle n'a pas servi, une balise se défend quand le tapis est à moins de 3500 (horizontalement):
  - **Vagues**: une première 1 s après l'approche, puis toutes les 7 à 11 s, de 2 + niveau du joueur ennemis
    (12 au plus) apparus autour d'elle (650 – 1100 du pilier). Les types se débloquent avec le niveau, dans l'ordre de difficulté:
    Grunts seuls au niveau 1, Tanks dès le niveau 2 (8 % par niveau au-delà du premier, 30 % au plus), Bombers dès
    le niveau 3 (12 %), Fast dès le niveau 4 (10 % par niveau au-delà du troisième, 30 % au plus). Les balises
    se défendent aussi pendant les accalmies. Plafond par balise: 6 + 2 × niveau ennemis en vie.
  - **Nova**: chaque balise a sa propre cadence, tirée entre 3 et 7 s (±25 % à chaque fois). Le pilier clignote
    0,9 s avant. L'onde est une sphère qui grandit à 1600 uu/s jusqu'à 2400: si son front passe sur le tapis, il
    perd **25 PV**. La fuir ou la laisser passer avant d'entrer.
- Améliorations proposées:
  - Bonus de base: Vol plus rapide +15 % · Tir rapide +25 % · Puissance +35 % (les tirs grossissent avec leurs
    dégâts, jusqu'à 2,2 fois) · Aimant +40 % · **Vitalité**: +25 PV max et soin complet.
  - Chaque carte affiche l'effet chiffré du choix par rapport à l'existant (« +35 % → +70 % », « Niveau 1 → 2 »,
    « PV max 100 → 125 », « Nouvelle compétence »). Sur un écran bas (téléphone en paysage), les trois cartes sont
    côte à côte.
  - **Tirs multiples**: +1 projectile en éventail (10° d'écart).
  - **Tirs perforants**: les tirs traversent 1 ennemi de plus.
  - **Nova**: onde de choc autour du tapis toutes les 4 s (niveau +1: plus fréquente de 25 %, rayon +150), dégâts
    2 × niveau × bonus de dégâts, rayon de base 700.
  - **Satellite**: une boule violette tourne autour du tapis (rayon 380, 200°/s, à son altitude) et détruit les
    ennemis qu'elle touche, qui lâchent leur XP. Niveau +1: un satellite de plus, répartis régulièrement.

## Ennemis et vagues

| Type | PV | Vitesse | Dégâts | XP | Taille | Hauteur d'apparition |
|---|---|---|---|---|---|---|
| Grunt (rouge) | 1 | 1150 | 10 | 1 | 1 | 200 – 1500 |
| Fast (jaune) | 1 | 1900 | 5 | 1 | 0,6 | 100 – 600 |
| Tank (violet) | 5 | 720 | 25 | 5 | 2 | 800 – 1800 |
| Bomber (orange) | 2 | 1250 | 30 (explosion) | 2 | 0,9 | 200 – 1200 |
| Arc (cyan) | 3 | 1000 | 8 (contact et par choc d'arc) | 2 | 0,8 | 300 – 1200 |

Calendrier: **une vague toutes les 60 s**, à partir de 5 s, chacune en trois temps:

1. **Montée** (33 s): la pression part de 35 % et monte en courbe, lentement puis de plus en plus vite, jusqu'à 100 %.
2. **Déferlante** (12 s): bannière « La terre se déchaîne ! », apparitions 2,6 fois plus rapides (+0,25 à chaque
   vague, au plus 4 fois), plafonds par type doublés, ciel plus sombre. Chaque type actif lâche un groupe d'un coup.
3. **Accalmie** (15 s): bannière « Accalmie : la terre reprend son souffle », aucune nouvelle apparition: le temps
   de nettoyer et de ramasser les bulles. Les points d'acupuncture, eux, continuent de se défendre.

**Une vague sur cinq est une vague de boss** (la 5e, la 10e…): 4 vagues puis le boss, soit environ 5 minutes par
biome (voir « Boss » et « Biomes »). Pendant sa vague, aucun autre rocher n'apparaît.

**Chaque vague ordinaire ne contient qu'un seul type de rocher**, annoncé par la bannière « Vague N : *rocher* », dans l'ordre
de difficulté. Puis la rotation recommence, **35 % plus dense** à chaque tour complet (en plus de la colère qui
monte et des déferlantes qui durcissent). Les rochers d'une vague encore en vie restent quand la suivante arrive.

| Vague | Dès | Rocher | Cadence à pleine pression | Plafond (doublé en déferlante) |
|---|---|---|---|---|
| 1 | 0:05 | Mottes | 1 toutes les 1,2 s | — |
| 2 | 1:05 | Granit | 1 toutes les 3 s | 8 en vie |
| 3 | 2:05 | Magnétite (par paire) | 1 paire toutes les 5 s | 10 en vie |
| 4 | 3:05 | Magma | 1 toutes les 2 s | 8 en vie |
| **5** | **4:05** | **Boss du biome** | | |
| 6, 7, 8, 9 | 5:05… | Silex, Mottes, Granit, Magnétite… (la rotation continue) | | |
| **10** | **9:05** | **Boss du biome suivant** | | |

La cadence est divisée par la pression du moment (montée ou déferlante) et par la densité du tour. Les points
d'acupuncture, eux, continuent d'envoyer des vagues mélangées selon le niveau du joueur.

- **Vagues marquées**: chaque vague démarre par une salve de 3 groupes d'un coup.
- **Effet de la colère** sur les rochers qui sortent du sol, par point au-dessus de x1: PV +60 % (sauf les Mottes et
  les Silex, dont les PV restent à 1: une balle les tue toujours), dégâts +50 %, vitesse +8 %, XP +42 %. À Colère x4,
  un Granit a donc 2,8 fois ses PV de base. Aucun rocher ne vole plus vite que 92 % de la vitesse de base du tapis.
- Plafond global: 60 ennemis. Chaque ennemi apparaît à une hauteur tirée au hasard au-dessus du sol.
- Apparition à 2000–4000 du joueur, dans 85 % des cas dans l'arc de ±100° devant sa direction de vol.
- **Bomber**: à moins de 500 du tapis, il s'amorce (ralentit, clignote, grossit) et explose 0,7 s plus tard, ou tout
  de suite s'il touche le tapis: 30 × difficulté au tapis s'il est à moins de 550. Abattu par le joueur (tir, nova,
  satellite...), il explose aussi mais **sans blesser le tapis**. Dans les deux cas, l'explosion inflige 6 aux ennemis
  dans le rayon: les Bombers voisins explosent à leur tour (réaction en chaîne). Ces victimes ne lâchent pas d'XP.
  L'onde de choc **creuse un cratère** dans le sol sous l'explosion (terrain cubique): rayon 3,2 blocs au ras du sol,
  de plus en plus petit avec la hauteur, aucun au-delà de ~1000 au-dessus du sol (rayon < 1 bloc). Profondeur au
  centre 3 blocs (2 pour un petit cratère), bourrelet et blocs projetés comme pour un arrachement. Les cratères
  d'une réaction en chaîne se fondent en un grand cratère.
- **Arc**: apparaît par paire, côte à côte, et se rapproche de son partenaire s'il s'en éloigne à plus de 650. Deux
  Arcs à moins de 1100 l'un de l'autre sont reliés par un arc électrique; le traverser électrocute le tapis
  (un choc de 8 × difficulté toutes les 0,25 s, épaisseur dangereuse 45 + rayon du tapis). Les autres ennemis qui
  traversent un arc sont grillés, sans lâcher d'XP.
- **Recyclage**: un ennemi à plus de 7000 du joueur est replacé devant lui (avec ses PV), jamais détruit.

## Rochers par biome

Chaque biome garde les cinq rôles (base, rapide, robuste, explosif, électrique) avec les mêmes valeurs que le
tableau ci-dessus, mais les décline dans sa matière, avec une particularité. Tout rocher qui apparaît (vagues,
balises, segments de boss qui retombent) est la variante du biome en cours; les vagues sont annoncées sous son nom.

**La Mer**

| Rôle | Rocher | Couleur | Particularité |
|---|---|---|---|
| Base | **Galets** | bleu | Vole bas (150 – 500). Au-dessus de l'eau profonde et à plus de 900 du tapis, il **plonge** sous la surface (260 sous l'eau, gerbe d'écume) pendant 1,4 s: intouchable (les tirs l'ignorent) et inoffensif, il continue de filer puis **resurgit** d'un bond (toutes les 2,5 à 4,5 s; il remonte aussi s'il arrive au-dessus d'une île). |
| Rapide | **Nacre** | vert d'eau | Taille 0,5. Apparaît en **banc** de quatre: trois suivent le premier (son cap, et leur place à ±300 autour de lui); si le meneur tombe, chacun reprend sa propre chasse. |
| Robuste | **Corail** | rouge | Après 2 s sans être touché, **se régénère** (25 % de ses PV max par seconde) en pulsant: il faut l'achever. |
| Explosif | **Geysers** | cyan | Dégâts 20. En explosant, une **colonne d'eau** jaillit et le souffle **projette le tapis** (jusqu'à 1100: vitesse 2600 à l'opposé et 2200 vers le haut au centre, décroissante avec la distance). |
| Électrique | **Perles** | violet | Hauteur 300 – 800. En plus des arcs entre elles, chaque Perle à moins de 1000 au-dessus de la mer y tire un **éclair vertical**: un pilier qui électrocute le tapis comme un arc. |

## Mouvement des ennemis

- Vol inertiel: chaque ennemi pilote sa vitesse vers une direction voulue (réactivité Grunt 3, Fast 5, Tank 1,5).
- **Styles de vol** tirés au hasard à l'apparition, avec des paramètres propres à chaque ennemi:
  - *seek*: fonce sur le tapis en dérivant un peu;
  - *weave*: zigzague de part et d'autre de la ligne droite (s'atténue à l'approche);
  - *flank*: contourne par le côté (45 à 90°) puis plonge à 1100;
  - *intercept*: vise la position future du tapis (anticipation de 1,5 s au plus);
  - *orbit*: tourne autour du tapis (rayon 900 à 1500) puis charge à 1,9× sa vitesse.
  Grunt: tous les styles · Fast: surtout weave, intercept, orbit · Tank: seek, weave, flank ·
  Bomber: surtout intercept · Arc: flank, weave, orbit, seek. Tous ondulent en altitude.
- **Répulsion par impulsions**: rien tant que deux ennemis sont à distance; dès que l'écart entre leurs surfaces passe
  sous 160, chacun reçoit un coup de vitesse opposé de 3000 uu/s (jusqu'à 2,5× s'ils se touchent), avec une gerbe
  d'étincelles. Le pilotage amortit ensuite le coup (rebond sec). Un ennemi éjecté ne peut l'être de nouveau qu'après
  0,35 s. Vitesse max, éjections comprises: 5× la vitesse de l'ennemi. Calcul sur une grille de cases de 420:
  chaque ennemi ne teste que ses voisins.

## Retours (chocs)

- **Tremblement de caméra**: chaque choc ajoute une secousse qui s'estompe vite (jusqu'à 150 de décalage et un léger
  roulis à pleine force). Un choc lointain secoue moins, plus du tout au-delà de son rayon. Atténué à 35 % si
  l'appareil demande moins d'animations (réglage « réduire les animations »).
- **Arrêt sur image** (le jeu se fige, la caméra continue de trembler): Granit abattu (0,1 s), coup reçu d'au moins
  20 PV (0,08 s), effondrement du ver (0,25 s).
- **Vibration du téléphone** (Android; les navigateurs d'iPhone ne la permettent pas): coups reçus (70 ms, 140 ms
  si au moins 20 PV), Granit abattu (60 ms), explosion de Magma à moins de 2000 (90 ms), aiguille plantée (100 ms),
  plongée et resurgissement du ver à moins de 2500 (90 et 150 ms), surgissement du ver (220 ms), effondrement (300 ms).
- Le menu de debug indique si la vibration est disponible et si les secousses sont atténuées, et permet de tester
  les deux.

## Interface

- Chrono, difficulté, barre de PV, niveau et barre d'XP, annonce de chaque nouvelle vague.
- **Indicateur de menace**: les bords de l'écran se teintent de la couleur des ennemis proches (moins de 4000) du
  côté d'où ils viennent; le bord pulse quand la menace est très proche.

## Biomes

Le jeu traverse quatre biomes, un par boss (environ 20 minutes): **Désert** (Ver des profondeurs), **Mer**
(Pieuvre des abysses), **Montagne** (à venir), **Volcan** (à venir). Quand un boss s'effondre, le monde se transforme
vers le biome suivant (2,5 s après, sur 12 s, avec un grondement et la bannière du nouveau biome).

- **Désert**: sable, ciel bleu et horizon doré.
- **Mer**: « la terre pleure… la mer monte ». Une mer à facettes qui ondule monte du fond jusqu'au niveau 380 et
  noie les creux: ne restent que les hauteurs, en îles bordées de sable mouillé; le fond marin s'assombrit avec la
  profondeur; le ciel devient plus frais. On vole et tout se pose (bulles, tirs, points d'acupuncture) à la surface
  de l'eau; les rochers s'arrachent du fond marin et jaillissent dans une gerbe d'écume.

## Cinématique d'apparition des boss

- Quand un boss apparaît, **tout se fige**: le tapis s'arrête dans son élan, les rochers, les tirs, les points
  d'acupuncture, le chrono et la colère sont en pause. Bandes noires en haut et en bas, interface de jeu masquée.
- La caméra glisse (1,1 s) depuis sa place derrière le tapis vers un cadrage du boss: du côté du tapis, en retrait
  (2600) et en hauteur (1000), regard sur le milieu de son corps; le brouillard recule pour qu'il se détache. Seuls
  le boss, la mer, les particules et les débris bougent.
- Elle suit le rassemblement (ou l'eau qui bouillonne), le surgissement et le ver qui se dresse (ou la pieuvre qui
  émerge); une fois le boss en place, il se fige, la caméra reste
  1,2 s sur lui (12 s de cadrage au plus),
  puis revient derrière le tapis (1,1 s) et le jeu repart exactement où il s'était arrêté. Le boss ne blesse pas
  le tapis pendant la cinématique.

## Boss : le Ver des profondeurs

- **Rassemblement** (3 s, bannière « La terre se rassemble… »): à 3500 sur le côté du tapis (gauche ou droite, un
  peu en avant), des rochers s'arrachent
  du sol tout autour (petits cratères, blocs projetés) et filent en traînées lumineuses vers le point de rassemblement.
- **Surgissement**: grand cratère (rayon 5,5 blocs), le ver jaillit du sol et **se dresse** droit au-dessus de son
  trou, jusqu'à 2400 au-dessus du sol, pendant 2 s, avant de fondre sur le tapis (puis 2 s de répit sans dégâts de
  contact); bannière « Ver des profondeurs ! » et
  barre de vie (celle de la tête) sous le chrono. Les segments sortent du sol l'un après l'autre.
- **Corps**: une tête (cube géant ×5,5, 45 PV de base × colère, +30 % par ver) et 12 segments (×4, 6 PV × colère;
  +4 segments par ver), espacés de 280 le long du chemin suivi par la tête: ils se chevauchent en un corps continu.
- **Comportement**: il chasse le tapis en surface pendant 7 s en grands arcs ondulants (vitesse 1250, +100 par ver,
  virage limité à 75°/s, plus sec quand il est loin ou qu'il a dépassé le tapis), à une altitude proche de la sienne
  (250 à 1800 au-dessus du sol). Puis il **plonge** (cratère à l'entrée), file sous terre vers le tapis pendant
  2,2 s et **ressurgit dessous** (cratère de 4 blocs à la sortie, 3,2 à l'entrée). Il reste entre 1000 sous le sol et 2200 au-dessus.
- **Dégâts**: toucher la tête coûte 30 PV × colère, un segment 15 × colère (au plus une fois toutes les 0,6 s).
- **Le combattre**: tirs, nova et explosions de Magma le blessent normalement; un satellite le ronge (14 PV/s) au
  lieu de l'effacer d'un coup; les arcs de Magnétite ne le touchent pas. **Chaque segment détruit retombe en Motte**
  (qui chasse le tapis). **Détruire la tête effondre tout le ver** : tous les segments tombent en pluie de blocs et
  de bulles d'XP, bannière « Le ver s'effondre ! », et la **colère baisse de 1**.
- Un seul ver à la fois: s'il vit encore à la vague de boss suivante, aucun autre ne se forme; les vagues ordinaires
  reprennent après la sienne même s'il est encore là.

## Boss : la Pieuvre des abysses

Boss de la Mer (les vagues de boss du biome Mer la font apparaître à la place du ver).

- **Bouillonnement** (3 s, bannière « La mer bouillonne… »): à 3800 sur le côté du tapis (un peu en avant), l'eau
  bouillonne en gerbes d'écume de plus en plus fortes et larges.
- **Émergence**: grande gerbe et onde d'écume, bannière « Pieuvre des abysses ! ». Le **noyau** (cube géant ×7,
  lumineux) monte des profondeurs jusqu'à flotter 320 au-dessus de l'eau, entouré de **8 tentacules** de 9 cubes
  (×2,4 à la base, de plus en plus fins vers le bout) qui ondulent en se recourbant vers le haut. La caméra reste
  sur elle 2,2 s une fois émergée, puis 2 s de répit sans dégâts de contact.
- **Noyau**: 120 PV de base × colère (+30 % par pieuvre au-delà de la deuxième vague de boss); il dérive en
  flottant (houle) pour se tenir à **2600** du tapis.
- **Attaques**: toutes les 2,4 s (plus souvent pour les boss suivants, au plus vite 1,2 s), un tentacule — de
  préférence tourné vers le tapis — attaque:
  - **Coup de fouet** (55 %): il se lève très haut (0,9 s, l'avertissement), puis **s'abat** en ligne droite là où
    était le tapis: gerbe et anneau d'écume, secousse; sur une île il creuse un cratère. Le tapis à moins de 650 du
    point d'impact perd 27 PV × colère.
  - **Saisie** (45 %): il s'étire vers le tapis (en anticipant sa course) pendant 2,6 s.
  - Toucher un segment coûte 18 PV × colère, le noyau 30 × colère (au plus une fois toutes les 0,6 s).
- **La combattre**: **trancher un segment coupe le tentacule** à cet endroit: le segment touché retombe en Motte, le
  reste tombe à l'eau en blocs; un tentacule sans segment est « tranché ». Un tentacule de moins de 3 segments
  n'attaque plus. Le noyau est **protégé par ses tentacules**: il n'encaisse que 30 % des dégâts quand ils sont
  intacts, jusqu'à 100 % quand ils sont tous tranchés (proportionnellement aux segments restants).
- **Détruire le noyau** fait sombrer toute la pieuvre (pluie de blocs, gerbe d'écume), bannière « La pieuvre sombre
  dans les abysses ! » et la **colère baisse de 1**, comme pour le ver.

## Monde

- Terrain infini en chunks de 2048 uu, relief par bruit de gradient (port de `UGradientNoiseHeightCalculator`).
- **Terrain cubique** (par défaut): le relief est découpé en colonnes de blocs de 128 (16 × 16 par chunk), chacune à
  la hauteur du relief en son centre, arrondie au bloc. Seules les faces visibles sont construites (dessus, et flancs
  vers les colonnes plus basses). La hauteur du sol est celle du dessus de la colonne.
- **La terre en colère**: chaque rocher (ennemi) s'arrache du sol à l'endroit où il apparaît, en creusant un
  **cratère d'impact**: une cuvette pleine (toutes les colonnes à moins du rayon sont creusées, plus profond au centre)
  entourée d'un bourrelet de terre relevée d'un bloc (75 % des colonnes du pourtour), au bord un peu irrégulier.
  Rayon = 1 + taille du rocher en blocs (Fast 1,6, Grunt 2, Tank 3), profondeur au centre = 1 + taille arrondie
  (2 blocs, 3 pour un Tank). Le fond est en terre ocre, plus brune en profondeur. Une partie des blocs arrachés (60 % des colonnes) est projetée en l'air en tournoyant
  puis retombe (débris purement visuels), dans une gerbe de poussière. Une colonne peut être creusée jusqu'à 4 blocs
  et relevée de 2 au plus; les cicatrices restent toute la partie (20 000 colonnes au plus). Le rocher s'élève en
  tournoyant jusqu'à sa hauteur d'apparition en 0,55 s avant de chasser.
- Les ennemis des vagues des balises apparaissent à 650 – 1100 du pilier, pour que leurs cratères ne le déchaussent
  pas.
- `?terrain=lisse` dans l'adresse revient à l'ancien relief lisse (même triangulation que la version Unreal), sans
  arrachement.
