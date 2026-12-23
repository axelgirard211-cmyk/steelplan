# Refonte de la vue 3D

Demande d'Axel (21/12/2026) : « refais la 3D et tout ce que tu peux améliorer sur le logiciel ».
Ce document couvre la 3D : géométrie des pièces, rendu, navigation, fluidité.

## Ce qui n'allait pas (mesuré sur le projet par défaut, 557 pièces)

- Tout était reconstruit à chaque modification du projet : 263 ms bloquantes, 980 ms sur un
  bâtiment de 20 travées. Deux tiers du temps partaient dans le calcul des arêtes.
- Deux appels de dessin par pièce : 1 682 par image, 5 840 sur 20 travées.
- L'environnement réfléchi était couché (Y vers le haut dans une scène où c'est Z) : pannes et âmes
  sortaient noires. Une seule carte d'ombres étirée sur tout le bâtiment, floue de près.
- Trous figurés par des pastilles noires, fentes de tubes et grugeages absents, coupe dynamique
  montrant des profilés creux, jarret 13 mm trop bas par rapport aux plans.
- Zoom et rotation autour du centre du bâtiment, donc impossible de tourner autour d'un nœud.

## Objectifs

1. La pièce à l'écran est la pièce qui sort de l'atelier : percée, fendue, grugée, boulonnée avec
   ses rondelles, soudée à sa gorge.
2. Modifier un paramètre ne coûte plus que ce qui change.
3. Une image lisible en mouvement, soignée à l'arrêt.
4. Aller à un nœud en un geste.

Hors sujet : modéliser d'autres pièces que celles du modèle, photoréalisme, textures téléchargées.

## Approches comparées

- **Garder un maillage `three` par pièce et l'optimiser.** Peu de code à changer, mais les 1 700
  appels de dessin restent, et chaque passe d'ombre les double.
- **Un maillage instancié par forme.** Économe en mémoire ; encore une centaine d'appels par passe,
  et la sélection ou la visibilité d'une pièce se gèrent forme par forme.
- **Un seul lot, une table par pièce (retenu).** Toutes les surfaces en un appel, toutes les arêtes
  en un autre. Une texture porte, par pièce, sa place, sa couleur et son état : déplacer, teinter,
  masquer ou isoler une pièce n'écrit que sa ligne. Seule la boulonnerie est instanciée.

Pas de changement de bibliothèque : `three` 0.169 reste, sans dépendance nouvelle.

## Découpage

`src/render3d/geometrie/` ne connaît ni `three` (sauf sa triangulation) ni le bâtiment.
Chaque pièce y est une **forme** (solide fermé dans son repère, taillé une fois par clé) et une **pose**.

- `region` : section plane côté par côté, rognée par des droites, ouverture au ciel.
- `prisme` : la section filée entre deux plans, percée et entaillée.
- `barre`, `tole`, `jarret`, `cordon` + `soudures`, `boulon` : ce que l'atelier fabrique.

`src/render3d/` : lot et table, passes de rendu, ombres, affinage, coupe, sélection au pointeur,
navigation, décor. `SteelScene` reste la seule porte d'entrée des panneaux.

## Rendu

- En mouvement : une passe vers l'écran, soleil ombré sur la zone visible, ombre propre des profilés
  lue sur les sommets.
- À l'arrêt : accumulation de quelques dizaines d'images décalées, chacune éclairée depuis d'autres
  points du ciel. Ombres douces et bords nets, puis plus aucun calcul.
- Couleurs des modes de lecture fidèles à la légende : pas de courbe de rendu qui les déforme.
- Coupe : matière hachurée et contour tracé.

## Vérifications

Volume exact et fermeture de chaque solide sur tous les gabarits ; chaque soudure du modèle montrée ;
rayon contre recherche exhaustive ; invariants de navigation (le point visé ne bouge pas) ; captures
avant/après sur les six mêmes points de vue ; temps de construction et appels de dessin.
