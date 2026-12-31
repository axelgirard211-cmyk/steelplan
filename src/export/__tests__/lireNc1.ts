/**
 * LECTEUR NC1 des tests, écrit d'après la norme DSTV et non d'après l'export.
 *
 * Il ne partage aucune ligne avec lui : c'est la machine, réduite à ce qu'elle
 * comprend. Il rebâtit la pièce à partir du seul fichier, et les tests comparent
 * cette pièce à celle du modèle.
 *
 * Ce que dit la norme, et que ce lecteur applique :
 * - la plus petite abscisse d'une pièce est zéro, et la longueur de l'en-tête
 *   est son encombrement (exemple du HEB 400 : 2000, quand l'âme finit à 1952) ;
 * - chaque face se regarde de l'EXTÉRIEUR. `v` est l'âme vue de face, ordonnée
 *   depuis le bas ; `u` la semelle basse vue de dessous, `o` la semelle haute vue
 *   de dessus, et sur ces deux-là l'ordonnée part du bord ARRIÈRE — les trous des
 *   deux semelles du HEB 400 y portent les mêmes ordonnées ;
 * - un angle de coupe est positif dans le sens trigonométrique : celui de l'âme
 *   dans la vue de face, celui des semelles dans la vue de dessous ;
 * - la lettre de face s'écrit sur la première ligne d'un contour, une lettre
 *   blanche valant la précédente.
 */
export interface TrouNc1 {
  readonly face: string;
  readonly x: number;
  readonly reference: string;
  readonly y: number;
  readonly d: number;
  readonly profondeur: number;
}

export interface ContourNc1 {
  readonly face: string;
  readonly points: readonly { readonly x: number; readonly y: number; readonly r: number }[];
}

export interface Nc1 {
  readonly entete: readonly string[];
  readonly longueur: number;
  readonly hauteur: number;
  readonly largeur: number;
  /** Angles lus dans l'en-tête, en degrés : âme puis semelles, origine puis extrémité. */
  readonly angles: { readonly ame: readonly [number, number]; readonly semelles: readonly [number, number] };
  readonly trous: readonly TrouNc1[];
  readonly contours: readonly ContourNc1[];
}

const LIGNE = /^ {2}([vouh ]) *(-?\d+(?:\.\d+)?)([ous]?) +(-?\d+(?:\.\d+)?) +(-?\d+(?:\.\d+)?)(?: +(-?\d+(?:\.\d+)?))?\s*$/;

export function lireNc1(contenu: string): Nc1 {
  const blocs: { mot: string; lignes: string[] }[] = [];
  for (const l of contenu.trimEnd().split('\n')) {
    if (l.startsWith('  ')) (blocs[blocs.length - 1] as { lignes: string[] }).lignes.push(l);
    else blocs.push({ mot: l.trim(), lignes: [] });
  }
  const entete = (blocs[0] as { lignes: string[] }).lignes.map((l) => l.trim());
  const n = (i: number): number => {
    const v = Number(entete[i]);
    if (!Number.isFinite(v)) throw new Error(`Champ ${i} de l'en-tête illisible : « ${entete[i]} »`);
    return v;
  };

  const trous: TrouNc1[] = [];
  const contours: ContourNc1[] = [];
  for (const { mot, lignes } of blocs.slice(1)) {
    if (mot === 'EN') break;
    let face = '';
    const lues = lignes.map((l) => {
      const c = LIGNE.exec(l);
      if (!c) throw new Error(`Ligne ${mot} illisible : « ${l} »`);
      if (c[1] !== ' ') face = c[1] as string;
      if (!face) throw new Error(`Ligne ${mot} sans face : « ${l} »`);
      return { face, x: Number(c[2]), reference: c[3] ?? '', y: Number(c[4]), z: Number(c[5]), p: Number(c[6] ?? 0) };
    });
    if (mot === 'BO') trous.push(...lues.map((q) => ({ face: q.face, x: q.x, reference: q.reference, y: q.y, d: q.z, profondeur: q.p })));
    else if (mot === 'AK') contours.push({ face, points: lues.map((q) => ({ x: q.x, y: q.y, r: q.z })) });
    else throw new Error(`Bloc inattendu : ${mot}`);
  }
  return {
    entete,
    longueur: n(8),
    hauteur: n(9),
    largeur: n(10),
    angles: { ame: [n(16), n(17)], semelles: [n(18), n(19)] },
    trous,
    contours,
  };
}

/**
 * Où la scie coupe la fibre située à la hauteur `y` depuis le bas et à la largeur
 * `w` depuis le bord arrière : les deux abscisses, à une constante près par about.
 */
export function couperFibre(nc: Nc1, y: number, w: number): { debut: number; fin: number } {
  const t = (deg: number): number => Math.tan((deg * Math.PI) / 180);
  const recul = (i: 0 | 1): number => -y * t(nc.angles.ame[i]) - w * t(nc.angles.semelles[i]);
  return { debut: recul(0), fin: recul(1) };
}
