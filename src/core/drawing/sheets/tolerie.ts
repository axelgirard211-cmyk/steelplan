import { nomFichierTole, type Disposition, type ImbricationEpaisseur, type Placement } from '../../bom/imbrication';
import type { Plate } from '../../build/types';
import { designationDeTrou } from '../../geometry/holes';
import { milliers } from '../../math/nombre';
import { roundMm } from '../../math/tolerance';
import { segmentCoupeBoite } from '../encombrement';
import { fenetreDe, type CartoucheData } from '../layout';
import { largeurTexte } from '../metriques';
import { ECHELLES, libelleEchelle } from '../scale';
import { pt, type DrawScene, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { Curseur, planchesDe, tableauAuFil } from './curseur';
import { dessinerTableau, HAUTEUR_LIGNE, HAUTEUR_TETE, type Colonne } from './nomenclature';

/**
 * PLANCHES DE TÔLERIE — la feuille de la table de découpe.
 *
 * Épaisseur par épaisseur : combien de tôles, chaque disposition dessinée à
 * l'échelle, les pièces à leur forme et sous leur repère, puis la liste des
 * repères à découper — dimensions, trous, quantité. Le fichier DXF de chaque
 * repère porte le même nom que sa ligne : la planche et la machine parlent de
 * la même pièce.
 */

const ENTETE = 9;
/** Place la plus grande que prend une tôle entière sur la planche (mm). */
const TOLE = { largeur: 190, hauteur: 100 };
/** Sous une disposition : son numéro, le nombre de tôles et ce qui en est utilisé (mm). */
const LEGENDE = 8;
const ECART = 10;
/** En deçà, la liste des repères se tasse à côté du dessin : elle passe dessous (mm). */
const LARGEUR_LISTE = 170;

const COLONNES: readonly Colonne[] = [
  { titre: 'Repère', poids: 0.8 },
  { titre: 'Dimensions', poids: 1.4 },
  { titre: 'Trous', poids: 2 },
  { titre: 'Nb', poids: 0.6, aDroite: true },
  { titre: 'Fichier de découpe', poids: 2.6 },
];

export function sheetsTolerie(
  imbrication: readonly ImbricationEpaisseur[],
  plates: readonly Plate[],
  meta: CartoucheData['meta'],
): Sheet[] {
  const fenetre = fenetreDe('A3');
  const [L, H] = [fenetre.max.x - fenetre.min.x, fenetre.max.y - fenetre.min.y];
  const k = new Curseur(fenetre);
  const formes = new Map([...plates].reverse().map((pl) => [pl.mark, pl]));

  for (const e of imbrication) {
    const echelle = ECHELLES.find((d) => e.longueur / d <= TOLE.largeur && e.largeur / d <= TOLE.hauteur) ?? (ECHELLES[ECHELLES.length - 1] as number);
    const [largeur, hauteur] = [e.longueur / echelle, e.largeur / echelle];
    const lignes = lignesDe(e, plates);
    const hListe = HAUTEUR_TETE + lignes.length * HAUTEUR_LIGNE;
    // Une seule disposition laisse la place de sa liste à côté d'elle.
    const aCote = e.dispositions.length === 1 && L - largeur - ECART >= LARGEUR_LISTE && ENTETE + hListe <= H - 4;
    k.reserver(ENTETE + Math.max(e.dispositions.length > 0 ? hauteur + LEGENDE : 0, aCote ? hListe : 0));

    k.s.texte(pt(fenetre.min.x, k.y), `Tôle ép. ${e.epaisseur} mm — ${e.grade}`, { hauteur: 3, gras: true });
    const utilise = e.toles > 0 ? `${((e.masseUtile / e.masseCommandee) * 100).toFixed(0)} % utilisés` : 'aucune tôle';
    k.s.texte(
      pt(fenetre.max.x, k.y),
      `${e.toles} tôle${e.toles > 1 ? 's' : ''} ${e.longueur} × ${e.largeur} — ${milliers(e.masseCommandee)} kg — ${utilise}`,
      { hauteur: 2.4, ancrage: 'droite' },
    );
    k.s.ligne(pt(fenetre.min.x, k.y - 2), pt(fenetre.max.x, k.y - 2), 'contour');
    k.y -= ENTETE;

    // Les dispositions côte à côte, à la même échelle.
    let x = fenetre.min.x;
    for (const [i, d] of e.dispositions.entries()) {
      if (x + largeur > fenetre.max.x) {
        x = fenetre.min.x;
        k.y -= hauteur + LEGENDE + 2;
        k.reserver(hauteur + LEGENDE);
      }
      dessinerDisposition(k.s, d, pt(x, k.y - hauteur), echelle, e, formes);
      if (i === 0 && aCote) dessinerTableau(k.s, COLONNES, lignes, { min: pt(x + largeur + ECART, k.y - hListe), max: pt(fenetre.max.x, k.y) });
      x += largeur + ECART;
    }
    if (e.dispositions.length > 0) k.y -= Math.max(hauteur + LEGENDE, aCote ? hListe : 0) + 6;
    if (!aCote) tableauAuFil(k, `Repères à découper — ép. ${e.epaisseur} mm, ${e.grade}`, COLONNES, lignes);

    if (e.horsFormat.length > 0) {
      k.reserver(5);
      k.s.texte(pt(fenetre.min.x, k.y), `Hors format ${e.longueur} × ${e.largeur}, à commander à part : ${[...new Set(e.horsFormat)].join(', ')}`, { hauteur: 2.2, gras: true });
      k.y -= 5;
    }
    k.y -= 4;
  }
  return planchesDe(k, 'tolerie', 'Tôlerie — imbrication et découpe', meta);
}

/** Les repères d'une épaisseur, dans leur ordre : ce qu'on découpe, et le fichier qui le porte. */
function lignesDe(e: ImbricationEpaisseur, plates: readonly Plate[]): string[][] {
  const parRepere = new Map<string, { pl: Plate; n: number }>();
  for (const pl of plates.filter((p) => p.thickness === e.epaisseur && p.grade === e.grade)) {
    const deja = parRepere.get(pl.mark);
    if (deja) deja.n += 1;
    else parRepere.set(pl.mark, { pl, n: 1 });
  }
  return [...parRepere.values()]
    .sort((a, b) => a.pl.mark.localeCompare(b.pl.mark, 'fr', { numeric: true }))
    .map(({ pl, n }) => {
      const [w, h] = etendue(pl);
      const trous = [...new Set(pl.holes.map((t) => designationDeTrou(t)))].join(', ');
      return [pl.mark, `${roundMm(w)} × ${roundMm(h)}`, pl.holes.length > 0 ? `${pl.holes.length} × ${trous}` : '—', String(n), nomFichierTole(pl, n)];
    });
}

const etendue = (pl: Plate): readonly [number, number] => {
  const [ys, zs] = [pl.outline.map((q) => q.y), pl.outline.map((q) => q.z)];
  return [Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)];
};

