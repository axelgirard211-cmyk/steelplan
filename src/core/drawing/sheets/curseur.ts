import { coinLibre, dessinerCadre, type CartoucheData } from '../layout';
import { SANS_ECHELLE } from '../scale';
import { couperEnLignes } from '../metriques';
import { DrawScene, pt, type Bbox } from '../scene';
import type { Sheet, SheetKind } from '../sheet';
import { bordsDesColonnes, dessinerTableau, HAUTEUR_LIGNE, HAUTEUR_TETE, TEXTE, type Colonne } from './nomenclature';

/**
 * Curseur de mise en page : la planche courante et la hauteur qui y reste.
 * `reserver` ouvre une planche neuve quand la place manque.
 */
export class Curseur {
  readonly pages: DrawScene[] = [];
  s!: DrawScene;
  y = 0;
  constructor(readonly fenetre: Bbox) {
    this.ouvrir();
  }
  ouvrir(): void {
    this.s = new DrawScene();
    this.pages.push(this.s);
    this.y = this.fenetre.max.y - 4;
  }
  /** Garantit `h` mm de place ; renvoie vrai si une planche a été ouverte. */
  reserver(h: number): boolean {
    if (this.y - h >= this.fenetre.min.y) return false;
    this.ouvrir();
    return true;
  }
}

/**
 * Tableau titré, posé au curseur ; il se poursuit sur autant de planches qu'il
 * faut. Une cellule trop longue passe à la ligne dans sa colonne, et sa ligne ne
 * se coupe pas entre deux planches.
 */
export function tableauAuFil(k: Curseur, titre: string, colonnes: readonly Colonne[], lignes: readonly (readonly string[])[]): void {
  if (lignes.length === 0) return;
  const { min, max } = k.fenetre;
  k.reserver(8 + HAUTEUR_TETE + HAUTEUR_LIGNE * Math.min(3, lignes.length));
  titrer(k, titre);
  let reste = plier(colonnes, lignes, bordsDesColonnes(colonnes, min.x, max.x));
  while (reste.length > 0) {
    const place = Math.max(1, Math.floor((k.y - min.y - HAUTEUR_TETE) / HAUTEUR_LIGNE));
    let n = 0;
    let hauteur = 0;
    while (n < reste.length && (n === 0 || hauteur + (reste[n]?.length ?? 0) <= place)) {
      hauteur += reste[n]?.length ?? 0;
      n += 1;
    }
    const tranche = reste.slice(0, n);
    const suites = new Set<number>();
    let rang = 0;
    for (const l of tranche) {
      for (let i = 0; i < l.length - 1; i += 1) suites.add(rang + i);
      rang += l.length;
    }
    dessinerTableau(k.s, colonnes, tranche.flat(), { min: pt(min.x, min.y), max: pt(max.x, k.y) }, suites);
    k.y -= HAUTEUR_TETE + hauteur * HAUTEUR_LIGNE + 8;
    reste = reste.slice(n);
    if (reste.length > 0) {
      k.ouvrir();
      titrer(k, `${titre} (suite)`);
    }
  }
}

export function titrer(k: Curseur, titre: string): void {
  k.s.texte(pt(k.fenetre.min.x, k.y), titre, { hauteur: 3, gras: true });
  k.y -= 5;
}

/** Notes de fin, dans le coin que le cartouche d'un A3 laisse libre : elles n'ouvrent pas une planche de plus. */
export function noterAuCoin(k: Curseur, notes: readonly string[]): void {
  const { min, max } = coinLibre('A3') as Bbox;
  let y = max.y - 5;
  for (const note of notes) {
    for (const ligne of couperEnLignes(note, max.x - min.x, 2.2)) {
      k.s.texte(pt(min.x, y), ligne, { hauteur: 2.2 });
      y -= 3.4;
    }
    y -= 1.2;
  }
}

/** Chaque ligne, devenue autant de lignes imprimées que sa cellule la plus longue en demande. */
function plier(colonnes: readonly Colonne[], lignes: readonly (readonly string[])[], bords: readonly number[]): string[][][] {
  const largeur = (i: number): number => (bords[i + 1] as number) - (bords[i] as number) - 3;
  return lignes.map((l) => {
    const cellules = colonnes.map((_, i) => couperEnLignes(l[i] ?? '', largeur(i), TEXTE));
    const n = Math.max(...cellules.map((c) => c.length));
    return Array.from({ length: n }, (_, r) => cellules.map((c) => c[r] ?? ''));
  });
}

/**
 * Les planches remplies par un curseur, avec leur cadre. Une seule planche
 * garde le titre nu ; plusieurs le numérotent « (2/3) ».
 */
export function planchesDe(k: Curseur, id: string, titre: string, meta: CartoucheData['meta'], kind: SheetKind = 'atelier'): Sheet[] {
  const format = 'A3' as const;
  return k.pages.map((scene, i, toutes) => {
    const t = toutes.length > 1 ? `${titre} (${i + 1}/${toutes.length})` : titre;
    dessinerCadre(scene, format, { meta, titre: t, ...SANS_ECHELLE, page: 0, total: 0 });
    return { id: toutes.length > 1 ? `${id}-${i + 1}` : id, kind, titre: t, format, ...SANS_ECHELLE, scene };
  });
}
