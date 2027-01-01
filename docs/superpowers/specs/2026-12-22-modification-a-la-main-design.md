# Tout modifier à la main

Demande d'axel, le 22 décembre 2026 : « Ok mtn fais en sorte qu'on puisse tout modifier à la main comme AutoCAD ».

## Lecture retenue

Chaque pièce du modèle 3D se retouche directement : on la sélectionne, on lance une commande, on désigne des points ou
on tape des cotes. Barres, tôles, jarrets, trous, boulons, soudures. Les plans, le débit, le devis, les exports et les
vérifications suivent. L'éditeur de planches, qui travaille déjà ainsi, reçoit les commandes qui lui manquent.

## Ce qui existe avant

- 3D : on peut ajouter des barres libres, les modifier, et changer le profil d'un poste entier. Une pièce générée, une
  tôle, un jarret, un trou ou une soudure ne se touchent pas.
- 2D : dix-sept commandes, sélection par fenêtre et capture, poignées, accrochage, ortho. Il manque étirer, réseau,
  raccord, chanfrein, décomposer, joindre, les cotes de rayon et d'angle, le copier-coller entre planches.

## Façons de faire examinées

1. **Éclater le modèle** : tout devient libre et les paramètres ne commandent plus rien. Simple, mais changer la portée
   après une seule retouche obligerait à tout redessiner. Écarté.
2. **Des paramètres de plus** : un réglage par file, par panne, par tôle. Ce n'est pas « à la main ». Écarté.
3. **Une couche de retouches posée sur le générateur** (retenue) : le projet garde, pièce par pièce, ce que la main a
   changé. Le générateur tourne toujours ; les retouches s'appliquent sur ce qu'il produit. Portée, pente ou travées
   changent encore, et la retouche suit la pièce.

## Règles

- **Une retouche est relative.** Un about déplacé de 200 mm reste déplacé de 200 mm quand la portée change.
- **Une pièce qui n'existe plus garde sa retouche**, en attente et signalée. Rien ne se perd, rien ne plante.
- **Les assemblages suivent.** Les retouches d'ossature passent avant le calcul des assemblages : un poteau changé de
  profil garde un genou juste, sa traverse recoupée et sa platine percée en face. Les retouches de tôles, de trous et de
  soudures passent après, sur ce que l'assemblage a produit.
- **Les axes ne bougent que sous la main** ; ce sont les coupes, les platines et les perçages qui s'adaptent tant que
  les pièces se rencontrent encore. Un nœud défait est signalé, pas réparé en douce.
- **Un profil changé garde sa face d'appui** (dessous de panne, dessus de traverse, nu extérieur de poteau), sauf demande.
- **Une copie est la même pièce** : même repère, mêmes trous. Elle garde son rôle : copier un portique donne un portique
  assemblé.
- **Une ouverture se mène par son cadre** (`core/edition3d/ouvertures.ts`). Montants, linteau et traverse basse ne sont pas
  quatre barres : les lisses s'y arrêtent, le bardage s'y interrompt, le vent s'y reporte. Les déplacer, les étirer, les
  copier ou les effacer change donc l'ouverture du projet, et le générateur refait la façade autour d'elle. Elle glisse dans
  sa façade, passe sur une autre, et n'est pas posée là où elle ne tient pas : on dit pourquoi. Sortie de là, tournée de
  biais, prise avec autre chose, ou sur demande (« ces barres seules »), ce ne sont plus que des barres. Elle se dessine
  aussi sur la façade, en deux points ou à la cote, et sa fiche en change la nature, les cotes et la façade.
- **Un bâtiment mené d'un bloc reste un bâtiment** (`core/edition3d/bloc.ts`). Déplacé ou tourné à plat en entier, il garde
  ses files dans son propre repère : paramètres, calcul, planches et gestes s'y lisent comme s'il n'avait pas bougé, et le
  résultat est remené où il est. Il suit donc encore une portée ou une pente que l'on change.
- **Une copie se raccorde aux siennes.** Recopiée tout contre l'original, une pièce ne lui prend ni sa traverse, ni ses
  échantignolles, ni ses boulons : chacune cherche les siennes là où elle les attend, et non au plus près.
- **À égalité, la première.** Deux pièces aussi proches, aussi hautes ou aussi grandes l'une que l'autre ne se départagent
  pas à la poussière d'un calcul, qui change dès qu'on tourne le bâtiment. Toute comparaison de ce genre a sa tolérance.
- **Le calcul dit vrai.** Un portique retouché est analysé pour lui-même. Ce qui n'a plus de rôle connu est déclaré non
  vérifié. Ce que la main a ôté est nommé : la diagonale restée seule est vérifiée comprimée, et l'assemblage dont on a
  effacé la platine, le raidisseur ou le cordon reste à justifier.
- **Tout s'annule**, et chaque pièce se rend au générateur d'un geste.

## Données

