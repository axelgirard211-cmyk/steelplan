import * as THREE from 'three';
import type { Projeter, Traceur } from './calque';
import type { Champ } from './champ';
import type { Touche } from './cueillette';
import type { PieceVue } from './pieces';
import { NATURE } from './geometrie/solide';

/**
 * MÈTRE — mesurer d'un point remarquable à un autre.
 *
 * ⚠ La mesure prenait le point exact sous le pointeur : entre deux poteaux, elle
 * donnait 5 998,3 ou 6 003,1 selon la main, jamais 6 000. Le mètre s'accroche donc
 * aux sommets, aux centres des trous, aux milieux et aux arêtes, et montre à quoi
 * il est accroché.
 */

export type Accroche = 'sommet' | 'centre' | 'milieu' | 'arete' | 'face';

export interface PointMesure {
  readonly p: THREE.Vector3;
  readonly accroche: Accroche;
}

export interface Mesure {
  readonly a: PointMesure;
  readonly b: PointMesure;
  readonly distance: number;
  /** Mesure prise sur une élévation : sa normale. `null` : mesure dans l'espace. */
  readonly face: THREE.Vector3 | null;
}

/** Portée de l'accrochage (px) : un point l'emporte sur une arête. */
const PX_POINT = 12;
const PX_ARETE = 8;
/** En deçà, deux points se confondent à l'écran : le plus proche de l'œil l'emporte. */
const PX_CONFONDUS = 0.5;

/**
 * Point où s'accrocher, sur la pièce touchée.
 *
 * `recul` : distance de l'œil à un point, ou `null` s'il est caché. Sans lui, on
 * s'accrocherait à l'angle qui se tient derrière la semelle qu'on vise.
 */
export function accrocher(
  piece: Pick<PieceVue, 'solide' | 'pose'>,
  touche: Touche,
  souris: { readonly x: number; readonly y: number },
  projeter: Projeter,
  recul: (p: THREE.Vector3) => number | null,
): PointMesure {
  const { x, y, z, o } = piece.pose;
  const poser = (a: ArrayLike<number>, k: number): THREE.Vector3 =>
    new THREE.Vector3(o.x, o.y, o.z)
      .addScaledVector(x as THREE.Vector3, a[k] as number)
      .addScaledVector(y as THREE.Vector3, a[k + 1] as number)
      .addScaledVector(z as THREE.Vector3, a[k + 2] as number);
  const loin = (p: THREE.Vector3): number => {
    const e = projeter(p);
    return e ? Math.hypot(e.x - souris.x, e.y - souris.y) : Infinity;
  };
  const candidats: { point: PointMesure; ecart: number }[] = [];
  const { accroches, aretes } = piece.solide;
  for (let k = 0; k < accroches.length; k += 4) {
    const p = poser(accroches, k);
    const ecart = loin(p);
    if (ecart > PX_POINT) continue;
    candidats.push({ point: { p, accroche: accroches[k + 3] === NATURE.centre ? 'centre' : 'sommet' }, ecart });
  }
  for (let k = 0; k < aretes.length; k += 6) {
    const [a, b] = [poser(aretes, k), poser(aretes, k + 3)];
    const [ea, eb] = [projeter(a), projeter(b)];
    if (!ea || !eb) continue;
    const [ux, uy] = [eb.x - ea.x, eb.y - ea.y];
    const l2 = ux * ux + uy * uy;
    if (l2 < 1) continue;
    const s = THREE.MathUtils.clamp(((souris.x - ea.x) * ux + (souris.y - ea.y) * uy) / l2, 0, 1);
    if (Math.hypot(ea.x + s * ux - souris.x, ea.y + s * uy - souris.y) > PX_ARETE) continue;
    const milieu = a.clone().lerp(b, 0.5);
    // Une facette de congé a aussi un milieu : seul celui d'un vrai côté compte.
    if (l2 > 900 && loin(milieu) <= PX_POINT) candidats.push({ point: { p: milieu, accroche: 'milieu' }, ecart: loin(milieu) + 1 });
    const p = new THREE.Line3(a, b).closestPointToPoint(touche.point, true, new THREE.Vector3());
    // Les arêtes passent après tous les points, quel que soit leur écart.
    candidats.push({ point: { p, accroche: 'arete' }, ecart: PX_POINT * 2 + loin(p) });
  }
  candidats.sort((u, v) => u.ecart - v.ecart);
  const vus = candidats.slice(0, 8).flatMap((c) => {
    const d = recul(c.point.p);
    return d === null ? [] : [{ ...c, d }];
  });
  const confondus = vus.filter((c) => c.ecart < (vus[0]?.ecart ?? 0) + PX_CONFONDUS);
  const pris = confondus.sort((u, v) => u.d - v.d)[0];
  return pris?.point ?? { p: touche.point, accroche: 'face' };
}

export class Metre implements Traceur {
  private faites: Mesure[] = [];
  private premier: PointMesure | null = null;
  private vise: PointMesure | null = null;
  /**
   * Normale de l'élévation affichée, s'il y en a une.
   *
   * ⚠ Sur une élévation, l'angle avant d'une platine cache exactement son angle
   * arrière. D'un pied de poteau au suivant on lisait 12 006,7 pour 12 000, selon
   * l'angle pris : comme sur un plan, on y mesure dans le plan de la vue.
   */
  face: THREE.Vector3 | null = null;

  get mesures(): readonly Mesure[] {
    return this.faites;
  }

  get utile(): boolean {
    return this.faites.length > 0 || this.premier !== null || this.vise !== null;
  }

