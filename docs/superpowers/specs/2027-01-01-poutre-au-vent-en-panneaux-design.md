# Poutre au vent en panneaux — design

**Pourquoi.** La poutre au vent n'avait qu'une croix par versant. Au-delà de 24 m, ses diagonales passaient sous 14° de la traverse, dépassaient 12 m et, vers 30 m, ne trouvaient plus de gousset. Demande validée par axel le 01/01/2027.

**Approches.**
- Découper au droit des pannes (retenue) : elles font les montants, aucune pièce nouvelle.
- Ajouter des butons tubulaires à mi-versant : des pièces et des attaches de plus, pour un rôle que les pannes tiennent déjà.
- Passer en K : plus court, mais encore trop couché à 30 m de versant.

**Règles** (`src/core/model/poutreAuVent.ts`).
- Jusqu'à 24 m de versant, rien ne change, ni le dessin ni les noms (`CVT-0-0-d1`).
- Au-delà, le plus petit nombre de panneaux dont chaque diagonale reste à 34° au moins de la traverse et sort d'un tube de 12 m. Les nœuds vont à la panne la plus proche de parts égales. Noms : `CVT-0-0-p1-d1`.
- Sans panne, pas de montant : une seule croix, et un avertissement.
- Le joint d'une traverse en deux tronçons évite aussi les goussets intermédiaires.
- Un panneau effacé à la main compte la poutre comme perdue : les autres prennent son effort.

**Calcul.** Toutes les diagonales sont vérifiées sous l'effort du panneau d'égout, le plus chargé. La compression des pannes qui font montant n'entre pas dans leur taux : le rapport la chiffre.
