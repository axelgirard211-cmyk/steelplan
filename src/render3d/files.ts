import * as THREE from 'three';
import { frameStations, type GridParams } from '../core/model/grid';
import type { Projeter, Traceur } from './calque';

/**
 * FILES DU BÂTIMENT — 1, 2, 3… et A, B, au sol, devant les façades.
 *
 * ⚠ « Le poteau B3 » se lit sur tous les plans du dossier, et ne se lisait nulle
 * part dans la vue 3D : il fallait compter les portiques depuis un bout, et savoir
 * lequel. Les bulles se tiennent du côté d'où l'on regarde : elles ne passent
 * jamais derrière l'ouvrage, et tournent avec lui.
 */

/** Positions des files (mm) : portiques suivant X, longs pans suivant Y. */
export interface Files {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

export const filesDe = (g: GridParams): Files => ({ x: frameStations(g), y: [0, g.span] });

/** Une file placée sur la vue (px) : le trait va du pied du mur à la bulle. */
export interface Bulle {
  readonly libelle: string;
  readonly depart: { readonly x: number; readonly y: number };
  readonly bout: { readonly x: number; readonly y: number };
  readonly centre: { readonly x: number; readonly y: number };
}

const RAYON = 11;

/** Distance du mur au bout du trait (mm). */
const portee = ({ min, max }: THREE.Box3): number =>
  THREE.MathUtils.clamp(Math.hypot(max.x - min.x, max.y - min.y) * 0.07, 1500, 4000);

/** D'où l'on regarde : l'œil, ou une direction quand la vue est sans fuite. */
export interface PointDeVue {
  readonly oeil: THREE.Vector3;
  /** Du bâtiment vers l'œil. */
  readonly vers: THREE.Vector3;
  readonly parallele: boolean;
}

/** Point du sol au droit d'une file, à `d` de ce que le bâtiment en cache. */
type Poser = (q: number, d: number) => THREE.Vector3;

/**
 * Où se tiennent les files suivant X et suivant Y : au sol, devant la façade la plus
 * proche. En plan, en bas et à gauche comme sur le dossier. Rien pour une façade
 * qu'on ne voit pas de l'extérieur : de face, A et B ne diraient rien.
 */
function devant(boite: THREE.Box3, vue: PointDeVue): { readonly x: Poser | null; readonly y: Poser | null } {
  const { min, max } = boite;
  const centre = boite.getCenter(new THREE.Vector3());
  const vers = vue.parallele ? vue.vers : vue.oeil.clone().sub(centre);
  const loin = portee(boite);
  /** Le mur vu dans un sens, et ce que le bâtiment cache de sol au-delà (mm). */
  const mur = (c: 'x' | 'y'): { bord: number; sens: number; cache: number } | null => {
    const [bord, sens] = vers[c] > 1e-3 * vers.length() ? [max[c], 1] : [min[c], -1];
    if (vue.parallele) {
      const vu = Math.abs(vers[c]) > 0.02 || vers.z > 0.5;
      return vers.z > -1e-6 && vu ? { bord, sens, cache: 0 } : null;
    }
    if (vue.oeil.z < min.z) return null;
    const dedans = (bord - vue.oeil[c]) * sens;
    if (dedans <= 0) return { bord, sens, cache: 0 };
    // Au-dessus du bâtiment, sa toiture déborde de son pied : la bulle s'écarte.
    const dessus = vue.oeil.z - max.z;
    const cache = dessus > 0 ? (dedans * (max.z - min.z)) / dessus : Infinity;
    return cache < 3 * loin ? { bord, sens, cache } : null;
  };
  const [mx, my] = [mur('x'), mur('y')];
  return {
    x: my && ((q, d) => new THREE.Vector3(q, my.bord + my.sens * (my.cache + d), min.z)),
    y: mx && ((q, d) => new THREE.Vector3(mx.bord + mx.sens * (mx.cache + d), q, min.z)),
  };
}

/** Bouts des files extrêmes : ce qu'il faut cadrer en plus du bâtiment. */
export function boutsDesFiles(files: Files, boite: THREE.Box3, vue: PointDeVue): THREE.Vector3[] {
  const poser = devant(boite, vue);
  const bouts = (q: readonly number[], p: Poser | null): THREE.Vector3[] =>
    p && q.length > 0 ? [Math.min(...q), Math.max(...q)].map((v) => p(v, portee(boite))) : [];
  return [...bouts(files.x, poser.x), ...bouts(files.y, poser.y)];
}

export function placerFiles(files: Files, boite: THREE.Box3, camera: THREE.Camera, projeter: Projeter): Bulle[] {
  if (boite.isEmpty()) return [];
  const loin = portee(boite);
  const placer = (positions: readonly number[], poser: Poser | null, nommer: (k: number) => string): Bulle[] =>
    positions.flatMap((q, k) => {
      const depart = poser && projeter(poser(q, loin * 0.35));
      const bout = poser && projeter(poser(q, loin));
      if (!depart || !bout) return [];
      // Vue de face, la file n'est plus qu'un point : la bulle pend dessous.
      const [ux, uy] = [bout.x - depart.x, bout.y - depart.y + 6];
      const l = Math.hypot(ux, uy) || 1;
      const recul = RAYON + 5;
      return [{ libelle: nommer(k), depart, bout, centre: { x: bout.x + (ux / l) * recul, y: bout.y + (uy / l) * recul } }];
    });
  const poser = devant(boite, {
    oeil: new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld),
    vers: new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2),
    parallele: camera.projectionMatrix.elements[15] === 1,
  });
  return [
    ...espacer(placer(files.x, poser.x, (k) => `${k + 1}`)),
    ...espacer(placer(files.y, poser.y, (k) => String.fromCharCode(65 + (k % 26)))),
  ];
}

