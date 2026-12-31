import { cordonEnBref, type LieuDeCordon, type Weld } from '../../geometry/weld';
import { largeurTexte } from '../metriques';
import { pt, type Bbox, type DrawScene } from '../scene';
import type { ElementFabrication } from './element';

/**
 * LES CORDONS D'UN ÉLÉMENT, PIÈCE PAR PIÈCE — ce que le soudeur dépose, et où.
 *
 * ⚠ Le symbole de soudure se dessine au joint, dans la vue de bout ou la coupe qui montre
 * la pièce. Un jarret, un gousset de palée, une échantignolle n'ont ni l'une ni l'autre : ils
 * arrivaient au poste de soudage sans gorge. Et la gamme donnait bien « a9 » et « a6 », sans
 * dire lequel allait sur quoi — un a9 sur une âme de 8 mm la perce.
 */

export interface CordonsDePiece {
  /** Repère de la pièce soudée. */
  readonly repere: string;
  /** Repère de ce qui la porte quand ce n'est pas la barre : la platine contre son jarret. */
  readonly avec: string | null;
  /** Nombre de pièces ainsi soudées sur l'élément. */
  readonly nombre: number;
  /** Tous les cordons d'UNE pièce : « a9 2 × 170 par semelle, a6 2 × 299 sur l’âme ». */
  readonly texte: string;
}

/** Un seul cordon à cet endroit, ou un par exemplaire du même endroit. */
const LIEU: Readonly<Record<LieuDeCordon, readonly [seul: string, plusieurs: string]>> = {
  semelle: ['sur la semelle', 'par semelle'],
  semelles: ['sur les semelles', 'sur les semelles'],
  ame: ['sur l’âme', 'par âme'],
  levre: ['sur la lèvre de fente', 'par lèvre de fente'],
};

export function cordonsDesPieces(e: ElementFabrication): CordonsDePiece[] {
  const reperes = new Map([e.membre, ...e.toles, ...e.jarrets, ...e.pieces].map((x) => [x.id, x.mark]));
  const parPiece = new Map<string, Weld[]>();
  for (const w of e.soudures) {
    const cle = w.between.join('|');
    parPiece.set(cle, [...(parPiece.get(cle) ?? []), w]);
  }

  const out = new Map<string, CordonsDePiece>();
  for (const cordons of parPiece.values()) {
    const [porteur, piece] = (cordons[0] as Weld).between;
    const ligne = {
      repere: reperes.get(piece) ?? piece,
      avec: porteur === e.membre.id ? null : (reperes.get(porteur) ?? null),
      texte: texteDe(cordons),
    };
    const cle = Object.values(ligne).join('|');
    out.set(cle, { ...ligne, nombre: (out.get(cle)?.nombre ?? 0) + 1 });
  }
  return [...out.values()];
}

function texteDe(cordons: readonly Weld[]): string {
  const semblables = new Map<string, Weld[]>();
  for (const w of cordons) {
    const cle = `${cordonEnBref(w)}|${w.lieu}`;
    semblables.set(cle, [...(semblables.get(cle) ?? []), w]);
  }
  return [...semblables.values()]
    .map((l) => {
      const w = l[0] as Weld;
      return [cordonEnBref(w), w.lieu ? LIEU[w.lieu][l.length > 1 ? 1 : 0] : l.length > 1 ? `(${l.length} fois)` : ''].join(' ').trim();
    })
    .join(', ');
}

/** « AT1 × 6 : a6 2 × 120 » : la ligne d'une gamme, qui n'a pas de colonnes. */
export const phraseDesCordons = (c: CordonsDePiece): string =>
  `${c.repere}${c.nombre > 1 ? ` × ${c.nombre}` : ''}${c.avec ? ` contre ${c.avec}` : ''} : ${c.texte}`;

/** Ce que veut dire « 2 × » dans tous ces textes. */
export const DES_DEUX_COTES = '« 2 × » : un cordon de chaque côté';

const H_TEXTE = 2.0;
const H_TITRE = 2.6;
const PAS = 3.3;

/**
 * Le bloc SOUDURES du plan d'assemblage, sous la nomenclature. Rend l'ordonnée de son bas.
 */
export function dessinerCordons(s: DrawScene, e: ElementFabrication, zone: Bbox): number {
  const lignes = cordonsDesPieces(e);
  if (lignes.length === 0) return zone.max.y;
  let y = zone.max.y - H_TITRE - 1;
  s.texte(pt(zone.min.x, y), 'SOUDURES', { hauteur: H_TITRE, gras: true });
  s.texte(pt(zone.max.x - 1, y), DES_DEUX_COTES, { hauteur: H_TEXTE, ancrage: 'droite' });
  y -= 1.6;
  s.ligne(pt(zone.min.x, y), pt(zone.max.x, y), 'cotation');
  y -= PAS + 0.6;
  const xTexte = zone.min.x + 22;
  for (const c of lignes) {
    const texte = c.avec ? `contre ${c.avec} : ${c.texte}` : c.texte;
    s.texte(pt(zone.min.x, y), `${c.repere}${c.nombre > 1 ? ` × ${c.nombre}` : ''}`, { hauteur: H_TEXTE });
    const place = zone.max.x - xTexte;
    s.texte(pt(xTexte, y), texte, { hauteur: Math.min(H_TEXTE, (H_TEXTE * place) / largeurTexte(texte, H_TEXTE)) });
    y -= PAS;
  }
  return y;
}