`ProjectParams.retouches3d` (format 7) : retouches de barres, jarrets, tôles, perçages et soudures par identifiant ; tôles,
jarrets et soudures ajoutés. Les barres ajoutées restent dans `freeMembers`, qui reçoit un rôle, un miroir et des coupes.
Coupes et perçages s'écrivent dans le repère de la pièce : ils la suivent partout.

## Interface

Les gestes sont ceux de l'éditeur de planches et de la DAO : clic pour ajouter à la sélection, Maj pour retirer, fenêtre et
capture au glissé, ligne de commande avec les mêmes alias, `@dx,dy,dz` ou une distance dans la direction du pointeur,
accrochage F3, ortho F8, poignées, Entrée pour relancer, Échap pour sortir. Molette pour zoomer, bouton du milieu pour
déplacer la vue, clic droit glissé pour tourner. Une palette de propriétés modifie une ou plusieurs pièces à la fois.

## Mesurer sur une planche

Une feuille porte souvent des vues à des échelles différentes, et des barres dessinées interrompues. L'échelle du cartouche
ne vaut que pour la vue principale : s'y fier donnait Ø44 à un trou de 22 dans une platine au 1:10.

- Chaque vue générée enregistre son échelle, l'emprise de ce qu'elle dessine et ce qu'elle saute (`DrawScene.vue`).
- `core/drawing/regle.ts` est seul à passer du papier au millimètre vrai : distances, cotes, rayons, valeurs tapées. Un
  point pris sur un trait se mesure comme lui, même là où deux vues se recouvrent ; ailleurs, il appartient à la vue qui
  l'entoure, sinon à la plus proche.
- `core/drawing/poser.ts` tient cette règle après chaque geste : ce que l'on a mené ou copié garde sa taille en vrai et ses
  écarts, et ce que l'on n'a pas touché aussi. Un objet sorti de sa vue en retient l'échelle ; collé dans une autre, il
  prend la sienne, à taille réelle égale.
- Une barre dessinée interrompue emporte ce que sa vue saute : copiée sur une autre feuille, tournée, réduite, elle fait
  toujours ses douze mètres. La vue emportée s'enregistre avec les retouches, et s'en va avec son dernier trait.
- Une vue réduite de moitié avec son titre passe de « ÉLÉVATION — 1:20 » à « ÉLÉVATION — 1:40 », collée sur une planche au
  1:50 aussi (`core/drawing/titresDeVue.ts`). Une pente « 1:10 » dans une note, et le cartouche, restent comme ils sont.
- Une perspective ou un tableau n'ont pas d'échelle : une cote y compte des millimètres de papier, et la ligne de commande
  prévient. Autour d'eux, on mesure comme la vue la plus proche qui en a une.
- `chaqueCote.test.ts` relit avec cette règle toutes les cotes et tous les trous des plans types. Une vue nouvelle qui
  oublierait de s'enregistrer y échoue.

## Ajouter une planche

Le dossier ne contient que ce que le modèle sait dessiner. Pour un détail à soi, une notice ou un croquis de pose, on y
ajoute une feuille blanche, avec son cadre et son cartouche (`core/drawing/planchesAjoutees.ts`).

- Elle ferme le dossier : les planches déjà parties gardent leur numéro. Elle va aux postes que l'on choisit, avec le reste.
- C'est une `RetouchesDePlanche` de plus, avec sa `feuille` : format, échelle, postes. Annuler, enregistrer, comparer deux
  indices et exporter ne connaissent donc rien de nouveau.
- Rien de ce qu'elle porte ne suit le modèle. Elle garde l'empreinte de celui qu'elle montrait, et se dit « à revoir » dès
  qu'il change. On peut l'en dispenser : une notice ne dépend pas de la portée.
- On y colle une planche entière d'un geste, au même endroit. Le cadre et le cartouche, déjà là, ne sont pas copiés ;
  « Tout choisir » les laisse, sur toutes les planches. Un clic ou une fenêtre les prend encore.
- Changer son échelle redessine ce qui est à cette échelle, avec ses textes, qui gardent leur hauteur. Un détail à une autre
  échelle, un tableau ou une note restent comme ils sont (`core/drawing/autreEchelle.ts`).

## Comment on l'éprouve

- Chaque commande est rejouée comme au clavier et à la souris, sur les gabarits et leurs variantes.
- **Des jumeaux** : les mêmes gestes, sur un bâtiment en place et sur le même déplacé et tourné, doivent donner le même
  bâtiment (`jumeaux.test.ts`). C'est ce qui a trouvé les départages à la poussière d'un calcul.
- **Au hasard** : des suites de gestes tirées au sort, en 3D et sur les planches. Après chacun, ce qu'il n'a pas touché n'a
  pas changé, ce qu'il a mené garde ses mesures, les retouches se relisent, et rien ne sort de son cadre.

## Hors du périmètre

Contraintes paramétriques entre pièces retouchées, solides quelconques, ouverture de fichiers DWG.
