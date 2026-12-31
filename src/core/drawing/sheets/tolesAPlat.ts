import type { Plate, StructuralModel } from '../../build/types';
import { dessinerCadre, fenetreDe } from '../layout';
import { SANS_ECHELLE } from '../scale';
import { DrawScene, pt } from '../scene';
import type { Sheet } from '../sheet';
import type { FabricationOptions } from './fabrication';
import { tracerTole, vueDeTole, type VueDeTole } from './toleAPlat';

/**
 * TÔLES À PLAT — le plan de découpe de chaque repère de tôle, une vue cotée par
 * repère, avec la quantité totale à découper.
 *
 * ⚠ Les tôles n'avaient de vue cotée que dans la bande de détails de chaque
 * plan d'assemblage : six tôles s'y partageaient 180 mm et tombaient à un
 * contour de 0,4 mm, et un même gousset, posé sur dix traverses, était redessiné
 * dix fois. Le découpeur reçoit ici chaque repère une fois.
 */

/**
 * Place la plus grande que prend une tôle, cotes et légende comprises (mm).
 * ⚠ Trois rangées égales se partageaient la feuille : une platine d'about de
 * 742 mm tombait au 1:20, plus petite que le gousset d'à côté.
 */
const PLACE = { largeur: 150, hauteur: 122 };
/** Entre deux tôles d'une rangée, et entre deux rangées (mm). */
const ECART = 10;

interface Case {
  readonly pl: Plate;
  readonly nombre: number;
  readonly vue: VueDeTole;
  readonly largeur: number;
  readonly hauteur: number;
}

export function sheetsTolesAPlat(model: StructuralModel, opts: FabricationOptions): Sheet[] {
  const format = opts.format ?? 'A3';
  const fenetre = fenetreDe(format);
  const [L, H] = [fenetre.max.x - fenetre.min.x, fenetre.max.y - fenetre.min.y];

  const parRepere = new Map<string, { pl: Plate; nombre: number }>();
  for (const pl of model.plates) {
    const d = parRepere.get(pl.mark);
    if (d) d.nombre += 1;
    else parRepere.set(pl.mark, { pl, nombre: 1 });
  }
  if (parRepere.size === 0) return [];
  const cases = [...parRepere.values()]
    .sort((a, b) => a.pl.mark.localeCompare(b.pl.mark, 'fr', { numeric: true }))
    .map(({ pl, nombre }): Case => {
      const vue = vueDeTole(pl, nombre, PLACE.largeur, PLACE.hauteur);
      return { pl, nombre, vue, largeur: vue.place.max.x - vue.place.min.x, hauteur: vue.place.max.y - vue.place.min.y };
    });

  // Rangées remplies dans l'ordre des repères, puis pages remplies de rangées.
  const rangees = remplir(cases, (c) => c.largeur, L);
  const hauteurDe = (r: readonly Case[]): number => Math.max(...r.map((c) => c.hauteur));
  const pages = remplir(rangees, hauteurDe, H);

  return pages.map((page, n) => {
    const s = new DrawScene();
    // Ce qui reste de hauteur, rangées et écarts posés, se partage entre le haut et les rangées.
    const jeu = Math.min(ECART, (H - page.reduce((t, r) => t + hauteurDe(r) + ECART, -ECART)) / (page.length + 1));
    let y = fenetre.max.y - jeu;
    for (const rangee of page) {
      const hauteur = hauteurDe(rangee);
      const libre = L - rangee.reduce((t, c) => t + c.largeur, 0);
      const ecart = Math.min(4 * ECART, libre / (rangee.length + 1));
      let x = fenetre.min.x + (libre - ecart * (rangee.length - 1)) / 2;
      // Les légendes d'une rangée sur la même ligne.
      for (const c of rangee) {
        tracerTole(s, c.pl, c.nombre, c.vue.echelle, pt(x - c.vue.place.min.x, y - hauteur - c.vue.place.min.y));
        x += c.largeur + ecart;
      }
      y -= hauteur + ECART + jeu;
    }
    const titre = `Tôles à plat — plans de découpe${pages.length > 1 ? ` (${n + 1}/${pages.length})` : ''}`;
    dessinerCadre(s, format, { meta: opts.meta, titre, ...SANS_ECHELLE, page: opts.page, total: opts.total });
    return {
      id: `toles-a-plat-${n + 1}`,
      kind: 'atelier',
      titre,
      format,
      ...SANS_ECHELLE,
      scene: s,
      postes: ['tolerie', 'assemblage', 'controle'],
    };
  });
}

/** Découpe une suite en lots dont la somme des tailles, écarts compris, ne dépasse pas la place. */
function remplir<T>(suite: readonly T[], taille: (t: T) => number, place: number): T[][] {
  const lots: T[][] = [];
  let pris = Infinity;
  for (const t of suite) {
    const l = taille(t);
    if (pris + ECART + l > place) {
      lots.push([]);
      pris = -ECART;
    }
    (lots[lots.length - 1] as T[]).push(t);
    pris += ECART + l;
  }
  return lots;
}
