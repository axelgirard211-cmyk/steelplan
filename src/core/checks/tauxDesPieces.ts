import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import type { ProjectParams } from '../model/project';
import { runChecks } from './index';
import { RATIO_LABELS, resultatDe, tauxParPiece, type ChecksReport } from './types';

/**
 * LE TAUX DE CHAQUE PIÈCE, pour qui la modifie : le chiffre, ce qui le gouverne, ou
 * pourquoi il n'y en a pas. Rien d'autre du rapport : il se rend d'un fil à l'autre.
 */
export interface TauxDUnePieceLu {
  readonly taux: number | null;
  /** Critère qui gouverne une barre ; ou, sans taux, la raison. */
  readonly note: string;
  /** Telle qu'elle est dessinée, rien ne la tient. */
  readonly tombe?: true;
}
export type TauxDesPieces = Readonly<Record<string, TauxDUnePieceLu>>;

/** Les taux d'un projet : pièce par pièce, et assemblage par assemblage. */
export interface TauxDuProjet {
  readonly pieces: TauxDesPieces;
  readonly assemblages: readonly { readonly nom: string; readonly taux: number }[];
}

export function tauxDuProjet(p: ProjectParams): TauxDuProjet {
  const m = buildProject(p);
  const rapport = runChecks(p, m);
  return { pieces: tauxDesPieces(m, rapport), assemblages: rapport.assemblages.map((a) => ({ nom: a.libelle, taux: a.ratio })) };
}

function tauxDesPieces(m: StructuralModel, rapport: ChecksReport): TauxDesPieces {
  const taux = tauxParPiece(rapport);
  return Object.fromEntries([
    ...m.members.map((b): [string, TauxDUnePieceLu] => {
      const { ligne, raison } = resultatDe(rapport, b);
      const sien = rapport.parPiece.get(b.id);
      return [
        b.id,
        {
          taux: ligne?.ratio ?? null,
          note: ligne ? RATIO_LABELS[ligne.gouverne] : (raison ?? 'SteelPlan ne vérifie pas cette pièce.'),
          ...(sien && !sien.ligne && sien.tombe ? { tombe: true as const } : {}),
        },
      ];
    }),
    // Tôles et jarrets se colorent comme sur la page du modèle : au taux de leur repère.
    ...[...m.haunches, ...m.plates].map((x): [string, TauxDUnePieceLu] => [x.id, { taux: taux(x.id, x.mark) ?? null, note: '' }]),
  ]);
}

/**
 * Ce qu'il faut savoir d'un coup d'œil : ce qui ne tient pas, ce qui dépasse, et le plus chargé.
 *
 * ⚠ Assemblages compris : un poteau changé de profil gardait un « taux maxi 0,96 » de bon
 * aloi, quand la tête du potelet voisin était à refaire.
 */
export interface BilanDesTaux {
  readonly tombent: readonly string[];
  readonly depassent: readonly string[];
  /** Assemblages au-delà de 1,00, par leur nom. */
  readonly assemblages: readonly string[];
  /** Des pièces, ou l'assemblage quand c'est lui le plus chargé. */
  readonly pire: { readonly taux: number; readonly ids: readonly string[]; readonly assemblage?: string } | null;
}

export function bilanDesTaux({ pieces, assemblages }: TauxDuProjet): BilanDesTaux {
  const lus = Object.entries(pieces);
  const pire = lus.reduce((a, [, x]) => Math.max(a, x.taux ?? -1), -1);
  const pireAssemblage = assemblages.reduce<TauxDuProjet['assemblages'][number] | null>((a, x) => (x.taux > (a?.taux ?? pire) ? x : a), null);
  return {
    tombent: lus.filter(([, x]) => x.tombe).map(([id]) => id),
    depassent: lus.filter(([, x]) => (x.taux ?? 0) > 1).map(([id]) => id),
    assemblages: assemblages.filter((x) => x.taux > 1).map((x) => x.nom),
    pire: pireAssemblage
      ? { taux: pireAssemblage.taux, ids: [], assemblage: pireAssemblage.nom }
      : pire < 0
        ? null
        : { taux: pire, ids: lus.filter(([, x]) => x.taux === pire).map(([id]) => id) },
  };
}
