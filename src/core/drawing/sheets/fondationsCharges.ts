import type { StructuralModel } from '../../build/types';
import { groupesDAppuis, listeDeReperes, MOMENT_NUL, type GroupeDAppuis, type Torseur } from '../../checks/fondations';
import { souleve } from '../../checks/reactions';
import type { ChecksReport } from '../../checks/types';
import { milliers } from '../../math/nombre';
import { fleche } from '../dimension';
import { coinLibre, fenetreDe, type CartoucheData } from '../layout';
import { couperEnLignes } from '../metriques';
import { pt, type Bbox, type DrawScene } from '../scene';
import type { Sheet } from '../sheet';
import { Curseur, planchesDe, tableauAuFil, titrer } from './curseur';
import { bordsDesColonnes, dessinerTableau, HAUTEUR_LIGNE, HAUTEUR_TETE, type Colonne } from './nomenclature';

/**
 * DESCENTE DE CHARGES : ce que chaque pied rend à son massif.
 *
 * L'étude béton combine elle-même, avec ses coefficients et le poids de ses
 * massifs : il lui faut d'abord chaque action SEULE, sans coefficient. Les
 * combinaisons ELU viennent ensuite, pour les tiges et la platine, avec des
 * efforts qui agissent ENSEMBLE : la planche écrivait la compression d'une
 * combinaison à côté de la poussée d'une autre.
 *
 * ⚠ Aucun pied ne manque en silence : le tableau s'arrêtait quand la feuille
 * était pleine, et un bâtiment de huit travées perdait ses derniers poteaux.
 */
export function sheetsDescenteDeCharges(model: StructuralModel, rapport: ChecksReport, opts: { readonly meta: CartoucheData['meta'] }): Sheet[] {
  if (rapport.reactions.length === 0) return [];
  const k = new Curseur(fenetreDe('A3'));
  const groupes = groupesDAppuis(rapport.reactions);
  const moment = groupes.some((g) => [...g.actions, ...g.enveloppe].some((t) => Math.abs(t.m) >= MOMENT_NUL));
  parAction(k, groupes, moment);
  enveloppes(k, groupes, moment);
  const fin = notes(k, rapport, moment);
  coteACote(k, piedsDeFacade(model, rapport), palees(rapport), hauteurDesNotes(fin));
  noter(k, fin, moment);
  return planchesDe(k, 'fondations-charges', 'Descente de charges', opts.meta, 'fondations');
}

const kN = (v: number): string => milliers(v, 1);
const alterne = (v: number): string => `± ${kN(Math.abs(v))}`;
const nombre = (titre: string, poids = 10): Colonne => ({ titre, poids, aDroite: true });

/** N et V, et M quand un pied au moins en reçoit un. */
const efforts = (moment: boolean): Colonne[] => [nombre('N (kN)'), nombre('V (kN)'), ...(moment ? [nombre('M (kN·m)')] : [])];
const valeurs = (t: Torseur, moment: boolean): string[] => [kN(t.n), kN(t.v), ...(moment ? [kN(t.m)] : [])];

/** Une action par ligne, un groupe de pieds par paire de colonnes. */
function parAction(k: Curseur, groupes: readonly GroupeDAppuis[], moment: boolean): void {
  const { min, max } = k.fenetre;
  const parGroupe = efforts(moment);
  const colonnes: Colonne[] = [{ titre: 'Action seule', poids: 34 }, ...groupes.flatMap(() => parGroupe)];
  const lignes = (groupes[0] as GroupeDAppuis).actions.map(({ action }, i) => [action, ...groupes.flatMap((g) => valeurs(g.actions[i] as Torseur, moment))]);

  titrer(k, 'Actions sans coefficient, par pied de poteau : c’est avec elles que l’étude béton combine');
  // Les pieds de chaque groupe, au-dessus de leurs colonnes.
  const bords = bordsDesColonnes(colonnes, min.x, max.x);
  const haut = k.y;
  k.y -= 3.4;
  const bas = k.y - HAUTEUR_TETE - lignes.length * HAUTEUR_LIGNE;
  for (const [i, g] of groupes.entries()) {
    const x0 = bords[1 + i * parGroupe.length] as number;
    const x1 = bords[1 + (i + 1) * parGroupe.length] as number;
    k.s.texte(pt((x0 + x1) / 2, k.y + 1.6), listeDeReperes(g.reperes), { hauteur: 2.4, gras: true, ancrage: 'centre' });
    k.s.ligne(pt(x0, haut + 0.6), pt(x0, bas), 'contour-fin');
  }
  dessinerTableau(k.s, colonnes, lignes, { min, max: pt(max.x, k.y) });
  k.y = bas - 8;
}

