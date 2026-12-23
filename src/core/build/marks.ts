import type { Member, MemberRole } from '../geometry/member';
import { ecrireAssemblage, piecesSoudees, signatureDeBarre, signatureDeJarret, signatureDeTole } from './signatures';
import type { Haunch, Plate } from './types';

/**
 * Repérage automatique.
 *
 * Deux pièces portent le même repère si et seulement si elles sont
 * INTERCHANGEABLES en atelier : l'une se retourne sur l'établi et vient se
 * superposer à l'autre. Le nombre de repères distincts est donc exactement le
 * nombre de pièces différentes à fabriquer — c'est la donnée qui pilote la liste
 * de débit. `signatures.ts` dit ce qui fait qu'une pièce est la même qu'une autre.
 */
const PREFIXES: Readonly<Record<MemberRole, string>> = {
  poteau: 'PO',
  traverse: 'TR',
  console: 'CO',
  jarret: 'JA',
  panne: 'PA',
  lisse: 'LI',
  potelet: 'PT',
  chevetre: 'CH',
  'membrure-sup': 'MS',
  'membrure-inf': 'MI',
  montant: 'MO',
  diagonale: 'DI',
  contreventement: 'CV',
  lierne: 'LN',
  attache: 'AT',
  equerre: 'EQ',
  libre: 'LB',
};

/**
 * Attribue les repères. Les pièces sont numérotées dans leur ordre
 * d'apparition, ce qui rend le repérage stable : ajouter une travée ne
 * renumérote pas les pièces existantes.
 */
export function assignMarks(members: readonly Member[]): Member[] {
  const parSignature = new Map<string, string>();
  const compteurs = new Map<string, number>();

  return members.map((m) => {
    const sig = signatureDeBarre(m);
    let mark = parSignature.get(sig);
    if (!mark) {
      const prefixe = PREFIXES[m.role];
      const n = (compteurs.get(prefixe) ?? 0) + 1;
      compteurs.set(prefixe, n);
      mark = `${prefixe}${n}`;
      parSignature.set(sig, mark);
    }
    return { ...m, mark };
  });
}

export function assignHaunchMarks(haunches: readonly Haunch[]): Haunch[] {
  const parSignature = new Map<string, string>();
  let n = 0;
  return haunches.map((h) => {
    const sig = signatureDeJarret(h);
    let mark = parSignature.get(sig);
    if (!mark) {
      n += 1;
      mark = `JA${n}`;
      parSignature.set(sig, mark);
    }
    return { ...h, mark };
  });
}

export function assignPlateMarks(plates: readonly Plate[]): Plate[] {
  const prefixes: Record<Plate['kind'], string> = {
    'platine-about': 'PL',
    'platine-pied': 'PP',
    gousset: 'GO',
    eclisse: 'EC',
    'gousset-cv': 'GC',
    'plat-tube': 'PC',
    'gousset-tete': 'GT',
    'attache-lisse': 'AL',
    raidisseur: 'RD',
    libre: 'TO',
  };
  const parSignature = new Map<string, string>();
  const compteurs = new Map<string, number>();

  return plates.map((pl) => {
    const sig = signatureDeTole(pl);
    let mark = parSignature.get(sig);
    if (!mark) {
      const prefixe = prefixes[pl.kind];
      const n = (compteurs.get(prefixe) ?? 0) + 1;
      compteurs.set(prefixe, n);
      mark = `${prefixe}${n}`;
      parSignature.set(sig, mark);
    }
    return { ...pl, mark };
  });
}

/**
 * REPÈRES D'ASSEMBLAGE — ce qui est peint sur la pièce finie.
 *
 * Le repère de débit dit « même barre » ; il ne dit pas « même pièce livrée ».
 * Deux traverses débitées à l'identique peuvent recevoir des échantignolles
 * différentes — celles des pignons ne portent qu'une panne — et ne sont alors
 * plus interchangeables au montage. L'élément de fabrication, qui prenait la
 * première barre du repère pour représenter toutes les autres, décrivait
 * pourtant leurs tôles et leurs pièces soudées comme si elles l'étaient.
 *
 * Signature : la barre, plus chaque tôle, jarret et pièce soudés à leur place, le
 * tout retourné d'un seul geste. Si toutes les barres d'un repère de débit ont la
 * même, le repère d'assemblage EST le repère de débit — c'est le cas courant, et
 * il ne change rien aux plans. Sinon, chaque variante reçoit une lettre : TR1A,
 * TR1B.
 */
export function assignAssemblyMarks(
  members: readonly Member[],
  plates: readonly Plate[],
  haunches: readonly Haunch[],
): Member[] {
  const signatures = new Map<string, string>();
  const soudees = piecesSoudees(members, plates, haunches);
  for (const m of members) {
    if (m.porteur !== null) continue;
    const pieces = soudees.get(m.id);
    signatures.set(m.id, pieces ? `${m.mark}|${ecrireAssemblage(m, pieces, (x) => x.mark)}` : m.mark);
  }

  /*
   * Variantes de chaque repère de débit, de la plus FRÉQUENTE à la plus rare :
   * la pièce courante prend la lettre A, les pièces singulières — un poteau
   * d'angle et ses équerres — les suivantes. À fréquence égale, l'ordre
   * d'apparition, qui rend le repérage stable.
   */
  const compte = new Map<string, number>();
  const ordre = new Map<string, number>();
  for (const m of members) {
    const sig = signatures.get(m.id);
    if (sig === undefined) continue;
    compte.set(sig, (compte.get(sig) ?? 0) + 1);
    if (!ordre.has(sig)) ordre.set(sig, ordre.size);
  }
  const variantes = new Map<string, string[]>();
  for (const m of members) {
    const sig = signatures.get(m.id);
    if (sig === undefined) continue;
    const l = variantes.get(m.mark) ?? [];
    if (!l.includes(sig)) l.push(sig);
    variantes.set(m.mark, l);
  }
  for (const l of variantes.values()) {
    l.sort((a, b) => (compte.get(b) ?? 0) - (compte.get(a) ?? 0) || (ordre.get(a) ?? 0) - (ordre.get(b) ?? 0));
  }
  const repere = (m: Member): string => {
    const l = variantes.get(m.mark) ?? [];
    if (l.length <= 1) return m.mark;
    return `${m.mark}${lettre(l.indexOf(signatures.get(m.id) ?? ''))}`;
  };

  const principales = new Map(members.filter((m) => m.porteur === null).map((m) => [m.id, repere(m)]));
  return members.map((m) => ({
    ...m,
    // Une pièce soudée porte le repère de son porteur : elle part avec lui.
    assemblage: m.porteur === null ? (principales.get(m.id) ?? m.mark) : (principales.get(m.porteur) ?? m.mark),
  }));
}

/** A, B… Z, puis AA, AB : retouchées à la main, les variantes d'un repère peuvent dépasser vingt-six. */
function lettre(n: number): string {
  return n < 26 ? String.fromCharCode(65 + n) : lettre(Math.floor(n / 26) - 1) + lettre(n % 26);
}

/** Regroupe les barres par repère, dans l'ordre d'apparition des repères. */
export function groupByMark(members: readonly Member[]): Map<string, Member[]> {
  const m = new Map<string, Member[]>();
  for (const b of members) {
    const l = m.get(b.mark);
    if (l) l.push(b);
    else m.set(b.mark, [b]);
  }
  return m;
}
