# SteelPlan

Application web de conception de charpente métallique pour le bureau d'études. On décrit le bâtiment par ses paramètres, et SteelPlan en tire la maquette 3D, les vérifications Eurocode, le dossier de plans jusqu'aux plans d'atelier de chaque poste, les nomenclatures et le chiffrage.

![Étape Concevoir : barre des 4 étapes, saisie par rubriques et aperçu 3D](docs/captures/projet.jpg)

Les paramètres du projet sont la seule source de vérité. Tout le reste est recalculé à chaque modification valide : maquette, rapport de vérification, planches, nomenclatures et fichiers machine. Ces éléments ne peuvent donc pas diverger entre eux. Tant qu'une saisie comporte une erreur, les vues restent sur le dernier état valide, et un bandeau le signale avec un lien vers la rubrique à corriger.

Tout ce que le logiciel pose se reprend ensuite à la main, comme dans un logiciel de dessin : barres, tôles, jarrets, trous, boulons et soudures dans le modèle 3D, traits, cotes et textes sur les planches. La retouche tient quand les paramètres changent, et les plans, le débit, le devis et le calcul la suivent.

## Le parcours

| Étape | Écran | Ce qu'elle produit |
|---|---|---|
| 1. Concevoir | Paramètres, Modèle 3D, Édition 3D / 2D, Variantes | La maquette 3D complète : barres coupées, jarrets, tôles percées, boulons, cordons de soudure, repères de débit et d'assemblage. Les erreurs de saisie sont listées et renvoient à la rubrique à corriger. Plusieurs solutions se comparent côte à côte, prix et tonnage compris. |
| 2. Vérifier | Vérifications | Le verdict, puis le taux de travail de chaque repère et de chaque assemblage avec la combinaison qui le produit, les combinaisons examinées et les hypothèses de calcul. Le dimensionnement automatique se lance depuis cette étape. |
| 3. Plans | Dossiers par poste | Le dossier d'exécution complet et numéroté, ou le dossier d'un poste d'atelier ou de chantier avec son bordereau d'envoi. Exports PDF et DXF ; le perçage reçoit en plus son lot DSTV et la tôlerie ses DXF de découpe. Le dossier de fondations réunit l'implantation des tiges d'ancrage, leur scellement et la descente de charges. |
| 4. Fabriquer | Nomenclatures et chiffrage | Listes de débit, de tôles, de boulonnerie et de soudures, colisage, couverture et bardage à commander, synthèse (tonnage, m² à peindre, kg/m²), chiffrage HT par lot et devis client en PDF, pièces à refaire et planches à remplacer depuis le dernier indice envoyé. Export CSV de chaque liste, lot DSTV et lot de DXF de découpe des tôles. |

La barre des étapes, en haut de l'écran, résume l'avancement : erreurs de saisie, taux maximal ou nombre d'éléments à reprendre, tonnage. Une étape accomplie porte une coche. L'en-tête ne garde que Enregistrer, Annuler et Rétablir ; Nouveau, Ouvrir, Enregistrer sous, le catalogue de profils, le thème, la langue et l'aide sont dans le menu ☰.

## Fonctionnalités

### Saisie et modèle

- **Trame** : nombre de travées, entraxe des portiques, portée, hauteur à l'égout. Toiture bipente ou monopente, pente en % ou en degrés (changer d'unité convertit la valeur), versants dissymétriques possibles. La largeur et la hauteur libres de passage, sous jarret, sous traverse ou sous ferme, se lisent sur le bâtiment construit et s'affichent à côté de la saisie.
- **Structure porteuse**, au choix :
  - portique à âme pleine : jarret de genou, renfort de faîtage en option (il suit ses platines, qui penchent quand les deux pentes diffèrent), pieds articulés ou encastrés, portique de pignon distinct possible, traverse livrée d'une pièce ou en deux tronçons ;
  - ferme treillis Warren, Pratt, Howe ou Polonceau : entrait droit ou retroussé (la hauteur au faîtage se choisit alors), doubles cornières dos à dos possibles. Les cornières de la membrure haute ont leur aile couchée en haut : les pannes s'y posent à plat.
- **Ossature secondaire** :
  - pannes, réparties par entraxe ou par nombre, avec sablière, faîtière, et débord d'égout porté par une console, ou par la seule tête du poteau quand elle y suffit. La panne de rive et sa console restent derrière le bardage, ou passent devant si le débord demandé le permet ;
  - liernes ;
  - lisses en C, Z, UPE, UPN ou IPE, du soubassement jusqu'en haut de chaque mur : sous le rampant au pignon, jusqu'à la rive du côté haut d'un bâtiment à une pente. Le pas est le même sur toutes les façades et ne dépasse jamais l'entraxe demandé. Elles sont percées et boulonnées par l'aile sur les poteaux, les potelets et les équerres d'angle ;
  - potelets de pignon, en nombre ou par entraxe, à trous oblongs en tête, attachés sous la traverse, sous un jarret ou sous le faîtage. Entre des poteaux à larges semelles (HEA, HEB), ils s'avancent jusqu'aux lisses, et la croix de pignon avec eux ; un potelet trop étroit pour être alors boulonné en tête est signalé, avec le profil à prendre.
