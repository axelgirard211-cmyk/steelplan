import { add, distance, dot, normalize, scale, sub, ZERO, type Vec3 } from '../../../core/math/vec3';
import type { PlanDeTravail } from '../../../core/edition3d/plan';
import type { PieceVisee, Visee } from '../../../core/edition3d/visee';
import type { Demande, Dialogue, Option, Poste, Reponse } from './conversation';
import { lireNombre, lireSaisie, pointSaisi } from './saisie';

/**
 * CE QU'UNE COMMANDE SAIT DEMANDER : un point, une pièce, des pièces, un nombre, un
 * choix. Chaque demande se repose tant que la réponse n'a pas de sens, et dit
 * pourquoi ; Entrée la quitte.
 */

export interface Point {
  readonly type: 'point';
  readonly p: Vec3;
  /** Ce qui était sous le pointeur, si le point a été cliqué. */
  readonly visee: Visee | null;
}
export interface Choisie {
  readonly type: 'option';
  readonly mot: string;
}
export interface Nombre {
  readonly type: 'nombre';
  readonly v: number;
}
export interface Fin {
  readonly type: 'fin';
}
const FIN: Fin = { type: 'fin' };

const sansAccent = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

/** L'option que désigne ce qui a été tapé : son initiale, ou son nom. */
function optionDe(options: readonly Option[] | undefined, texte: string): Choisie | null {
  const t = sansAccent(texte.trim());
  const o = options?.find((x) => sansAccent(x.mot) === t || sansAccent(x.libelle) === t);
  return o ? { type: 'option', mot: o.mot } : null;
}

const incompris = (poste: Poste, texte: string): void => poste.dire(`Saisie non comprise : « ${texte.trim()} ».`);

/** Plan où se lisent les coordonnées de cette demande. */
function planDe(poste: Poste, d: Omit<Demande, 'attend'>): PlanDeTravail {
  return d.plan && d.plan !== 'face' ? d.plan : poste.plan();
}

/**
 * Un point, cliqué ou tapé.
 *
 * « DE » le prend à un décalage d'un autre : le trou à 40 et 60 d'un angle. « M2 »
 * le prend au milieu de deux autres.
 */
export function* point(poste: Poste, d: Omit<Demande, 'attend'>): Dialogue<Point | Choisie | Fin> {
  for (;;) {
    const r = yield { ...d, attend: 'point' };
    if (r.type === 'entree') return FIN;
    if (r.type === 'point') return { type: 'point', p: r.visee.p, visee: r.visee };
    if (r.type !== 'saisie') continue;
    const o = optionDe(d.options, r.texte);
    if (o) return o;
    const s = lireSaisie(r.texte);
    if (s.type === 'mot' && /^(DE|DEPUIS|FROM)$/i.test(s.texte)) {
      const ref = yield* point(poste, { invite: `${d.invite} — décalé de quel point ?`, ...(d.plan ? { plan: d.plan } : {}) });
      if (ref.type !== 'point') continue;
      const q = yield* point(poste, { ...d, options: [], invite: `${d.invite} — décalage depuis ce point (dx,dy,dz)`, base: ref.p });
      if (q.type === 'point') return q;
      continue;
    }
    if (s.type === 'mot' && /^(M2|M2P|MILIEU)$/i.test(s.texte)) {
      const a = yield* point(poste, { invite: `${d.invite} — milieu : premier point` });
      if (a.type !== 'point') continue;
      const b = yield* point(poste, { invite: `${d.invite} — milieu : second point`, base: a.p });
      if (b.type === 'point') return { type: 'point', p: scale(add(a.p, b.p), 0.5), visee: null };
      continue;
    }
    const p = pointSaisi(s, d.base ?? null, poste.visee()?.p ?? null, planDe(poste, d));
    if (p) return { type: 'point', p, visee: null };
    if (s.type === 'nombre' && d.base) poste.dire('Pointez d’abord la direction : la distance se prend vers le pointeur. Ou tapez l’axe avec elle, « z500 ».');
    else incompris(poste, r.texte);
  }
}

/** Un point de base ; ou, tapé avec « @ » ou un axe, le déplacement lui-même. */
export function* base(poste: Poste, d: Omit<Demande, 'attend' | 'base'>): Dialogue<Point | { readonly type: 'pas'; readonly d: Vec3 } | Choisie | Fin> {
  for (;;) {
    const r = yield { ...d, attend: 'point' };
    if (r.type === 'entree') return FIN;
    if (r.type === 'point') return { type: 'point', p: r.visee.p, visee: r.visee };
    if (r.type !== 'saisie') continue;
    const o = optionDe(d.options, r.texte);
    if (o) return o;
    const s = lireSaisie(r.texte);
    const pas = s.type === 'axe' || (s.type === 'coordonnees' && s.prefixe === '@') ? pointSaisi(s, ZERO, null, planDe(poste, d)) : null;
    if (pas) return { type: 'pas', d: pas };
    const p = pointSaisi(s, null, null, planDe(poste, d));
    if (p) return { type: 'point', p, visee: null };
    // « DE » et « M2 » restent possibles : la demande commune les connaît.
    const q = yield* reprendre(point(poste, d), r);
    if (q.type !== 'fin') return q;
  }
}

/** Reprend un dialogue en lui donnant d'emblée cette réponse. */
function* reprendre<T>(fil: Dialogue<T>, r: Reponse): Dialogue<T> {
  const premiere = fil.next();
  if (premiere.done) return premiere.value;
  let x = fil.next(r);
  while (!x.done) x = fil.next(yield x.value);
  return x.value;
}

