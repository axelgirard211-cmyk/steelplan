import { diametreNominal, type BoltPlacement } from '../../build/bolts';
import { contourJarret } from '../../build/jarret';
import { LIBELLE_TOLE, type Haunch, type Plate } from '../../build/types';
import { boltLength, classeDuBoulon } from '../../bom/boulonnerie';
import { getProfile } from '../../catalog/index';
import { designationDeTrou } from '../../geometry/holes';
import { cutLengths, type Member } from '../../geometry/member';
import { designationSoudure, type Weld } from '../../geometry/weld';
import { roundMm } from '../../math/tolerance';
import { length, sub } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { pt, type Bbox, type DrawScene } from '../scene';
import { dessinerTableau, HAUTEUR_LIGNE, HAUTEUR_TETE } from './nomenclature';

/** Ce que le détail montre d'un nœud, et rien d'autre. */
export interface PiecesDuNoeud {
  readonly barres: readonly Member[];
  readonly jarrets: readonly Haunch[];
  readonly toles: readonly Plate[];
  readonly boulons: readonly BoltPlacement[];
  readonly cordons: readonly Weld[];
}

/**
 * Nomenclature du nœud, en tableau : les pièces assemblées, les tôles, la
 * boulonnerie par désignation et les cordons — ce que l'atelier sort du magasin
 * pour monter ce nœud-là.
 */
export function lignesDuNoeud(p: ProjectParams, n: PiecesDuNoeud): string[][] {
  const compte = <T,>(liste: readonly T[], cle: (x: T) => string): Map<string, { x: T; n: number }> => {
    const m = new Map<string, { x: T; n: number }>();
    for (const x of liste) {
      const k = cle(x);
      const d = m.get(k);
      if (d) d.n += 1;
      else m.set(k, { x, n: 1 });
    }
    return m;
  };
  const lignes: string[][] = [];
  for (const { x: m, n: nb } of compte(n.barres, (b) => b.mark).values()) {
    lignes.push([m.mark, `${LIBELLE_ROLE[m.role] ?? m.role} ${getProfile(m.profileId).id}`, `L = ${roundMm(cutLengths(m).horsTout)} — ${m.grade}`, `${nb}`]);
  }
  for (const { x: j, n: nb } of compte(n.jarrets, (h) => h.mark).values()) {
    const k = contourJarret(j);
    lignes.push([j.mark, `Jarret ${getProfile(j.profileId).id}`, `${roundMm(length(sub(k.pointe, k.haut)))} × ${roundMm(length(sub(k.haut, k.bas)))} — ${j.grade}`, `${nb}`]);
  }
  for (const { x: pl, n: nb } of compte(n.toles, (t) => t.mark).values()) {
    const ys = pl.outline.map((q) => q.y);
    const zs = pl.outline.map((q) => q.z);
    const trous = pl.holes.length > 0 ? ` — ${pl.holes.length} × ${[...new Set(pl.holes.map((h) => designationDeTrou(h)))].join(' / ')}` : '';
    lignes.push([
      pl.mark,
      LIBELLE_TOLE[pl.kind],
      `${roundMm(Math.max(...ys) - Math.min(...ys))} × ${roundMm(Math.max(...zs) - Math.min(...zs))} × ${pl.thickness}${trous}`,
      `${nb}`,
    ]);
  }
  const designation = (b: BoltPlacement): string => {
    const dn = diametreNominal(b);
    const cls = classeDuBoulon(b, p);
    if (b.kind === 'ancrage') return `Tige M${dn} — cl. ${cls} — scellement ${p.connections.columnBase.anchorEmbedment}`;
    return `Boulon M${dn} × ${boltLength(b.grip, dn)} — cl. ${cls}`;
  };
  for (const { x: b, n: nb } of compte(n.boulons, designation).values()) {
    lignes.push(['', designation(b), b.kind === 'ancrage' ? 'écrou, contre-écrou, rondelle' : 'écrou, 2 rondelles', `${nb}`]);
  }
  for (const { x: w, n: nb } of compte(n.cordons, (c) => designationSoudure(c)).values()) {
    lignes.push(['', 'Soudure', designationSoudure(w), `${nb}`]);
  }
  return lignes;
}

/** Hauteur de papier que demande le tableau, titre compris (mm). */
export function hauteurDeLaNomenclature(lignes: readonly (readonly string[])[]): number {
  return HAUTEUR_TETE + lignes.length * HAUTEUR_LIGNE + 6;
}

export function dessinerNomenclatureDuNoeud(s: DrawScene, zone: Bbox, lignes: readonly (readonly string[])[]): void {
  s.texte(pt(zone.min.x, zone.max.y + 2), 'NOMENCLATURE DU NŒUD', { hauteur: 2.6, gras: true });
  dessinerTableau(
    s,
    [
      { titre: 'Rep.', poids: 0.9 },
      { titre: 'Désignation', poids: 3.4 },
      { titre: 'Dimensions', poids: 3.6 },
      { titre: 'Nb', poids: 0.7, aDroite: true },
    ],
    lignes,
    zone,
  );
}

/** Désignation courte d'une barre selon son rôle, pour la nomenclature du nœud. */
const LIBELLE_ROLE: Partial<Record<Member['role'], string>> = {
  poteau: 'Poteau',
  traverse: 'Traverse',
  console: 'Console',
  panne: 'Panne',
  lisse: 'Lisse',
  potelet: 'Potelet',
  contreventement: 'Diagonale',
  attache: 'Échantignolle',
  equerre: 'Équerre',
  lierne: 'Lierne',
};
