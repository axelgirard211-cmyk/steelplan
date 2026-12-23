import { decimal } from '../math/nombre';
import { buildBom } from '../bom/index';
import { valoriser, type Lot } from '../bom/valorisation';
import { buildProject } from '../build/buildProject';
import { contourJarret } from '../build/jarret';
import type { StructuralModel } from '../build/types';
import { getProfile } from '../catalog/index';
import { runChecks } from '../checks/index';
import { resumerVerifications, type ChecksReport } from '../checks/types';
import { memberFrame, sectionPointAt } from '../geometry/member';
import { sectionOutline } from '../geometry/section';
import type { ProjectParams } from '../model/project';
import { validateProject } from '../model/validate';

/**
 * BILAN D'UN ÉTAT — ce qu'on met en face de ce qu'on met à côté.
 *
 * ⚠ Le tonnage seul ne départage rien : une ferme pèse moins qu'un portique, et
 * coûte plus d'heures ; un pied encastré allège l'ossature, et alourdit le
 * massif que le maçon coulera. Le bilan porte donc aussi le prix, la hauteur
 * libre, les pièces à manier et ce que la charpente rend aux fondations.
 */
export interface Bilan {
  /** Ce qui empêche de construire l'état ; vide quand le reste a un sens. */
  readonly erreurs: readonly string[];
  readonly ossature: string;
  readonly trame: string;
  /** Profils et nuance des pièces qui font le tonnage. */
  readonly profils: readonly { readonly nom: string; readonly valeur: string }[];
  /** Point le plus bas de la structure de toiture (mm). */
  readonly hauteurLibre: number;
  readonly masseKg: number;
  readonly kgParM2: number;
  readonly pieces: number;
  readonly reperes: number;
  readonly boulons: number;
  readonly soudureM: number;
  readonly traitementM2: number;
  readonly tauxBarres: number;
  readonly tauxAssemblages: number;
  readonly enDefaut: number;
  readonly horsDomaine: boolean;
  readonly tombent: number;
  readonly horsCalcul: number;
  readonly appuis: Appuis;
  readonly prix: number;
  readonly prixParM2: number;
  readonly parLot: Readonly<Partial<Record<Lot, number>>>;
  readonly nonChiffres: readonly string[];
}

/** Sollicitations maximales d'un pied de portique (kN, kN·m). */
export interface Appuis {
  readonly compression: number;
  /** Soulèvement, en valeur absolue ; 0 si aucun pied ne se soulève. */
  readonly soulevement: number;
  readonly horizontal: number;
  readonly moment: number;
}

export function bilan(p: ProjectParams): Bilan {
  const erreurs = validateProject(p).filter((i) => i.level === 'erreur');
  if (erreurs.length > 0) return { ...VIDE, ossature: ossature(p), trame: trame(p), erreurs: erreurs.map((e) => e.message) };
  const model = buildProject(p);
  const bom = buildBom(p, model);
  const rapport = runChecks(p, model);
  const v = valoriser(bom, p.finition, p.prix);
  const { enDefaut, horsDomaine, tombent, horsCalcul } = resumerVerifications(rapport);
  const t = bom.totals;
  return {
    erreurs: [],
    ossature: ossature(p),
    trame: trame(p),
    profils: profils(p),
    hauteurLibre: hauteurLibre(model),
    masseKg: t.massSteel,
    kgParM2: t.kgPerM2,
    pieces: t.pieceCount,
    reperes: t.markCount,
    boulons: t.boltCount,
    soudureM: t.weldMetres,
    traitementM2: p.finition.type === 'brut' ? 0 : t.paintM2,
    tauxBarres: rapport.maxRatio,
    tauxAssemblages: Math.max(0, ...rapport.assemblages.map((a) => a.ratio)),
    enDefaut,
    horsDomaine,
    tombent,
    horsCalcul,
    appuis: appuis(rapport),
    prix: v.total,
    prixParM2: v.parM2,
    parLot: v.parLot,
    nonChiffres: v.nonChiffres,
  };
}

