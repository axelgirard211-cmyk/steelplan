import { coinsDuTexte } from '../core/drawing/geometrie2d';
import { hatchLines } from '../core/drawing/hatch';
import { CORPS_PAR_HAUTEUR } from '../core/drawing/metriques';
import type { DrawEntity, Pt } from '../core/drawing/scene';
import { passer, type Px } from './marques';
import type { RegardSurLaFeuille } from './regard';

/**
 * CALQUE — les entités d'une planche, redessinées par-dessus elle : ce que l'on
 * désigne, ce que l'on a choisi, ce qui va être tracé.
 *
 * ⚠ La planche elle-même reste l'image que l'imprimeur recevra (`svgString.ts`). Ici les
 * traits ont une épaisseur d'écran : une sélection se voit autant de loin que de près.
 */
type Ctx = CanvasRenderingContext2D;
type Style = Parameters<typeof passer>[1];

/** En deçà, un texte n'est plus qu'une tache (px). */
const ILLISIBLE = 3;

/** Trace ces entités d'un seul chemin. Un texte s'y réduit à sa boîte. */
export function tracer(ctx: Ctx, l: Iterable<DrawEntity>, regard: RegardSurLaFeuille, style: Style & { /** Teinte légère à l'intérieur de ce qui est fermé par nature : un texte, un aplat. */ readonly fond?: number }): void {
  ctx.beginPath();
  for (const e of l) cheminer(ctx, e, regard);
  if (style.fond !== undefined) {
    ctx.save();
    ctx.globalAlpha *= style.fond;
    ctx.fillStyle = style.couleur;
    ctx.fill('evenodd');
    ctx.restore();
  }
  passer(ctx, style);
}

/** Une boîte, un aplat : ce qui a un dedans. */
export const aUnDedans = (e: DrawEntity): boolean => e.kind === 'texte' || e.kind === 'remplissage' || e.kind === 'hachure';

function cheminer(ctx: Ctx, e: DrawEntity, regard: RegardSurLaFeuille): void {
  switch (e.kind) {
    case 'ligne':
      return suite(ctx, [e.a, e.b], false, regard);
    case 'polyligne':
      return suite(ctx, e.points, e.fermee, regard);
    case 'cercle': {
      const c = regard.aLEcran(e.c);
      const r = e.r / regard.k;
      ctx.moveTo(c.x + r, c.y);
      ctx.arc(c.x, c.y, r, 0, 2 * Math.PI);
      return;
    }
    case 'arc': {
      const c = regard.aLEcran(e.c);
      const r = e.r / regard.k;
      ctx.moveTo(c.x + r * Math.cos(e.a0), c.y - r * Math.sin(e.a0));
      // L'écran a son Y vers le bas : le sens s'inverse avec lui.
      ctx.arc(c.x, c.y, r, -e.a0, -e.a1, e.a1 > e.a0);
      return;
    }
    case 'texte':
      return suite(ctx, coinsDuTexte(e), true, regard);
    case 'hachure':
    case 'remplissage':
      for (const l of [e.contour, ...e.trous]) suite(ctx, l, true, regard);
  }
}

function suite(ctx: Ctx, l: readonly Pt[], fermee: boolean, regard: RegardSurLaFeuille): void {
  l.forEach((p, k) => {
    const q = regard.aLEcran(p);
    if (k === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  });
  if (fermee) ctx.closePath();
}

/** Trace ces entités telles qu'elles seront : le texte y est écrit, la hachure hachurée. */
export function figurer(ctx: Ctx, l: readonly DrawEntity[], regard: RegardSurLaFeuille, style: Style): void {
  const traits = l.flatMap((e): DrawEntity[] => {
    if (e.kind === 'texte') return enPixels(e.hauteur, regard) < ILLISIBLE ? [e] : [];
    if (e.kind === 'hachure') return [e, ...hatchLines(e.contour, e.trous, e.pas, e.angle).map((s): DrawEntity => ({ kind: 'ligne', a: s.a, b: s.b, layer: e.layer }))];
    // Le fond blanc d'un repère ne se voit pas : il ne se montre pas non plus.
    return e.kind === 'remplissage' && e.gris >= 1 ? [] : [e];
  });
  tracer(ctx, traits, regard, style);
  tracer(ctx, l.filter((e) => e.kind === 'remplissage' && e.gris < 1), regard, { ...style, fond: 0.5 });
  for (const e of l) if (e.kind === 'texte') ecrire(ctx, e, regard, style.couleur);
}

const enPixels = (hauteur: number, regard: RegardSurLaFeuille): number => (hauteur * CORPS_PAR_HAUTEUR) / regard.k;

function ecrire(ctx: Ctx, e: Extract<DrawEntity, { kind: 'texte' }>, regard: RegardSurLaFeuille, couleur: string): void {
  const corps = enPixels(e.hauteur, regard);
  if (corps < ILLISIBLE) return;
  const { x, y }: Px = regard.aLEcran(e.at);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((-e.rotation * Math.PI) / 180);
  ctx.font = `${e.gras ? '600' : '400'} ${corps}px Helvetica, Arial, sans-serif`;
  ctx.textAlign = ({ gauche: 'left', centre: 'center', droite: 'right' } as const)[e.ancrage];
  ctx.textBaseline = ({ bas: 'alphabetic', milieu: 'middle', haut: 'hanging' } as const)[e.ligneDeBase];
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
  ctx.strokeText(e.texte, 0, 0);
  ctx.fillStyle = couleur;
  ctx.fillText(e.texte, 0, 0);
  ctx.restore();
}
