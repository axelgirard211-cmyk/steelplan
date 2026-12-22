import type { Bom } from '../bom/index';
import {
  ecrireAssemblage,
  estDoublementSymetrique,
  piecesSoudees,
  presentationsDeTole,
  signatureDeBarre,
  signatureDeJarret,
  signatureDeTole,
  type PieceSoudee,
} from '../build/marks';
import type { StructuralModel } from '../build/types';
import type { SteelGradeId } from '../catalog/types';
import { holeSignature, type Hole } from '../geometry/holes';
import { cutLengths, type Member } from '../geometry/member';
import { notchSignature } from '../geometry/notches';
import { decimal } from '../math/nombre';

/**
 * FICHES DE PIÈCES — un état du projet, réduit à ce qui se compare.
 *
 * Une fiche par repère : sa signature, qui dit si c'est la même pièce, et les
 * grandeurs qui permettent de dire en quoi elle a changé.
 */

export type Genre = 'barre' | 'jarret' | 'tole';

export interface EtatDePiece {
  readonly repere: string;
  readonly quantite: number;
  /** « IPE 400 S235, 5 640 mm » ou « 200 × 560 × 25 S235 ». */
  readonly description: string;
  readonly masseUnitaire: number;
}

/** Une pièce type d'un état : tout ce qu'il faut pour la comparer et la décrire. */
export interface Fiche extends EtatDePiece {
  readonly genre: Genre;
  readonly cle: string;
  /** Nature : deux pièces ne s'apparient que si elle est la même. */
  readonly nature: string;
  readonly designation: string;
  readonly nuance: SteelGradeId;
  readonly profil: string;
  /** Grandeurs comparées une à une, avec leur libellé. */
  readonly grandeurs: readonly Grandeur[];
  /**
   * Façons équivalentes de présenter la pièce : une tôle se retourne, un profil
   * en I tourne d'un demi-tour. Les trous s'y comparent un à un.
   */
  readonly vues: readonly { readonly contour: string; readonly trous: readonly string[] }[];
  /** Écritures des assemblages dont cette barre est la pièce porteuse. */
  readonly assemblages: ReadonlyMap<string, { n: number; soudees: readonly PieceSoudee[] }>;
}

export interface Grandeur {
  readonly nom: string;
  readonly valeur: number;
  readonly unite: string;
  readonly decimales: number;
}

/* ------------------------------------------------------------------ */
/* Fiches                                                              */
/* ------------------------------------------------------------------ */

export function fiches(model: StructuralModel, bom: Bom): Fiche[] {
  const out: Fiche[] = [];
  const debit = new Map(bom.debit.map((l) => [l.mark, l]));
  const toles = new Map(bom.toles.map((l) => [l.mark, l]));
  const soudees = piecesSoudees(model.members, model.plates, model.haunches);
  const vues = new Set<string>();

  const parRepere = new Map<string, Member[]>();
  for (const m of model.members) {
    const l = parRepere.get(m.mark);
    if (l) l.push(m);
    else parRepere.set(m.mark, [m]);
  }
  for (const [mark, barres] of parRepere) {
    const ligne = debit.get(mark);
    const m = barres[0];
    if (!ligne || !m) continue;
    const l = cutLengths(m);
    out.push({
      genre: 'barre',
      cle: `barre|${signatureDeBarre(m)}`,
      nature: `barre|${m.role}`,
      repere: mark,
      designation: ligne.designation,
      quantite: ligne.quantity,
      profil: m.profileId,
      nuance: m.grade,
      description: `${m.profileId} ${m.grade}, ${decimal(l.max, 0)} mm`,
      masseUnitaire: ligne.massUnit,
      grandeurs: [
        { nom: 'longueur', valeur: l.max, unite: 'mm', decimales: 0 },
        { nom: 'coupe d’origine', valeur: ligne.angleStart, unite: '°', decimales: 1 },
        { nom: 'coupe d’extrémité', valeur: ligne.angleEnd, unite: '°', decimales: 1 },
      ],
      vues: vuesDeBarre(m),
      assemblages: assemblagesDe(barres, soudees),
    });
  }

  for (const h of model.haunches) {
    if (vues.has(h.mark)) continue;
    vues.add(h.mark);
    const ligne = debit.get(h.mark);
    if (!ligne) continue;
    out.push({
      genre: 'jarret',
      cle: `jarret|${signatureDeJarret(h)}`,
      nature: 'jarret',
      repere: h.mark,
      designation: ligne.designation,
      quantite: ligne.quantity,
      profil: h.profileId,
      nuance: h.grade,
      description: `${h.profileId} ${h.grade}, ${decimal(ligne.length, 0)} × ${decimal(h.rootDepth, 0)} mm`,
      masseUnitaire: ligne.massUnit,
      grandeurs: [
        { nom: 'longueur', valeur: ligne.length, unite: 'mm', decimales: 0 },
        { nom: 'hauteur au genou', valeur: h.rootDepth, unite: 'mm', decimales: 0 },
      ],
      vues: [{ contour: '', trous: [] }],
      assemblages: new Map(),
    });
  }

  for (const pl of model.plates) {
    if (vues.has(pl.mark)) continue;
    vues.add(pl.mark);
    const ligne = toles.get(pl.mark);
    if (!ligne) continue;
    out.push({
      genre: 'tole',
      cle: `tole|${signatureDeTole(pl)}`,
      nature: `tole|${pl.kind}`,
      repere: pl.mark,
      designation: ligne.designation,
      quantite: ligne.quantity,
      profil: '',
      nuance: pl.grade,
      description: `${decimal(ligne.width, 0)} × ${decimal(ligne.height, 0)} × ${decimal(ligne.thickness, 0)} ${pl.grade}`,
      masseUnitaire: ligne.massUnit,
      grandeurs: [
        { nom: 'largeur', valeur: ligne.width, unite: 'mm', decimales: 0 },
        { nom: 'hauteur', valeur: ligne.height, unite: 'mm', decimales: 0 },
        { nom: 'épaisseur', valeur: ligne.thickness, unite: 'mm', decimales: 0 },
      ],
      vues: presentationsDeTole(pl),
      assemblages: new Map(),
    });
  }
  return out;
}

function vuesDeBarre(m: Member): Fiche['vues'] {
  const fentes = (m.fentes ?? []).map((f) => `${f.about}:${Math.round(f.longueur)}x${f.largeur}`).join(',');
  const contour = `${notchSignature(m.notches)}|${fentes}`;
  const trous = (l: readonly Hole[]): string[] => holeSignature(l).split(',').filter((x) => x !== '');
  const tournes = m.holes.map((h) => ({ ...h, at: { y: -h.at.y, z: -h.at.z } }));
  return estDoublementSymetrique(m.profileId)
    ? [{ contour, trous: trous(m.holes) }, { contour, trous: trous(tournes) }]
    : [{ contour, trous: trous(m.holes) }];
}

/** Assemblages dont ces barres sont porteuses, écrits avec des signatures et comptés. */
function assemblagesDe(
  barres: readonly Member[],
  soudees: ReadonlyMap<string, readonly PieceSoudee[]>,
): Map<string, { n: number; soudees: readonly PieceSoudee[] }> {
  const out = new Map<string, { n: number; soudees: readonly PieceSoudee[] }>();
  for (const m of barres) {
    if (m.porteur !== null) continue;
    const pieces = soudees.get(m.id) ?? [];
    const cle = ecrireAssemblage(m, pieces, (x) => x.signature);
    const connu = out.get(cle);
    if (connu) connu.n += 1;
    else out.set(cle, { n: 1, soudees: pieces });
  }
  return out;
}
