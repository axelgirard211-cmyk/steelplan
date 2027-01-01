import { coinsDuTexte } from './geometrie2d';
import { DrawScene, pt, type Bbox, type DrawEntity, type Pt } from './scene';

/**
 * ENCOMBREMENT D'UNE PLANCHE — ce qui s'y trouve déjà, textes et traits, pour
 * écrire ailleurs. Repères des pièces et symboles de soudure le consultent avant
 * de se poser.
 */

export interface Boite {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export type Segment = readonly [Pt, Pt];

/** Ce qu'une planche porte, relevé au fil de ses ajouts. */
interface Releve {
  lues: number;
  readonly textes: Boite[];
  readonly traits: Segment[];
  /** Ceux du contour des pièces : une cote peut barrer le bord de la barre qu'elle mesure, pas la tôle voisine. */
  readonly contours: Segment[];
}

/**
 * ⚠ Une scène ne fait que grandir : on ne relit que ce qui s'y est ajouté. Chaque
 * nombre posé relisait toute la planche, un quart du temps de tracé d'un dossier.
 */
const RELEVES = new WeakMap<DrawScene, Releve>();

function releveDe(s: DrawScene): Releve {
  let r = RELEVES.get(s);
  if (!r) RELEVES.set(s, (r = { lues: 0, textes: [], traits: [], contours: [] }));
  for (const { entities } = s; r.lues < entities.length; r.lues++) {
    const e = entities[r.lues] as DrawEntity;
    // Le cartouche et le cadre vivent hors de la fenêtre de dessin : les compter
    // rognerait inutilement la place sur les bords de la planche.
    if (e.layer === 'cartouche' || e.layer === 'cadre') continue;
    if (e.kind === 'texte') r.textes.push(boiteDuTexte(e));
    else {
      const traits = lignesDe(e, PAS_DES_OBSTACLES).flatMap((l) => l.slice(1).map((q, i): Segment => [l[i] as Pt, q]));
      r.traits.push(...traits);
      if (e.layer === 'contour' && e.kind === 'polyligne' && e.fermee) r.contours.push(...traits);
    }
  }
  return r;
}

/** Tourné comme il s'écrit : une cote verticale occupe une colonne, pas une ligne. */
function boiteDuTexte(e: Extract<DrawEntity, { kind: 'texte' }>): Boite {
  const c = coinsDuTexte(e);
  const [xs, ys] = [c.map((q) => q.x), c.map((q) => q.y)];
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Boîtes des textes déjà présents dans la scène, cartouche et cadre exclus. */
export const textesDeLaScene = (s: DrawScene): readonly Boite[] => releveDe(s).textes;

/** Tout ce que la planche a déjà tracé, ramené à des segments, cartouche et cadre exclus. */
export const traitsDeLaScene = (s: DrawScene): readonly Segment[] => releveDe(s).traits;

export function chevauche(a: Boite, b: Boite, marge: number): boolean {
  return (
    a.x0 - marge < b.x1 && b.x0 - marge < a.x1 && a.y0 - marge < b.y1 && b.y0 - marge < a.y1
  );
}

/**
 * Un segment traverse-t-il la boîte ? (Liang–Barsky sur un rectangle aligné.)
 *
 * Sert à écarter les étiquettes des traits du dessin. Tester seulement les deux
 * extrémités laisserait passer toute barre qui TRAVERSE la boîte de part en
 * part — c'est-à-dire précisément la longue panne au-dessus de laquelle on
 * essaie d'écrire.
 */
export function segmentCoupeBoite(a: Pt, b: Pt, r: Boite): boolean {
  // Les deux bouts du même côté de la boîte : presque tous les traits d'une planche.
  if ((a.x < r.x0 && b.x < r.x0) || (a.x > r.x1 && b.x > r.x1)) return false;
  if ((a.y < r.y0 && b.y < r.y0) || (a.y > r.y1 && b.y > r.y1)) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  /** Rogne le segment à une bande ; `false` s'il n'en reste rien. */
  const rogner = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0; // parallèle : dans la bande, ou dehors
    const u = q / p;
    if (p < 0) {
      if (u > t1) return false;
      if (u > t0) t0 = u;
    } else {
      if (u < t0) return false;
      if (u < t1) t1 = u;
    }
    return true;
  };
  return rogner(-dx, a.x - r.x0) && rogner(dx, r.x1 - a.x) && rogner(-dy, a.y - r.y0) && rogner(dy, r.y1 - a.y);
}

/** Ce qu'on paie, dans l'ordre où cela gêne : sortir du cadre, deux textes l'un sur l'autre, un trait sur un texte, un trait en travers d'une pièce. */
const GENE = { dehors: 1000, surUnTexte: 100, barre: 10, traverse: 3 };

/**
 * Trace dans la planche le premier des `essais` qui n'y gêne rien : aucun de ses
 * textes sur un autre ni sous un trait, aucun de ses traits sur un texte ni en travers
 * d'une pièce. À défaut, le moins gênant — l'ordre des essais dit la préférence.
 *
 * `blanc` : ce qu'un trait doit laisser de libre autour des textes posés (mm papier).
 */
export function poserAuMieux(s: DrawScene, essais: readonly ((brouillon: DrawScene) => void)[], fenetre?: Bbox, blanc = 0): void {
  const { textes, traits, contours } = releveDe(s);
  let choisi: DrawScene | null = null;
  let moindre = Infinity;
  for (const tracer of essais) {
    const brouillon = new DrawScene();
    tracer(brouillon);
    let gene = 0;
    for (const t of textesDeLaScene(brouillon)) {
      if (fenetre && (t.x0 < fenetre.min.x || t.x1 > fenetre.max.x || t.y0 < fenetre.min.y || t.y1 > fenetre.max.y)) gene += GENE.dehors;
      gene += GENE.surUnTexte * textes.filter((a) => chevauche(t, a, 0.4)).length;
      const large: Boite = { x0: t.x0 - blanc, y0: t.y0 - blanc, x1: t.x1 + blanc, y1: t.y1 + blanc };
      gene += GENE.barre * traits.filter((x) => segmentCoupeBoite(x[0], x[1], large)).length;
    }
    const miens = traitsDeLaScene(brouillon);
    gene += GENE.barre * textes.filter((t) => miens.some((x) => segmentCoupeBoite(x[0], x[1], t))).length;
    gene += GENE.traverse * miens.reduce((n, x) => n + contours.filter((c) => seCroisent(x[0], x[1], c[0], c[1])).length, 0);
    if (gene >= moindre) continue;
    [choisi, moindre] = [brouillon, gene];
    if (gene === 0) break;
  }
  if (choisi) s.fusionner(choisi);
}

/**
 * Écarte une file de textes d'au moins `ecart`, au plus près des positions
 * demandées (croissantes), sans descendre sous `mini` ni monter au-delà de `maxi`.
 *
 * ⚠ Un paquet trop serré s'ouvre DES DEUX CÔTÉS. Repousser chaque nombre après le
 * précédent faisait dériver toute la file du même côté : sur la section d'un
 * poteau, la cote du premier trou se lisait en face du troisième.
 */
export function etaler(positions: readonly number[], ecart: number, mini = -Infinity, maxi = Infinity): number[] {
  // Ramenés les uns contre les autres, les textes doivent rester dans l'ordre : deux
  // paquets qui se dépassent n'en font plus qu'un, à leur position moyenne.
  const paquets: { somme: number; n: number }[] = [];
  positions.forEach((p, i) => {
    let q = { somme: p - i * ecart, n: 1 };
    for (let avant = paquets[paquets.length - 1]; avant && avant.somme / avant.n > q.somme / q.n; avant = paquets[paquets.length - 1]) {
      q = { somme: q.somme + avant.somme, n: q.n + avant.n };
      paquets.pop();
    }
    paquets.push(q);
  });
  const premierMaxi = maxi - (positions.length - 1) * ecart;
  return paquets.flatMap((q) => Array.from({ length: q.n }, () => Math.max(mini, Math.min(premierMaxi, q.somme / q.n)))).map((u, i) => u + i * ecart);
}

/** Côté d'un carreau (mm papier) : de l'ordre d'une étiquette. */
const CARREAU = 12;

/**
 * Au-delà, on est loin de toute feuille : deux A0 de part et d'autre (carreaux).
 * ⚠ Une cote partie à l'infini, faute de pièce dans la vue, faisait tourner sans fin.
 */
const LOIN = 256;
const carreau = (x: number): number => Math.max(-LOIN, Math.min(LOIN, Math.floor(x / CARREAU)));

/**
 * Traits rangés par carreau de la feuille : une étiquette ne regarde que ceux de
 * son voisinage, pas les trois mille d'une façade à treillis.
 */
export class Voisinage {
  private readonly carreaux = new Map<number, number[]>();
  /** Dernière demande où chaque trait est sorti : il ne sort qu'une fois par demande. */
  private readonly vus: Int32Array;
  private demande = 0;

