import { useEffect, useMemo, useRef, useState } from 'react';
import { parametresModifies } from '../../core/comparaison/parametres';
import type { VarianteProposee } from '../../core/comparaison/scenarios';
import { appliquerVariante, ETATS_MAX, mettreDeCote, nomLibre, passerA, sansEtats, SOLUTION_DE_DEPART, variantesDe } from '../../core/model/etats';
import type { ProjectParams } from '../../core/model/project';
import { useEtatModele, useProjetEffectif } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import { INTERROMPU } from '../enFond';
import { jourLocal } from '../format';
import { comparerEnFond } from './comparerEnFond';
import { PropositionsFiche, type Message } from './PropositionsFiche';
import { EN_COURS, TableVariantes, type ActionsDeVariante, type Colonne } from './TableVariantes';
import { useBilans } from './useBilans';
import '../theme/comparaison.css';

const INVALIDE = 'La saisie en cours ne se construit pas : la corriger d’abord dans Paramètres.';
const PLEIN = `Au plus ${ETATS_MAX} variantes et indices par projet : en retirer avant d’en ajouter.`;

/**
 * VARIANTES — portique ou treillis, S235 ou S355, laquelle est la moins chère ?
 *
 * ⚠ Toutes les variantes se recalculent avec le site, les charges et les prix du
 * projet en cours. Une grille de prix corrigée se voit donc partout à la fois,
 * et l'on ne compare jamais deux chiffrages de dates différentes.
 */
export function VariantesPanel(): JSX.Element {
  const project = useProjectStore((s) => s.project);
  const edit = useProjectStore((s) => s.edit);
  const effectif = useProjetEffectif();
  const { aJour } = useEtatModele();
  const [note, setNote] = useState('');
  const redimensionnement = useRef<(() => void) | null>(null);
  useEffect(() => () => redimensionnement.current?.(), []);

  // L'objet effectif ne change pas quand on range une variante : son bilan reste bon.
  const enCours = aJour ? effectif : project;
  const { site, loads, atelier, prix } = project;
  const variantes = useMemo(
    () => variantesDe(project).map((e) => ({ e, projet: appliquerVariante(project, e) })),
    [project],
  );
  const bilanDe = useBilans([
    { id: EN_COURS, projet: enCours, cle: [enCours] },
    ...variantes.map(({ e, projet }) => ({ id: e.id, projet, cle: [e.projet, site, loads, atelier, prix] })),
  ]);
  const colonnes: Colonne[] = [
    { id: EN_COURS, nom: project.variante, date: '', etat: bilanDe(EN_COURS), differences: [] },
    ...variantes.map(({ e, projet }) => ({
      id: e.id,
      nom: e.nom,
      date: e.date,
      etat: bilanDe(e.id),
      differences: parametresModifies(enCours, projet),
    })),
  ];

  /** Applique une opération au projet TEL QU'IL EST quand elle arrive, en un seul pas d'annulation. */
  const appliquer = (libelle: string, suivant: (p: ProjectParams) => ProjectParams): void =>
    edit(libelle, (d) => void Object.assign(d, suivant(useProjectStore.getState().project)));

  const plein = project.etats.length >= ETATS_MAX;
  const figeable = !aJour ? INVALIDE : plein ? PLEIN : '';

  const actions: ActionsDeVariante = {
    renommer: (id, nom) =>
      id === EN_COURS
        ? appliquer('Nommer l’état en cours', (p) => ({ ...p, variante: nom }))
        : appliquer('Renommer la variante', (p) => ({
            ...p,
            etats: p.etats.map((e) => (e.id === id ? { ...e, nom: nom || nomLibre(p, 'Variante') } : e)),
          })),
    passerA: (id) => appliquer(`Passer à la variante « ${project.etats.find((e) => e.id === id)?.nom ?? ''} »`, (p) => passerA(p, id, jourLocal())),
    supprimer: (id) => appliquer('Retirer la variante', (p) => ({ ...p, etats: p.etats.filter((e) => e.id !== id) })),
    mettreDeCote: () => appliquer('Garder une copie de l’état en cours', (p) => mettreDeCote(p, p.variante || SOLUTION_DE_DEPART, jourLocal())),
    redimensionner: (id) => {
      const v = variantes.find((x) => x.e.id === id);
      if (!v) return;
      redimensionnement.current?.();
      setNote(`Dimensionnement de « ${v.e.nom} »…`);
      const tache = comparerEnFond('variante', { projet: sansEtats(v.projet), id: 'juste' }, (a) =>
        setNote(`Dimensionnement de « ${v.e.nom} » : ${a.libelle}, ${a.fait} sur ${a.total}`),
      );
      redimensionnement.current = tache.interrompre;
      tache.resultat.then(
        (r) => {
          appliquer(`Redimensionner « ${v.e.nom} »`, (p) => ({
            ...p,
            etats: p.etats.map((e) => (e.id === id ? { ...e, projet: { ...r.projet, variante: e.nom } } : e)),
          }));
          setNote(r.reserves.length > 0 ? `« ${v.e.nom} » ne tient pas encore : ${r.reserves.join(' ; ')}.` : '');
        },
        (e: Error) => setNote(e.message === INTERROMPU ? '' : `« ${v.e.nom} » : ${e.message}`),
      );
    },
  };

  const chargement = useProjectStore((s) => s.chargement);
  /** Range la variante obtenue. La colonne se voit : seul l'inattendu se dit. */
  const ranger = (nom: string, v: VarianteProposee): Message | null => {
    const etat = useProjectStore.getState();
    // Un autre projet a été ouvert pendant le calcul : cette variante n'est pas la sienne.
    if (etat.chargement !== chargement) return { ton: 'erreur', texte: 'un autre projet a été ouvert entre-temps.' };
    if (parametresModifies(etat.project, v.projet).length === 0) return { ton: 'ok', texte: 'l’état en cours est déjà celui-là.' };
    if (etat.project.etats.length >= ETATS_MAX) return { ton: 'erreur', texte: PLEIN };
    const libre = nomLibre(etat.project, nom);
    appliquer(`Variante « ${libre} »`, (p) => mettreDeCote(p, libre, jourLocal(), v.projet));
    return v.reserves.length > 0 ? { ton: 'erreur', texte: `ne tient pas encore, ${v.reserves.join(' ; ')}.` } : null;
  };

  return (
    <section className="principal variantes">
      <div className="barre-outils">
        <span className="compte">
          {variantes.length === 0
            ? 'Aucune variante mise de côté'
            : `${variantes.length} variante${variantes.length > 1 ? 's' : ''} à côté de l’état en cours`}
          , aux prix et sous les charges du projet
        </span>
      </div>
      {note && (
        <p className="note" role="status">
          {note}
        </p>
      )}
      <PropositionsFiche projet={enCours} empechement={figeable} onVariante={ranger} />
      <TableVariantes colonnes={colonnes} actions={actions} figeable={figeable} />
    </section>
  );
}
