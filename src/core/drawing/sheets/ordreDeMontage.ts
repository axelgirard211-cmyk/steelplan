import { PHASES, roleDeLaTole } from '../../bom/colisage';
import { libelleRole } from '../../bom/debit';
import { plateMassKg } from '../../build/buildProject';
import { parFamille } from '../../build/marks';
import { tronconSuivant } from '../../build/raccord';
import type { StructuralModel } from '../../build/types';
import { listeDeReperes } from '../../checks/fondations';
import { cutLengths, type MemberRole } from '../../geometry/member';
import { decimal, milliers } from '../../math/nombre';
import type { Vec3 } from '../../math/vec3';
import { frameStations, ridgeY, type GridParams } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { fenetreDe, type CartoucheData } from '../layout';
import { pt } from '../scene';
import type { Sheet } from '../sheet';
import { Curseur, planchesDe, tableauAuFil } from './curseur';
import { elementsAFabriquer, tolesLibres } from './element';
import type { Colonne } from './nomenclature';

/**
 * ORDRE DE MONTAGE — ce que la grue prend, dans l'ordre, et où elle le pose.
 *
 * La masse UNITAIRE décide de l'engin ; celle de la phase décide de la journée.
 * Les deux figurent, parce qu'on ne pose pas la même question le matin au chef
 * de manœuvre et la veille au loueur de grue.
 *
 * ⚠ Ce que la grue lève, c'est l'ÉLÉMENT FINI — la traverse avec ses platines,
 * son jarret et ses échantignolles —, pas la barre nue ; et les goussets d'une
 * ferme, soudés à rien, se montent aussi. Deux tonnes et demie de tôles ne
 * figuraient dans aucune phase.
 */

const COLONNES: readonly Colonne[] = [
  { titre: 'Repère', poids: 0.9 },
  { titre: 'Pièce', poids: 1.6 },
  { titre: 'Profil', poids: 1.4 },
  { titre: 'Longueur', poids: 0.9, aDroite: true },
  { titre: 'Nb', poids: 0.5, aDroite: true },
  { titre: 'kg / pièce', poids: 0.9, aDroite: true },
  { titre: 'kg', poids: 0.8, aDroite: true },
  { titre: 'Où elle se monte', poids: 3.4 },
];

const FERME: readonly MemberRole[] = ['membrure-sup', 'membrure-inf', 'montant', 'diagonale'];

/** Une pièce à lever : un repère, ce qu'il pèse, et chacun de ses emplacements. */
interface ALever {
  readonly repere: string;
  readonly role: MemberRole;
  readonly piece: string;
  readonly profil: string;
  readonly longueur: number;
  readonly unitaire: number;
  readonly lieux: readonly Lieu[];
}

export function sheetsOrdreDeMontage(model: StructuralModel, p: ProjectParams, meta: CartoucheData['meta']): Sheet[] {
  const pieces = aLever(model);
  if (pieces.length === 0) return [];
  const fenetre = fenetreDe('A3');
  const k = new Curseur(fenetre);
  for (const [texte, gras] of consignes(pieces, p.grid, traverseEntiere(model, pieces))) {
    k.s.texte(pt(fenetre.min.x, k.y), texte, { hauteur: 2.4, gras });
    k.y -= 4.6;
  }
  k.y -= 3;

  for (const phase of PHASES) {
    // Dans l'ordre que le titre annonce, pannes puis lisses ; les goussets après les barres qu'ils tiennent.
    const rang = (x: ALever): number => phase.roles.indexOf(x.role) + (estUneTole(x) ? phase.roles.length : 0);
    const deLaPhase = pieces.filter((x) => phase.roles.includes(x.role)).sort((a, b) => rang(a) - rang(b));
    const lignes = parFamille(deLaPhase, (x) => x.repere).flat();
    const [n, kg] = [lignes.reduce((s, x) => s + x.lieux.length, 0), masse(lignes)];
    tableauAuFil(
      k,
      `${phase.titre} — ${n} pièce${n > 1 ? 's' : ''}, ${milliers(kg)} kg`,
      COLONNES,
      lignes.map((x) => [
        x.repere,
        x.piece,
        x.profil,
        milliers(x.longueur),
        String(x.lieux.length),
        x.unitaire < 10 ? decimal(x.unitaire, 1) : milliers(x.unitaire),
        milliers(x.unitaire * x.lieux.length),
        emplacement(x.lieux, p.grid),
      ]),
    );
  }
  return planchesDe(k, 'montage-ordre', 'Ordre de montage', meta, 'montage');
}

