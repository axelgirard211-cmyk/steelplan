import { decimal } from '../math/nombre';
import { ouverturesRefusees } from '../build/secondaire/refusDesOuvertures';
import { getProfile } from '../catalog/index';
import { dimensionner, type OptionsDimensionnement } from '../checks/dimensionner';
import { commeSurSesFiles } from '../edition3d/bloc';
import { accorderPignon } from '../model/frame';
import { buildingLength, ridgeY, leftSlopeRad } from '../model/grid';
import { LIBELLE_TYPE } from '../model/ouvertures';
import { PLAFONDS } from '../model/plafonds';
import type { ProjectParams } from '../model/project';
import { validateProject } from '../model/validate';

/**
 * VARIANTES PROPOSÉES — les questions que l'on se pose à chaque affaire.
 *
 * ⚠ Une variante ne se compare que DIMENSIONNÉE. Passer un portique en S355 en
 * gardant ses profils ne change pas un kilo ; poser une ferme avec les cornières
 * d'une autre portée compare un ouvrage à une ébauche. Chaque proposition part
 * donc d'un point de départ plausible, et le dimensionnement automatique en
 * règle profils et assemblages, comme il le ferait pour le projet en cours.
 *
 * La première, « au plus juste », ne change rien d'autre : sans elle, une ferme
 * optimisée battrait un portique surdimensionné, et l'on ne comparerait que des
 * marges.
 */
export type IdScenario = 'juste' | 'nuance' | 'ossature' | 'pieds' | 'pannes' | 'travees-moins' | 'travees-plus';

export interface Scenario {
  readonly id: IdScenario;
  /** Nom que prendra la variante. */
  readonly nom: string;
  /** Ce qu'elle change, et ce qu'il faut garder en tête en la comparant. */
  readonly description: string;
  /** Le projet avant dimensionnement. */
  readonly depart: ProjectParams;
  /** Pourquoi elle ne se propose pas ici ; vide quand elle est possible. */
  readonly empechement: string;
}

export function scenarios(p: ProjectParams): Scenario[] {
  const liste = [justesse(p), autreNuance(p), autreOssature(p), autresPieds(p), autresPannes(p), autreTrame(p, -1), autreTrame(p, 1)];
  return liste
    .filter((s): s is Omit<Scenario, 'empechement'> => s !== null)
    .map((s) => ({ ...s, empechement: empechement(p, s.depart) }));
}

/**
 * Pourquoi cette variante ne se propose pas, ou une chaîne vide.
 *
 * ⚠ Une ouverture qui tombe sur un poteau est ÉCARTÉE du modèle, avec un simple
 * avertissement. Sans ce contrôle, déplacer les portiques ferait disparaître un
 * portail, et la variante paraîtrait moins chère d'un portail.
 */
function empechement(p: ProjectParams, depart: ProjectParams): string {
  const erreur = validateProject(depart).find((i) => i.level === 'erreur');
  if (erreur) return erreur.message;
  const dejaRefusees = new Set(ouverturesRefusees(p).map((x) => x.ouverture.id));
  const perdue = ouverturesRefusees(depart).find((x) => !dejaRefusees.has(x.ouverture.id));
  return perdue ? `${LIBELLE_TYPE[perdue.ouverture.type]} ${perdue.ouverture.id} : ${perdue.raison}` : '';
}

export interface VarianteProposee {
  readonly projet: ProjectParams;
  /** Ce que le dimensionnement n'a pas su faire tenir. */
  readonly reserves: readonly string[];
}

/** Dimensionne une variante proposée. Quelques secondes : à lancer hors du fil de l'interface. */
export function proposer(
  p: ProjectParams,
  id: IdScenario,
  onProgres?: OptionsDimensionnement['onProgres'],
): VarianteProposee {
  return commeSurSesFiles(p, (q) => {
    const s = scenarios(q).find((x) => x.id === id);
    if (!s) throw new Error('Cette variante ne se propose pas sur ce projet.');
    if (s.empechement) throw new Error(s.empechement);
    const r = dimensionner(s.depart, { assemblages: true, ...(onProgres ? { onProgres } : {}) });
    return {
      projet: r.projet,
      reserves: [
        ...r.insuffisants.map((x) => `aucun profil du catalogue ne tient pour : ${x.toLowerCase()}`),
        ...(r.assemblages?.insolubles ?? []).map((x) => `${x.assemblage} à ${decimal(x.ratio, 2)} : ${x.conseil}`),
      ],
    };
  });
}

