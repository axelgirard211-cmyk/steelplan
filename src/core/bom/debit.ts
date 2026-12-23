import { getProfile } from '../catalog/index';
import { groupByMark, grouperParRepere } from '../build/marks';
import { LIBELLE_TOLE, type Plate, type StructuralModel } from '../build/types';
import { haunchMassKg, haunchPaintM2, platePaintM2 } from '../build/buildProject';
import { anglesDuJarret, jarretCouche } from '../geometry/jarret';
import {
  cutAngleDeg,
  cutLengths,
  memberMassKg,
  memberPaintM2,
  type Member,
} from '../geometry/member';
import { aLEndroit } from '../geometry/retournements';
import { roundTenth } from '../math/tolerance';
import type { SteelGradeId } from '../catalog/types';
import { jarretsParRepere } from './jarrets';

/**
 * LISTE DE DÉBIT.
 *
 * Une ligne par REPÈRE, pas par pièce : le repère est par définition l'ensemble
 * des pièces interchangeables, donc exactement ce que l'atelier débite en série.
 *
 * ⚠ Rien n'est recalculé ici. Longueurs, angles et masses sont relus du modèle,
 * qui les tient déjà des mêmes fonctions que les plans de débit. Une nomenclature
 * qui refait ses propres calculs finit toujours par ne plus dire la même chose
 * que le plan qu'elle accompagne.
 */
export interface DebitLine {
  readonly mark: string;
  readonly designation: string;
  readonly profileId: string;
  readonly grade: SteelGradeId;
  /** Longueur hors tout, d'une pointe à l'autre (mm) : ce que donne le mètre, et ce qu'on sort du stock. */
  readonly length: number;
  /** Angle de chaque coupe avec l'axe de la pièce, comme sur son plan : 90° d'équerre. */
  readonly angleStart: number;
  readonly angleEnd: number;
  readonly holes: number;
  readonly notches: number;
  readonly quantity: number;
  readonly massUnit: number;
  readonly massTotal: number;
  readonly paintM2: number;
}

const surLaScie = (m: Member, bout: 'start' | 'end'): number => roundTenth(90 - cutAngleDeg(m, bout));

/** Liste de débit des barres et des jarrets, dans l'ordre des repères. */
export function debitList(model: StructuralModel): DebitLine[] {
  const out: DebitLine[] = [];

  for (const [mark, pieces] of groupByMark(model.members)) {
    // Vue comme sur son plan : « origine » y désigne le même about.
    const m = aLEndroit(pieces[0] as Member);
    const profil = getProfile(m.profileId);
    /*
     * ⚠ Masse de la pièce FINIE, grugeages déduits — et non masse de la barre
     * brute. Les deux diffèrent, et la nomenclature affichait la seconde sous un
     * total intitulé « masse à livrer » : le logiciel annonçait alors 29 776 kg
     * en synthèse et 29 771 kg au colisage, deux chiffres sous le même nom.
     *
     * Ce qu'on livre, lève et pèse au pont bascule, c'est la pièce grugée.
     */
    const massUnit = memberMassKg(m);
    out.push({
      mark,
      designation: libelleRole(m),
      profileId: profil.id,
      grade: m.grade,
      length: cutLengths(m).horsTout,
      angleStart: surLaScie(m, 'start'),
      angleEnd: surLaScie(m, 'end'),
      holes: m.holes.length,
      notches: m.notches.length,
      quantity: pieces.length,
      massUnit,
      massTotal: massUnit * pieces.length,
      paintM2: memberPaintM2(m) * pieces.length,
    });
  }

  // Jarrets : ce ne sont pas des barres prismatiques, leur longueur est celle
  // qu'ils prennent dans le profil d'où on les découpe.
  for (const { jarret: h, nombre } of jarretsParRepere(model)) {
    const massUnit = haunchMassKg(h);
    const couche = jarretCouche(h);
    const { racine, pointe } = anglesDuJarret(couche);
    out.push({
      mark: h.mark,
      designation: 'Jarret',
      profileId: getProfile(h.profileId).id,
      grade: h.grade,
      length: couche.longueur,
      // Avec sa semelle, comme sur son plan ; l'angle aigu, comme pour une barre.
      angleStart: roundTenth(Math.min(racine, 180 - racine)),
      angleEnd: roundTenth(pointe),
      holes: 0,
      notches: 0,
      quantity: nombre,
      massUnit,
      massTotal: massUnit * nombre,
      paintM2: haunchPaintM2(h) * nombre,
    });
  }

  return out;
}

/**
 * LISTE DES TÔLES. Les platines, goussets et raidisseurs se débitent à part : ce
 * n'est pas de la barre mais de la tôle, souvent découpée sur une autre machine.
 */
export interface ToleLine {
  readonly mark: string;
  readonly designation: string;
  readonly grade: SteelGradeId;
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
  readonly holes: number;
  readonly holeDiameter: number;
  readonly quantity: number;
  readonly massUnit: number;
  readonly massTotal: number;
  /** Deux faces et chant : une tôle se peint et se facture comme une barre. */
  readonly paintM2: number;
}


export function toleList(model: StructuralModel, masse: (pl: Plate) => number): ToleLine[] {
  const out: ToleLine[] = [];
  for (const [mark, toles] of grouperParRepere(model.plates, (pl) => pl.mark)) {
    const pl = toles[0] as Plate;
    const ys = pl.outline.map((q) => q.y);
    const zs = pl.outline.map((q) => q.z);
    const massUnit = masse(pl);
    out.push({
      mark,
      designation: LIBELLE_TOLE[pl.kind],
      grade: pl.grade,
      width: Math.max(...ys) - Math.min(...ys),
      height: Math.max(...zs) - Math.min(...zs),
      thickness: pl.thickness,
      holes: pl.holes.length,
      holeDiameter: pl.holes[0]?.d ?? 0,
      quantity: toles.length,
      massUnit,
      massTotal: massUnit * toles.length,
      paintM2: platePaintM2(pl) * toles.length,
    });
  }
  return out;
}

/**
 * Le nom d'une pièce d'après son rôle.
 *
 * ⚠ Le même partout : liste de débit, détails, ordre de montage et maquette IFC. Trois
 * tables donnaient à AT1 deux noms, et l'atelier cherchait la seconde pièce.
 */
export function libelleRole(m: Pick<Member, 'role'>): string {
  const libelles: Record<Member['role'], string> = {
    poteau: 'Poteau',
    traverse: 'Traverse',
    console: 'Console de débord',
    jarret: 'Jarret',
    panne: 'Panne',
    lisse: 'Lisse de bardage',
    potelet: 'Potelet de pignon',
    chevetre: 'Chevêtre d’ouverture',
    'membrure-sup': 'Membrure supérieure',
    'membrure-inf': 'Membrure inférieure',
    montant: 'Montant de ferme',
    diagonale: 'Diagonale de ferme',
    contreventement: 'Contreventement',
    lierne: 'Lierne',
    attache: 'Échantignolle',
    equerre: 'Équerre de lisse',
    libre: 'Barre libre',
  };
  return libelles[m.role];
}
