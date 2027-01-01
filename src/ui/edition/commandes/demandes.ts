import type { PlanDeTravail } from '../../../core/edition3d/plan';
import type { PieceVisee, Visee } from '../../../core/edition3d/visee';
import { add, distance, dot, normalize, scale, sub, ZERO, type Vec3 } from '../../../core/math/vec3';
import type { Choisie, Fin } from '../../dao/demandes';
import * as dao from '../../dao/designer';
import type { Demande, Dialogue, Poste } from './conversation';
import { pointSaisi } from './saisie';

/**
 * CE QU'UNE COMMANDE SAIT DEMANDER : un point, une pièce, des pièces, un nombre, un
 * choix. Chaque demande se repose tant que la réponse n'a pas de sens, et dit
 * pourquoi ; Entrée la quitte.
 */

export { choix, ecrire, nombre, texte, type Choisie, type Fin, type Nombre } from '../../dao/demandes';

type SansAttente = Omit<Demande, 'attend'>;
export type Point = dao.Point<Vec3, Visee>;
export type Pas = dao.Pas<Vec3>;

/** Plan où se lisent les coordonnées de cette demande. */
const planDe = (poste: Poste, d: SansAttente): PlanDeTravail => (d.plan && d.plan !== 'face' ? d.plan : poste.plan());

export const { point, base, pointOuNombre } = dao.demandesDePoint<Vec3, Visee, SansAttente, Poste>({
  saisi: (s, depuis, pointeur, poste, d) => pointSaisi(s, depuis, pointeur, planDe(poste, d)),
  milieu: (a, b) => scale(add(a, b), 0.5),
  pas: (s, poste, d) => pointSaisi(s, ZERO, null, planDe(poste, d)),
  nue: (d, invite) => ({ invite, ...(d.plan ? { plan: d.plan } : {}) }),
  decalage: 'dx,dy,dz',
});

export interface Designee {
  readonly type: 'piece';
  readonly sous: PieceVisee;
  readonly visee: Visee;
}

/** Une pièce, cliquée. `refus` : pourquoi celle-ci ne convient pas, ou `null`. */
export function piece(poste: Poste, d: SansAttente, refus: (id: string) => string | null = () => null): Dialogue<Designee | Choisie | Fin> {
  const lire = (visee: Visee): Designee | string | null => visee.sous && (refus(visee.sous.id) ?? { type: 'piece', sous: visee.sous, visee });
  return dao.unObjet(poste, { ...d, attend: 'piece' }, lire, 'Aucune pièce sous le pointeur.');
}

/** Les pièces sur lesquelles la commande porte : celles déjà choisies, ou celles que l'on choisit maintenant. */
export function choisies(poste: Poste, nom: string, invite = 'choisissez les pièces, puis Entrée'): Dialogue<readonly string[] | null> {
  return dao.choisis(poste, `${nom} — ${invite}`, () => {
    const m = poste.modele();
    return [...m.members, ...m.haunches, ...m.plates].map((x) => x.id);
  });
}

/** Direction unitaire de `a` vers `b`, ou `null` s'ils se confondent. */
export const vers = (a: Vec3, b: Vec3): Vec3 | null => (distance(a, b) < 1e-6 ? null : normalize(sub(b, a)));

/** Angle (degrés) dont il faut tourner autour de `axe` pour aller de `a` à `b`, vus de `centre`. */
export function angleAutour(centre: Vec3, axe: Vec3, a: Vec3, b: Vec3): number | null {
  const n = normalize(axe);
  const plat = (q: Vec3): Vec3 => {
    const d = sub(q, centre);
    return sub(d, scale(n, dot(d, n)));
  };
  const [u, v] = [plat(a), plat(b)];
  if (dot(u, u) < 1e-6 || dot(v, v) < 1e-6) return null;
  const x = { x: n.y * u.z - n.z * u.y, y: n.z * u.x - n.x * u.z, z: n.x * u.y - n.y * u.x };
  return (Math.atan2(dot(x, v), dot(u, v)) * 180) / Math.PI;
}
