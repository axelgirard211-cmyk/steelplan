import { pt, type DrawEntity, type Pt } from '../../../core/drawing/scene';
import { poigneesDe } from '../../../core/drawing/operations2d';
import { directionAu, type Suivi } from '../../../core/drawing/viseur2d';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { enMm } from '../../../core/math/nombre';
import type { Choisie, Fin } from '../../dao/demandes';
import * as dao from '../../dao/designer';
import type { Objet } from '../planche';
import type { Demande, Dialogue, Poste, Visee2d } from './conversation';
import { pointSaisi } from './saisie';

/**
 * CE QU'UNE COMMANDE SAIT DEMANDER SUR UNE PLANCHE : un point, un objet, des objets, un
 * nombre, un texte, un choix.
 */

export { choix, ecrire, nombre, texte, type Choisie, type Fin, type Nombre } from '../../dao/demandes';

type SansAttente = Omit<Demande, 'attend'>;
export type Point = dao.Point<Pt, Visee2d>;

export const { point, base, pointOuNombre } = dao.demandesDePoint<Pt, Visee2d, SansAttente, Poste>({
  saisi: (s, depuis, pointeur, poste, d) => pointSaisi(s, depuis, pointeur, poste.planche().regle, d.lieu),
  milieu: (a, b) => pt((a.x + b.x) / 2, (a.y + b.y) / 2),
  pas: (s, poste, { lieu = pt(0, 0) }) => {
    const q = pointSaisi(s, lieu, null, poste.planche().regle);
    return q && pt(q.x - lieu.x, q.y - lieu.y);
  },
  nue: (_, invite) => ({ invite }),
  decalage: 'dx,dy',
});

export interface Designe {
  readonly type: 'objet';
  readonly objet: Objet;
  /** Là où l'on a cliqué. */
  readonly p: Pt;
  readonly maj: boolean;
}

/** Un objet, cliqué. `refus` : pourquoi celui-ci ne convient pas, ou `null`. */
export function objet(poste: Poste, d: SansAttente, refus: (e: EntiteDessin) => string | null = () => null): Dialogue<Designe | Choisie | Fin> {
  const lire = ({ sous, brut, maj }: Visee2d): Designe | string | null => sous && (refus(sous.source) ?? { type: 'objet', objet: sous, p: brut, maj });
  return dao.unObjet(poste, { ...d, attend: 'objet' }, lire, 'Aucun objet sous le pointeur.');
}

/**
 * Tout ce qui est dessiné sur la planche. ⚠ Son cadre et son cartouche sont la feuille, et non le
 * dessin : réduits, tournés ou effacés avec lui, il n'y en aurait plus. Un clic, une fenêtre les prennent.
 */
export function toutLeDessin(poste: Poste): string[] {
  const planche = poste.planche();
  const l = planche.objets.filter((x) => !planche.duCadre(x));
  if (l.length < planche.objets.length) poste.dire(`${l.length === 0 ? 'Rien n’est dessiné ici' : `${l.length} objet${l.length > 1 ? 's' : ''} choisi${l.length > 1 ? 's' : ''}`}, sans compter le cadre ni le cartouche.`);
  return l.map((x) => x.cle);
}

/** Les objets sur lesquels la commande porte : ceux déjà choisis, ou ceux que l'on choisit maintenant. */
export function choisis(poste: Poste, nom: string, invite = 'choisissez les objets, puis Entrée'): Dialogue<readonly string[] | null> {
  return dao.choisis(poste, `${nom} — ${invite}`, () => toutLeDessin(poste));
}

/* ---------------- Longueurs ---------------- */

/** Longueur réelle, ramenée au papier à cet endroit. */
export const auPapier = (poste: Poste, mm: number, p: Pt): number => mm / poste.planche().regle.echelle(p);
/** Longueur de papier, telle qu'elle est en vrai à cet endroit. */
export const enVrai = (poste: Poste, mm: number, p: Pt): number => mm * poste.planche().regle.echelle(p);

/** De l'un à l'autre, sur le papier. */
export const ecart = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);
/** De l'un à l'autre, en vrai. */
export const distance = (poste: Poste, a: Pt, b: Pt): number => poste.planche().regle.longueur(a, b);

/** Là où sont ces objets : dans la vue de l'un d'eux, et plutôt une qui a une échelle. ⚠ Ses cotes et son titre, choisis avec elle, sont autour. */
export function lieuDe(poste: Poste, cles: Iterable<string>): Pt {
  const planche = poste.planche();
  const points = [...cles].flatMap((cle) => {
    const x = planche.objet(cle);
    return (x && poigneesDe(x.source)[0]?.p) ?? [];
  });
  const situes = points.filter((p) => planche.regle.situe(p));
  return situes.find((p) => !planche.regle.annonce(p).sansEchelle) ?? situes[0] ?? points[0] ?? pt(0, 0);
}

export const mm = enMm;

/** Ce qui se lit d'un trait que l'on tire : sa longueur réelle, et sa direction. */
export function mesure(poste: Poste, a: Pt, b: Pt, l = distance(poste, a, b)): string {
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return `${mm(l)} mm, ${mm(angle)}°`;
}

/* ---------------- Directions ---------------- */

/** Ce que l'on a déjà tracé, moins le dernier point : le pointeur, qui en part, y resterait collé. */
export const ebaucheDe = (sommets: readonly Pt[]): { readonly ebauche?: readonly DrawEntity[] } =>
  sommets.length > 1 ? { ebauche: [{ kind: 'polyligne', points: sommets.slice(0, -1), fermee: false, layer: 'contour' }] } : {};

/** Le long de cette direction, et d'équerre. */
const deLong = (u: Pt | null, nom: string): readonly Suivi[] => (u ? [{ dir: u, nom }, { dir: pt(-u.y, u.x), nom: 'perpendiculaire' }] : []);

/** Directions propres à l'objet dont on part : le suivre, ou s'en écarter d'équerre. */
export const axesDuTrait = (x: Point): readonly Suivi[] => {
  const sous = x.visee?.sous;
  return x.visee?.nature === 'libre' || !sous ? [] : deLong(directionAu(sous.source, x.p), 'le long du trait');
};

/** Directions que suit un tracé : son dernier côté, et la perpendiculaire. */
export function axesDuTrace(sommets: readonly Pt[], depart: readonly Suivi[]): readonly Suivi[] {
  const [a, b] = sommets.slice(-2);
  if (!a || !b) return depart;
  const l = ecart(a, b);
  return l < 1e-9 ? depart : deLong(pt((b.x - a.x) / l, (b.y - a.y) / l), 'prolongement');
}
