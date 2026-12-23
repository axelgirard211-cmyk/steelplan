import { buildEnveloppe, hauteurDuPan, type AppuiDePan, type IdPan, type PanneauEnveloppe } from '../build/enveloppe';
import { ouverturesValides } from '../build/secondaire/ouvertures';
import type { StructuralModel } from '../build/types';
import { systemeEnveloppe, type EmploiEnveloppe, type SystemeEnveloppe } from '../model/enveloppe';
import { LIBELLE_TYPE, type TypeOuverture } from '../model/ouvertures';
import type { ProjectParams } from '../model/project';

/**
 * NOMENCLATURE DE L'ENVELOPPE — ce qu'on commande pour clore et couvrir.
 *
 * ⚠ Un bac ne s'achète pas au mètre carré de façade : il se commande À LA
 * LONGUEUR, en largeurs entières. Le mètre carré « net » du bâtiment sous-estime
 * la commande des chutes de rive, des coupes en biais du pignon et des
 * recouvrements. On pose donc réellement chaque élément sur chaque pan — le
 * calepinage —, et la nomenclature compte ce qui a été posé.
 *
 * Trois surfaces, à ne pas confondre : la surface BRUTE d'un pan, sa surface
 * POSÉE (ouvertures déduites), celle qui se paie à la pose, et la surface
 * COMMANDÉE, celle qui se paie au fournisseur.
 */

/** Un élément posé : bac ou panneau, à sa place sur le pan. */
export interface ElementEnveloppe {
  readonly pan: IdPan;
  readonly nature: EmploiEnveloppe;
  /** Étendue suivant la pose et suivant les ondes, dans le repère du pan (mm). */
  readonly s0: number;
  readonly s1: number;
  readonly v0: number;
  readonly v1: number;
  /** Longueur commandée, au centimètre supérieur (mm). */
  readonly longueur: number;
  readonly repere: string;
}

/** Une ligne de commande : tous les éléments de même longueur. */
export interface LigneElements {
  readonly repere: string;
  readonly nature: EmploiEnveloppe;
  readonly systeme: string;
  readonly longueur: number;
  readonly nombre: number;
  /** Pans où ils se posent, en clair. */
  readonly emplacements: string;
  /** Surface commandée (m²) et masse (kg). */
  readonly surface: number;
  readonly masse: number;
}

export interface LigneFaconne {
  readonly nature: EmploiEnveloppe;
  readonly designation: string;
  /** Longueur à couvrir (m), et nombre d'éléments de 3 m recouverts de 100 mm. */
  readonly metres: number;
  readonly pieces: number;
}

export interface LigneFixation {
  readonly nature: EmploiEnveloppe;
  readonly designation: string;
  readonly nombre: number;
}

export interface LigneFermeture {
  readonly type: TypeOuverture;
  readonly designation: string;
  readonly dimensions: string;
  readonly nombre: number;
  readonly surface: number;
}

export interface LotEnveloppe {
  readonly nature: EmploiEnveloppe;
  readonly systeme: SystemeEnveloppe;
  readonly teinte: string;
  readonly surfaceBrute: number;
  readonly surfacePosee: number;
  readonly surfaceCommandee: number;
  readonly masse: number;
  readonly metresFaconnes: number;
  /** Plus grande portée d'un élément entre deux rangs de vis (mm) : à comparer à celle qu'admet le fabricant. */
  readonly portee: number;
}

export interface EnveloppeBom {
  readonly pans: readonly PanneauEnveloppe[];
  readonly poses: readonly ElementEnveloppe[];
  readonly elements: readonly LigneElements[];
  readonly faconnes: readonly LigneFaconne[];
  readonly fixations: readonly LigneFixation[];
  readonly fermetures: readonly LigneFermeture[];
  readonly lots: readonly LotEnveloppe[];
  /** Mètres de gouttière, et nombre de descentes : une tous les 20 m au plus. */
  readonly gouttieres: number;
  readonly descentes: number;
}

