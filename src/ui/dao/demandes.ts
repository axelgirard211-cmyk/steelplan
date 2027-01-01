import { optionDe as optionTapee, type Option, type Question, type Tapee } from './conversation';
import { lireNombre } from './saisie';

/**
 * CE QUI SE TAPE — un nombre, un texte, un choix. Le modèle et les planches les
 * demandent de la même façon : la question se repose tant que la réponse n'a pas de
 * sens, et dit pourquoi ; Entrée la quitte, ou garde la valeur proposée.
 */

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
export const FIN: Fin = { type: 'fin' };

/** Rien à pointer : la réponse se tape. `A` : ce que la vue montre en attendant. */
export interface DemandeDeValeur<A = never> extends Question {
  readonly attend: 'valeur';
  readonly apercu?: A;
}
/** Un geste de la main n'y répond pas, mais il peut arriver : on ne l'entend pas. */
type Rendue = Tapee | { readonly type: 'point' | 'abouts' | 'fenetre' };
type Dialogue<T, A = never> = Generator<DemandeDeValeur<A>, T, Rendue>;

/** À qui l'on dit qu'on n'a pas compris. */
export interface Journal {
  dire(message: string): void;
}

/** L'option que désigne ce qui a été tapé. */
export function optionDe(options: readonly Option[] | undefined, texte: string): Choisie | null {
  const mot = optionTapee(options, texte);
  return mot === null ? null : { type: 'option', mot };
}

export const incompris = (j: Journal, texte: string): void => j.dire(`Saisie non comprise : « ${texte.trim()} ».`);

export const ecrire = (v: number): string => String(Math.round(v * 1000) / 1000);

const bornes = (a?: number, b?: number): string =>
  a !== undefined && b !== undefined ? ` entre ${ecrire(a)} et ${ecrire(b)}` : a !== undefined ? ` d’au moins ${ecrire(a)}` : b !== undefined ? ` d’au plus ${ecrire(b)}` : '';

/** Un nombre ; Entrée garde celui qui est proposé. `null` si la commande n'a rien à proposer et qu'on la quitte. */
export function* nombre<A = never>(
  journal: Journal,
  d: Pick<DemandeDeValeur<A>, 'invite' | 'apercu'> & { readonly defaut?: number; readonly mini?: number; readonly maxi?: number; readonly entier?: boolean; readonly erreur?: string },
): Dialogue<number | null, A> {
  for (;;) {
    const r = yield { invite: d.invite, attend: 'valeur', ...(d.apercu === undefined ? {} : { apercu: d.apercu }), ...(d.defaut === undefined ? {} : { defaut: ecrire(d.defaut) }) };
    if (r.type === 'entree') return d.defaut ?? null;
    if (r.type !== 'saisie') continue;
    const v = lireNombre(r.texte);
    if (v === null) incompris(journal, r.texte);
    else if ((d.mini !== undefined && v < d.mini) || (d.maxi !== undefined && v > d.maxi) || (d.entier && !Number.isInteger(v))) {
      journal.dire(d.erreur ?? `Il faut un nombre${d.entier ? ' entier' : ''}${bornes(d.mini, d.maxi)}.`);
    } else return v;
  }
}

/** Un texte, lu tel quel. */
export function* texte<A = never>(d: Pick<DemandeDeValeur<A>, 'invite' | 'defaut' | 'depart' | 'apercu'>): Dialogue<string | null, A> {
  for (;;) {
    const r = yield { ...d, attend: 'valeur', libre: true };
    if (r.type === 'entree') return d.defaut ?? null;
    if (r.type === 'saisie') return r.texte.trim();
  }
}

/** Un choix parmi quelques-uns ; Entrée prend celui qui est proposé. */
export function* choix(journal: Journal, d: { readonly invite: string; readonly options: readonly Option[]; readonly defaut: string }): Dialogue<string> {
  for (;;) {
    const r = yield { ...d, attend: 'valeur' };
    if (r.type === 'entree') return d.defaut;
    if (r.type !== 'saisie') continue;
    const o = optionDe(d.options, r.texte);
    if (o) return o.mot;
    incompris(journal, r.texte);
  }
}