type Ebauche = Omit<Scenario, 'empechement'> | null;

/* ------------------------------------------------------------------ */

function justesse(p: ProjectParams): Ebauche {
  return {
    id: 'juste',
    nom: 'Au plus juste',
    description: 'Le même ouvrage, profils et assemblages réglés au plus léger qui tient. La base honnête de toute comparaison.',
    depart: p,
  };
}

function autreNuance(p: ProjectParams): Ebauche {
  const actuelle = p.truss.enabled ? p.truss.grade : p.frame.grade;
  const vers = actuelle === 'S235' ? 'S355' : 'S235';
  return {
    id: 'nuance',
    nom: `Ossature en ${vers}`,
    description:
      vers === 'S355'
        ? 'Poteaux et traverses ou fermes en S355. Le gain disparaît quand c’est la flèche qui commande.'
        : 'Poteaux et traverses ou fermes en S235, la nuance que tout négociant a sur parc.',
    depart: { ...p, frame: { ...p.frame, grade: vers }, truss: { ...p.truss, grade: vers } },
  };
}

function autreOssature(p: ProjectParams): Ebauche {
  return p.truss.enabled ? enPortique(p) : enFerme(p);
}

/**
 * Ferme Warren à montants, en cornières doubles.
 *
 * ⚠ Pieds ENCASTRÉS : la ferme ne s'attache aux poteaux que par son entrait et
 * n'oppose presque rien au déplacement en tête ; sur des rotules, l'ossature
 * serait un mécanisme.
 */
function enFerme(p: ProjectParams): Ebauche {
  const g = p.grid;
  const pas50 = (v: number): number => Math.round(v / 50) * 50;
  // Un quatorzième de la portée à l'appui, sans prendre plus de 40 % du poteau.
  const appui = Math.max(600, Math.min(pas50(g.span / 14), pas50(g.eaveHeight * 0.4)));
  // Une maille voisine de 1,90 m : au-delà, la membrure fléchit entre les nœuds.
  const panneaux = Math.min(PLAFONDS.panneaux, Math.max(4, 2 * Math.round(g.span / 1900 / 2)));
  return {
    id: 'ossature',
    nom: 'Ferme treillis',
    description:
      'Ferme Warren en doubles cornières sur poteaux encastrés. Moins d’acier, plus de pièces, moins de hauteur libre, et un moment à reprendre par les massifs.',
    depart: {
      ...p,
      frame: accorderPignon({ ...p.frame, enabled: false, baseFixity: 'encastre', columnProfile: 'HEA 200' }),
      truss: {
        ...p.truss,
        enabled: true,
        type: 'warren',
        warrenWithPosts: true,
        straightTie: true,
        doubleAngles: true,
        nPanels: panneaux,
        heightAtSupport: appui,
        heightAtRidge: Math.round(appui + ridgeY(g) * Math.tan(leftSlopeRad(g))),
        grade: p.frame.grade,
        topChordProfile: 'L 90x90x9',
        bottomChordProfile: 'L 90x90x9',
        diagonalProfile: 'L 70x70x7',
        postProfile: 'L 60x60x6',
      },
    },
  };
}

