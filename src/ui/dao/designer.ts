import { sansAccent, type Question, type Tapee } from './conversation';
import { FIN, incompris, optionDe, type Choisie, type Fin, type Journal, type Nombre } from './demandes';
import { lireNombre, lireSaisie, type Saisie } from './saisie';

/**
 * CE QUI SE POINTE — un point, un objet, des objets. La conversation est la même dans
 * l'espace et sur une planche ; seule change la façon de lire « 500,200 ».
 */

/** Ce que l'on demande pour un point : `P` est un point de l'espace, ou de la feuille. */
export interface DemandeDePoint<P> extends Question {
  readonly base?: P;
}

/** Ce que rend la main quand on lui demande un point ou un objet. */
export type Rendue<V> = Tapee | { readonly type: 'point'; readonly visee: V } | { readonly type: 'abouts' | 'fenetre' };

export interface Point<P, V> {
  readonly type: 'point';
  readonly p: P;
  /** Ce qui était sous le pointeur, si le point a été cliqué. */
  readonly visee: V | null;
}

export interface Pas<P> {
  readonly type: 'pas';
  readonly d: P;
}

interface PosteDePoint<V> extends Journal {
  /** Ce que vise le pointeur à cet instant. */
  visee(): V | null;
}

interface Espace<P, D, X> {
  /** Le point que désigne une saisie, ou `null`. `pointeur` donne la direction d'une distance seule. */
  saisi(s: Saisie, base: P | null, pointeur: P | null, poste: X, d: D): P | null;
  milieu(a: P, b: P): P;
  /** Le déplacement que dit une saisie, avant tout point de base. */
  pas(s: Saisie, poste: X, d: D): P | null;
  /** La même demande, sans rien de ce qui l'accompagnait. */
  nue(d: D, invite: string): D;
  /** Comment se tape un décalage : « dx,dy,dz ». */
  readonly decalage: string;
}

/**
 * Les trois façons de demander un point.
 *
 * « DE » le prend à un décalage d'un autre : le trou à 40 et 60 d'un angle. « M2 »
 * le prend au milieu de deux autres.
 */
export function demandesDePoint<P, V extends { readonly p: P }, D extends DemandeDePoint<P>, X extends PosteDePoint<V>>(e: Espace<P, D, X>) {
  type Dialogue<T> = Generator<D & { readonly attend: 'point' }, T, Rendue<V>>;
  const pointe = (visee: V): Point<P, V> => ({ type: 'point', p: visee.p, visee });
  const tape = (p: P): Point<P, V> => ({ type: 'point', p, visee: null });

  /** Le point que dit cette saisie, « DE » et « M2 » compris ; `null` si elle n'en dit aucun, ou si l'on y renonce en route. */
  function* lire(poste: X, d: D, texte: string): Dialogue<Point<P, V> | null> {
    const s = lireSaisie(texte);
    if (s.type === 'mot' && /^(DE|DEPUIS|FROM)$/i.test(s.texte)) {
      const ref = yield* point(poste, e.nue(d, `${d.invite} — décalé de quel point ?`));
      if (ref.type !== 'point') return null;
      const q = yield* point(poste, { ...d, options: [], invite: `${d.invite} — décalage depuis ce point (${e.decalage})`, base: ref.p });
      return q.type === 'point' ? q : null;
    }
    if (s.type === 'mot' && /^(M2|M2P|MILIEU)$/i.test(s.texte)) {
      const a = yield* point(poste, e.nue(d, `${d.invite} — milieu : premier point`));
      if (a.type !== 'point') return null;
      const b = yield* point(poste, { ...e.nue(d, `${d.invite} — milieu : second point`), base: a.p });
      return b.type === 'point' ? tape(e.milieu(a.p, b.p)) : null;
    }
    const p = e.saisi(s, d.base ?? null, poste.visee()?.p ?? null, poste, d);
    if (p) return tape(p);
    if (s.type === 'nombre' && d.base) poste.dire('Pointez d’abord la direction : la distance se prend vers le pointeur. Ou tapez l’axe avec elle, « x500 ».');
    else incompris(poste, texte);
    return null;
  }

  /** Un point, cliqué ou tapé. */
  function* point(poste: X, d: D): Dialogue<Point<P, V> | Choisie | Fin> {
    for (;;) {
      const r = yield { ...d, attend: 'point' };
      if (r.type === 'entree') return FIN;
      if (r.type === 'point') return pointe(r.visee);
      if (r.type !== 'saisie') continue;
      const o = optionDe(d.options, r.texte);
      if (o) return o;
      const q = yield* lire(poste, d, r.texte);
      if (q) return q;
    }
  }

  /** Un point de base ; ou, tapé avec « @ », un axe ou un angle, le déplacement lui-même. */
  function* base(poste: X, d: D): Dialogue<Point<P, V> | Pas<P> | Choisie | Fin> {
    for (;;) {
      const r = yield { ...d, attend: 'point' };
      if (r.type === 'entree') return FIN;
      if (r.type === 'point') return pointe(r.visee);
      if (r.type !== 'saisie') continue;
      const o = optionDe(d.options, r.texte);
      if (o) return o;
      const s = lireSaisie(r.texte);
      const pas = s.type === 'axe' || s.type === 'polaire' || (s.type === 'coordonnees' && s.prefixe === '@') ? e.pas(s, poste, d) : null;
      if (pas) return { type: 'pas', d: pas };
      // Mal lue, elle ne change pas ce que l'on attend : « @ » se tape encore à la suivante.
      const q = yield* lire(poste, d, r.texte);
      if (q) return q;
    }
  }

  /** Un point, ou un nombre qui a son sens à lui : un angle, une distance. */
  function* pointOuNombre(poste: X, d: D): Dialogue<Point<P, V> | Nombre | Choisie | Fin> {
    for (;;) {
      const r = yield { ...d, attend: 'point' };
      if (r.type === 'entree') return FIN;
      if (r.type === 'point') return pointe(r.visee);
      if (r.type !== 'saisie') continue;
      const o = optionDe(d.options, r.texte);
      if (o) return o;
      const v = lireNombre(r.texte);
      if (v !== null) return { type: 'nombre', v };
      const q = yield* lire(poste, d, r.texte);
      if (q) return q;
    }
  }

  return { point, base, pointOuNombre };
}

