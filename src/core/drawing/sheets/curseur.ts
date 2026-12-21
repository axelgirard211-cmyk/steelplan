import { dessinerCadre, type CartoucheData } from '../layout';
import { DrawScene, pt, type Bbox } from '../scene';
import type { Sheet, SheetKind } from '../sheet';
import { dessinerTableau, HAUTEUR_LIGNE, HAUTEUR_TETE, type Colonne } from './nomenclature';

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

/** Tableau titré, posé au curseur ; il se poursuit sur autant de planches qu'il faut. */
export function tableauAuFil(k: Curseur, titre: string, colonnes: readonly Colonne[], lignes: readonly (readonly string[])[]): void {
  if (lignes.length === 0) return;
  const { min, max } = k.fenetre;
  k.reserver(8 + HAUTEUR_TETE + HAUTEUR_LIGNE * Math.min(3, lignes.length));
  k.s.texte(pt(min.x, k.y), titre, { hauteur: 3, gras: true });
  k.y -= 5;
  let reste = lignes;
  while (reste.length > 0) {
    const place = Math.max(1, Math.floor((k.y - min.y - HAUTEUR_TETE) / HAUTEUR_LIGNE));
    const tranche = reste.slice(0, place);
    dessinerTableau(k.s, colonnes, tranche, { min: pt(min.x, min.y), max: pt(max.x, k.y) });
    k.y -= HAUTEUR_TETE + tranche.length * HAUTEUR_LIGNE + 8;
    reste = reste.slice(place);
    if (reste.length > 0) k.ouvrir();
  }
}

/**
 * Les planches remplies par un curseur, avec leur cadre. Une seule planche
 * garde le titre nu ; plusieurs le numérotent « (2/3) ».
 */
export function planchesDe(k: Curseur, id: string, titre: string, meta: CartoucheData['meta'], kind: SheetKind = 'atelier'): Sheet[] {
  const format = 'A3' as const;
  return k.pages.map((scene, i, toutes) => {
    const t = toutes.length > 1 ? `${titre} (${i + 1}/${toutes.length})` : titre;
    dessinerCadre(scene, format, { meta, titre: t, echelle: 1, page: 0, total: 0 });
    return { id: toutes.length > 1 ? `${id}-${i + 1}` : id, kind, titre: t, format, echelle: 1, scene };
  });
}
