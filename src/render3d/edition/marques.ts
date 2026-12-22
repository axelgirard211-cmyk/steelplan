import type { NatureDePoint } from '../../core/edition3d/visee';
import type { Segment, Tracer } from './traits';
import { rogner, type Cadre } from './traits';

/**
 * MARQUES — les signes posés sur la vue pendant que l'on dessine : fantômes,
 * accrochages, poignées, étiquette du pointeur.
 *
 * ⚠ Le fond va du blanc au noir, et l'acier de l'orange au gris : chaque signe
 * porte un liseré clair, sans lequel il disparaît une fois sur deux.
 */
type Ctx = CanvasRenderingContext2D;
export interface Px {
  readonly x: number;
  readonly y: number;
}

export const TEINTE = {
  fantome: '#1769d2',
  choix: '#e08a00',
  survol: '#2f8fe0',
  poignee: '#1f6fd6',
  poigneeSurvolee: '#f28c28',
  poigneePrise: '#d93025',
  accroche: '#12855a',
  capture: '#1f8a4c',
  axe: { x: '#d93a36', y: '#2c9445', z: '#2f6fe0' },
  libre: '#5b6675',
} as const;

const LISERE = 'rgba(255,255,255,0.72)';

/* ---------------- Traits de l'espace ---------------- */

/** Trace des segments d'un seul chemin : c'est ce qui permet d'en suivre des milliers à la main. */
export function tracerSegments(ctx: Ctx, segments: Iterable<Segment>, tracer: Tracer, cadre: Cadre, style: { readonly couleur: string; readonly largeur?: number; readonly tirets?: readonly number[]; readonly lisere?: boolean }): void {
  const large = { x0: cadre.x0 - 50, y0: cadre.y0 - 50, x1: cadre.x1 + 50, y1: cadre.y1 + 50 };
  ctx.beginPath();
  for (const [a, b] of segments) {
    const t = tracer(a, b);
    // ⚠ Rogné au cadre : passé près de l'œil, un trait s'étend sur des millions de pixels, et ses tirets avec lui.
    const l = t && rogner(large, t);
    if (!l) continue;
    ctx.moveTo(l.ax, l.ay);
    ctx.lineTo(l.bx, l.by);
  }
  passer(ctx, style);
}

function passer(ctx: Ctx, { couleur, largeur = 1.5, tirets = [], lisere = true }: { readonly couleur: string; readonly largeur?: number; readonly tirets?: readonly number[]; readonly lisere?: boolean }): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (lisere) {
    ctx.setLineDash([]);
    ctx.lineWidth = largeur + 2;
    ctx.strokeStyle = LISERE;
    ctx.stroke();
  }
  ctx.setLineDash([...tirets]);
  ctx.lineWidth = largeur;
  ctx.strokeStyle = couleur;
  ctx.stroke();
  ctx.setLineDash([]);
}

/* ---------------- Signes à l'écran ---------------- */

/** Marque d'accrochage : une forme par nature, celles que l'on connaît d'AutoCAD. */
export function marquerNature(ctx: Ctx, { x, y }: Px, nature: NatureDePoint): void {
  const r = 7;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  switch (nature) {
    case 'extremite':
      ctx.rect(-r, -r, 2 * r, 2 * r);
      break;
    case 'sommet':
      ctx.rect(-r + 2, -r + 2, 2 * r - 4, 2 * r - 4);
      break;
    case 'milieu':
    case 'milieu-arete':
      ctx.moveTo(0, -r);
      ctx.lineTo(r, r - 1);
      ctx.lineTo(-r, r - 1);
      ctx.closePath();
      break;
    case 'centre':
      ctx.arc(0, 0, r, 0, 2 * Math.PI);
      break;
    case 'perpendiculaire':
      ctx.moveTo(-r, -r);
      ctx.lineTo(-r, r);
      ctx.lineTo(r, r);
      ctx.moveTo(-r, 0);
      ctx.lineTo(0, 0);
      ctx.lineTo(0, r);
      break;
    case 'file':
      ctx.moveTo(-r, -r);
      ctx.lineTo(r, r);
      ctx.moveTo(r, -r);
      ctx.lineTo(-r, r);
      break;
    case 'axe':
    case 'arete':
      // Le sablier : le point le plus proche.
      ctx.moveTo(-r, -r);
      ctx.lineTo(r, -r);
      ctx.lineTo(-r, r);
      ctx.lineTo(r, r);
      ctx.closePath();
      break;
    default:
      ctx.arc(0, 0, 2.5, 0, 2 * Math.PI);
  }
  passer(ctx, { couleur: nature === 'libre' || nature === 'face' ? TEINTE.libre : TEINTE.accroche, largeur: 2 });
  ctx.restore();
}