  /** Point de mesure sous le pointeur, accroché à ce qui l'entoure. */
  chercher(champ: Champ, x: number, y: number): PointMesure | null {
    const t = champ.viser(x, y);
    const piece = t && champ.pieces[t.rang];
    if (!piece) return null;
    this.face = champ.regard.axeDeFace();
    return accrocher(piece, t, { x, y }, champ.projeter(), (p) => champ.recul(p));
  }

  /** Point sous le pointeur, avant le clic. */
  viser(p: PointMesure | null): void {
    this.vise = p;
  }

  /** Pose un point ; rend la mesure qu'il achève. */
  poser(p: PointMesure): Mesure | null {
    if (!this.premier) {
      this.premier = p;
      return null;
    }
    const m = mesurer(this.premier, p, this.face);
    this.premier = null;
    if (m.distance < 0.05) return null;
    this.faites.push(m);
    return m;
  }

  /** Lâche le point en attente, ou rien. */
  lacher(): boolean {
    const avait = this.premier !== null;
    this.premier = null;
    return avait;
  }

  effacer(): void {
    this.faites = [];
    this.premier = null;
    this.vise = null;
  }

  tracer(ctx: CanvasRenderingContext2D, projeter: Projeter): void {
    for (const m of this.faites) tracerMesure(ctx, projeter, m, 1);
    if (this.premier && this.vise) tracerMesure(ctx, projeter, mesurer(this.premier, this.vise, this.face), 0.75);
    if (this.premier) marquer(ctx, projeter, this.premier);
    if (this.vise) marquer(ctx, projeter, this.vise);
  }
}

function mesurer(a: PointMesure, b: PointMesure, face: THREE.Vector3 | null): Mesure {
  const p = face ? b.p.clone().addScaledVector(face, a.p.clone().sub(b.p).dot(face)) : b.p;
  return { a, b: { ...b, p }, distance: a.p.distanceTo(p), face };
}

const nombre = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** Millimètres, au dixième seulement quand il dit quelque chose. */
export const enMm = (v: number): string => nombre.format(Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v);

const TRAIT = '#e0452f';

type Px = NonNullable<ReturnType<Projeter>>;

/** Demi-hauteur d'une étiquette ; trait à laisser voir de chaque côté ; écart quand elle s'écarte (px). */
const ETIQUETTE = { demi: 11, depasse: 12, ecart: 12 } as const;

/**
 * Centre de l'étiquette d'une cote, de demi-largeur `l` : au milieu du trait, ou à
 * côté, au-dessus de préférence, quand elle le cacherait.
 */
export function placeDeLaCote(a: Px, b: Px, l: number): Px {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const long = Math.hypot(dx, dy);
  const milieu = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // Normale au trait, tournée vers le haut. Vu en bout, il n'en a pas : la verticale.
  const s = long < 1 ? 0 : (dx < 0 ? -1 : 1) / long;
  const n = s === 0 ? { x: 0, y: -1 } : { x: dy * s, y: -dx * s };
  const cache = Math.min(l / Math.abs(n.y), ETIQUETTE.demi / Math.abs(n.x));
  if (long / 2 - cache >= ETIQUETTE.depasse) return milieu;
  const recul = l * Math.abs(n.x) + ETIQUETTE.demi * Math.abs(n.y) + ETIQUETTE.ecart;
  return { x: milieu.x + n.x * recul, y: milieu.y + n.y * recul };
}

function tracerMesure(ctx: CanvasRenderingContext2D, projeter: Projeter, m: Mesure, force: number): void {
  const [a, b] = [projeter(m.a.p), projeter(m.b.p)];
  if (!a || !b) return;
  ctx.save();
  ctx.globalAlpha = force;
  // Liseré clair sous le trait : la cote se lit sur l'acier comme sur le fond.
  for (const [largeur, couleur] of [
    [4.5, 'rgba(255,255,255,0.85)'],
    [2, TRAIT],
  ] as const) {
    ctx.lineWidth = largeur;
    ctx.strokeStyle = couleur;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  for (const p of [a, b]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, 2 * Math.PI);
    ctx.fillStyle = TRAIT;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
  const texte = `${enMm(m.distance)} mm`;
  ctx.font = '600 13px system-ui, sans-serif';
  const l = ctx.measureText(texte).width + 14;
  const { x, y } = placeDeLaCote(a, b, l / 2);
  ctx.beginPath();
  ctx.roundRect(x - l / 2, y - ETIQUETTE.demi, l, 2 * ETIQUETTE.demi, 5);
  ctx.fillStyle = TRAIT;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texte, x, y + 0.5);
  ctx.restore();
}

/** Marque d'accrochage : une forme par nature, comme en dessin assisté. */
export function marquer(ctx: CanvasRenderingContext2D, projeter: Projeter, { p, accroche }: PointMesure): void {
  const e = projeter(p);
  if (!e) return;
  const r = 6;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.beginPath();
  if (accroche === 'sommet') ctx.rect(-r, -r, 2 * r, 2 * r);
  else if (accroche === 'centre') {
    ctx.arc(0, 0, r + 1, 0, 2 * Math.PI);
    ctx.moveTo(-r - 4, 0);
    ctx.lineTo(r + 4, 0);
    ctx.moveTo(0, -r - 4);
    ctx.lineTo(0, r + 4);
  } else if (accroche === 'milieu') {
    ctx.moveTo(0, -r - 1);
    ctx.lineTo(r + 1, r - 1);
    ctx.lineTo(-r - 1, r - 1);
    ctx.closePath();
  } else if (accroche === 'arete') {
    ctx.moveTo(-r, -r);
    ctx.lineTo(r, r);
    ctx.moveTo(r, -r);
    ctx.lineTo(-r, r);
  } else ctx.arc(0, 0, 3, 0, 2 * Math.PI);
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#12855a';
  ctx.stroke();
  ctx.restore();
}