/** Longueur courante d'un façonné et recouvrement entre deux (mm). */
const LONGUEUR_FACONNE = 3000;
const RECOUVREMENT_FACONNE = 100;
/** Une chute plus courte ne se pose pas : le façonné la couvre (mm). */
const ELEMENT_MINI = 150;
/** Plus grande longueur de gouttière que dessert une descente (m). */
const GOUTTIERE_PAR_DESCENTE = 20;

export function enveloppeBom(p: ProjectParams, model: StructuralModel | null = null): EnveloppeBom {
  const pans = buildEnveloppe(p, model);
  const systeme = (n: EmploiEnveloppe): SystemeEnveloppe =>
    systemeEnveloppe(n === 'couverture' ? p.enveloppe.couverture.systeme : p.enveloppe.bardage.systeme);

  const poses = reperer(pans.flatMap((pan) => calepiner(pan, systeme(pan.nature))));
  const elements = commander(poses, pans, systeme);
  const faconnes = [...faconnesDeCouverture(p, pans), ...faconnesDeBardage(pans)];
  const egouts = pans.filter((x) => x.nature === 'couverture').map((x) => x.largeur / 1000);
  const avecGouttieres = p.enveloppe.couverture.gouttieres;

  const lots = (['couverture', 'bardage'] as const).flatMap((nature): LotEnveloppe[] => {
    const l = pans.filter((x) => x.nature === nature);
    if (l.length === 0) return [];
    const commande = elements.filter((e) => e.nature === nature);
    return [
      {
        nature,
        systeme: systeme(nature),
        teinte: nature === 'couverture' ? p.enveloppe.couverture.teinte : p.enveloppe.bardage.teinte,
        surfaceBrute: somme(l, (x) => x.surfaceBrute),
        surfacePosee: somme(l, (x) => x.surfaceNette),
        surfaceCommandee: somme(commande, (e) => e.surface),
        masse: somme(commande, (e) => e.masse),
        metresFaconnes: somme(faconnes.filter((f) => f.nature === nature), (f) => f.metres),
        portee: Math.max(...l.map((x) => porteesDuPan(x, poses)).flatMap((x) => [x.entre, x.enTete])),
      },
    ];
  });

  return {
    pans,
    poses,
    elements,
    faconnes,
    fixations: fixations(poses, pans, systeme),
    fermetures: fermetures(p),
    lots,
    gouttieres: avecGouttieres ? somme(egouts, (m) => m) : 0,
    descentes: avecGouttieres ? somme(egouts, (m) => Math.max(1, Math.ceil(m / GOUTTIERE_PAR_DESCENTE))) : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Calepinage                                                          */
/* ------------------------------------------------------------------ */

type Pose = Omit<ElementEnveloppe, 'repere'>;

/**
 * Pose des éléments d'un pan, largeur après largeur.
 *
 * ⚠ La dernière largeur est recoupée sur place mais COMMANDÉE entière. Au
 * pignon, chaque élément se commande à sa plus grande hauteur et se coupe en
 * biais. Au droit d'une porte qui couvre toute sa largeur, l'élément se réduit à
 * l'imposte ; si elle ne le couvre qu'en partie, il se commande entier et
 * s'échancre sur place.
 */
export function calepiner(pan: PanneauEnveloppe, sys: SystemeEnveloppe): Pose[] {
  const out: Pose[] = [];
  const n = Math.ceil(pan.largeur / sys.largeurUtile - 1e-6);
  for (let i = 0; i < n; i++) {
    const s0 = i * sys.largeurUtile;
    const s1 = Math.min(pan.largeur, s0 + sys.largeurUtile);
    const sommets = pan.haut.filter(([s]) => s > s0 && s < s1).map(([, v]) => v);
    const haut = Math.max(hauteurDuPan(pan, s0), hauteurDuPan(pan, s1), ...sommets);
    let troncons: [number, number][] = [[0, haut]];
    for (const t of pan.percements) {
      if (t.s0 > s0 + 1 || t.s1 < s1 - 1) continue;
      troncons = troncons.flatMap(([a, b]): [number, number][] =>
        t.v1 <= a || t.v0 >= b ? [[a, b]] : [[a, t.v0] as [number, number], [t.v1, b] as [number, number]].filter(([x, y]) => y > x),
      );
    }
    for (const [a, b] of troncons) {
      if (b - a < ELEMENT_MINI) continue;
      // Une coupe se pose sur un appui qui passe derrière toute la largeur.
      const pleins = pan.appuis.filter((x) => part(x, { s0, s1 }) > 0.999).map((x) => x.v);
      for (const [v0, v1] of recouper(a, b, pleins, sys)) {
        out.push({ pan: pan.id, nature: pan.nature, s0, s1, v0, v1, longueur: Math.ceil((v1 - v0) / 10 - 1e-6) * 10 });
      }
    }
  }
  return out;
}

/**
 * Coupe un tronçon trop long pour le transport, TOUJOURS au droit d'un appui :
 * le recouvrement transversal se fixe sur la panne qui le porte.
 */
function recouper(a: number, b: number, appuis: readonly number[], sys: SystemeEnveloppe): [number, number][] {
  const out: [number, number][] = [];
  let bas = a;
  while (b - bas > sys.longueurMax) {
    const limite = bas + sys.longueurMax - sys.recouvrement;
    const panne = appuis.filter((v) => v > bas + ELEMENT_MINI && v <= limite).sort((x, y) => y - x)[0];
    const coupe = panne ?? limite;
    out.push([bas, coupe + sys.recouvrement]);
    bas = coupe;
  }
  out.push([bas, b]);
  return out;
}

/** Part de la largeur d'un élément que porte un appui, de 0 à 1. */
function part(a: AppuiDePan, e: { readonly s0: number; readonly s1: number }): number {
  return Math.max(0, Math.min(a.s1, e.s1) - Math.max(a.s0, e.s0)) / (e.s1 - e.s0);
}

/** Dépassement au-delà duquel le bout d'un élément de bardage se visse aussi : la première lisse tient le pied, 100 mm plus bas (mm). */
const BOUT_TENU = 100;

/**
 * Bouts d'un élément de bardage qui se vissent à part, à la rive de toiture, au linteau ou à la
 * traverse basse d'une ouverture : ceux qu'aucune lisse ne tient de près.
 */
function boutsVisses(pan: PanneauEnveloppe, e: Pick<ElementEnveloppe, 's0' | 's1' | 'v0' | 'v1'>, recouvrement: number): number[] {
  if (pan.nature !== 'bardage') return [];
  const v = appuisDe(pan, e);
  const pres = Math.max(BOUT_TENU, recouvrement) + 1;
  return [...((v[0] ?? Infinity) - e.v0 > pres ? [e.v0] : []), ...(e.v1 - (v[v.length - 1] ?? -Infinity) > pres ? [e.v1] : [])];
}

/** Cotes des appuis que croise un élément, du bas vers le haut. */
function appuisDe(pan: PanneauEnveloppe, e: Pick<ElementEnveloppe, 's0' | 's1' | 'v0' | 'v1'>): number[] {
  return pan.appuis.filter((a) => part(a, e) > 0.001 && a.v >= e.v0 - 1 && a.v <= e.v1 + 1).map((a) => a.v);
}

/** Plus grandes portées des éléments d'un pan : d'un appui à l'autre, et au-delà du dernier, jusqu'au bord vissé (mm). */
export function porteesDuPan(pan: PanneauEnveloppe, poses: readonly ElementEnveloppe[]): { readonly entre: number; readonly enTete: number } {
  let entre = 0;
  let enTete = 0;
  for (const e of poses) {
    if (e.pan !== pan.id) continue;
    const v = appuisDe(pan, e);
    v.forEach((x, i) => (entre = Math.max(entre, i > 0 ? x - (v[i - 1] as number) : 0)));
    if (pan.nature === 'bardage') enTete = Math.max(enTete, e.v1 - (v[v.length - 1] ?? e.v0));
    // Un bac que plus rien ne porte : sa longueur entière, pas une portée nulle.
    else if (v.length === 0) entre = Math.max(entre, e.v1 - e.v0);
  }
  return { entre, enTete };
}

const PREFIXE: Readonly<Record<EmploiEnveloppe, string>> = { couverture: 'C', bardage: 'B' };

/** Un repère par longueur : C1 le plus long en couverture, B1 en bardage. */
function reperer(poses: readonly Pose[]): ElementEnveloppe[] {
  const reperes = new Map<string, string>();
  for (const nature of ['couverture', 'bardage'] as const) {
    const longueurs = [...new Set(poses.filter((e) => e.nature === nature).map((e) => e.longueur))].sort((a, b) => b - a);
    longueurs.forEach((l, i) => reperes.set(`${nature}|${l}`, `${PREFIXE[nature]}${i + 1}`));
  }
  return poses.map((e) => ({ ...e, repere: reperes.get(`${e.nature}|${e.longueur}`) as string }));
}

function commander(
  poses: readonly ElementEnveloppe[],
  pans: readonly PanneauEnveloppe[],
  systeme: (n: EmploiEnveloppe) => SystemeEnveloppe,
): LigneElements[] {
  const libelles = new Map(pans.map((x) => [x.id, x.libelle]));
  const parRepere = new Map<string, ElementEnveloppe[]>();
  for (const e of poses) parRepere.set(e.repere, [...(parRepere.get(e.repere) ?? []), e]);
  return [...parRepere].map(([repere, l]) => {
    const e = l[0] as ElementEnveloppe;
    const sys = systeme(e.nature);
    const surface = (l.length * e.longueur * sys.largeurUtile) / 1e6;
    return {
      repere,
      nature: e.nature,
      systeme: sys.court,
      longueur: e.longueur,
      nombre: l.length,
      emplacements: [...new Set(l.map((x) => libelles.get(x.pan) ?? x.pan))].join(', '),
      surface,
      masse: surface * sys.masse,
    };
  }).sort((a, b) => (a.nature === b.nature ? b.longueur - a.longueur : a.nature === 'couverture' ? -1 : 1));
}

/* ------------------------------------------------------------------ */
/* Façonnés, fixations, fermetures                                     */
/* ------------------------------------------------------------------ */

function faconne(nature: EmploiEnveloppe, designation: string, longueurs: readonly number[]): LigneFaconne[] {
  const l = longueurs.filter((x) => x > 1);
  if (l.length === 0) return [];
  return [
    {
      nature,
      designation,
      metres: somme(l, (x) => x) / 1000,
      // Chaque tronçon se compose à part : on ne raboute pas une rive avec un faîtage.
      pieces: somme(l, (x) => Math.max(1, Math.ceil((x - RECOUVREMENT_FACONNE) / (LONGUEUR_FACONNE - RECOUVREMENT_FACONNE)))),
    },
  ];
}

function faconnesDeCouverture(p: ProjectParams, pans: readonly PanneauEnveloppe[]): LigneFaconne[] {
  const versants = pans.filter((x) => x.nature === 'couverture');
  const premier = versants[0];
  if (!premier) return [];
  const rampants = versants.map((x) => hauteurDuPan(x, 0));
  return [
    p.grid.roofType === 'monopente'
      ? faconne('couverture', 'Faîtière de rive haute', [premier.largeur])
      : faconne('couverture', 'Faîtière double pente', [premier.largeur]),
    faconne('couverture', 'Rive de pignon', [...rampants, ...rampants]),
    faconne('couverture', 'Closoir et larmier d’égout', versants.map((x) => x.largeur)),
  ].flat();
}

function faconnesDeBardage(pans: readonly PanneauEnveloppe[]): LigneFaconne[] {
  const facades = pans.filter((x) => x.nature === 'bardage');
  if (facades.length === 0) return [];
  const bas = facades.flatMap((f) => {
    // Le soubassement s'interrompt au droit des portes.
    const portes = f.percements.filter((t) => t.v0 <= 1);
    const bords = [0, ...portes.flatMap((t) => [t.s0, t.s1]), f.largeur];
    return bords.flatMap((b, i) => (i % 2 === 0 ? [(bords[i + 1] as number) - b] : []));
  });
  const haut = facades.flatMap((f) => f.haut.slice(1).map(([s, v], i) => {
    const [s0, v0] = f.haut[i] as readonly [number, number];
    return Math.hypot(s - s0, v - v0);
  }));
  const present = (id: IdPan): PanneauEnveloppe | undefined => facades.find((f) => f.id === id);
  // Angle sortant : là où deux façades bardées se rejoignent, à la hauteur du long pan.
  const angles = (['long-pan-gauche', 'long-pan-droit'] as const).flatMap((lp) =>
    (['pignon-ouest', 'pignon-est'] as const).flatMap((pi) => {
      const f = present(lp);
      return f && present(pi) ? [hauteurDuPan(f, 0)] : [];
    }),
  );
  const encadrements = facades.flatMap((f) =>
    f.percements.flatMap((t) => {
      const h = t.v1 - t.v0;
      const l = t.s1 - t.s0;
      return [h, h, l, ...(t.v0 > 1 ? [l] : [])];
    }),
  );
  return [
    faconne('bardage', 'Bavette de soubassement', bas),
    faconne('bardage', 'Angle sortant', angles),
    faconne('bardage', 'Raccord haut de bardage', haut),
    faconne('bardage', 'Encadrement d’ouverture', encadrements),
  ].flat();
}

function fixations(
  poses: readonly ElementEnveloppe[],
  pans: readonly PanneauEnveloppe[],
  systeme: (n: EmploiEnveloppe) => SystemeEnveloppe,
): LigneFixation[] {
  const parId = new Map(pans.map((x) => [x.id, x]));
  return (['couverture', 'bardage'] as const).flatMap((nature) => {
    const sys = systeme(nature);
    const l = poses.filter((e) => e.nature === nature);
    if (l.length === 0) return [];
    // Un appui qui ne passe que derrière une part de l'élément n'en reçoit que ses vis.
    const principales = somme(l, (e) => {
      const pan = parId.get(e.pan) as PanneauEnveloppe;
      const croises = pan.appuis.filter((a) => a.v >= e.v0 - 1 && a.v <= e.v1 + 1);
      return somme(croises, (a) => Math.ceil(sys.fixationsParAppui * part(a, e) - 1e-6)) + boutsVisses(pan, e, sys.recouvrement).length * sys.fixationsParAppui;
    });
    // Couture : sur le recouvrement avec l'élément suivant, tant qu'il y en a un.
    const cousus = sys.pasCouture > 0 ? l.filter((e) => l.some((x) => x.pan === e.pan && Math.abs(x.s0 - e.s1) < 1 && x.v0 < e.v1 && x.v1 > e.v0)) : [];
    const couture = somme(cousus, (e) => Math.ceil((e.v1 - e.v0) / sys.pasCouture));
    const ou = nature === 'couverture' ? 'pannes' : 'lisses, linteaux et rives';
    return [
      ...(principales > 0 ? [{ nature, designation: `Vis autoperceuse avec rondelle d’étanchéité, sur ${ou}`, nombre: principales }] : []),
      ...(couture > 0 ? [{ nature, designation: 'Vis de couture Ø 4,8 des recouvrements longitudinaux', nombre: couture }] : []),
    ];
  });
}

function fermetures(p: ProjectParams): LigneFermeture[] {
  const parCle = new Map<string, LigneFermeture>();
  const mm = (v: number): string => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  for (const o of ouverturesValides(p)) {
    const dimensions = `${mm(o.largeur)} × ${mm(o.hauteur)}`;
    const cle = `${o.type}|${dimensions}`;
    const deja = parCle.get(cle);
    const nombre = (deja?.nombre ?? 0) + 1;
    parCle.set(cle, { type: o.type, designation: LIBELLE_TYPE[o.type], dimensions, nombre, surface: (nombre * o.largeur * o.hauteur) / 1e6 });
  }
  return [...parCle.values()];
}

function somme<T>(l: readonly T[], f: (x: T) => number): number {
  return l.reduce((s, x) => s + f(x), 0);
}
