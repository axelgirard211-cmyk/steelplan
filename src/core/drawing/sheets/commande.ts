import { decimal, enMetres, milliers } from '../../math/nombre';
import { getProfile } from '../../catalog/index';
import { tauxDeChute, type CalepinageProfil } from '../../bom/calepinage';
import type { ImbricationEpaisseur } from '../../bom/imbrication';
import type { BoltLine } from '../../bom/index';
import type { jarretsHorsProfil } from '../../bom/jarrets';
import { roundMm } from '../../math/tolerance';
import { fenetreDe, type CartoucheData } from '../layout';
import { couperEnLignes } from '../metriques';
import { pt } from '../scene';
import type { Sheet } from '../sheet';
import { Curseur, planchesDe, tableauAuFil } from './curseur';
import type { Colonne } from './nomenclature';

/**
 * COMMANDE MATIÈRE — ce que l'approvisionnement achète.
 *
 * ⚠ Pas la nomenclature : la nomenclature dit ce que pèse l'OUVRAGE, la
 * commande ce qu'il faut ACHETER pour le fabriquer — barres entières, tôles
 * entières, boulons de réserve. La différence, c'est la chute ; c'est elle qui
 * se paie sans se voir, et elle n'apparaissait nulle part.
 */

/** Réserve de boulonnerie : on en perd, on en casse, on en refuse au contrôle. */
const RESERVE_BOULONS = 0.05;

const COL_BARRES: Colonne[] = [
  { titre: 'Profil', poids: 2.2 },
  { titre: 'Nuance', poids: 1 },
  { titre: 'Barres', poids: 2.6 },
  { titre: 'À longueur (mm)', poids: 2.4 },
  { titre: 'Masse (kg)', poids: 1.3, aDroite: true },
  { titre: 'Chute', poids: 1, aDroite: true },
];
const COL_TOLES: Colonne[] = [
  { titre: 'Épaisseur', poids: 1.4 },
  { titre: 'Nuance', poids: 1 },
  { titre: 'Format (mm)', poids: 2 },
  { titre: 'Tôles', poids: 1, aDroite: true },
  { titre: 'Masse (kg)', poids: 1.3, aDroite: true },
  { titre: 'Hors format', poids: 3 },
];
const COL_BOULONS: Colonne[] = [
  { titre: 'Désignation', poids: 2.4 },
  { titre: 'Usage', poids: 3 },
  { titre: 'Net', poids: 1, aDroite: true },
  { titre: 'À commander', poids: 1.4, aDroite: true },
];

/** Combien de chaque longueur, la plus grande d'abord. */
function compter(longueurs: readonly number[]): [longueur: number, nombre: number][] {
  const parLongueur = new Map<number, number>();
  for (const l of longueurs) parLongueur.set(l, (parLongueur.get(l) ?? 0) + 1);
  return [...parLongueur].sort((a, b) => b[0] - a[0]);
}

/** Une ligne par désignation : le fournisseur livre des boulons, pas des emplois. */
function parDesignation(boulons: readonly BoltLine[]): string[][] {
  const lignes = new Map<string, { usages: Set<string>; net: number }>();
  for (const b of boulons) {
    const l = lignes.get(b.designation) ?? { usages: new Set<string>(), net: 0 };
    l.usages.add(b.usage);
    l.net += b.count;
    lignes.set(b.designation, l);
  }
  return [...lignes].map(([designation, { usages, net }]) => [
    designation,
    [...usages].join(', '),
    String(net),
    String(Math.ceil(net * (1 + RESERVE_BOULONS) - 1e-9)),
  ]);
}

export function sheetsCommande(
  barres: readonly CalepinageProfil[],
  toles: readonly ImbricationEpaisseur[],
  boulons: readonly BoltLine[],
  masseNette: number,
  meta: CartoucheData['meta'],
  horsProfil: ReturnType<typeof jarretsHorsProfil> = [],
): Sheet[] {
  const fenetre = fenetreDe('A3');
  const k = new Curseur(fenetre);

  tableauAuFil(
    k,
    'BARRES ET PROFILÉS',
    COL_BARRES,
    barres.map((c) => {
      const barresDe = (surMesure: boolean): [number, number][] =>
        compter(c.schemas.filter((s) => s.surMesure === surMesure).flatMap((s) => Array<number>(s.nombre).fill(s.barre)));
      const aLongueur = [
        ...compter(c.aLongueur.map((x) => roundMm(x.longueur))).map(([l, n]) => `${n} × ${l}`),
        ...barresDe(true).map(([l, n]) => `${n} × ${l} à recouper`),
      ];
      return [
        getProfile(c.profil).id,
        c.grade,
        barresDe(false).map(([l, n]) => `${n} × ${enMetres(l)}`).join(' + ') || '—',
        aLongueur.join(' + ') || '—',
        milliers(c.masseCommandee),
        `${decimal(tauxDeChute(c) * 100, 1)} %`,
      ];
    }),
  );
  if (horsProfil.length > 0) {
    const lots = horsProfil.map(({ mark, nombre, profil }) => `${nombre} jarret${nombre > 1 ? 's' : ''} ${mark} (${profil})`);
    const lignes = couperEnLignes(`Non commandés, plus hauts que leur profil et à reconstituer en tôle : ${lots.join(' ; ')}`, fenetre.max.x - fenetre.min.x, 2.2);
    k.reserver(lignes.length * 3.6 + 4);
    for (const ligne of lignes) {
      k.s.texte(pt(fenetre.min.x, k.y), ligne, { hauteur: 2.2 });
      k.y -= 3.6;
    }
    k.y -= 4;
  }
  tableauAuFil(
    k,
    'TÔLES',
    COL_TOLES,
    toles.map((e) => [
      `${e.epaisseur} mm`,
      e.grade,
      `${e.longueur} × ${e.largeur}`,
      String(e.toles),
      milliers(e.masseCommandee),
      e.horsFormat.length > 0 ? [...new Set(e.horsFormat)].join(', ') : '—',
    ]),
  );
  tableauAuFil(
    k,
    'BOULONNERIE ET TIGES D’ANCRAGE',
    COL_BOULONS,
    parDesignation(boulons),
  );

  // Bilan : ce qu'on achète, ce qu'on livre, et la différence.
  const achete =
    barres.reduce((t, c) => t + c.masseCommandee, 0) + toles.reduce((t, e) => t + e.masseCommandee, 0);
  k.reserver(14);
  k.s.texte(pt(fenetre.min.x, k.y), `Acier commandé : ${milliers(achete)} kg — acier livré : ${milliers(masseNette)} kg`, {
    hauteur: 2.8,
    gras: true,
  });
  k.y -= 5;
  k.s.texte(
    pt(fenetre.min.x, k.y),
    `Chutes et tombées : ${milliers(achete - masseNette)} kg (${decimal(((achete - masseNette) / Math.max(1, achete)) * 100, 1)} %) — ` +
      `boulonnerie : réserve de ${RESERVE_BOULONS * 100} % incluse`,
    { hauteur: 2.2 },
  );

  return planchesDe(k, 'commande', 'Commande matière', meta);
}