const estUneTole = (x: ALever): boolean => x.piece === 'Gousset';

const masse = (l: readonly ALever[]): number => l.reduce((s, x) => s + x.unitaire * x.lieux.length, 0);

function aLever(model: StructuralModel): ALever[] {
  const barres = elementsAFabriquer(model).map(
    (e): ALever => ({
      repere: e.repere,
      role: e.membre.role,
      piece: libelleRole(e.membre),
      profil: e.membre.profileId,
      longueur: cutLengths(e.membre).horsTout,
      unitaire: e.masseUnitaire,
      lieux: model.members.filter((m) => m.porteur === null && m.assemblage === e.repere).map((m) => ({ a: m.start, b: m.end })),
    }),
  );
  const toles = new Map<string, ALever>();
  for (const pl of tolesLibres(model)) {
    const lieux = [...(toles.get(pl.mark)?.lieux ?? []), { a: pl.origin, b: pl.origin }];
    const [ys, zs] = [pl.outline.map((q) => q.y), pl.outline.map((q) => q.z)];
    toles.set(pl.mark, {
      repere: pl.mark,
      role: roleDeLaTole(pl),
      piece: 'Gousset',
      profil: `Tôle ép. ${pl.thickness}`,
      longueur: Math.max(Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)),
      unitaire: plateMassKg(pl),
      lieux,
    });
  }
  return [...barres, ...toles.values()];
}

/**
 * La plus lourde des traverses livrées en deux tronçons, une fois boulonnée (kg) ; 0 sans aucune.
 *
 * ⚠ La liste pèse des tronçons, et c'est sur elle que la grue se choisit : elle lève le double.
 */
function traverseEntiere(model: StructuralModel, pieces: readonly ALever[]): number {
  const unitaire = new Map(pieces.map((x) => [x.repere, x.unitaire]));
  const pese = new Map(model.members.map((m) => [m.id, unitaire.get(m.assemblage) ?? 0]));
  const entieres = model.members.flatMap((m) => {
    const suite = pese.get(tronconSuivant(m.id) ?? '');
    return suite === undefined ? [] : [(pese.get(m.id) ?? 0) + suite];
  });
  return Math.max(0, ...entieres);
}

/** Ce que le loueur de grue demande, puis la règle qui tient l'ouvrage debout. */
function consignes(pieces: readonly ALever[], g: GridParams, traverse: number): [string, boolean][] {
  const n = pieces.reduce((s, x) => s + x.lieux.length, 0);
  const lourde = pieces.reduce((a, b) => (b.unitaire > a.unitaire ? b : a));
  const longue = pieces.reduce((a, b) => (b.longueur > a.longueur ? b : a));
  const fermes = frameStations(g).map((x) =>
    pieces.filter((q) => FERME.includes(q.role) || q.piece === 'Gousset').reduce((s, q) => s + q.unitaire * q.lieux.filter((l) => q.role !== 'contreventement' && surLaFile(l, x)).length, 0),
  );
  const ferme = Math.max(...fermes);
  return [
    [`À lever : ${n} pièces, ${milliers(masse(pieces))} kg. La plus lourde : ${lourde.repere}, ${milliers(lourde.unitaire)} kg. La plus longue : ${longue.repere}, ${milliers(longue.longueur)} mm.`, false],
    ...(ferme > 0 ? [[`Une ferme assemblée au sol : ${milliers(ferme)} kg, à lever d’un bloc.`, false] as [string, boolean]] : []),
    ...(traverse > 0 ? [[`Une traverse, ses deux tronçons boulonnés au sol : ${milliers(traverse)} kg, à lever d’un bloc.`, false] as [string, boolean]] : []),
    ['Le contreventement d’une travée se pose AVANT de libérer la grue.', true],
  ];
}

/* ------------------------------------------------------------------ */