interface PosteDeChoix extends Journal {
  selection(): readonly string[];
  choisir(ids: Iterable<string>): void;
  /** La sélection d'avant. */
  precedente(): readonly string[];
}

type DemandeDeChoix = Question & { readonly attend: 'selection' };

/**
 * Les objets sur lesquels la commande porte : ceux déjà choisis, ou ceux que l'on
 * choisit maintenant, jusqu'à Entrée. `null` si l'on n'en choisit pas.
 */
export function* choisis(poste: PosteDeChoix, invite: string, tous: () => readonly string[]): Generator<DemandeDeChoix, readonly string[] | null, Rendue<unknown>> {
  if (poste.selection().length > 0) return poste.selection();
  for (;;) {
    const r = yield {
      invite,
      attend: 'selection',
      options: [
        { mot: 'TOUT', libelle: 'tout' },
        { mot: 'P', libelle: 'la sélection d’avant' },
      ],
    };
    if (r.type === 'entree') return poste.selection().length > 0 ? poste.selection() : null;
    if (r.type !== 'saisie') continue;
    const t = sansAccent(r.texte.trim());
    if (t === 'TOUT' || t === 'ALL') poste.choisir(tous());
    else if (t === 'P') poste.choisir(poste.precedente());
    else incompris(poste, r.texte);
  }
}

/**
 * Un objet, cliqué. `lire` rend l'objet sous le pointeur, la raison pour laquelle il
 * ne convient pas, ou `null` s'il n'y en a pas.
 */
export function* unObjet<O extends object, V, D extends Question & { readonly attend: string }>(
  journal: Journal,
  demande: D,
  lire: (v: V) => O | string | null,
  rien: string,
): Generator<D, O | Choisie | Fin, Rendue<V>> {
  for (;;) {
    const r = yield demande;
    if (r.type === 'entree') return FIN;
    if (r.type === 'saisie') {
      const o = optionDe(demande.options, r.texte);
      if (o) return o;
      incompris(journal, r.texte);
    } else if (r.type === 'point') {
      const o = lire(r.visee);
      if (typeof o === 'object' && o !== null) return o;
      journal.dire(o ?? rien);
    }
  }
}
