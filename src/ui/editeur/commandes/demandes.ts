import { pt, type DrawEntity, type Pt } from '../../../core/drawing/scene';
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
  saisi: (s, depuis, pointeur, poste) => pointSaisi(s, depuis, pointeur, echelleDe(poste)),
  milieu: (a, b) => pt((a.x + b.x) / 2, (a.y + b.y) / 2),
  origine: pt(0, 0),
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

/** Les objets sur lesquels la commande porte : ceux déjà choisis, ou ceux que l'on choisit maintenant. */
export function choisis(poste: Poste, nom: string, invite = 'choisissez les objets, puis Entrée'): Dialogue<readonly string[] | null> {
  return dao.choisis(poste, `${nom} — ${invite}`, () => poste.planche().objets.map((x) => x.cle));
}

/* ---------------- Longueurs ---------------- */

const echelleDe = (poste: Poste): number => poste.planche().sheet.echelle;
/** Longueur réelle, ramenée au papier. */
export const auPapier = (poste: Poste, mm: number): number => mm / echelleDe(poste);
/** Longueur de papier, telle qu'elle est en vrai. */
export const enVrai = (poste: Poste, mm: number): number => mm * echelleDe(poste);

export const ecart = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);

export const mm = enMm;

/** Ce qui se lit d'un trait que l'on tire : sa longueur réelle, et sa direction. */
export function mesure(poste: Poste, a: Pt, b: Pt): string {
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return `${mm(enVrai(poste, ecart(a, b)))} mm, ${mm(angle)}°`;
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