/** Un point, ou un nombre qui a son sens à lui : un angle, une distance. */
export function* pointOuNombre(poste: Poste, d: Omit<Demande, 'attend'>): Dialogue<Point | Nombre | Choisie | Fin> {
  for (;;) {
    const r = yield { ...d, attend: 'point' };
    if (r.type === 'entree') return FIN;
    if (r.type === 'point') return { type: 'point', p: r.visee.p, visee: r.visee };
    if (r.type !== 'saisie') continue;
    const o = optionDe(d.options, r.texte);
    if (o) return o;
    const v = lireNombre(r.texte);
    if (v !== null) return { type: 'nombre', v };
    const p = pointSaisi(lireSaisie(r.texte), d.base ?? null, poste.visee()?.p ?? null, planDe(poste, d));
    if (p) return { type: 'point', p, visee: null };
    incompris(poste, r.texte);
  }
}

/** Un nombre ; Entrée garde celui qui est proposé. `null` si la commande n'a rien à proposer et qu'on la quitte. */
export function* nombre(
  poste: Poste,
  d: Pick<Demande, 'invite' | 'apercu'> & { readonly defaut?: number; readonly mini?: number; readonly maxi?: number; readonly entier?: boolean; readonly erreur?: string },
): Dialogue<number | null> {
  for (;;) {
    const r = yield { invite: d.invite, attend: 'valeur', ...(d.apercu ? { apercu: d.apercu } : {}), ...(d.defaut === undefined ? {} : { defaut: ecrire(d.defaut) }) };
    if (r.type === 'entree') return d.defaut ?? null;
    if (r.type !== 'saisie') continue;
    const v = lireNombre(r.texte);
    if (v === null) incompris(poste, r.texte);
    else if ((d.mini !== undefined && v < d.mini) || (d.maxi !== undefined && v > d.maxi) || (d.entier && !Number.isInteger(v))) {
      poste.dire(d.erreur ?? `Il faut un nombre${d.entier ? ' entier' : ''}${bornes(d.mini, d.maxi)}.`);
    } else return v;
  }
}

const bornes = (a?: number, b?: number): string =>
  a !== undefined && b !== undefined ? ` entre ${ecrire(a)} et ${ecrire(b)}` : a !== undefined ? ` d’au moins ${ecrire(a)}` : b !== undefined ? ` d’au plus ${ecrire(b)}` : '';

export const ecrire = (v: number): string => String(Math.round(v * 1000) / 1000);

/** Un texte, lu tel quel. */
export function* texte(d: Pick<Demande, 'invite' | 'defaut'>): Dialogue<string | null> {
  for (;;) {
    const r = yield { ...d, attend: 'valeur', libre: true };
    if (r.type === 'entree') return d.defaut ?? null;
    if (r.type === 'saisie') return r.texte.trim();
  }
}

/** Un choix parmi quelques-uns ; Entrée prend celui qui est proposé. */
export function* choix(poste: Poste, d: { readonly invite: string; readonly options: readonly Option[]; readonly defaut: string }): Dialogue<string> {
  for (;;) {
    const r = yield { ...d, attend: 'valeur' };
    if (r.type === 'entree') return d.defaut;
    if (r.type !== 'saisie') continue;
    const o = optionDe(d.options, r.texte);
    if (o) return o.mot;
    incompris(poste, r.texte);
  }
}

export interface Designee {
  readonly type: 'piece';
  readonly sous: PieceVisee;
  readonly visee: Visee;
}

/** Une pièce, cliquée. `refus` : pourquoi celle-ci ne convient pas, ou `null`. */
export function* piece(poste: Poste, d: Omit<Demande, 'attend'>, refus: (id: string) => string | null = () => null): Dialogue<Designee | Choisie | Fin> {
  for (;;) {
    const r = yield { ...d, attend: 'piece' };
    if (r.type === 'entree') return FIN;
    if (r.type === 'saisie') {
      const o = optionDe(d.options, r.texte);
      if (o) return o;
      incompris(poste, r.texte);
      continue;
    }
    if (r.type !== 'point') continue;
    const { sous } = r.visee;
    if (!sous) {
      poste.dire('Aucune pièce sous le pointeur.');
      continue;
    }
    const non = refus(sous.id);
    if (non) poste.dire(non);
    else return { type: 'piece', sous, visee: r.visee };
  }
}

/**
 * Les pièces sur lesquelles la commande porte : celles déjà choisies, ou celles que
 * l'on choisit maintenant, jusqu'à Entrée. `null` si l'on n'en choisit pas.
 */
export function* choisies(poste: Poste, nom: string, invite = 'choisissez les pièces, puis Entrée'): Dialogue<readonly string[] | null> {
  if (poste.selection().length > 0) return poste.selection();
  for (;;) {
    const r = yield {
      invite: `${nom} — ${invite}`,
      attend: 'selection',
      options: [
        { mot: 'TOUT', libelle: 'tout' },
        { mot: 'P', libelle: 'la sélection d’avant' },
      ],
    };
    if (r.type === 'entree') return poste.selection().length > 0 ? poste.selection() : null;
    if (r.type !== 'saisie') continue;
    const t = sansAccent(r.texte.trim());
    if (t === 'TOUT' || t === 'ALL') {
      const m = poste.modele();
      poste.choisir([...m.members, ...m.haunches, ...m.plates].map((x) => x.id));
    } else if (t === 'P') poste.choisir(poste.precedente());
    else incompris(poste, r.texte);
  }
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