/** Une pièce en place, d'un bout à l'autre (mm, repère du bâtiment). */
export interface Lieu {
  readonly a: Vec3;
  readonly b: Vec3;
}

/** À moins de ça d'une file, une pièce est SUR la file (mm). */
const SUR_LA_FILE = 450;

const surLaFile = (l: Lieu, x: number): boolean => Math.abs(l.a.x - x) < SUR_LA_FILE && Math.abs(l.b.x - x) < SUR_LA_FILE;

/**
 * Où se montent les pièces d'un repère, dit comme le chantier les cherche :
 * « A3, A4 » au croisement de deux files, « files 3, 4, côté B », « travées 1-2,
 * 6-7 ». Le plan de repérage le montre ; la liste évite d'y chercher.
 */
export function emplacement(lieux: readonly Lieu[], g: GridParams): string {
  const files = frameStations(g);
  const croisements = new Set<string>();
  const parCote = new Map<string, { files: Set<number>; travees: Set<number> }>();
  // Un seul versant va d'une façade à l'autre : c'est la mi-portée qui sépare les côtés.
  const milieu = g.roofType === 'monopente' ? g.span / 2 : ridgeY(g);
  for (const l of lieux) {
    const [x0, x1] = [Math.min(l.a.x, l.b.x), Math.max(l.a.x, l.b.x)];
    const [y0, y1] = [Math.min(l.a.y, l.b.y), Math.max(l.a.y, l.b.y)];
    const file = files.findIndex((x) => surLaFile(l, x));
    const facade = y1 < SUR_LA_FILE ? 'A' : y0 > g.span - SUR_LA_FILE ? 'B' : '';
    if (file >= 0 && facade !== '') {
      croisements.add(`${facade}${file + 1}`);
      continue;
    }
    const cote = y1 <= milieu + 1 && y0 < milieu - 1 ? 'A' : y0 >= milieu - 1 && y1 > milieu + 1 ? 'B' : '';
    const groupe = parCote.get(cote) ?? { files: new Set<number>(), travees: new Set<number>() };
    parCote.set(cote, groupe);
    if (file >= 0) groupe.files.add(file + 1);
    else {
      const de = Math.max(1, Math.floor((x0 + SUR_LA_FILE) / g.baySpacing) + 1);
      const a = Math.min(g.nBays, Math.max(de, Math.ceil((x1 - SUR_LA_FILE) / g.baySpacing)));
      for (let i = de; i <= a; i++) groupe.travees.add(i);
    }
  }

  const textes = new Map<string, string[]>();
  for (const [cote, q] of [...parCote].sort(([a], [b]) => a.localeCompare(b))) {
    const t = [
      plages('file', q.files, files.length, (i) => `${i}`),
      plages('travée', q.travees, g.nBays, (i) => `${i}-${i + 1}`),
    ].filter((x) => x !== '').join(', ');
    textes.set(t, [...(textes.get(t) ?? []), cote]);
  }
  const lignes = [...textes].map(([t, cotes]) => ({ t, cote: cotes.length === 1 && cotes[0] !== '' ? cotes[0] : null }));
  const seule = lignes.length === 1;
  return [
    ...(croisements.size > 0 ? [listeDeReperes([...croisements])] : []),
    ...lignes.map(({ t, cote }) => (cote === null ? t : seule ? `${t}, côté ${cote}` : `côté ${cote} : ${t}`)),
  ].join(' ; ');
}

/** « files 1 à 4, 6 », ou « toutes les files » quand aucune ne manque. */
function plages(nom: string, rangs: ReadonlySet<number>, total: number, ecrire: (i: number) => string): string {
  if (rangs.size === 0) return '';
  if (rangs.size === total && total > 1) return `toutes les ${nom}s`;
  const suites: number[][] = [];
  for (const i of [...rangs].sort((a, b) => a - b)) {
    const s = suites.at(-1);
    if (s && s.at(-1) === i - 1) s.push(i);
    else suites.push([i]);
  }
  const texte = suites.map((s) => (s.length > 2 ? `${ecrire(s[0] as number)} à ${ecrire(s.at(-1) as number)}` : s.map(ecrire).join(', '))).join(', ');
  return `${nom}${rangs.size > 1 ? 's' : ''} ${texte}`;
}