function dessinerDisposition(s: DrawScene, d: Disposition, o: Pt, echelle: number, e: ImbricationEpaisseur, formes: ReadonlyMap<string, Plate>): void {
  const debut = s.length;
  s.rectangle(o, pt(o.x + e.longueur / echelle, o.y + e.largeur / echelle), 'contour');
  for (const q of d.placements) {
    const contour = contourPose(q, formes.get(q.mark) as Plate).map((p) => pt(o.x + p.x / echelle, o.y + p.y / echelle));
    s.polyligne(contour, true, 'contour-fin');
    nommer(s, q.mark, contour);
  }
  s.vue(debut, { echelle });
  s.texte(pt(o.x, o.y - 4.5), `Disposition ${d.numero} × ${d.nombre} — ${(d.utilisation * 100).toFixed(0)} % — éch. ${libelleEchelle(echelle)}`, { hauteur: 2.2, gras: true });
}

/** Le contour d'une tôle là où elle se découpe, tournée d'un quart de tour si elle est couchée (mm, dans la tôle). */
function contourPose(q: Placement, pl: Plate): Pt[] {
  const y0 = Math.min(...pl.outline.map((p) => p.y));
  const z0 = Math.min(...pl.outline.map((p) => p.z));
  return pl.outline.map((p) => (q.tournee ? pt(q.x + q.largeur - (p.z - z0), q.y + (p.y - y0)) : pt(q.x + (p.y - y0), q.y + (p.z - z0))));
}

/** Hauteurs essayées pour un repère, de la plus lisible à la plus petite (mm). */
const HAUTEURS: readonly number[] = [2, 1.8, 1.6, 1.4];
const HAUTEUR_MINI = 1.2;

/**
 * Le repère au milieu de la matière, sans toucher le contour de sa pièce.
 * ⚠ Plus petit s'il le faut, jamais absent : la moitié des pièces d'une tôle
 * restaient des rectangles muets, et l'opérateur ne savait plus quoi marquer.
 */
function nommer(s: DrawScene, mark: string, contour: readonly Pt[]): void {
  const c = centreDeGravite(contour);
  const tient = (h: number): boolean => {
    const demi = largeurTexte(mark, h) / 2 + 0.2;
    const boite = { x0: c.x - demi, x1: c.x + demi, y0: c.y - h / 2 - 0.2, y1: c.y + h / 2 + 0.2 };
    return !contour.some((q, i) => segmentCoupeBoite(q, contour[(i + 1) % contour.length] as Pt, boite));
  };
  s.texte(c, mark, { hauteur: HAUTEURS.find(tient) ?? HAUTEUR_MINI, ancrage: 'centre', ligneDeBase: 'milieu' });
}

function centreDeGravite(contour: readonly Pt[]): Pt {
  let [aire, x, y] = [0, 0, 0];
  contour.forEach((a, i) => {
    const b = contour[(i + 1) % contour.length] as Pt;
    const k = a.x * b.y - b.x * a.y;
    [aire, x, y] = [aire + k, x + (a.x + b.x) * k, y + (a.y + b.y) * k];
  });
  return pt(x / (3 * aire), y / (3 * aire));
}