const VIDE: Bilan = {
  erreurs: [],
  ossature: '',
  trame: '',
  profils: [],
  hauteurLibre: 0,
  masseKg: 0,
  kgParM2: 0,
  pieces: 0,
  reperes: 0,
  boulons: 0,
  soudureM: 0,
  traitementM2: 0,
  tauxBarres: 0,
  tauxAssemblages: 0,
  enDefaut: 0,
  horsDomaine: false,
  tombent: 0,
  horsCalcul: 0,
  appuis: { compression: 0, soulevement: 0, horizontal: 0, moment: 0 },
  prix: 0,
  prixParM2: 0,
  parLot: {},
  nonChiffres: [],
};

const TREILLIS: Readonly<Record<ProjectParams['truss']['type'], string>> = {
  warren: 'Warren',
  pratt: 'Pratt',
  howe: 'Howe',
  polonceau: 'Polonceau',
};

/** « Portique à âme pleine, pieds articulés » ou « Ferme Warren, pieds encastrés ». */
export function ossature(p: ProjectParams): string {
  const pieds = p.frame.baseFixity === 'articule' ? 'pieds articulés' : 'pieds encastrés';
  return p.truss.enabled ? `Ferme ${TREILLIS[p.truss.type]}, ${pieds}` : `Portique à âme pleine, ${pieds}`;
}

/** « 5 travées de 6,00 m ». */
export function trame(p: ProjectParams): string {
  const n = p.grid.nBays;
  return `${n} travée${n > 1 ? 's' : ''} de ${decimal(p.grid.baySpacing / 1000, 2)} m`;
}

function profils(p: ProjectParams): Bilan['profils'] {
  const { frame: f, truss: t, secondary: s } = p;
  const out = [{ nom: 'Poteaux', valeur: `${f.columnProfile} ${f.grade}` }];
  if (t.enabled) {
    const x = t.doubleAngles && getProfile(t.topChordProfile).shape === 'L' ? '2 ' : '';
    out.push({ nom: 'Membrures', valeur: `${x}${t.topChordProfile} / ${x}${t.bottomChordProfile} ${t.grade}` });
    out.push({ nom: 'Treillis', valeur: `${x}${t.diagonalProfile} / ${x}${t.postProfile}` });
  } else out.push({ nom: 'Traverses', valeur: `${f.rafterProfile} ${f.grade}` });
  if (s.purlins.enabled) out.push({ nom: 'Pannes', valeur: `${s.purlins.profile} ${s.purlins.grade}` });
  if (s.rails.enabled) out.push({ nom: 'Lisses', valeur: `${s.rails.profile} ${s.rails.grade}` });
  return out;
}

/**
 * Point le plus bas de ce qui porte la toiture, entre les poteaux : sous le
 * jarret, sous la traverse ou sous l'entrait. C'est la hauteur qui dit si le
 * camion passe — et une ferme en prend plus qu'un portique.
 */
export function hauteurLibre(model: StructuralModel): number {
  const cotes = model.haunches.map((h) => contourJarret(h).bas.z);
  for (const m of model.members) {
    if (m.role !== 'traverse' && m.role !== 'membrure-inf') continue;
    const f = memberFrame(m);
    const contour = sectionOutline(getProfile(m.profileId), 1).outer;
    for (const bout of [m.start, m.end]) cotes.push(...contour.map((c) => sectionPointAt(f, bout, 0, c).z));
  }
  return cotes.length > 0 ? Math.min(...cotes) : 0;
}

function appuis(r: ChecksReport): Appuis {
  const max = (f: (x: ChecksReport['reactions'][number]) => number): number => Math.max(0, ...r.reactions.map(f));
  return {
    compression: max((x) => x.compression.fz),
    soulevement: max((x) => -x.soulevement.fz),
    horizontal: max((x) => Math.abs(x.horizontal.fy)),
    moment: max((x) => Math.abs(x.moment.m)),
  };
}