/** Les cas extrêmes de chaque groupe, chacun avec les efforts de SA combinaison. */
function enveloppes(k: Curseur, groupes: readonly GroupeDAppuis[], moment: boolean): void {
  const colonnes: Colonne[] = [{ titre: 'Pieds', poids: 24 }, { titre: 'Cas', poids: 26 }, ...efforts(moment), { titre: 'Combinaison', poids: 46 }];
  const lignes = groupes.flatMap((g) => g.enveloppe.map((e, i) => [i === 0 ? listeDeReperes(g.reperes) : '', e.cas, ...valeurs(e, moment), e.combinaison]));
  tableauAuFil(k, 'Enveloppe des combinaisons ELU : les efforts d’une ligne agissent ensemble', colonnes, lignes);
}

interface Tableau {
  readonly titre: string;
  readonly colonnes: readonly Colonne[];
  readonly lignes: readonly (readonly string[])[];
}

/** Potelets et montants d'ouverture : le poids descend, le vent de façade pousse dans les deux sens. */
function piedsDeFacade(model: StructuralModel, rapport: ChecksReport): Tableau {
  const potelets = rapport.piedsDeFacade.some((a) => a.role === 'potelet');
  const montants = rapport.piedsDeFacade.some((a) => a.role === 'chevetre');
  return {
    titre: `Pieds de ${[...(potelets ? ['potelets'] : []), ...(montants ? ['montants d’ouverture'] : [])].join(' et de ')}`,
    colonnes: [{ titre: 'Pieds', poids: 30 }, nombre('Nombre'), nombre('G : N (kN)', 13), nombre('W : V (kN)', 13), nombre('ELU : N (kN)', 14), nombre('ELU : V (kN)', 14), { titre: 'Combinaison', poids: 34 }],
    lignes: rapport.piedsDeFacade.map((a) => {
      const pieces = model.members.filter((m) => m.role === a.role && m.mark === a.mark);
      return [[...new Set(pieces.map((m) => m.assemblage || m.mark))].sort().join(', '), String(pieces.length), kN(a.poids), alterne(a.ventSeul), kN(a.n), alterne(a.v), a.combinaison];
    }),
  };
}

/** Palées de long pan : elles tirent un pied, poussent l'autre, et glissent le long de la façade. */
function palees(rapport: ChecksReport): Tableau {
  const groupes = new Map<string, { travees: string[]; valeurs: string[] }>();
  for (const x of rapport.palees) {
    const v = [alterne(x.h), alterne(x.n)];
    const cle = v.join('|');
    const travee = x.pieds.join('–');
    const deja = groupes.get(cle);
    if (deja) deja.travees.push(travee);
    else groupes.set(cle, { travees: [travee], valeurs: v });
  }
  return {
    titre: 'Palées : vent de pignon, sans coefficient',
    colonnes: [{ titre: 'Pieds de la travée', poids: 26 }, nombre('H (kN)'), nombre('N (kN)')],
    lignes: [...groupes.values()].map((g) => [g.travees.join(', '), ...g.valeurs]),
  };
}

/** Deux petits tableaux sur la même bande ; seul, un tableau garde toute la largeur. `suite` : ce qui ne doit pas s'en séparer (mm). */
function coteACote(k: Curseur, gauche: Tableau, droite: Tableau, suite: number): void {
  const { min, max } = k.fenetre;
  const rangs = Math.max(gauche.lignes.length, droite.lignes.length);
  if (rangs > 0) k.reserver(5 + HAUTEUR_TETE + rangs * HAUTEUR_LIGNE + ECART + suite);
  if (gauche.lignes.length === 0 || droite.lignes.length === 0) {
    const t = gauche.lignes.length > 0 ? gauche : droite;
    tableauAuFil(k, t.titre, t.colonnes, t.lignes);
    return;
  }
  const coupure = min.x + (max.x - min.x) * 0.64;
  const y = k.y - 5;
  for (const [t, x0, x1] of [[gauche, min.x, coupure], [droite, coupure + 10, max.x]] as const) {
    k.s.texte(pt(x0, k.y), t.titre, { hauteur: 3, gras: true });
    dessinerTableau(k.s, t.colonnes, t.lignes, { min: pt(x0, min.y), max: pt(x1, y) });
  }
  k.y = y - HAUTEUR_TETE - rangs * HAUTEUR_LIGNE - ECART;
}

/* ------------------------------------------------------------------ */

/** Entre la dernière ligne d'un tableau et ce qui le suit. */
const ECART = 6;
const NOTES = { texte: 2.3, pas: 4 } as const;
const hauteurDesNotes = (lignes: readonly unknown[]): number => 1 + (lignes.length - 1) * NOTES.pas;

