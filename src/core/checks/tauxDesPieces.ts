import { buildProject } from '../build/buildProject';
import type { ProjectParams } from '../model/project';
import { runChecks } from './index';
import { RATIO_LABELS, resultatDe, tauxParPiece } from './types';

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

export function tauxDesPieces(p: ProjectParams): TauxDesPieces {
  const m = buildProject(p);
  const rapport = runChecks(p, m);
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

/** Ce qu'il faut savoir d'un coup d'œil : ce qui ne tient pas, ce qui dépasse, et la pièce la plus chargée. */
export interface BilanDesTaux {
  readonly tombent: readonly string[];
  readonly depassent: readonly string[];
  readonly pire: { readonly taux: number; readonly ids: readonly string[] } | null;
}

export function bilanDesTaux(l: TauxDesPieces): BilanDesTaux {
  const lus = Object.entries(l);
  const pire = lus.reduce((a, [, x]) => Math.max(a, x.taux ?? -1), -1);
  return {
    tombent: lus.filter(([, x]) => x.tombe).map(([id]) => id),
    depassent: lus.filter(([, x]) => (x.taux ?? 0) > 1).map(([id]) => id),
    pire: pire < 0 ? null : { taux: pire, ids: lus.filter(([, x]) => x.taux === pire).map(([id]) => id) },
  };
}
