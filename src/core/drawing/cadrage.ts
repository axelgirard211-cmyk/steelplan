import { fenetreDe, meilleurFormat, type SheetFormat } from './layout';
import { choisirEchelle } from './scale';
import { pt, type Bbox } from './scene';
import { appliquer, cadrer, type Transform2D } from './view';

/** Place gardée autour du dessin pour ses cotes, ses bulles et ses repères (mm papier). */
export interface Marges {
  readonly gauche: number;
  readonly droite: number;
  readonly haut: number;
  readonly bas: number;
}

export interface Cadrage {
  readonly format: SheetFormat;
  readonly echelle: number;
  readonly t: Transform2D;
  /** Emprise de l'objet sur la feuille. */
  readonly dessin: Bbox;
  /** Fenêtre de dessin de la feuille. */
  readonly fenetre: Bbox;
}

/**
 * CADRAGE D'UNE VUE DU BÂTIMENT : l'échelle, le format et la place du dessin.
 *
 * ⚠ Les marges se comptent en millimètres de PAPIER. Une chaîne de cotes occupe
 * la même place au 1:50 et au 1:200 ; comptée en millimètres de bâtiment, elle
 * sortait de la feuille aux petites échelles et la laissait vide aux grandes.
 * On centre donc l'ensemble — le dessin ET ce qui l'entoure.
 */
export function cadrerSurFeuille(objet: Bbox, marges: Marges, impose?: SheetFormat): Cadrage {
  const zone = (f: SheetFormat): Bbox => {
    const { min, max } = fenetreDe(f);
    return { min: pt(min.x + marges.gauche, min.y + marges.bas), max: pt(max.x - marges.droite, max.y - marges.haut) };
  };
  const echelleSur = (f: SheetFormat): number => choisirEchelle(objet, zone(f));
  const format = impose ?? meilleurFormat(echelleSur);
  const echelle = echelleSur(format);
  const t = cadrer(objet, zone(format), echelle);
  return { format, echelle, t, dessin: { min: appliquer(t, objet.min), max: appliquer(t, objet.max) }, fenetre: fenetreDe(format) };
}
