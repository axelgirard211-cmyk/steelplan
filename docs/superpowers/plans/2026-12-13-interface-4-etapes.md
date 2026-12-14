# Interface en 4 étapes — plan

**Spec :** docs/superpowers/specs/2026-12-13-interface-4-etapes-design.md

1. `src/state/navigation.ts` : `type Etape = 'concevoir' | 'verifier' | 'plans' | 'fabriquer'`, `etapeDe(o: Onglet): Etape | null` (catalogue → null), `ETAPES` (étape → onglet d'entrée). Test `src/state/__tests__/etapes.test.ts`.
2. `src/ui/raccourcis.ts` + i18n : touches 1–7 renumérotées dans l'ordre des étapes. Test raccourcis existant + cas 1→projet, 2→verifications, 4→nomenclatures.
3. `src/App.tsx` : en-tête (barre d'étapes, menu ☰ `src/ui/MenuPrincipal.tsx`), sous-barre de Concevoir. `BarreDeFichier` ne garde qu'Enregistrer + l'état ; Nouveau / Ouvrir / Enregistrer sous passent par les évènements existants.
4. `ProjetPanel` : retrait du `Parcours`, fiches sur une colonne.
5. CSS : tokens et composants (`global.css`, `onglets.css`, `projet.css`).
6. Vérif : `npx tsc --noEmit`, `npx vitest run`, captures avant/après clair + sombre + 1024 px.
