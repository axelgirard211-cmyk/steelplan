# Interface en 4 étapes — design

**Pourquoi.** L'interface comptait 7 onglets, plus 4 « étapes » dans l'onglet Projet qui redisaient la même chose, et trois vues du même modèle 3D. L'en-tête donnait le même poids à 9 commandes. Objectif (demande d'axel, 13/12/2026) : rendre SteelPlan plus simple à utiliser, sans toucher aux calculs ni aux exports.

**Approches envisagées.**
1. Nouveau style seulement (mêmes 7 onglets) : peu de risque, gain faible.
2. **Restructurer en 4 étapes (retenue par axel)** : la navigation suit le travail, Vue 3D et Édition passent sous Concevoir, les outils rares dans un menu.
3. Refonte totale écran par écran : plus long, plus de validations.

**Design.**
- En-tête : marque, nom du projet (mène au cartouche), barre d'étapes centrale **1 Concevoir · 2 Vérifier · 3 Plans · 4 Fabriquer**, chacune avec son statut (erreurs de saisie, taux / hors domaine, masse). À droite : état de sauvegarde, Annuler / Rétablir en icônes, **Enregistrer**, menu ☰ (Nouveau, Ouvrir, Enregistrer sous, Catalogue de profils, Thème, Langue, Raccourcis).
- Concevoir a une sous-barre : **Paramètres · Modèle 3D · Édition 3D / 2D**. Les onglets internes (`Onglet`) ne changent pas : chaque onglet appartient à une étape (`etapeDe`).
- Paramètres : les cartes « parcours » disparaissent (la barre d'étapes les remplace), les fiches passent sur une colonne, l'aperçu 3D prend la place libérée.
- Raccourcis : 1–4 les étapes, 5 Modèle 3D, 6 Édition, 7 Catalogue.
- Style : tokens rafraîchis (rayons, ombres légères, boutons), clair et sombre conservés.

**Non-objectifs.** Calculs, planches, exports, contenu des fiches : inchangés. Les textes nouveaux passent par i18n (fr + en), en s'appuyant sur la PR 32.