/** Portique à âme pleine et jarrets, pieds articulés : la solution courante. */
function enPortique(p: ProjectParams): Ebauche {
  const { span } = p.grid;
  // Un cinquantième de la portée : le profil dont part la recherche.
  const traverse = ['IPE 240', 'IPE 270', 'IPE 300', 'IPE 330', 'IPE 360', 'IPE 400', 'IPE 450', 'IPE 500', 'IPE 550', 'IPE 600'];
  const rafter = traverse.find((id) => getProfile(id).h >= span / 55) ?? 'IPE 600';
  const h = getProfile(rafter).h;
  return {
    id: 'ossature',
    nom: 'Portique à âme pleine',
    description: 'Portique à jarrets sur pieds articulés. Peu de pièces, toute la hauteur libre, des massifs légers ; davantage d’acier aux grandes portées.',
    depart: {
      ...p,
      truss: { ...p.truss, enabled: false },
      frame: {
        ...p.frame,
        enabled: true,
        grade: p.truss.grade,
        baseFixity: 'articule',
        columnProfile: rafter,
        rafterProfile: rafter,
        gableColumnProfile: rafter,
        gableRafterProfile: rafter,
        haunch: { enabled: true, length: Math.round((span * 0.08) / 100) * 100, depth: Math.round((h * 1.95) / 50) * 50 },
      },
    },
  };
}

/** Sous une ferme, les pieds restent encastrés : rien à comparer. */
function autresPieds(p: ProjectParams): Ebauche {
  if (!p.frame.enabled) return null;
  const encastrer = p.frame.baseFixity === 'articule';
  return {
    id: 'pieds',
    nom: encastrer ? 'Pieds encastrés' : 'Pieds articulés',
    description: encastrer
      ? 'Poteaux encastrés : une ossature plus légère et plus raide, mais des massifs qui reprennent un moment.'
      : 'Poteaux articulés : des massifs sans moment à reprendre, une ossature un peu plus lourde.',
    depart: { ...p, frame: { ...p.frame, baseFixity: encastrer ? 'encastre' : 'articule' } },
  };
}

function autresPannes(p: ProjectParams): Ebauche {
  const { purlins } = p.secondary;
  if (!purlins.enabled) return null;
  const enZ = getProfile(purlins.profile).shape !== 'Z';
  const pannes = enZ ? { profile: 'Z 200x2.0', grade: 'S355' as const } : { profile: 'IPE 140', grade: 'S235' as const };
  return {
    id: 'pannes',
    nom: enZ ? 'Pannes Z' : 'Pannes IPE',
    description: enZ
      ? 'Pannes Z formées à froid, livrées galvanisées, à longueur et percées. Les cotes du profileur retenu restent à reprendre avant commande.'
      : 'Pannes IPE laminées, sciées, percées et peintes à l’atelier.',
    depart: { ...p, secondary: { ...p.secondary, purlins: { ...purlins, ...pannes } } },
  };
}

/** Entraxes de portiques que l'on propose (mm) : au-delà, la panne commande ; en deçà, tout est portique. */
const ENTRAXE_MINI = 3500;
const ENTRAXE_MAXI = 8000;

/** Même longueur de bâtiment, une travée de plus ou de moins. */
function autreTrame(p: ProjectParams, delta: 1 | -1): Ebauche {
  const n = p.grid.nBays + delta;
  if (n < 1) return null;
  const entraxe = Math.round(buildingLength(p.grid) / n);
  if (entraxe < ENTRAXE_MINI || entraxe > ENTRAXE_MAXI) return null;
  const dernier = p.grid.nBays - 1;
  // Une travée contreventée « à la main » suit son rang ; la dernière reste la dernière.
  const replacer = <T extends { readonly bays: readonly number[] }>(s: T): T => ({
    ...s,
    bays: [...new Set(s.bays.map((b) => (b === dernier ? n - 1 : Math.min(b, n - 1))))],
  });
  const b = p.bracing;
  return {
    id: delta > 0 ? 'travees-plus' : 'travees-moins',
    nom: `${n} travée${n > 1 ? 's' : ''} de ${decimal(entraxe / 1000, 2)} m`,
    description:
      delta > 0
        ? 'La même longueur, portiques plus rapprochés : pannes et lisses plus légères, un portique et deux massifs de plus.'
        : 'La même longueur, portiques plus espacés : un portique et deux massifs de moins, pannes et lisses plus lourdes.',
    depart: {
      ...p,
      grid: { ...p.grid, nBays: n, baySpacing: entraxe },
      bracing: { ...b, roof: replacer(b.roof), wall: replacer(b.wall) },
    },
  };
}