/** Ce qu'il faut d'une poignée pour la dessiner. */
export type SorteDePoignee = 'bout' | 'entier' | 'sommet' | 'bord' | 'trou' | 'pointe' | 'talon';

/** Demi-côté d'une poignée (px) : assez pour l'attraper, trop peu pour cacher la pièce. */
export const DEMI_POIGNEE = 5;

export function marquerPoignee(ctx: Ctx, { x, y }: Px, sorte: SorteDePoignee, etat: 'repos' | 'survolee' | 'prise'): void {
  const r = DEMI_POIGNEE + (etat === 'repos' ? 0 : 1);
  ctx.beginPath();
  if (sorte === 'trou') ctx.arc(x, y, r - 1, 0, 2 * Math.PI);
  else if (sorte === 'entier' || sorte === 'pointe' || sorte === 'talon') {
    ctx.moveTo(x, y - r - 1);
    ctx.lineTo(x + r + 1, y);
    ctx.lineTo(x, y + r + 1);
    ctx.lineTo(x - r - 1, y);
    ctx.closePath();
  } else if (sorte === 'bord') ctx.rect(x - r + 1.5, y - r + 1.5, 2 * r - 3, 2 * r - 3);
  else ctx.rect(x - r, y - r, 2 * r, 2 * r);
  ctx.fillStyle = etat === 'prise' ? TEINTE.poigneePrise : etat === 'survolee' ? TEINTE.poigneeSurvolee : TEINTE.poignee;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
}

/** Une fenêtre tirée : bleue et pleine, elle contient ; verte et en tirets, elle capture. */
export function marquerFenetre(ctx: Ctx, f: Cadre & { readonly capture: boolean }): void {
  const [x, y, l, h] = [f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0];
  const couleur = f.capture ? TEINTE.capture : TEINTE.survol;
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = couleur;
  ctx.fillRect(x, y, l, h);
  ctx.restore();
  ctx.beginPath();
  ctx.rect(x, y, l, h);
  passer(ctx, { couleur, largeur: 1.25, tirets: f.capture ? [6, 4] : [], lisere: false });
}

/** Ce qui se lit près du pointeur. La première ligne porte la mesure, les autres l'expliquent. */
export function etiqueter(ctx: Ctx, { x, y }: Px, lignes: readonly string[], cadre: Cadre): void {
  if (lignes.length === 0) return;
  const [corps, interligne] = [12, 16];
  const police = (k: number): string => `${k === 0 ? '600' : '400'} ${corps}px system-ui, sans-serif`;
  let l = 0;
  lignes.forEach((t, k) => {
    ctx.font = police(k);
    l = Math.max(l, ctx.measureText(t).width);
  });
  const [largeur, hauteur] = [l + 16, lignes.length * interligne + 8];
  // En bas à droite du pointeur ; de l'autre côté si elle y sortait de la vue.
  const gx = x + 18 + largeur > cadre.x1 ? x - 14 - largeur : x + 18;
  const gy = y + 18 + hauteur > cadre.y1 ? y - 14 - hauteur : y + 18;
  ctx.beginPath();
  ctx.roundRect(gx, gy, largeur, hauteur, 5);
  ctx.fillStyle = 'rgba(22,26,33,0.92)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lignes.forEach((t, k) => {
    ctx.font = police(k);
    ctx.fillStyle = k === 0 ? '#fff' : 'rgba(255,255,255,0.78)';
    ctx.fillText(t, gx + 8, gy + 4 + interligne * (k + 0.5));
  });
}

/** Lettre d'un axe, au bout de sa flèche. */
export function lettre(ctx: Ctx, { x, y }: Px, texte: string, couleur: string): void {
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = LISERE;
  ctx.strokeText(texte, x, y);
  ctx.fillStyle = couleur;
  ctx.fillText(texte, x, y);
}
