import { lettreDeCoupe } from '../drawing/coupeRepere';
import { objetTientAuTableau } from '../drawing/layout';
import { figer, indicesDe } from '../model/etats';
import type { ProjectParams } from '../model/project';
import { parametresModifies, resumerParametres } from './parametres';

/**
 * DIFFUSION D'UN INDICE — l'instant où les plans partent.
 *
 * L'inscrire fait trois choses qui ne doivent pas diverger : la ligne du tableau
 * des indices, l'indice et la date du cartouche, et une COPIE du projet tel qu'il
 * est parti. C'est cette copie qui permettra de dire, à l'indice suivant, quelles
 * pièces déjà débitées sont encore bonnes.
 */

/** La lettre qui sera inscrite à la prochaine diffusion. */
export function prochainIndice(p: ProjectParams): string {
  // La PREMIÈRE inscription prend l'indice en cours (A, d'ordinaire). Les suivantes
  // prennent la lettre d'après, en sautant I et O : un « I » se lit comme un chiffre.
  if (p.meta.revisions.length === 0) return p.meta.indice || 'A';
  for (let rang = 0; rang < 24; rang += 1) {
    if (lettreDeCoupe(rang) === p.meta.indice) return lettreDeCoupe(rang + 1);
  }
  return 'A';
}

export function diffuser(p: ProjectParams, date: string): ProjectParams {
  const indice = prochainIndice(p);
  const revision = { indice, date, objet: objetDeLaDiffusion(p), auteur: p.meta.dessinateur };
  const parti: ProjectParams = { ...p, meta: { ...p.meta, indice, date, revisions: [...p.meta.revisions, revision] } };
  return { ...parti, etats: [...p.etats, figer(parti, 'indice', indice, date)] };
}

/** Retire la dernière diffusion, avec la copie gardée sous son indice. */
export function retirerDiffusion(p: ProjectParams): ProjectParams {
  const derniere = p.meta.revisions[p.meta.revisions.length - 1];
  if (!derniere) return p;
  const revisions = p.meta.revisions.slice(0, -1);
  // Le cartouche revient à l'indice précédent, s'il y en a un.
  const precedente = revisions[revisions.length - 1];
  const meta = { ...p.meta, revisions, ...(precedente ? { indice: precedente.indice, date: precedente.date } : {}) };
  const copie = [...indicesDe(p)].reverse().find((e) => e.nom === derniere.indice);
  return { ...p, meta, etats: p.etats.filter((e) => e !== copie) };
}

/**
 * Ce qui a changé depuis la diffusion précédente, tel que la planche peut
 * l'imprimer. Vide à la première, et quand rien n'a été gardé pour comparer.
 */
export function objetDeLaDiffusion(p: ProjectParams): string {
  const dernier = indicesDe(p).at(-1);
  if (!dernier) return '';
  const l = parametresModifies({ ...dernier.projet, etats: [] }, p);
  if (l.length === 0) return '';
  for (const n of [4, 3, 2, 1]) {
    const texte = resumerParametres(l, n);
    if (objetTientAuTableau(texte)) return texte;
  }
  return `${l.length} réglage${l.length > 1 ? 's' : ''} modifié${l.length > 1 ? 's' : ''}`;
}
