/**
 * COMMANDES EN CONVERSATION — ce que partagent l'édition du modèle et celle des plans.
 *
 * « Point de base ? » — un clic. « Point de destination ? » — « @500,0 ». Écrite
 * comme elle se tient, une commande demande, attend, demande encore, puis agit.
 * Elle ne connaît ni la souris, ni React : elle rend des demandes et reçoit des
 * réponses, ce qui permet de la vérifier sans écran.
 */

/** Ce que la ligne de commande montre d'une demande, quelle que soit la commande. */
export interface Question {
  /** Ce que dit la ligne de commande : « Copier — point de base [Entrée pour finir] ». */
  readonly invite: string;
  readonly options?: readonly Option[];
  /** La réponse est un texte : l'espace s'y écrit, au lieu de valider. */
  readonly libre?: true;
  /** Ce que vaut Entrée. */
  readonly defaut?: string;
  /** Déjà écrit dans le champ : un texte se corrige, il ne se retape pas. */
  readonly depart?: string;
}

export interface Option {
  /** Ce qui se tape. */
  readonly mot: string;
  readonly libelle: string;
}

/** Ce que rend le clavier, dans toutes les conversations. */
export type Tapee = { readonly type: 'saisie'; readonly texte: string } | { readonly type: 'entree' };

/** Une commande en cours : la demande à l'écran, et de quoi y répondre. */
export class Conversation<D, R> {
  private courante: D | null;

  constructor(private readonly fil: Generator<D, void, R>) {
    this.courante = lire(fil.next());
  }

  get demande(): D | null {
    return this.courante;
  }

  /** Rend la demande suivante, ou `null` : la commande est finie. */
  repondre(r: R): D | null {
    this.courante = lire(this.fil.next(r));
    return this.courante;
  }

  /** Échap : la commande s'arrête là ; ce qu'elle a fait reste fait. */
  abandonner(): void {
    this.fil.return();
    this.courante = null;
  }
}

const lire = <D>(r: IteratorResult<D, void>): D | null => (r.done ? null : r.value);

/** Reprend un dialogue en lui donnant d'emblée cette réponse. */
export function* reprendre<D, T, R>(fil: Generator<D, T, R>, r: R): Generator<D, T, R> {
  const premiere = fil.next();
  if (premiere.done) return premiere.value;
  let x = fil.next(r);
  while (!x.done) x = fil.next(yield x.value);
  return x.value;
}

export const sansAccent = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();

/** L'option que désigne ce qui a été tapé : sa lettre ; ou le début de son nom, s'il n'en désigne qu'une. */
export function optionDe(options: readonly Option[] | undefined, texte: string): string | null {
  const t = sansAccent(texte.trim());
  if (!options || t === '') return null;
  const parLeNom = options.filter((x) => sansAccent(x.libelle).startsWith(t));
  return (options.find((x) => sansAccent(x.mot) === t) ?? (parLeNom.length === 1 ? parLeNom[0] : undefined))?.mot ?? null;
}
