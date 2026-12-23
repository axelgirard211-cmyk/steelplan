import { estAnnotation } from './annotations';
import type { EntiteDessin } from './retouches';
import type { Layer } from './scene';

/**
 * PROPRIÉTÉS D'UNE ENTITÉ — son calque, son texte, ses hachures : ce que la palette
 * affiche et change, et ce qu'une entité peut donner à une autre.
 */

/** Une cote, un repère et une hachure ont le calque de leur nature. */
export const aSonCalque = (e: EntiteDessin): boolean => estAnnotation(e) || e.kind === 'hachure';

/** L'entité sur ce calque ; elle-même si elle a déjà le sien. */
export const surLeCalque = (e: EntiteDessin, layer: Layer): EntiteDessin => (estAnnotation(e) || e.kind === 'hachure' || e.layer === layer ? e : { ...e, layer });

/** Ce qu'elle porte d'écrit, ou `null`. Vide sur une cote : elle inscrit sa mesure. */
export const texteDe = (e: EntiteDessin): string | null => ('texte' in e ? e.texte : null);

export const avecTexte = (e: EntiteDessin, texte: string): EntiteDessin => ('texte' in e ? { ...e, texte } : e);

/** Ce qu'une entité donne à une autre, quand on en copie les propriétés. */
export function donner(modele: EntiteDessin, e: EntiteDessin): EntiteDessin {
  const x = surLeCalque(e, modele.layer);
  if ('hauteur' in modele && 'hauteur' in x) {
    const y = { ...x, hauteur: modele.hauteur };
    return modele.kind === 'texte' && y.kind === 'texte' ? { ...y, gras: modele.gras, rotation: modele.rotation } : y;
  }
  if (modele.kind === 'hachure' && x.kind === 'hachure') return { ...x, pas: modele.pas, angle: modele.angle };
  if (modele.kind === 'remplissage' && x.kind === 'remplissage') return { ...x, gris: modele.gris };
  return x;
}

/** Du même genre : même nature, même calque. */
export const semblables = (a: EntiteDessin, b: EntiteDessin): boolean => a.kind === b.kind && a.layer === b.layer;
