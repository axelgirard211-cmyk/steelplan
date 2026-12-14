# Traduction de l'interface

L'interface se traduit par des fichiers JSON, un par langue, dans `src/i18n/` :

- `fr.json` — la référence. Toute nouvelle clé y est déclarée d'abord.
- `en.json` — l'anglais. Mêmes clés, valeurs traduites.

Chaque clé porte un texte ; les parties variables s'écrivent entre accolades
(`{n}`, `{nom}`…) et doivent se retrouver telles quelles dans chaque langue.
Le test `src/i18n/__tests__/traductions.test.ts` vérifie qu'aucune clé ne manque
et que les paramètres concordent.

Dans le code :

```tsx
import { useT } from '../i18n';      // dans un composant React
const t = useT();
<button>{t('fichier.ouvrir')}</button>

import { t } from '../i18n';         // hors composant (messages, confirmations)
signaler(t('fichier.projetOuvert', { nom }));
```

La langue choisie dans l'en-tête est retenue par le navigateur (`steelplan.langue`).

## Ajouter une langue

1. Copier `src/i18n/fr.json` sous `src/i18n/<code>.json` et en traduire les valeurs.
2. L'importer dans `src/i18n/index.ts` et l'inscrire dans `DICTIONNAIRES` et `LANGUES`.
3. L'ajouter à la liste `traductions` du test.

## Périmètre

Seule l'**interface** se traduit. Les planches, nomenclatures et exports
(PDF, DXF, IFC, DSTV, CSV) restent en français : ce sont des documents
d'exécution, qui ne doivent pas changer selon le navigateur qui les produit.

Déjà extraits : en-tête, étapes, menu ☰, barre de fichier (messages compris), aide des
raccourcis, fenêtres. Le contenu des onglets (saisie, vérifications, plans,
nomenclatures, assistant…) reste à extraire, onglet par onglet.
