# Chiffrage complet, calcul du genou, variantes et hors ligne — design

**Pourquoi.** Demande d'axel (21/12/2026) : « refais la 3D et tout ce que tu peux améliorer sur le logiciel ». La 3D est traitée dans un autre fil. Ce document couvre le reste, à partir de la liste de priorités du 14/12 (« une simplicité et performance max pour les entreprises de charpente métallique »).

**Ce qui manque aujourd'hui.**
- Le chiffrage s'arrête à l'acier : couverture et bardage ne comptent que comme charges. Il faut un tableur à côté pour répondre à un client.
- Le chiffrage n'est pas un devis : rien à envoyer.
- Le genou annonce lui-même qu'il ne regarde ni l'âme ni la semelle du poteau ; une panne formée à froid, que la flexion latérale de sa semelle libre n'est pas calculée. Deux manques du côté dangereux.
- Un gabarit livré (bâtiment industriel) s'ouvre avec un pied à 206 % et des attaches de contreventement à 104 % : le test ne regardait que les barres.
- Comparer deux solutions ou deux indices se fait à la main.
- Une coupure de réseau sur chantier rend l'application inaccessible ; le calcul bloque l'écran à chaque saisie ; l'application charge le moteur PDF et 3D trop tôt.

**Approches envisagées.**
1. *Un tableau de prix au m² à saisir* : rapide, mais les quantités resteraient à la main et ne suivraient pas la géométrie.
2. **Déduire l'enveloppe du modèle (retenu)** : versants, façades et ouvertures existent déjà ; on en tire les bacs à commander, les façonnés, les fixations, le prix, une planche de calepinage et une géométrie que la 3D peut afficher. Une seule source, comme pour l'acier.
3. *Un vrai module bardage par fabricant* : catalogues propriétaires, hors de portée.

**Lots, dans l'ordre. Chacun est testé et validé séparément.**

| Lot | Contenu |
|---|---|
| A | Couverture et bardage : paramètres, géométrie pure (`core/build/enveloppe`), calepinage et nomenclature (`core/bom/enveloppe`), chiffrage, planche, fiche de saisie. Format de fichier 5 → 6 : un projet existant garde son prix, l'enveloppe y est désactivée. |
| B | Devis client en PDF A4 : identité de l'entreprise mémorisée sur le poste, lots, options, TVA, conditions, mentions à compléter signalées. Le déboursé et la marge n'y figurent jamais. |
| C | Genou par composants (EN 1993-1-8 § 6.2.6 : panneau d'âme, âme comprimée et tendue, semelle du poteau, semelle comprimée du jarret), raidisseurs de poteau, flexion latérale de la semelle libre (EN 1993-1-3 § 10.1.4), gabarits vérifiés assemblages compris. |
| D | Variantes dimensionnées et comparées (tonnage, prix, taux), et comparaison de deux indices repère par repère. |
| E | Application installable et utilisable sans réseau (manifeste, service worker). |
| F | Calcul hors du fil d'affichage pendant la saisie, moteur PDF chargé à la demande. |

**Règles tenues.**
- Rien n'est chiffré en silence : un poste à zéro est nommé « non chiffré ».
- Les prix par défaut sont des ordres de grandeur, avec leur source en commentaire ; ils sont là pour être remplacés.
- Toute formule nouvelle est confrontée à un exemple publié ou à une solution exacte dans les tests.
- Ce que le calcul ne couvre pas reste écrit au rapport.

**Non-objectifs.** Vue 3D, dessin 2D, catalogue d'un fabricant de bacs, portées admissibles des bacs (fiche du fabricant), portails et leurs rails.