  constructor(private readonly traits: readonly Segment[]) {
    this.vus = new Int32Array(traits.length);
    for (const [i, trait] of traits.entries()) {
      const a = trait[0];
      const b = trait[1];
      this.chaque({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }, (cle, c) => {
        if (!segmentCoupeBoite(a, b, c)) return;
        const l = this.carreaux.get(cle);
        if (l) l.push(i);
        else this.carreaux.set(cle, [i]);
      });
    }
  }

  /** Les traits qui passent dans les carreaux de la zone. */
  dans(zone: Boite): Segment[] {
    const demande = ++this.demande;
    const out: Segment[] = [];
    this.chaque(zone, (cle) => {
      const l = this.carreaux.get(cle);
      if (!l) return;
      for (const i of l) {
        if (this.vus[i] === demande) continue;
        this.vus[i] = demande;
        out.push(this.traits[i] as Segment);
      }
    });
    return out;
  }

  private chaque(zone: Boite, faire: (cle: number, carreau: Boite) => void): void {
    for (let i = carreau(zone.x0); i <= carreau(zone.x1); i++) {
      for (let j = carreau(zone.y0); j <= carreau(zone.y1); j++) {
        faire(i * 65536 + j, { x0: i * CARREAU, y0: j * CARREAU, x1: (i + 1) * CARREAU, y1: (j + 1) * CARREAU });
      }
    }
  }
}

/** Les traits d'une entité, chacun comme une suite de points ; `pas` : corde des arcs (rad). */
export function lignesDe(e: DrawEntity, pas = Math.PI / 24): (readonly Pt[])[] {
  const fermer = (l: readonly Pt[]): readonly Pt[] => (l.length > 2 ? [...l, l[0] as Pt] : l);
  switch (e.kind) {
    case 'ligne':
      return [[e.a, e.b]];
    case 'polyligne':
      return [e.fermee ? fermer(e.points) : e.points];
    case 'cercle':
      return [arcEnPoints(e.c, e.r, 0, 2 * Math.PI, pas)];
    case 'arc':
      return [arcEnPoints(e.c, e.r, e.a0, e.a1, pas)];
    case 'hachure':
    case 'remplissage':
      return [e.contour, ...e.trous].map(fermer);
    case 'texte':
      return [];
  }
}

/** Deux segments se coupent-ils franchement ? Un bout commun ne compte pas. */
export function seCroisent(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const cote = (p: Pt, q: Pt, r: Pt): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return cote(a, b, c) * cote(a, b, d) < -1e-9 && cote(c, d, a) * cote(c, d, b) < -1e-9;
}

/** Un obstacle se contourne à un dixième de rayon près : seize côtés suffisent, et vont trois fois plus vite. */
const PAS_DES_OBSTACLES = Math.PI / 8;

/** Une corde de 7,5° s'écarte de l'arc de deux millièmes du rayon. */
export function arcEnPoints(c: Pt, r: number, a0: number, a1: number, pas = Math.PI / 24): Pt[] {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / pas));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return pt(c.x + r * Math.cos(a), c.y + r * Math.sin(a));
  });
}
