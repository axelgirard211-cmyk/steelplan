import { inscription } from '../../core/drawing/annotations';
import type { EntiteDessin } from '../../core/drawing/retouches';
import type { Layer } from '../../core/drawing/scene';

const NOM_DE_LA_NATURE: Readonly<Record<EntiteDessin['kind'], string>> = {
  ligne: 'Ligne',
  polyligne: 'Polyligne',
  cercle: 'Cercle',
  arc: 'Arc',
  texte: 'Texte',
  hachure: 'Hachures',
  remplissage: 'Aplat',
  cote: 'Cote',
  'cote-rayon': 'Cote de rayon',
  'cote-angle': 'Cote d’angle',
  repere: 'Repère',
};

/** Ce qu'est un objet, au singulier : une liste écrit « Cote × 3 ». */
export const natureDe = (e: EntiteDessin): string => (e.kind === 'cote-rayon' && e.diametre ? 'Cote de diamètre' : NOM_DE_LA_NATURE[e.kind]);

/** Chaque calque dit ce qu'il porte, et comment le trait s'imprime (mm). */
export const NOM_DU_CALQUE: Readonly<Record<Layer, string>> = {
  contour: 'Contour (0,5)',
  'contour-fin': 'Contour fin (0,25)',
  cachee: 'Arête cachée (tirets)',
  axe: 'Axe (mixte)',
  cotation: 'Cotation (0,18)',
  texte: 'Texte (0,18)',
  reperage: 'Repérage (0,35)',
  hachure: 'Hachures (0,18)',
  cartouche: 'Cartouche (0,25)',
  cadre: 'Cadre (0,7)',
};

/** Ceux où l'on dessine. Une hachure et le cadre ont le leur. */
export const CALQUES_DE_TRACE: readonly Layer[] = ['contour', 'contour-fin', 'cachee', 'axe', 'cotation', 'texte', 'reperage', 'cartouche'];

/** NOM COURT d'un objet, tel qu'il se lit dans la barre d'état : ce qu'il est, et ce qui y est écrit. */
export function nommer(e: EntiteDessin): string {
  const nom = natureDe(e);
  switch (e.kind) {
    case 'texte':
    case 'repere':
      return `${nom} «\u00a0${e.texte}\u00a0»`;
    case 'cote':
    case 'cote-rayon':
    case 'cote-angle':
      return `${nom} ${inscription(e)}`;
    default:
      return `${nom}, ${NOM_DU_CALQUE[e.layer].replace(/ \(.*/, '').toLowerCase()}`;
  }
}