/** Soulèvement, signes, et ce que le tableau ne couvre pas : une entrée par ligne imprimée. */
function notes(k: Curseur, rapport: ChecksReport, moment: boolean): { texte: string; gras: boolean }[] {
  const tires = rapport.reactions.filter(souleve).map((a) => a.repere);
  // Par zones, le vent de pignon charge aussi les portiques ; saisi, il n'y souffle que de travers.
  const pignons = (rapport.reactions[0]?.elementaires ?? []).map((e) => e.combinaison).filter((c) => c.startsWith('W (pignon'));
  const phrases = [
    tires.length > 0
      ? `Soulèvement : ${listeDeReperes(tires)}. Le poids du massif et l’ancrage doivent l’équilibrer.`
      : 'Aucun pied ne se soulève, quelle que soit la combinaison.',
    `Efforts de la charpente sur le massif, au niveau 0,000 (dessus des platines). N positif comprime, V positif pousse de la file A vers la file B${moment ? ', M positif renverse vers la file B' : ''}.`,
    ...(rapport.palees.length > 0
      ? [
          `Palées : H court le long de la façade, N soulève un pied de la travée et charge l’autre. ${
            pignons.length > 0 ? `Ces efforts s’ajoutent aux actions ${pignons.join(' et ')}, jamais à un vent de travers.` : 'Ces efforts ne se cumulent ni avec W ni avec W⁻, qui soufflent de travers.'
          }`,
        ]
      : []),
    'Le défaut d’aplomb des poteaux (EN 1993-1-1 § 5.3.2) est compris dans l’enveloppe ELU ; il ne figure pas dans les actions seules.',
    'Poids des massifs, longrines, terres et dallage non compris.',
  ];
  const { min, max } = k.fenetre;
  return phrases.flatMap((t, i) => couperEnLignes(t, max.x - min.x, NOTES.texte, i === 0).map((texte) => ({ texte, gras: i === 0 })));
}

/**
 * Les notes sous le dernier tableau, le croquis des signes dans le coin que le cartouche laisse libre.
 *
 * ⚠ Le croquis se tenait à droite des notes : deux cas de vent de plus au tableau, et tout le bloc
 * partait seul au milieu d'un second A3.
 */
function noter(k: Curseur, lignes: readonly { texte: string; gras: boolean }[], moment: boolean): void {
  k.reserver(hauteurDesNotes(lignes));
  for (const [i, { texte, gras }] of lignes.entries()) k.s.texte(pt(k.fenetre.min.x, k.y - i * NOTES.pas), texte, { hauteur: NOTES.texte, gras });
  const { min, max } = coinLibre('A3') as Bbox;
  croquis(k.s, (min.x + max.x) / 2, max.y - 4, moment);
}

/** Convention de signes en un dessin : un pied vu dans le plan du portique, A à gauche. */
function croquis(s: DrawScene, x: number, y0: number, moment: boolean): void {
  const sol = y0 - 24;
  s.hachure([pt(x - 13, sol - 11), pt(x + 13, sol - 11), pt(x + 13, sol), pt(x - 13, sol)], [], 2, 45);
  s.polyligne([pt(x - 13, sol - 11), pt(x + 13, sol - 11), pt(x + 13, sol), pt(x - 13, sol)], true, 'contour');
  s.polyligne([pt(x - 6, sol), pt(x + 6, sol), pt(x + 6, sol + 1.2), pt(x - 6, sol + 1.2)], true, 'contour-fin');
  for (const dx of [-3.5, -2.8, 2.8, 3.5]) s.ligne(pt(x + dx, sol + 1.2), pt(x + dx, sol + 11), 'contour-fin');

  // N : la charpente appuie. V : elle pousse de A vers B.
  s.ligne(pt(x, sol + 23), pt(x, sol + 2), 'reperage');
  fleche(s, pt(x, sol + 1.4), 0, 1, 3.6);
  s.texte(pt(x + 2, sol + 19), 'N > 0', { hauteur: 2.4, gras: true });
  s.ligne(pt(x + 7, sol + 0.6), pt(x + 21, sol + 0.6), 'reperage');
  fleche(s, pt(x + 23, sol + 0.6), -1, 0, 3.6);
  s.texte(pt(x + 14, sol + 2.4), 'V > 0', { hauteur: 2.4, gras: true });
  if (moment) {
    s.arc(pt(x, sol + 1), 12, Math.PI * 0.42, Math.PI * 0.86, 'reperage');
    const a = Math.PI * 0.42;
    const bout = pt(x + 12 * Math.cos(a), sol + 1 + 12 * Math.sin(a));
    fleche(s, pt(bout.x + 2.6 * Math.sin(a), bout.y - 2.6 * Math.cos(a)), -Math.sin(a), Math.cos(a), 3.6);
    s.texte(pt(x - 13, sol + 9), 'M > 0', { hauteur: 2.4, gras: true, ancrage: 'droite' });
  }
  s.texte(pt(x - 20, sol - 6), 'file A', { hauteur: 2.2, ancrage: 'droite' });
  s.texte(pt(x + 20, sol - 6), 'file B', { hauteur: 2.2 });
}