/**
 * Ne garde que les bulles qui ne se chevauchent pas : une sur deux, sur trois…
 * mais toujours à pas régulier. ⚠ De profil, A et B se superposent : on n'en
 * montre alors aucune, plutôt qu'une qui mentirait sur l'autre.
 */
function espacer(bulles: Bulle[]): Bulle[] {
  let ecart = Infinity;
  bulles.slice(1).forEach((b, k) => {
    const a = bulles[k] as Bulle;
    ecart = Math.min(ecart, Math.hypot(b.centre.x - a.centre.x, b.centre.y - a.centre.y));
  });
  const pas = Math.max(1, Math.ceil((2.3 * RAYON) / Math.max(ecart, 0.01)));
  if (pas >= bulles.length) return [];
  return bulles.filter((_, k) => k % pas === 0);
}

export class TraceDesFiles implements Traceur {
  files: Files | null = null;
  visible = true;
  /** Teintes : trait, texte, fond de la bulle. */
  teintes = { trait: '#8a94a3', texte: '#4b5563', fond: '#ffffff' };

  constructor(private readonly boite: THREE.Box3) {}

  get utile(): boolean {
    return this.visible && this.files !== null && !this.boite.isEmpty();
  }

  tracer(ctx: CanvasRenderingContext2D, projeter: Projeter, camera: THREE.Camera): void {
    if (!this.files) return;
    const { trait, texte, fond } = this.teintes;
    ctx.strokeStyle = trait;
    ctx.lineWidth = 1.25;
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const { libelle, depart, bout, centre } of placerFiles(this.files, this.boite, camera, projeter)) {
      ctx.beginPath();
      ctx.setLineDash([9, 3, 2, 3]);
      ctx.moveTo(depart.x, depart.y);
      ctx.lineTo(bout.x, bout.y);
      ctx.lineTo(centre.x, centre.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, RAYON, 0, 2 * Math.PI);
      ctx.fillStyle = fond;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = texte;
      ctx.fillText(libelle, centre.x, centre.y + 0.5);
    }
  }
}