- **Contreventements** : poutre au vent, palées de stabilité et contreventement de pignon. Chacun peut être en croix de Saint-André, en diagonale simple ou en K, sur les travées choisies. Au-delà de 24 m de versant, la poutre au vent se découpe en panneaux, de panne en panne : ses diagonales restent à plus de 30° des traverses et sortent d'un tube de 12 m. Dans une croix, seul le brin tendu travaille ; une diagonale simple et un K sont vérifiés tendus et comprimés, car le vent souffle dans les deux sens. Sur une ferme, la poutre au vent se soude à la membrure haute ; une membrure trop petite pour la recevoir ne la perce pas, et le rapport nomme les tubes à attacher avec l'effort à reprendre. Sans choix, les palées se posent aux deux bouts du bâtiment et laissent à un portail la travée qu'il occupe ; une croix qui passe quand même devant une porte ou un portail est signalée au contrôle du modèle.
- **Ouvertures de façade** (portail, porte, châssis), encadrées automatiquement par un chevêtre. Le passage a la largeur et la hauteur demandées, entre nus d'acier ; il peut dépasser l'égout là où le mur monte plus haut, au pignon ou du côté haut d'un bâtiment à une pente. La tête des montants est tenue par une lisse, ajoutée quand il n'en passe aucune au-dessus du linteau. Une ouverture impossible est refusée avec sa raison et ce qui lui ferait une place : la position libre la plus proche, ou le nombre de potelets qui la laisserait au milieu d'un pignon.
- **Couverture et bardage** : bac acier, bac avec régulateur de condensation, panneau sandwich de 40 à 120 mm, double peau ou étanchéité, avec la teinte RAL et les façades à fermer. Les pans, les éléments à commander, les façonnés et les fixations se déduisent de la géométrie. Une pente trop faible pour le système, ou une couverture plus lourde que la charge permanente saisie, est signalée.
- **Assemblages générés** : platines d'about de genou et de faîtage, raidisseurs du poteau au pied du jarret, plat soudé qui ferme sa tête et porte la première panne, consoles, pieds de poteau et de potelet avec tiges d'ancrage, joint de platines d'une traverse en deux tronçons, goussets de treillis, attaches de contreventement par tube fendu, échantignolles, attaches de lisses et de chevêtres. Une même grille de boulons sert à la tôle, au perçage du porteur et au calcul ; elle évite les semelles. Le joint d'une traverse se demande en pourcentage du rampant et se pose au plus près, là où la clé passe entre les pannes, les potelets et les goussets.
- **Repérage automatique** de débit (17 préfixes de barres : PO, TR, PA, LI… et 9 de tôles : PL, PP, RD…) puis d'assemblage. Le repère d'assemblage prend une lettre (TR1A, TR1B) quand les pièces soudées diffèrent.
- **Catalogue de 419 profils européens en 15 familles** : IPE, HEA, HEB, HEM, UPN, UPE, cornières égales et inégales, CHS, SHS, RHS, plats, ronds, Z et C formés à froid. Nuances S235, S275, S355, S420 et S460.
- **Cinq gabarits de départ** : projet vierge, hangar agricole, bâtiment industriel, ferme treillis en doubles cornières, auvent monopente. Chacun a son habillage courant.
- **Validation avant génération** : les erreurs bloquent, les avertissements laissent passer. Un nombre qui n'a pas de sens (gousset de 0 mm, neige de 45 kN/m² tapée en daN/m², longueur en mètres) se refuse à son champ, avec ce qu'il faut écrire. Autres exemples : pinces sous les minima de l'EN 1993-1-8, aile de panne ou de potelet trop étroite pour ses boulons (avec le profil à prendre), tiges d'ancrage hors du poteau, bâtiment de plus de 100 m sans joint. Un réglage sans effet sur le bâtiment décrit (les jarrets d'une ferme, les couches de peinture d'une charpente galvanisée) ne se montre pas et ne bloque rien.
- **Retouche à la main** de chaque pièce, sur les paramètres et sans les remplacer (voir [Modifier à la main](#modifier-à-la-main)) ; ajout de barres libres (bracons, potences, poutres de reprise), de tôles, de raidisseurs et de soudures.

Pour fixer les ordres de grandeur, le gabarit « Projet vierge » (20 × 30 m) génère 393 barres, 12 jarrets, 192 tôles, 896 boulons et 60 tiges d'ancrage, et 490 cordons (205,5 m). Cela représente 39 repères, 30,56 t et 913 m² à peindre, tôles comprises : le même chiffre en Vue 3D, dans les nomenclatures et au chiffrage.

### Calcul et vérifications

- **Charges climatiques** : neige et vent sont déduits du site (région, altitude, catégorie de terrain) selon la NF EN 1991-1-3/NA et la NF EN 1991-1-4/NA. Le calcul donne sk, la neige accidentelle, qp(z), les cpe par zones de parois et de toiture, et applique cpi = +0,2 / −0,3. Les charges peuvent aussi être saisies à la main.
- **Poids mort** : la charge permanente saisie, plus tout ce que le modèle sait peser (portiques, pannes, lisses, bardage, palées, tôles). La toiture descend par les traverses, chaque façade par ses poteaux et ses potelets : la somme des réactions rend le poids du bâtiment, ce que les tests vérifient sur tous les gabarits.
- **Combinaisons EN 1990** générées automatiquement :
  - ELU fondamentales (6.10), chaque action dominante seule, puis accompagnée : un vent qui aspire la toiture ne vient pas soulager la neige ;
  - soulèvement avec poids propre favorable ;
  - ELU accidentel ;
  - ELS caractéristiques ;
  - neige dissymétrique sur toiture bipente ;
  - dix cas de vent par zones : de travers dans les deux sens, toiture aspirée, un versant poussé ou les deux, puis sur pignon (sept pour un toit à une pente).
- **Analyse** : le portique courant et le portique de rive sont extraits de la maquette 3D et calculés par un solveur plan (méthode des rigidités). L'imperfection d'aplomb est ajoutée ; la sensibilité au second ordre est contrôlée par αcr, avec amplification si nécessaire.
- **Barres, selon l'EN 1993-1-1** : classe de section, résistance, cisaillement, flambement, déversement, interaction N + M, flèches et déplacements en tête, élancement de bonne pratique.
- **Ossature secondaire** :
  - pannes et lisses formées à froid selon l'EN 1993-1-3 : section efficace, distorsion, semelle libre comprimée (flambement et flexion latérale), avec le maintien apporté par le bac quand sa raideur est connue ;
  - pannes, lisses, potelets, contreventements et liernes calculés analytiquement ; chaque panne et chaque lierne l'est sur la pente, l'entraxe et la longueur de son versant, sous le vent de la bande la plus aspirée (rive, faîtage, angle ou première travée sous vent de pignon) ; la faîtière, posée suivant la bissectrice des deux versants, l'est à part, avec le vent propre à chaque côté ; chaque lisse porte la hauteur de bardage mesurée entre ses voisines, et un poteau n'est tenu qu'au plus grand écart que lui laissent les siennes ;
  - ouvertures : le vent descend de la fermeture et des lisses coupées aux montants, puis à la lisse qui tient leur tête, niveau par niveau.
- **Assemblages, selon l'EN 1993-1-8** :
  - genou et faîtage par la méthode des composants (§ 6.2), dans les deux sens de flexion : platine et semelle du poteau fléchies rangée par rangée et par groupes, âmes tendues, âme du poteau écrasée et cisaillée, raidisseurs et plat de tête, semelle comprimée, boulons et cordons. Trois exemples publiés (JRC, IDEA StatiCa, SCI P398) sont retrouvés à moins de 1 % dans les tests ;
  - joint d'une traverse en deux tronçons, par la même méthode, relevé au minimum d'un joint en pleine barre : le quart du moment résistant autour des deux axes et 2,5 % de l'effort normal en tranchant (§ 6.2.7.1). La traverse, elle, flambe et fléchit sur toute sa longueur ;
  - pied de poteau ;
  - attaches des diagonales de contreventement (tube fendu sur gousset) ;
  - têtes de potelets à oblongs, dont la course est comparée à la flèche de la traverse.
- **Descente de charges** par appui (A1, B3…) : compression, soulèvement, effort horizontal et moment, avec la combinaison qui produit chaque valeur.
- **Dimensionnement automatique** (étape Vérifier ou assistant) : poste par poste (portique ou ferme, pannes, lisses et contreventements, laminés ou formés à froid ; portiques de pignon à part quand ils ont leurs propres profils), le logiciel cherche le profil le plus léger qui tient ; lisses et chevêtres d'ouverture, de même hauteur, se choisissent ensemble. En option, il change de famille et règle les assemblages. Il présente ensuite une proposition, appliquée d'un clic et annulable d'un seul Ctrl+Z. Le calcul tourne en tâche de fond, avec suivi de l'avancement, et peut être interrompu.
- **Rapport** : une ligne par pièce, qui garde le pire de chaque critère. Les hypothèses sont rédigées avec les valeurs réelles. Les pièces non vérifiées sont nommées avec leur raison.

### Plans d'atelier par poste

- **Dossier toujours à jour** : il est recalculé à chaque modification, cotes comprises, et numéroté « n/N » au cartouche.
- **Plans d'ensemble** : vue en plan avec traits de coupe, élévations, quatre façades vues de l'extérieur, coupes avec le passage libre coté, et détails des nœuds réellement présents dans le modèle.
- **Chantier** : plans de repérage où chaque pièce porte son repère, puis ordre de montage phase par phase, avec la masse, la longueur et l'emplacement de chaque repère (« A3 à A5 », « travées 1-2, 5-6 »), goussets boulonnés compris, et la masse d'une ferme ou d'une traverse en deux tronçons assemblée au sol.
- **Fondations**, pour le maçon et l'étude béton :
  - implantation des tiges d'ancrage, cotée depuis les axes, avec les diagonales d'équerrage ;
  - scellement de chaque type de pied : tiges cotées depuis les axes, longueur prise dans le béton, dépassement, calage et niveau du béton ;
  - descente de charges : chaque action seule et sans coefficient, pied par pied, puis l'enveloppe ELU où les efforts d'une ligne viennent de la même combinaison ; pieds de potelets, montants d'ouverture et palées compris.
- **Couverture et bardage** : une planche de calepinage par versant et par façade, vue de l'extérieur, avec les ouvertures, les appuis cotés, la plus grande portée laissée à la tôle et le repère de chaque élément, puis le bordereau de commande (éléments par longueur, façonnés, fixations, fermetures).
- **Atelier**, dans l'ordre de fabrication :
  1. commande matière ;
  2. calepinage de débit, où deux jarrets sortent tête-bêche d'une même longueur de profil ;
  3. plan de pièce (débit et perçage) pour chaque repère, et plan de découpe de chaque jarret ;
  4. imbrication des tôles, chaque pièce à sa forme et sous son repère, puis tôles à plat avec tous leurs sommets et leurs trous cotés ;
  5. plans d'assemblage, avec symboles de soudure et cordons donnés pièce par pièce : chaque pièce soudée y est cotée en long depuis l'about et en travers depuis l'axe, y compris le gousset qu'on ne voit que par la tranche ;
  6. gammes de fabrication ;
  7. bon de traitement de surface ;
  8. fiche de contrôle avant expédition ;
  9. bordereaux d'expédition par colis.
- **Nomenclatures et note de pré-dimensionnement** intégrées au dossier, au même indice que les plans.
- **12 postes** : bureau d'études, approvisionnement, débit, perçage, tôlerie, assemblage et soudage, traitement de surface, contrôle, expédition, montage, couverture et bardage, génie civil. L’étape Plans demande d’abord quel dossier sortir. Chaque poste reçoit un bordereau d'envoi, puis ses planches avec leur numéro dans le dossier complet. Le perçage reçoit en plus son lot DSTV et la tôlerie ses DXF de découpe, annoncés sur le bordereau.
- **Mise en page normalisée** : cadre ISO 5457, cartouche avec tableau des indices de révision, échelles ISO 5455, traits ISO 128, cotation ISO 129-1, symboles de soudure NF EN ISO 2553.
  - Chaque vue prend la plus grande échelle normalisée qui tient sur sa feuille, A3 ou A2 pour le bâtiment entier.
  - Aucun trait ne barre un nombre, et les repères se posent dans les blancs du dessin.
  - Platines, trous et tracés tombent au millimètre entier ; les cornières se cotent depuis leur talon, les U et les Z depuis le dos de leur âme, là où l'on pose l'équerre.
- **Retouches manuelles** du dessinateur conservées à chaque régénération. Une retouche dont l'entité d'origine a changé est signalée « à revoir » ; elle n'est ni appliquée ni perdue en silence.

### Modifier à la main

Vue « Édition 3D / 2D » de l'étape Concevoir, et bouton « Modifier la planche » de l'étape Plans. Les gestes sont ceux d'un logiciel de DAO, les mêmes dans le modèle et sur les planches :

- **Choisir** : clic pour ajouter, Maj pour retirer, fenêtre de gauche à droite, capture de droite à gauche, pièces semblables, recherche d'un repère ou d'un profil.
- **Commander** : barre d'outils, clic droit, ou ligne de commande avec les raccourcis habituels, en français et en anglais (`D` ou `M` déplace, `CO` copie, `AJ` ou `TR` ajuste). `?` les donne tous. Entrée relance la dernière commande, Échap en sort.
- **Placer** : accrochage aux extrémités, aux milieux, aux centres des trous, aux arêtes et aux perpendiculaires (F3), ortho (F8), distance tapée dans la direction du pointeur, ou coordonnées : `0,250` depuis le dernier point, `#3000,4000` depuis l'origine, `500<30`, `z500`. Deux valeurs se lisent en X et Y, ou en longueur et en hauteur devant une façade ou un pignon vus de face. L'aperçu montre le résultat avant le clic.
- **Tirer** les poignées, ou écrire la valeur dans la palette des propriétés, pour une pièce ou pour toute la sélection.

Dans le **modèle 3D**, 40 commandes :

- tracer une barre, une tôle, une platine, une paire de raidisseurs, un cordon, une porte ou une fenêtre sur la façade ;
- déplacer, copier (une pièce ou un portique entier), tourner, retourner, étirer, répéter, décaler, aligner, effacer ;
- ajuster et prolonger, raccorder, couper en deux, rejoindre, donner une longueur, percer, gruger ;
- changer un profil, une nuance, une épaisseur, un diamètre, une gorge ; copier les propriétés d'une pièce à d'autres.

Une barre ajoutée qui arrive sur une poutre en I s'arrête devant son âme et se gruge toute seule, et se dégruge si on l'en éloigne ; la palette permet de la laisser brute. Les assemblages suivent tant que les pièces se rencontrent : la traverse d'un poteau changé de profil est recoupée, sa platine percée en face. Un nœud défait est signalé, jamais réparé en silence. Une porte, un portail ou un châssis se déplace, s'élargit, se copie ou s'efface par son cadre, et ses cotes se changent dans la palette : l'ouverture, ses lisses et son bardage le suivent. Un bâtiment déplacé ou tourné d'un bloc reste un bâtiment : il suit encore les paramètres, se calcule et se retouche comme sur ses files, et un bouton l'y remet. Un portique retouché est calculé pour lui-même, et le rapport nomme les assemblages dont la main a changé ou effacé une pièce. L'onglet « Retouches » liste ce que la main a changé, et chaque pièce se rend au générateur d'un geste.

Sur les **planches**, 46 commandes : lignes, contours, polygones, cercles, arcs, textes, repères fléchés, hachures, cotes (alignées, droites, continues, de rayon, de diamètre, d'angle), ajuster, prolonger, arrondir, chanfreiner, étirer, répéter, décomposer, joindre, mesurer une distance ou une aire. On copie d'une planche à l'autre, on masque un calque, on corrige un texte d'un double-clic. « Ajouter une planche » met à la fin du dossier une feuille blanche avec son cartouche, au format, à l'échelle et pour les postes que l'on veut : ce que l'on y dessine ou colle ne suit pas le modèle, elle se signale donc à revoir quand il change. Chaque vue se mesure à sa propre échelle : sur une même feuille, une platine au 1:10 et une élévation au 1:20 se cotent toutes deux en vrais millimètres, et une barre dessinée interrompue garde sa vraie longueur. Depuis une pièce en 3D, « Voir en 2D » ouvre la planche où elle figure et l'y montre.

### Nomenclatures, chiffrage et devis

- **Listes** :
  - débit par repère : longueur d'une pointe à l'autre, angles de coupe comptés depuis le profil (90° pour une coupe d'équerre), perçages, masses, surface à peindre ;
  - tôles ;
  - boulonnerie, avec une longueur calculée d'après le serrage réel ;
  - soudures ;
  - couverture et bardage : éléments par longueur et par emplacement, façonnés au mètre, fixations, gouttières et fermetures ;
  - synthèse : masse par nuance, m² à peindre, m² posés, ratio kg/m².
- **Calepinage** dans les longueurs du commerce, en tenant compte du trait de scie, des tombées et des chutes réutilisables.
- **Imbrication** des tôles dans le format du commerce choisi (3 000 × 1 500 mm par défaut).
- **Colisage** dans l'ordre du montage, avec le nombre de camions à réserver au moins ; les pièces hors gabarit sont listées à part, avec le réglage qui les raccourcit quand il y en a un (traverse en deux tronçons, diagonale en K).
- **Chiffrage par lot** (charpente, traitement de surface, chantier, couverture, bardage, fermetures) avec une grille de prix enregistrée avec le projet. Postes : acier par nuance, main-d'œuvre par pièce, soudure au mètre, peinture ou galvanisation au m², boulonnerie, transport, montage, bacs et panneaux au m² commandé, pose au m² posé, façonnés et gouttières au mètre, portails, portes et châssis, frais généraux, aléas, marge.
  - Les pannes et lisses en Z et C ont leur prix au kilo : elles se livrent galvanisées, à longueur et percées, donc sans chute de débit, temps d'atelier ni peinture.
  - La grille de l'entreprise est mémorisée sur le poste de travail et reprise par chaque nouveau projet.
  - Transport, montage, gouttières, fermetures, frais généraux, aléas et marge laissés à zéro sont nommés « non chiffrés » ; la fourniture et l'atelier sont toujours chiffrés.
- **Devis client** en PDF (A4), tiré du chiffrage ; l'écran montre le document tel qu'il s'imprime :
  - chaque lot est compris, proposé en option ou non compris ; un poste sans prix s'écrit de lui-même dans « Non compris » ;
  - prix de vente seulement : le déboursé, les frais généraux et la marge n'y figurent jamais ;
  - descriptif et vue d'ensemble du bâtiment, passage libre, charges retenues, remise, TVA facturée, autoliquidée ou non applicable, acompte, conditions et cadre de signature ;
  - l'en-tête de l'entreprise (logo, SIRET, assurance décennale) se saisit une fois : il reste sur le poste et n'entre jamais dans le fichier du projet ;
  - tant qu'une mention attendue manque, le document s'intitule « Projet de devis » et la liste des manques s'affiche.
- **Export CSV** de chaque nomenclature au format français : point-virgule, virgule décimale, UTF-8 avec BOM.

### Variantes et indices

- **Variantes côte à côte** : l'état en cours et les solutions mises de côté, une par colonne, aux mêmes prix et sous les mêmes charges. On y lit le prix de vente et ses lots, la masse, le nombre de pièces, de boulons et de mètres de soudure, les profils, la hauteur libre, le pire taux de travail et les efforts rendus aux massifs. La moins chère et la plus légère sont désignées parmi celles qui tiennent.
- **Sept solutions essayées d'un clic**, dimensionnées en quelques secondes, à plusieurs de front : profils au plus juste, ossature en S355, portique ou ferme treillis, pieds encastrés ou articulés, pannes laminées ou Z, une travée de moins, une travée de plus. Un essai qui supprimerait une ouverture est refusé, avec sa raison. Passer à une variante met l'état quitté à sa place : rien ne se perd.
- **Diffusion d'un indice** : inscrire l'envoi écrit la ligne du tableau des indices, avec l'objet de la modification rédigé d'après les réglages changés, et garde une copie du projet tel qu'il part.
- **Ce qui change** depuis un indice, ou depuis un autre fichier `.steelplan`, rangé par geste d'atelier : pièces à fabriquer, à reprendre, étiquettes à changer (même pièce, autre repère), pièces en trop, boulonnerie, réglages modifiés, planches à remplacer. Les pièces se comparent par leur forme, leurs perçages et leurs soudures, pas par leur repère. Le PDF contient une fiche de modification et les seules planches à remplacer ; le tableau s'exporte en CSV.
- L'écran prévient quand des planches modifiées porteraient encore l'indice déjà envoyé.

### Échanges et formats

| Format | Sens | Usage |
|---|---|---|
| `.steelplan` (JSON) | lecture / écriture | Fichier projet versionné (format 7) avec migration des anciens fichiers. Il est relu comme une entrée non fiable : types et valeurs contrôlés, 5 Mo au plus, plafonds sur les paramètres |
| PDF vectoriel | export | Dossier complet, dossier d'un poste ou planche seule, en mm à l'échelle 1 ; devis client en A4 |
| DXF R12 | export | Une planche par fichier |
| DXF de découpe (ZIP) | export | Un fichier par repère de tôle (calques DECOUPE / PERCAGE / MARQUAGE), pour l'oxycoupage ou le plasma |
| DSTV NC1 (ZIP) | export | Un fichier `.nc1` par repère de débit, pour les perceuses-scies à commande numérique : longueur d'une pointe à l'autre, trous face par face, angles de coupe signés, silhouette de chaque face grugée |
| IFC4 | export | Maquette BIM (barres, tôles, boulons, assemblages), avec des identifiants stables d'un indice à l'autre |
| CSV | export | Nomenclatures et chiffrage |

### Interface

- **Quatre étapes** dans l'ordre du travail : Concevoir, Vérifier, Plans, Fabriquer, avec leur état. Concevoir regroupe quatre vues : Paramètres, Modèle 3D, Édition 3D / 2D et Variantes. Le catalogue de profils s'ouvre depuis le menu ☰. Touches 1 à 4 pour les étapes, 5 et 6 pour le modèle 3D et l'édition, 7 pour le catalogue, 8 pour les variantes.
- **Création d'un projet** : assistant en cinq étapes (bâtiment, dimensions, ossature et habillage, charges, récapitulatif), avec dimensionnement automatique des profils en option. On peut aussi partir d'un gabarit.
- **Paramètres** (étape Concevoir) : affichage Essentiel (par défaut : trame, toiture, portique, pannes et lisses, ouvertures, couverture et bardage, site, contrôle, cartouche) ou Complet, qui ajoute contreventements, assemblages, charges et flèches, traitement de surface, atelier, chiffrage, barres libres et fichier projet. Une rubrique en anomalie reste toujours visible. Sommaire des rubriques avec compteurs d'erreurs, recherche de paramètre (touche `/`), aide intégrée sur les termes techniques, aperçu 3D à côté de la saisie.
- **Vue 3D** :
  - pièces à leur forme réelle : congés des laminés, plis des profils à froid, trous et oblongs percés, coupes d'about, cordons de soudure, boulons avec tête, rondelles et écrou ;
  - couverture, bardage, gouttières et façonnés dans leur teinte RAL : masqués, transparents ou opaques ;
  - rotation autour du point saisi, zoom sous le pointeur, cube de vues, vue sans perspective, files du bâtiment au sol ;
  - coupe pleine, transversale, longitudinale ou horizontale, avec arrêt devant chaque portique ;
  - mesure accrochée aux angles, aux centres des trous, aux milieux et aux arêtes ;
  - cinq modes de couleurs : réaliste, par type, par profil, par taux de travail, uniforme ;
  - repère et profil au survol, fiche de débit et taux de travail de la pièce sélectionnée, isolement d'un repère, masquage ;
  - image PNG à la taille d'une page et export IFC.
- **Édition 3D / 2D** : tout ce que le logiciel pose s'y reprend à la main (voir [Modifier à la main](#modifier-à-la-main)), à la souris, au clavier ou au doigt.
- **Historique** : annuler / rétablir sans limite.
- **Raccourcis** : Ctrl+N, Ctrl+O, Ctrl+S, Ctrl+Maj+S ; Ctrl+Z / Ctrl+Maj+Z ; 1 à 4 pour les étapes, 5 à 8 pour le modèle 3D, l'édition, le catalogue et les variantes ; `/` pour la recherche ; I, F, C, D et R pour les vues 3D, P pour ôter la perspective, M pour mesurer ; F3 et F8 (accrochage, ortho), Entrée et Échap dans l'éditeur. ⌘ remplace Ctrl sur Mac. Maj+? affiche la liste.
- **Thème** clair, sombre ou celui du système.
- **Tablette et téléphone** : les menus passent au-dessus du contenu, les planches se choisissent dans une liste déroulante, et un tableau trop large garde sa colonne de repères quand il défile.
- **Sauvegarde** dans un fichier `.steelplan`, plus une sauvegarde automatique dans le navigateur ; la restauration est proposée au démarrage. Un projet glissé sur la fenêtre s'ouvre.
- **Sans réseau** : à la première visite, l'application se copie en entier sur le poste et s'ouvre ensuite de là, à l'atelier comme sur un chantier. Une nouvelle version se télécharge en arrière-plan et attend un clic : la page se recharge et le travail reprend où il en était. Avec Chrome ou Edge, elle s'installe comme un logiciel depuis le menu ☰, et un double-clic sur un `.steelplan` l'ouvre.

## Captures

<table>
<tr>
<td width="50%"><img src="docs/captures/projet.jpg" alt="Étape Concevoir"><br><sub><b>Concevoir</b> : saisie par rubriques et aperçu 3D</sub></td>
<td width="50%"><img src="docs/captures/vue-3d.jpg" alt="Modèle 3D"><br><sub><b>Modèle 3D</b> : rendu réaliste et fiche de la pièce sélectionnée</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/captures/vue-3d-assemblage.jpg" alt="Genou de portique en 3D"><br><sub><b>Assemblage</b> : platine d'about, raidisseurs, jarret, boulons et soudures d'un genou</sub></td>
<td width="50%"><img src="docs/captures/vue-3d-coupe.jpg" alt="Coupe 3D devant un portique"><br><sub><b>Coupe</b> : arrêt devant le portique 3, couverture et bardage posés</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/captures/edition-3d.jpg" alt="Copie d'un portique dans le modèle 3D"><br><sub><b>Édition 3D</b> : un portique entier recopié 3 m plus loin, avec l'aperçu avant le clic</sub></td>
<td width="50%"><img src="docs/captures/edition.jpg" alt="Cote de diamètre sur une planche"><br><sub><b>Édition 2D</b> : une cote de diamètre posée sur la platine, à l'échelle de sa vue</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/captures/verifications.jpg" alt="Vérifications"><br><sub><b>Vérifications</b> : verdict et taux de travail</sub></td>
<td width="50%"><img src="docs/captures/plans-postes.jpg" alt="Plans par poste"><br><sub><b>Plans</b> : choix du dossier par poste d'atelier</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/captures/variantes.jpg" alt="Variantes"><br><sub><b>Variantes</b> : le même bâtiment essayé autrement, prix et tonnage côte à côte</sub></td>
<td width="50%"><img src="docs/captures/devis.jpg" alt="Devis client"><br><sub><b>Devis client</b> : saisie, mentions attendues et aperçu du PDF</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/captures/nomenclatures.jpg" alt="Nomenclatures"><br><sub><b>Nomenclatures</b> : liste de débit, exports CSV, DSTV et DXF</sub></td>
<td width="50%"><img src="docs/captures/chiffrage.jpg" alt="Chiffrage"><br><sub><b>Chiffrage</b> : grille de prix modifiable, total HT</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/captures/sombre.jpg" alt="Thème sombre"><br><sub><b>Thème sombre</b> : vue 3D colorée par taux de travail</sub></td>
<td width="50%"></td>
</tr>
</table>

### Planches générées

Trois planches du dossier du gabarit « Projet vierge », telles que SteelPlan les produit : elles sont vectorielles et à l'échelle.

<p><img src="docs/captures/planche-assemblage.svg" alt="Détail C — assemblage traverse / poteau, 1:20" width="100%"><br><sub><b>Détail C</b> : assemblage traverse / poteau au 1:20, avec la platine d'about cotée au 1:10, les symboles de soudure et la nomenclature du nœud</sub></p>

<p><img src="docs/captures/planche-debit.svg" alt="Pièce PO1 — IPE 400, plan de débit et perçage" width="100%"><br><sub><b>Pièce PO1</b> : plan de débit et perçage d'un poteau IPE 400, face par face, avec les cotes cumulées des trous</sub></p>

<p><img src="docs/captures/planche-coupe.svg" alt="Coupe A-A — file 3" width="100%"><br><sub><b>Coupe A-A</b> : portique courant de la file 3</sub></p>

## Démarrage

**Prérequis** : Node.js 18, ou 20 et plus (Vite 5 et Vitest 2 excluent Node 19), avec npm. L'application tourne entièrement dans le navigateur : il n'y a ni serveur ni compte. La vue 3D demande l'accès à la carte graphique (WebGL 2) ; sans lui, tout le reste fonctionne.

```bash
npm install
npm run dev        # serveur de développement Vite, http://localhost:5173 par défaut
```

| Commande | Effet |
|---|---|
| `npm run dev` | Serveur de développement (Vite) |
| `npm run build` | Contrôle des types (`tsc --noEmit`) puis build de production dans `dist/` |
| `npm run build:fichier` | Toute l'application en une seule page, `dist-fichier/SteelPlan.html` |
| `npm run preview` | Sert le build de production en local |
| `npm test` | Lance les tests une fois (`vitest run`) |
| `npm run test:watch` | Lance les tests en mode surveillance |
| `npm run typecheck` | Contrôle des types seul (`tsc --noEmit`) |

**Enregistrement** : si le navigateur expose l'API File System Access (navigateurs Chromium), Ctrl+S réenregistre dans le même fichier. Sinon, chaque enregistrement télécharge un nouveau fichier.

### Mettre SteelPlan à disposition

Deux façons, sans serveur d'application ni base de données dans les deux cas :

- **Un site.** Le contenu de `dist/` se pose tel quel sur n'importe quel hébergement de fichiers, à la racine ou dans un dossier. L'usage sans réseau et l'installation demandent une adresse en `https` (ou `localhost`). Chacun reçoit les nouvelles versions de lui-même, et ne retélécharge que ce qui a changé.
- **Un fichier.** `SteelPlan.html` (2,5 Mo) s'envoie par courriel ou se pose sur une clé, et s'ouvre d'un double-clic, sans réseau. Il ne se met pas à jour : il faut en envoyer un nouveau.

**Pile technique** : TypeScript en mode strict, React 18, Three.js, zustand et immer pour l'état, jsPDF, Vite, Vitest.

## Architecture

Le flux de données est le suivant :

```
ProjectParams ──buildProject──▶ StructuralModel ──▶ vérifications, dossier de plans, nomenclatures ──▶ écran et exports
(paramètres saisis)              (maquette 3D)
```

```
src/
├── main.tsx, App.tsx    point d'entrée React : étapes, raccourcis, thème
├── core/                cœur métier, TypeScript pur
│   ├── model/           ProjectParams : trame, toiture, portique, ferme, secondaire, contreventements,
│   │                    ouvertures, enveloppe, assemblages, site, charges, finition, atelier, prix,
│   │                    devis, entreprise ; gabarits ; validation
│   ├── catalog/         profils européens et nuances d'acier
│   ├── geometry/        contour de section, barres et plans de coupe, perçages, soudures, grugeages
│   ├── build/           buildProject : portiques, fermes, secondaire (secondaire/), contreventements,
│   │                    assemblages (connections/), retouches à la main (retouches/), boulonnerie, repérage ;
│   │                    pans de couverture et de bardage
│   ├── edition3d/       ce que fait chaque commande d'édition 3D : déplacer, copier, ajuster, couper, percer…
│   ├── climat/          neige et vent déduits du site (EN 1991-1-3, EN 1991-1-4 et annexes nationales)
│   ├── analysis/        combinaisons EN 1990, modèle de portique extrait de la 3D, solveur plan, second ordre
│   ├── checks/          vérifications EN 1993-1-1, 1-3 et 1-8 (assemblages/), descente de charges,
│   │                    dimensionnement automatique
│   ├── drawing/         dossier de plans : planches (sheets/), cartouche, échelles, cotation, postes, retouches
│   ├── bom/             nomenclatures, calepinage, imbrication, colisage, chiffrage, CSV
│   ├── devis/           devis client : lots au prix de vente, mentions obligatoires, mise en page A4
│   ├── comparaison/     variantes proposées et bilan de chacune, diffusion d'un indice, pièces, réglages
│   │                    et planches qui changent d'un état à l'autre
│   ├── fil/             calculs servis hors du fil de l'interface (Web Worker), et leur dialogue avec la page
│   ├── io/              fichier .steelplan, migrations, sauvegarde automatique, grille de prix et en-tête
│   │                    de l'entreprise
│   └── math/            vecteurs 3D, tolérances, convention d'unités
├── export/              PDF (jsPDF), DXF des planches, DXF de découpe, DSTV, ZIP, IFC4 (ifc/)
├── render2d/            traduction d'une planche en SVG pour l'écran
├── render3d/            vue 3D : navigation, coupe, mesure, couleurs, habillage ; forme des pièces
│                        (geometrie/) ; accrochage et aperçus de l'édition (edition/) ; dessin par la carte
│                        graphique, avec Three.js (gpu/)
├── state/               store zustand avec historique par patches immer, état dérivé, navigation, affichage
├── horsLigne/           service worker : copie de l'application sur le poste, versions gardées
└── ui/                  panneaux des étapes, assistant, saisie, vue 3D, thème CSS ; édition du modèle (edition/)
                         et des planches (editeur/), sur la même ligne de commande et les mêmes gestes (dao/)
```

`vite.horsLigne.ts` et `vite.unFichier.ts`, à la racine, fabriquent les deux constructions ; `public/` porte les icônes et le manifeste de l'application installée.

`src/core` n'importe ni React, ni Three.js, ni zustand, ni jsPDF, ni aucun module de `ui/`, `state/`, `render2d/`, `render3d/` ou `export/`. Seuls des tests y font exception. Le calcul, la génération du modèle, les plans et les nomenclatures ne dépendent donc d'aucune bibliothèque d'interface. Ce sont des fonctions déterministes, hors temps de calcul mesurés et date du jour, testées sous Node sans navigateur. Cinq modules touchent au navigateur :

- `core/io/storage.ts` accède au `localStorage`, avec un repli s'il est indisponible ;
- `core/io/grilleEntreprise.ts` et `core/io/entreprise.ts` gardent la grille de prix et l'en-tête de l'entreprise, en passant par `storage.ts` ;
- `core/fil/calculs.worker.ts` et `core/fil/servir.ts` servent, hors du fil de l'interface, les calculs qui prennent du temps : l'état du projet affiché dans l'en-tête, le dimensionnement, les variantes et ce qui change entre deux indices. `ui/calculsEnFond.ts` les demande ; sans Web Worker, les mêmes calculs se font sur place.

Chaque planche est décrite une seule fois, en mm papier. Trois moteurs la traduisent : SVG pour l'écran, PDF et DXF. Le solveur et la géométrie travaillent en mm, N et N·mm. Les charges surfaciques, saisies ou déduites du site, sont en kN/m² (arrondies à 0,01 kN/m²) ; la descente de charges est en kN et kN·m. Les autres arrondis sont réservés à l'affichage.

## Tests

Les tests (Vitest) sont rangés dans des dossiers `__tests__` à côté des modules et s'exécutent sous Node. Ils couvrent :

- **le calcul** : solveur de portique, second ordre, neige et vent par zones, vérifications de barres et d'assemblages, profils formés à froid, réactions d'appui, dimensionnement automatique des profils et des assemblages ;
- **le modèle** :
  - génération des portiques, fermes (et leur stabilité), ossature secondaire, contreventements, ouvertures et assemblages ;
  - comptage des boulons ;
  - invariants géométriques : aucun perçage dans le vide, pinces minimales respectées, aucune pièce enfoncée dans une autre ;
  - gabarits, qui doivent tous sortir vérifiés du calcul ;
- **l'édition à la main** : chaque commande rejouée comme au clavier et à la souris, retouches qui suivent les paramètres, nœuds refermés comme le générateur les aurait posés, calcul des portiques retouchés, suites de commandes tirées au hasard, fichier relu à l'identique ;
- **les plans** : cartouche, cotation, élévations, façades, plans de fabrication, montage, repérage, dossier de fondations relu contre le modèle et le calcul, diffusion par poste, retouches, géométrie et opérations 2D, translittération des textes ;
- **les nomenclatures** : listes, calepinage, imbrication, et conservation de la masse entre le modèle, la nomenclature et la livraison ;
- **la couverture et le bardage** : surface des pans contre un calcul à la main, façades et versants jointifs, éléments qui recouvrent exactement chaque pan, prix par lot dont la somme est le total ;
- **le devis** : montants recalculés ligne à ligne sur tous les gabarits, sort de chaque lot, régimes de TVA, mentions manquantes, absence du déboursé et de la marge, marges de page et coupures avec des textes démesurés, en-tête relu comme une entrée non fiable ;
- **les variantes et les indices** : bilans égaux à la nomenclature et au chiffrage, solutions proposées qui tiennent toutes, pièces appariées par leur forme quand le repère change, réglages et planches modifiés, copie gardée à chaque diffusion ;
- **les fichiers** : sérialisation et migrations, relecture de fichiers forgés (valeurs hors liste, clés d'`Object.prototype`, plafonds), sauvegarde automatique, grille de prix, et les exports DSTV (dont l'injection de texte dans l'en-tête), DXF de tôles, IFC (structure STEP, identifiants), contenu PDF et ZIP, ainsi que la tenue en charge de l'export d'un dossier complet ;
- **la vue 3D** : chaque pièce de chaque gabarit est un solide fermé, au volume de sa section moins ses trous ; soudures et boulons contre la nomenclature ; pans et façonnés contre la liste à commander ; cadrage, files, mesure et sélection ;
- **l'état** : historique d'annulation, état dérivé ;
- **l'usage sans réseau** : ce qui se sert du poste et ce qui reste au réseau, versions gardées et oubliées, copie interrompue, mise à jour qui ne recharge que la fenêtre qui l'a demandée et reprend le travail sans question ;
- **la logique de l'interface** : raccourcis, rubriques, aide, garde-fou. Le rendu des composants n'est pas testé.

## Limites

SteelPlan est un outil de **pré-dimensionnement indicatif**. Chaque planche porte la mention « Pré-dimensionnement indicatif — ne remplace pas la note de calcul d'un bureau d'études ».

**Calcul**

- Le calcul est élastique au premier ordre. Si αcr < 3, l'analyse au second ordre complète n'est pas faite : le cas est signalé et les longueurs de flambement restent forfaitaires.
- L'amplification 1/(1 − 1/αcr) n'est appliquée que pour 3 ≤ αcr < 10, et à tous les efforts, ce qui est plus sévère que le § 5.2.2(6)B, qui ne vise que les effets du déplacement latéral. Sous αcr = 3, aucun facteur n'est appliqué : les efforts restent ceux du premier ordre, le rapport et la note déclarent l'ossature hors domaine en tête, et chaque barre du portique porte l'avertissement.
- Le portique est analysé dans son plan uniquement : Mz,Ed = 0 pour ses barres.
- L'interaction N + M suit le § 6.3.3 avec les facteurs kij de l'annexe B (méthode 2) ; seule la colonne « charge répartie » du tableau B.3 est codée, et Cmz, CmLT valent 1. Pour Mcr, C1 = 1,0 ; It et Iw sont approchés.
- Toit à une pente, ou à deux pentes sans panne faîtière : en haut du versant, rien n'équilibre les liernes. Le rapport donne l'effort qu'elles tirent sur la dernière panne ; il n'est pas compté dans la vérification de celle-ci, et les bracons qui le renverraient aux portiques ne sont pas modélisés.
- La semelle comprimée est supposée maintenue par les pannes ou les lisses. Près du jarret et sous soulèvement, le bracon nécessaire n'est pas modélisé. L'inertie des jarrets est négligée.
- Les sections laminées de classe 4 ne sont pas couvertes : elles sont signalées et le dimensionnement ne les propose jamais.
- Profils formés à froid : ne sont pas couverts l'interaction N + M (§ 6.1.9), la résistance aux charges locales sur appui (§ 6.1.7) ni la continuité par emboîtement des Z. Le maintien en rotation par la peau n'est compté que pour un bac d'au moins 0,66 mm vissé à chaque nervure (règle 130·p du § 10.1.5.2) ou sur une valeur saisie : la norme n'en donne pas pour un panneau sandwich ; les vis sont supposées au milieu de l'aile. Seule la flexion d'axe fort est calculée, la panne étant supposée maintenue par le bac (§ 10.1). Les dimensions des Z et C sont représentatives ; ce n'est pas le catalogue d'un fabricant.
- Vent : le logiciel utilise les cpe,10 recommandés, sans les valeurs du tableau 7.4a modifiées par l'annexe nationale française, avec co = cdir = csaison = 1 et kI = 1 (coefficient de turbulence de l'annexe nationale non appliqué, du côté de la sécurité). En saisie manuelle, le vent n'est pas zoné.
- Neige : ce = ct = 1, sans accumulation ni congère.
- Contreventements : les efforts suivent un cheminement simplifié, sans raideur relative des palées. La croix d'un pignon est vérifiée comme si elle tenait seule le vent de travers de sa demi-travée : ni l'aide du portique de pignon, ni ce que la toiture contreventée lui amènerait du portique voisin ne sont comptés. Quand une palée quitte la travée de la poutre au vent, pour laisser un portail par exemple, la panne de rive lui amène l'effort : cette compression n'est pas vérifiée. Celle des pannes qui font montant dans une poutre au vent en panneaux ne l'est pas non plus ; le rapport la chiffre. Chaque diagonale y est vérifiée sous l'effort du panneau d'égout, le plus chargé.
- Le dimensionnement automatique est glouton : ce n'est pas un optimum global, et les variantes proposées ne le sont donc pas non plus.
- Les barres libres ne sont pas vérifiées, car leur rôle statique est inconnu.
- Modifications à la main : un portique retouché est calculé pour lui-même tant qu'il reste dans son plan ; sinon, ses pièces sont nommées « non vérifiées » avec la raison. Les tôles, perçages et soudures changés ou effacés à la main ne sont pas recalculés : le rapport les nomme, et ils restent à justifier. Un bâtiment penché hors de son aplomb, ou retourné en miroir, est lu pièce par pièce et non plus comme un bloc.

**Assemblages**

- Genou, faîtage et joint de traverse : un seul détail vaut pour tous les portiques. Il est vérifié sur le portique courant et sur celui de rive, chacun avec ses profils, et le rapport garde le plus chargé.
- Genou, faîtage et joint de traverse : les nœuds sont supposés rigides, leur raideur (§ 5.2) n'est pas calculée ; la pointe du jarret n'est pas vérifiée ; au-delà de deux files de boulons, les files extérieures sont négligées en traction ; les doublures d'âme ne sont pas modélisées. Le poteau n'est vérifié que s'il est en I.
- Pied de poteau : tous les pieds sont vérifiés sous toutes leurs combinaisons ultimes, et le rapport garde le plus chargé. La bêche n'est pas calculée. L'ancrage dans le béton (EN 1992-4) et la fondation ne sont pas couverts.
- Attaches de diagonales : ne sont pas couverts le cisaillement de bloc, le flambement du gousset, le traînage de cisaillement du tube fendu, l'excentrement du recouvrement simple ni la flexion locale de l'âme ou de l'aile qui porte le gousset. Sur une ferme, aucune attache n'est générée pour la poutre au vent quand la membrure haute est en cornière simple, en tube ou en U, ni quand ses ailes sont trop petites pour le tube choisi.
- Têtes de potelets : ne sont pas couvertes la flexion de l'âme du potelet ni celle du gousset ; les oblongs sont supposés ne transmettre aucun effort vertical. Sous une ferme, les potelets s'arrêtent à l'entrait : ni leur attache en tête ni ce qui reprend leur poussée à ce niveau ne sont générés, et le rapport donne cette poussée.
- Les goussets de treillis, échantignolles et attaches de lisses ne sont pas vérifiés.

**Modèle**

- Aucun joint de dilatation n'est modélisé : un simple avertissement apparaît au-delà de 100 m.
- Grugeages : seule une barre ajoutée, de rôle « barre libre », en I ou en U, qui arrive d'équerre sur l'âme d'une poutre en I, est arrêtée à 10 mm de cette âme et grugée d'elle-même. Une porteuse en U, une barre de biais, l'arrivée sur un poteau et un grugeage plus profond que la demi-hauteur ne sont pas traités : ils se font à la main, avec la commande Gruger. Les cornières ou la platine qui tiennent l'about ne sont pas posées, et la section grugée n'est pas vérifiée. Les barres du générateur n'en reçoivent pas : leurs assemblages évitent tout contact de semelle à semelle.
- Pas de contrainte entre deux pièces retouchées, ni d'ouverture de fichiers DWG ou DXF.
- Un jarret plus haut que le profil où il se découpe est signalé, avec la hauteur à ne pas dépasser : il est alors à reconstituer en tôle, et SteelPlan n'en donne ni les tôles ni la commande.
- Lisses : elles vont toujours d'un poteau ou d'un potelet à l'autre, jamais coupées sous le rampant. Au sommet d'un pignon pentu ou au droit d'une ferme, la tôle monte donc encore sans appui, de plus de trois mètres parfois. La cornière de rive qui tient la tête du bardage de pignon n'est pas modélisée.
- Ouvertures : la menuiserie n'est pas traitée, ni les percements de toiture. Le poids d'un portail n'est pas compté. Ne sont pas vérifiés le plat qui tient la tête d'un montant ni les boulons d'about des lisses.
- Couverture et bardage : le catalogue est générique. La portée admissible d'un élément entre deux appuis, la densité de fixation sous vent et les ponts thermiques dépendent du fabricant et ne sont pas vérifiés : la plus grande portée de chaque pan est écrite sur sa planche et sur la commande, à comparer à la fiche du fabricant. Les coupes de noue, de lanterneau et de raccord entre deux bâtiments ne sont pas traitées.

**Fichiers et chiffrage**

- DSTV : aucun fichier n'a encore été lu par une machine réelle. Les tests relisent chaque fichier avec un lecteur écrit d'après la norme, rebâtissent la pièce et la superposent à celle du modèle, ce qui ne remplace pas un essai : faites percer et mesurer une pièce avant toute série. Sont exportés les profils I, U, L, les tubes et les plats ; les ronds, les Z et C formés à froid et les jarrets sont écartés et nommés. La fente d'about d'un tube n'est pas décrite par le format : elle est rappelée dans l'en-tête et reste à scier.
- IFC : les barres sont exportées sans leurs perçages par défaut, car certains lecteurs soustraient mal les trous. La maquette n'a qu'un seul niveau.
- DXF R12 : la cotation n'est pas associative ; les cotes et les hachures sont exportées en traits.
- Variantes et indices : un projet en garde quarante au plus. L'écart de prix entre deux variantes vaut ce que vaut la grille de prix ; les massifs n'y sont pas chiffrés, alors que des pieds encastrés les alourdissent. « Ce qui change » compare les fichiers, pas ce que l'atelier a réellement débité.
- La grille de prix par défaut donne des ordres de grandeur, pas des prix de marché : un devis établi avec elle reste intitulé « Projet de devis ».
- Devis : les mentions contrôlées sont celles d'un devis de travaux en France, relevées en décembre 2026. Elles ne remplacent pas l'avis de votre comptable, et les conditions générales de vente ne sont pas jointes.
- Les tolérances de la fiche de contrôle et la consommation du bon de peinture sont des valeurs usuelles, à confirmer par le plan qualité du fabricant et les fiches techniques du fournisseur.
- La sauvegarde automatique est un filet de sécurité, pas un substitut au fichier projet : il n'y en a qu'une par navigateur, et deux projets ouverts dans deux fenêtres s'y remplacent. L'historique d'annulation n'est pas conservé d'une session à l'autre.
- Usage sans réseau : la copie appartient au navigateur. Vider ses données l'efface, avec la sauvegarde automatique ; le fichier `.steelplan`, lui, est à vous.

Les résultats sont une aide à la conception et doivent être validés par un ingénieur structure responsable.

## Licence

Aucune licence n'est encore définie : le code est consultable, mais tous droits sont réservés.