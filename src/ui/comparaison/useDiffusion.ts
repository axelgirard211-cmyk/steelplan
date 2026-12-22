import { diffuser, prochainIndice, retirerDiffusion } from '../../core/comparaison/diffusion';
import { ETATS_MAX } from '../../core/model/etats';
import type { ProjectParams } from '../../core/model/project';
import { SAISIE_INVALIDE, useEtatModele } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import { jourLocal } from '../format';

/** Inscrire ou retirer une diffusion, depuis le cartouche comme depuis « Ce qui change ». */
export function useDiffusion(): {
  /** La lettre qui sera inscrite. */
  readonly prochain: string;
  /** Ce qui empêche d'inscrire, ou une chaîne vide. */
  readonly empechement: string;
  readonly inscrire: () => void;
  readonly retirer: () => void;
} {
  const edit = useProjectStore((s) => s.edit);
  const etats = useProjectStore((s) => s.project.etats);
  const derniere = useProjectStore((s) => s.project.meta.revisions.at(-1)?.indice ?? '');
  const prochain = useProjectStore((s) => prochainIndice(s.project));
  const { aJour } = useEtatModele();
  // Ce qui part à l'atelier est gardé : encore faut-il que cela se construise.
  const empechement = !aJour
    ? SAISIE_INVALIDE
    : etats.length >= ETATS_MAX
      ? `Au plus ${ETATS_MAX} variantes et indices par projet : retirer des variantes d’abord.`
      : '';

  const appliquer = (libelle: string, suivant: (p: ProjectParams) => ProjectParams): void =>
    edit(libelle, (d) => void Object.assign(d, suivant(useProjectStore.getState().project)));

  return {
    prochain,
    empechement,
    inscrire: () => appliquer(`Inscrire la diffusion ${prochain}`, (p) => diffuser(p, jourLocal())),
    retirer: () => appliquer(`Retirer la diffusion ${derniere}`, retirerDiffusion),
  };
}
