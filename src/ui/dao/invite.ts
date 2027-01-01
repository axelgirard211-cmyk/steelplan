/**
 * L'INVITE d'une commande, découpée pour l'écran.
 *
 * Une commande écrit « Copier — point de destination [Entrée pour finir] ». L'écran
 * en fait un nom, une question, et une touche que l'on peut aussi cliquer.
 */
export interface Invite {
  /** Commande, avec ses réglages. */
  readonly nom: string;
  /** Ce qu'elle demande ; vide si l'invite n'est qu'un nom. */
  readonly question: string;
  /** Ce que fait Entrée, si l'invite le dit : « finir ». */
  readonly entree: string | null;
}

export function lireInvite(brute: string): Invite {
  const t = /^(.*?)\s*\[Entrée(?: pour| :)? ?([^\]]*)\]$/.exec(brute);
  const texte = t?.[1] ?? brute;
  const k = texte.indexOf(' — ');
  const question = k < 0 ? '' : texte.slice(k + 3);
  return { nom: k < 0 ? texte : texte.slice(0, k), question: question === '' ? '' : (question[0] as string).toUpperCase() + question.slice(1), entree: t?.[2] ?? null };
}
