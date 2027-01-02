import { getProfile } from '../catalog/index';
import { fibreAbscissa, memberFrame, squareCut, type Member } from '../geometry/member';
import { EX, EY, add, cross, defaultUp, distance, dot, length, normalize, scale, sub, v3, type Vec3 } from '../math/vec3';
import { bracedBays, type BracingSet } from '../model/bracing';
import { frameStations, ridgeHeight, roofNormal, roofZ } from '../model/grid';
import { noeudsDePoutreAuVent } from '../model/poutreAuVent';
import type { ProjectParams } from '../model/project';
import type { RetoucheDeBarre } from '../model/retouches3d';
import { cotesDeVersant } from '../model/versants';
import { releveDuPortique } from './buildFrame';
import { tieLevel, tieZ } from './buildTruss';
import { aboutDuTube, dispositionDAttache, type AttacheCV, type Disposition, type TypeDAppui } from './connections/contreventement';
import { niveauxSurFerme, tubeSansAttache } from './connections/contreventementFerme';
import { aboutScie, basDuGenou, jarretsParTraverse, type JarretsParTraverse } from './connections/liaisons';
import { reserveDeTete } from './connections/potelets';
import { replacer } from './retouches/barres';
import { deportDesPotelets, gablePostStations } from './secondaire/facades';
import type { Constat, Haunch } from './types';

/**
 * Contreventements.
 *
 * Ils ne portent pas la toiture : ils empêchent le bâtiment de se coucher.
 * Trois familles, dans trois plans différents :
 *  - la POUTRE AU VENT travaille dans le plan des versants et ramène le vent de
 *    pignon vers les long pans — en panneaux, de panne en panne, sur un grand versant ;
 *  - les PALÉES DE STABILITÉ travaillent dans le plan des façades long pan et
 *    descendent cet effort aux fondations ;
 *  - le CONTREVENTEMENT DE PIGNON raidit la façade pignon elle-même.
 *
 * Les diagonales sont coupées d'équerre : elles s'assemblent sur goussets, pas
 * en about.
 *
 * ⚠ Chaque maille est posée DANS LE PLAN DES AXES des pièces qu'elle relie —
 * poteaux, traverses, potelets —, ses deux brins de part et d'autre. Elle en
 * était écartée — sous les traverses, devant les poteaux, derrière les
 * potelets — pour dégager leur métal : mais un gousset ne se soude que sur une
 * face, et aucune ne se trouvait dans ces plans-là. Les diagonales ne pouvaient
 * s'attacher à rien, et l'effort qu'elles devaient conduire arrivait excentré,
 * tordant les poteaux. Dans le plan des axes, le gousset se soude sur l'âme, entre
 * les semelles, et l'effort passe par l'axe.
 *
 * L'ébout de chaque diagonale est celui que fixe son attache (voir
 * `connections/contreventement`) ; à défaut d'attache possible, la diagonale
 * s'arrête à la face de la pièce, et le rapport la nomme.
 */
export function buildBracing(
  p: ProjectParams,
  porteurs: readonly Member[] = [],
  haunches: readonly Haunch[] = [],
  suivre: SuiviDUnNoeud = enPlace,
): Contreventements {
  const ctx = contexte(p, porteurs, haunches, suivre);
  const g = p.grid;
  const stations = frameStations(g);
  const b = p.bracing;

  const [zTete, zTeteDroite] = tetesDePalee(p);

  /* --- Poutre au vent, dans le plan des versants --- */
  const niveaux = p.frame.enabled ? null : niveauxSurFerme(p);
  for (const t of bracedBays(b.roof, g.nBays)) {
    const x0 = stations[t] as number;
    const x1 = stations[t + 1] as number;
    for (const [k, cote] of cotesDeVersant(p).entries()) {
      const noeudsY = noeudsDePoutreAuVent(p, cote);
      const enPanneaux = noeudsY.length > 2;
      for (const [m, yHaut] of noeudsY.slice(1).entries()) {
        const yBas = noeudsY[m] as number;
        const bas0 = v3(x0, yBas, roofZ(g, yBas));
        const bas1 = v3(x1, yBas, roofZ(g, yBas));
        const haut0 = v3(x0, yHaut, roofZ(g, yHaut));
        const haut1 = v3(x1, yHaut, roofZ(g, yHaut));
        const nrm = roofNormal(g, (yBas + yHaut) / 2);
        croix(
          ctx,
          b.roof,
          // Entière, elle garde son nom : les retouches des projets enregistrés le retrouvent.
          enPanneaux ? `CVT-${t}-${k}-p${m + 1}` : `CVT-${t}-${k}`,
          bas0,
          haut1,
          bas1,
          haut0,
          `poutre au vent — travée ${t + 1}, versant ${k + 1}${enPanneaux ? `, panneau ${m + 1}` : ''}`,
          {
            normale: v3(0, nrm.y, nrm.z),
            ...(p.frame.enabled
              ? // Dans le plan des axes de traverses, attachée sur leur âme.
                { recul: getProfile(p.frame.rafterProfile).h / 2, decalage: nrm.z * plusHautDesDeux(p, t) }
              : tubeSansAttache(p, sub(haut1, bas0))),
            // Sur ferme : deux niveaux contre l'aile dressée de l'arbalétrier.
            niveaux: niveaux ? { d1: niveaux.dessus, d2: niveaux.dessous ?? niveaux.dessus } : undefined,
          },
        );
      }
    }
  }

  /* --- Palées de stabilité, dans le plan des long pans --- */
  for (const t of bracedBays(b.wall, g.nBays)) {
    const x0 = stations[t] as number;
    const x1 = stations[t + 1] as number;
    for (const [k, y, zT] of [
      [0, 0, zTete],
      [1, g.span, zTeteDroite],
    ] as const) {
      croix(
        ctx,
        b.wall,
        `CVP-${t}-${k}`,
        v3(x0, y, 0),
        v3(x1, y, zT),
        v3(x1, y, 0),
        v3(x0, y, zT),
        `palée de stabilité — travée ${t + 1}, long pan ${k === 0 ? 'gauche' : 'droit'}`,
        // Dans le plan des axes de poteaux, attachée sur leur âme.
        { normale: EY, recul: getProfile(p.frame.columnProfile).b / 2, decalage: 0 },
      );
    }
  }

  /*
   * --- Contreventement de pignon, dans le plan des pignons ---
   *
   * ⚠ Dans les MAILLES DE RIVE, entre le poteau d'angle et le premier potelet —
   * et non en une seule croix d'un angle à l'autre du pignon. Celle-ci donnait
   * des diagonales de 20,65 m sur un pignon de 20 m : un tube qui ne s'achète
   * pas d'une pièce (les tubes se livrent en 12 m), ne tient pas sur un plateau
   * de 13,60 m et fléchit sous son propre poids avant d'avoir rien tenu. Sans
   * potelet, il n'y a pas d'autre attache que les deux poteaux : on garde alors
   * la maille entière.
   */
  if (b.gable.enabled) {
    const L = stations[stations.length - 1] as number;
    const mailles = maillesDePignon(p);
    /*
     * Tête de maille : sous la traverse, au droit de chaque montant de la maille.
     * ⚠ Sous une FERME, c'est l'entrait qui coiffe le pignon et sur lequel les
     * potelets s'arrêtent, pas la toiture : la tête de maille visée sous le
     * rampant montait dans le treillis de la ferme de pignon.
     */
    const hTete = getProfile(p.truss.enabled ? p.truss.bottomChordProfile : p.frame.rafterProfile).h;
    const sousToiture = (y: number): number =>
      y <= 0
        ? zTete
        : y >= g.span
          ? zTeteDroite
          : (p.truss.enabled ? tieZ(g, p.truss, y) : roofZ(g, y)) - hTete / 2;
    // Dans l'axe des potelets, qui peuvent sortir de la file pour tenir leurs lisses.
    const deport = mailles.length > 1 ? deportDesPotelets(p) : 0;
    for (const [k, x] of [
      [0, 0 - deport],
      [1, L + deport],
    ] as const) {
      for (const [m, [ya, yb]] of mailles.entries()) {
        croix(
          ctx,
          b.gable,
          `CVG-${k}-${m}`,
          v3(x, ya, 0),
          v3(x, yb, sousToiture(yb)),
          v3(x, yb, 0),
          v3(x, ya, sousToiture(ya)),
          `contreventement de pignon ${k === 0 ? 'ouest' : 'est'}, maille ${m === 0 ? 'gauche' : 'droite'}`,
          // Dans le plan du pignon : sur l'âme des potelets, sur la semelle
          // intérieure du poteau d'angle — sous sa platine de genou.
          { normale: EX, recul: getProfile(p.frame.columnProfile).b / 2, decalage: 0 },
        );
      }
    }
  }

  return ctx;
}

/** Mailles contreventées d'un pignon, entre deux abscisses y : celles de rive, ou la seule s'il n'a pas de potelet. */
export function maillesDePignon(p: ProjectParams): [number, number][] {
  const potelets = p.secondary.gablePosts.enabled ? gablePostStations(p) : [];
  if (potelets.length === 0) return [[0, p.grid.span]];
  return [
    [0, potelets[0] as number],
    [potelets[potelets.length - 1] as number, p.grid.span],
  ];
}

/**
 * De combien monter la poutre au vent d'une travée pour qu'elle suive l'axe de la moins haute de
 * ses deux traverses (mm, vertical).
 *
 * ⚠ Une traverse de pignon plus basse est relevée pour aligner son dessus. Dans le plan des
 * traverses courantes, le tube passait sous son axe — à 150 mm d'un IPE 300 entre des IPE 600,
 * sous sa semelle — et rien ne l'y attachait. L'âme de la plus haute, elle, le reçoit partout.
 */
function plusHautDesDeux(p: ProjectParams, travee: number): number {
  return Math.max(0, releveDuPortique(p, travee), releveDuPortique(p, travee + 1));
}

/**
 * Niveau de tête des palées, long-pan de gauche puis de droite (mm).
 *
 * ⚠ Le niveau de tête est un POINT DE TRAVAIL, pas une face. Y mener les
 * palées les fait entrer dans la traverse — ou dans l'entrait d'une ferme —
 * d'une demi-hauteur de section. On descend donc sous la pièce qui coiffe le
 * poteau, ce qui est aussi l'endroit réel du gousset d'attache.
 */
export function tetesDePalee(p: ProjectParams): readonly [gauche: number, droite: number] {
  const g = p.grid;
  const hTete = getProfile(p.truss.enabled ? p.truss.bottomChordProfile : p.frame.rafterProfile).h;
  const gauche = (p.truss.enabled ? tieLevel(g, p.truss) : g.eaveHeight) - hTete / 2;
  // Sous une ferme, l'entrait au droit du poteau haut ; sous une traverse, l'égout haut.
  if (p.truss.enabled) return [gauche, tieZ(g, p.truss, g.span) - hTete / 2];
  return [gauche, g.roofType === 'monopente' ? gauche + (ridgeHeight(g) - g.eaveHeight) : gauche];
}

/** Les diagonales posées, et ce que leurs abouts demandent aux assemblages. */
export interface Contreventements {
  readonly members: Member[];
  readonly attaches: AttacheCV[];
  /** Toutes les diagonales que le projet demande, y compris celles que la main a retirées. */
  readonly noms: Set<string>;
  /** Leurs deux nœuds, là où les pièces qui les portent les ont menés : l'écart que la main leur donne se compte de là. */
  readonly noeuds: Map<string, readonly [Vec3, Vec3]>;
  readonly constats: Constat[];
}

/**
 * Où est passé un nœud de maille : son point de travail, sur l'axe d'une pièce
 * que la main a pu déplacer, changer de profil ou retirer. `vers` est la direction
 * de la diagonale, qui dit laquelle des pièces du nœud la porte.
 */
export type SuiviDUnNoeud = (q: Vec3, vers: Vec3) => NoeudSuivi;

interface NoeudSuivi {
  readonly point: Vec3;
  /** Ce qu'est devenue la pièce qui le porte. Effacée, elle le laisse où elle serait : le nœud n'a plus rien à recevoir. */
  readonly appui: 'en-place' | 'mene' | 'efface';
  /**
   * Où regarde maintenant une direction liée à la pièce. ⚠ La maille tourne avec
   * elle : gardée dans son ancien plan, une palée retournée d'équerre ne savait
   * plus de quel côté poser chacun de ses deux brins, et les croisait.
   */
  readonly direction: (d: Vec3) => Vec3;
}

export const enPlace: SuiviDUnNoeud = (q) => ({ point: q, appui: 'en-place', direction: (d) => d });

/** Ce que la pose d'une diagonale doit connaître du reste du modèle. */
interface Contexte extends Contreventements {
  readonly p: ProjectParams;
  /** Pièces sur lesquelles une diagonale peut s'attacher. */
  readonly porteurs: readonly Member[];
  readonly traverses: readonly Member[];
  readonly jarrets: JarretsParTraverse;
  readonly suivre: SuiviDUnNoeud;
}

const contexte = (p: ProjectParams, porteurs: readonly Member[], haunches: readonly Haunch[], suivre: SuiviDUnNoeud): Contexte => ({
  p,
  porteurs,
  traverses: porteurs.filter((m) => m.role === 'traverse'),
  jarrets: jarretsParTraverse(haunches, porteurs),
  suivre,
  members: [],
  attaches: [],
  noms: new Set(),
  noeuds: new Map(),
  constats: [],
});

/**
 * Diagonales AJOUTÉES à la main — tracées, ou recopiées d'une maille.
 *
 * Menée d'une pièce à l'autre, une telle diagonale reçoit les mêmes attaches que
 * celles du générateur : plat dans le tube fendu, gousset, deux boulons. Son axe
 * reste exactement celui que la main a tracé ; seuls ses abouts se retirent, de
 * ce que demandent les goussets. Un bout qui n'arrive sur rien reste où il est.
 */
export function accrocherLesDiagonales(p: ProjectParams, ajoutees: readonly Member[], porteurs: readonly Member[], haunches: readonly Haunch[]): { readonly members: Member[]; readonly attaches: AttacheCV[] } {
  const ctx = contexte(p, porteurs, haunches, enPlace);
  const members = ajoutees.map((m) => {
    if (m.role !== 'contreventement' || getProfile(m.profileId).shape !== 'CHS') return m;
    const axe = normalize(sub(m.end, m.start));
    const diametre = getProfile(m.profileId).h;
    // ⚠ Sciée près de son nœud, la grande moitié y retournait : le tronçon retiré se retrouvait en double.
    const debut = aboutScie(p, m.id, 'start') ? null : attacher(ctx, m.start, axe, null, 0, diametre, SOUPLE);
    const fin = aboutScie(p, m.id, 'end') ? null : attacher(ctx, m.end, scale(axe, -1), debut?.n ?? null, 0, diametre, SOUPLE);
    const n = debut?.n ?? fin?.n;
    if (!n) return m;
    // Deux goussets trop près l'un de l'autre ne laissent plus de tube entre eux.
    const [a, b] = [debut ? aboutDuTube(debut) : m.start, fin ? aboutDuTube(fin) : m.end];
    if (dot(sub(b, a), axe) < diametre) return m;
    if (debut) ctx.attaches.push({ tube: m.id, bout: 'start', disposition: debut });
    if (fin) ctx.attaches.push({ tube: m.id, bout: 'end', disposition: fin });
    return recouper(diagonale(m.profileId, m.grade, m.id, a, b, m.position, n), p.retouches3d.barres[m.id]);
  });
  return { members, attaches: ctx.attaches };
}

/** Comment la maille se pose dans l'espace, en plus de ses quatre sommets. */
interface PoseCroix {
  /** Normale au plan de la maille : c'est selon elle que les brins s'écartent. */
  readonly normale: Vec3;
  /** Ébout : de combien chaque brin s'arrête AVANT le point de travail (mm). */
  readonly recul: number;
  /** Décalage du plan entier, pour dégager ce qui s'y trouve déjà (mm). */
  readonly decalage?: number;
  /** Décalages imposés aux deux brins, quand la pièce porteuse fixe leurs niveaux (mm). */
  readonly niveaux?: { readonly d1: number; readonly d2: number } | undefined;
}

/**
 * Pose la maille de contreventement selon la forme demandée.
 * `a0→a1` et `b0→b1` sont les deux diagonales de la croix ; les quatre sommets
 * sont des points de travail, sur les axes des pièces porteuses.
 */
function croix(
  ctx: Contexte,
  set: BracingSet,
  id: string,
  a0: Vec3,
  a1: Vec3,
  b0: Vec3,
  b1: Vec3,
  position: string,
  pose: PoseCroix,
): void {
  if (!set.enabled) return;

  /*
   * ⚠ Une diagonale s'arrête à la FACE de la pièce qu'elle rejoint, pas sur son
   * axe. Les quatre sommets d'une maille sont des points de travail — l'axe du
   * poteau, l'axe de la traverse — et y mener le métal fait entrer la diagonale
   * DANS la pièce sur une demi-hauteur de section. C'est l'éboutage, et il vaut
   * pour tout le contreventement.
   */
  const n = normale(pose.normale);
  const d = pose.decalage ?? 0;

  if (set.shape === 'k') {
    /*
     * Palée en K : les deux brins partent du pied et de la tête d'un montant —
     * a0 et b1 — et se rejoignent à mi-hauteur du montant opposé, entre a1 et b0.
     * Le milieu de la maille, contre le premier montant, reste libre.
     *
     * ⚠ Ils se rejoignaient au milieu de la DIAGONALE b0→b1, c'est-à-dire au
     * centre de la maille, en l'air : aucun gousset ne pouvait y être soudé, et
     * deux barres articulées sur un nœud libre ne contreventent rien.
     */
    const milieu = v3((a1.x + b0.x) / 2, (a1.y + b0.y) / 2, (a1.z + b0.z) / 2);
    const dk = pose.niveaux?.d1 ?? d;
    poser(ctx, set, `${id}-k1`, a0, milieu, `${position} (K, brin bas)`, pose.recul, n, dk);
    poser(ctx, set, `${id}-k2`, b1, milieu, `${position} (K, brin haut)`, pose.recul, n, dk);
    return;
  }

  /*
   * ⚠ Les deux brins d'une croix de Saint-André ne sont PAS coplanaires. Ils se
   * boulonnent de part et d'autre du gousset de croisement, décalés d'une
   * épaisseur de barre. Les poser dans le même plan les fait se traverser en leur
   * milieu — ce qui est impossible à monter, et se voit immédiatement en 3D.
   */
  const ecart = set.shape === 'croix' ? getProfile(set.profile).h / 2 + 5 : 0;
  const d1 = pose.niveaux?.d1 ?? d + ecart;
  const d2 = pose.niveaux?.d2 ?? d - ecart;
  poser(ctx, set, `${id}-d1`, a0, a1, `${position} (diagonale montante)`, pose.recul, n, d1);
  if (set.shape === 'croix') {
    poser(ctx, set, `${id}-d2`, b0, b1, `${position} (diagonale descendante)`, pose.recul, n, d2);
  }
}

/**
 * Pose une diagonale entre deux points de travail, décalée de `decalage` selon
 * la normale de la maille, et éboutée par ses attaches.
 */
function poser(
  ctx: Contexte,
  set: BracingSet,
  id: string,
  a: Vec3,
  b: Vec3,
  position: string,
  recul: number,
  n0: Vec3,
  decalage: number,
): void {
  ctx.noms.add(id);
  const r = ctx.p.retouches3d.barres[id];
  if (r?.efface) return;
  const profil = r?.profil ?? set.profile;
  const [na, nb] = [ctx.suivre(a, sub(b, a)), ctx.suivre(b, sub(a, b))];
  ctx.noeuds.set(id, [na.point, nb.point]);
  const [tenuA, tenuB] = [na.appui !== 'efface', nb.appui !== 'efface'];
  const n = (tenuB && !tenuA ? nb : na).direction(n0);
  const entre = (pose?: Pose): DiagonalePosee => mener(ctx, profil, na.point, nb.point, recul, n, decalage, pose);
  const exacte = entre();
  /*
   * ⚠ Un poteau que la main avance de trente centimètres biaise ses diagonales, à leurs DEUX bouts :
   * elles perdaient aussi le gousset du poteau d'en face, qui n'avait pas bougé, et rien ne le
   * disait. Il les rattrape, comme celui d'une diagonale tracée à la main.
   */
  const bougee = na.appui !== 'en-place' || nb.appui !== 'en-place';
  const souple = bougee && ((tenuA && !exacte.debut.attache) || (tenuB && !exacte.fin.attache)) ? entre(SOUPLE) : exacte;
  const posee = { debut: exacte.debut.attache || !tenuA ? exacte.debut : souple.debut, fin: exacte.fin.attache || !tenuB ? exacte.fin : souple.fin };
  const finale = r ? menerALaMain(ctx, r, profil, posee, recul, n, decalage) : posee;
  const touche = bougee || r?.debut !== undefined || r?.fin !== undefined;
  for (const [bout, d] of [
    ['start', finale.debut.attache],
    ['end', finale.fin.attache],
  ] as const) {
    if (d) ctx.attaches.push({ tube: id, bout, disposition: d });
    else if (touche) {
      const ou = bout === 'start' ? 'son origine' : 'son extrémité';
      ctx.constats.push({ piece: id, nature: 'volante', message: `La diagonale (${position}) n’arrive plus sur une pièce à ${ou} : elle n’y a ni gousset ni boulon.` });
    }
  }
  ctx.members.push(recouper(diagonale(profil, r?.nuance ?? ctx.p.bracing.grade, id, finale.debut.about, finale.fin.about, position, n), r));
}

/** Le tube scié là où la main l'a voulu : son plat, lui, ne bouge pas. */
const recouper = (m: Member, r: RetoucheDeBarre | undefined): Member =>
  r?.coupeDebut || r?.coupeFin ? replacer(m, {}, { ...(r.coupeDebut ? { start: r.coupeDebut } : {}), ...(r.coupeFin ? { end: r.coupeFin } : {}) }) : m;

/** Ce qu'un gousset peut rattraper, entre le plan de la maille et l'axe de sa traverse (mm). */
const ECART_DE_PIGNON = 100;

/** Un bout de diagonale : son nœud, son about et l'attache qui les relie. */
interface BoutPose {
  readonly noeud: Vec3;
  readonly about: Vec3;
  readonly attache: Disposition | null;
}

interface DiagonalePosee {
  readonly debut: BoutPose;
  readonly fin: BoutPose;
}

/** Diagonale entre deux points de travail, éboutée par ses attaches. */
function mener(ctx: Contexte, profil: string, a: Vec3, b: Vec3, recul: number, n: Vec3, decalage: number, pose = EXACTE): DiagonalePosee {
  const axe = normalize(sub(b, a));
  const longueur = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const diametre = getProfile(profil).h;
  const bout = (w: Vec3, dir: Vec3): BoutPose => {
    const d = attacher(ctx, w, dir, n, decalage, diametre, pose);
    if (d) return { noeud: w, about: aboutDuTube(d), attache: d };
    // Un ébout ne peut pas dévorer la barre : sur une maille très courte, on se
    // contente de ce que la géométrie permet.
    const r = Math.min(recul, longueur / 3);
    return { noeud: w, about: add(add(w, scale(n, decalage)), scale(dir, r)), attache: null };
  };
  return { debut: bout(a, axe), fin: bout(b, scale(axe, -1)) };
}

/**
 * La même, ses bouts déplacés à la main.
 *
 * Mené sur une autre pièce, un bout y retrouve gousset, plat et boulons : c'est
 * son NŒUD que la main déplace. Mené en l'air — ou sur une pièce qui ne peut
 * recevoir de gousset —, il s'arrête exactement là où on l'a mis : c'est alors
 * son about.
 */
function menerALaMain(ctx: Contexte, r: RetoucheDeBarre, profil: string, posee: DiagonalePosee, recul: number, n: Vec3, decalage: number): DiagonalePosee {
  if (!r.debut && !r.fin) return posee;
  const a = add(posee.debut.noeud, r.debut ?? NUL);
  const b = add(posee.fin.noeud, r.fin ?? NUL);
  if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < 1) return posee;
  const menee = mener(ctx, profil, a, b, recul, n, decalage, SOUPLE);
  const libre = (bout: BoutPose, avant: BoutPose, delta: Vec3 | undefined): BoutPose =>
    bout.attache || !delta ? bout : { ...bout, about: add(avant.about, delta) };
  return { debut: libre(menee.debut, posee.debut, r.debut), fin: libre(menee.fin, posee.fin, r.fin) };
}

const NUL: Vec3 = v3(0, 0, 0);

/**
 * Dépassement permis d'un nœud au-delà du bout de la pièce qui le reçoit (mm) : la tête de maille
 * d'un pignon est sous la traverse, un peu au-dessus du potelet qui s'arrête avant elle.
 */
const MARGE_DE_NOEUD = 300;

/** Pièces qui reçoivent un gousset de contreventement. */
const APPUIS: readonly Member['role'][] = ['poteau', 'traverse', 'potelet', 'membrure-sup'];

/**
 * Ce qu'on admet entre une diagonale et la pièce qui la reçoit.
 *
 * Le générateur pose ses nœuds exactement sur les axes. La main, elle, mène une
 * diagonale jusqu'à la semelle du poteau aussi bien que jusqu'à son axe, et la
 * décale entre les semelles : c'est le même assemblage, et il se pose de même.
 */
type Pose = 'exacte' | 'souple';
const EXACTE: Pose = 'exacte';
const SOUPLE: Pose = 'souple';

/**
 * L'attache d'un about sur la pièce dont l'axe passe par son point de travail —
 * la première qui peut la recevoir. Au faîtage, les deux traverses y passent ;
 * seule celle dont le métal est du côté du tube convient.
 *
 * Menée à la main, une diagonale passe souvent à portée de plusieurs pièces — le
 * potelet et la traverse qui le coiffe : c'est la plus proche du bout tracé.
 *
 * @param n normale au plan de la maille, ou `null` si la diagonale n'en a pas
 */
function attacher(
  ctx: Contexte,
  w0: Vec3,
  dir: Vec3,
  n0: Vec3 | null,
  decalage: number,
  diametre: number,
  pose: Pose,
): Disposition | null {
  let mieux: Disposition | null = null;
  let dMin = Infinity;
  for (const m of ctx.porteurs) {
    if (!APPUIS.includes(m.role)) continue;
    const f = memberFrame(m);
    const n = planDeLAttache(f.ax, dir, n0);
    if (!n) continue;
    const w = pose === SOUPLE ? auDroitDeLAxe(ctx, w0, dir, n, m) : w0;
    if (!w) continue;
    const r = sub(w, m.start);
    /*
     * ⚠ Le nœud doit être SUR la pièce, pas sur le prolongement de son axe : le
     * tronçon bas d'une traverse en deux tronçons « passait » par le faîtage, et le
     * tube s'arrêtait à mi-travée sur un gousset soudé dans le vide. De deux tronçons
     * alignés, c'est celui qui porte vraiment le nœud, même à quelques centimètres du
     * joint : ce qui dépasse du bout compte dans l'éloignement.
     */
    const s = dot(r, f.ax);
    const depasse = Math.max(0, -s, s - distance(m.start, m.end));
    const loin = distance(w, w0) + depasse;
    if (depasse > MARGE_DE_NOEUD || loin > dMin - 0.01) continue;
    const horsAxe = sub(r, scale(f.ax, s));
    const ecart = Math.hypot(horsAxe.x, horsAxe.y, horsAxe.z);
    let travail = w;
    let decalageEffectif = decalage;
    if (m.role === 'membrure-sup') {
      /*
       * Cornière d'une paire : son axe est hors du plan de la ferme, décalé du
       * gousset de nœud. On retient celle du côté du tube, et l'attache se cote
       * depuis son axe.
       */
      const pr = getProfile(m.profileId);
      if (pr.shape !== 'L') continue;
      // Tracé à la main, le tube est déjà à son niveau : au-dessus ou au-dessous de l'axe.
      const selonN = pose === SOUPLE ? dot(horsAxe, n) : 0;
      const enLargeur = length(sub(horsAxe, scale(n, selonN)));
      if (Math.abs(enLargeur - horsDuPlan(ctx, pr.cy)) > 1 || Math.abs(selonN) > pr.h || dot(horsAxe, dir) > 0) continue;
      travail = sub(w, horsAxe);
      decalageEffectif = decalage + selonN;
    } else if (ecart > 1) {
      /*
       * Traverse d'un portique de pignon RELEVÉ pour aligner son dessus : le nœud
       * de la maille est sous son axe, selon la normale de la maille. Le tube
       * garde son plan ; l'attache se cote depuis l'axe, décalée d'autant. De même
       * sur un poteau d'angle, quand les potelets sortent de sa file.
       */
      const selonN = dot(horsAxe, n);
      const reste = sub(horsAxe, scale(n, selonN));
      // Une traverse, ou l'angle d'un pignon, reçoit la maille où que passe son plan entre ses
      // semelles ; à la main, toute pièce — que ce soit son nœud ou le tube qui y arrive.
      const deSaFile = m.role === 'traverse' || (m.role === 'poteau' && Math.abs(dot(n, f.ay)) > 0.999);
      const admis = pose === SOUPLE ? Math.max(entreSemelles(m, n), m.role === 'traverse' ? ECART_DE_PIGNON + diametre / 2 + 5 : 0) : deSaFile ? Infinity : 0;
      if (Math.hypot(reste.x, reste.y, reste.z) > 1 || Math.min(Math.abs(selonN), Math.abs(decalage + selonN)) > admis) continue;
      travail = sub(w, horsAxe);
      decalageEffectif = decalage + selonN;
    }
    const d = dispositionDAttache(ctx.p, m, travail, dir, n, decalageEffectif, diametre, plafondDe(ctx, m), pose === SOUPLE ? BIAIS_SOUPLE : undefined);
    if (d) [mieux, dMin] = [d, loin];
    // Le nœud est sur elle : aucune autre n'en sera plus près.
    if (d && loin < 0.01) return d;
  }
  return mieux;
}

/** De l'axe d'une cornière d'arbalétrier au plan de sa ferme (mm). */
const horsDuPlan = ({ p }: Contexte, cy: number): number => cy + p.connections.gusset.thickness / 2;

/** Biais admis entre le gousset et les semelles (ou l'âme) de sa pièce, quand la main a mené la diagonale : 10°. */
const BIAIS_SOUPLE = Math.cos((10 * Math.PI) / 180);

/**
 * Plan du gousset d'un about : celui de la maille, tant que la diagonale et sa
 * pièce y sont toutes deux. Une pièce relevée ou inclinée à la main les en sort :
 * le gousset se pose alors dans le plan que les deux font ensemble.
 */
function planDeLAttache(axeAppui: Vec3, dir: Vec3, n: Vec3 | null): Vec3 | null {
  if (n && Math.abs(dot(dir, n)) <= 1e-6 && Math.abs(dot(axeAppui, n)) <= 1e-6) return n;
  const c = cross(axeAppui, dir);
  const l = Math.hypot(c.x, c.y, c.z);
  // Presque parallèle à la pièce : aucune place pour un gousset.
  if (l < 0.15) return null;
  const signe = n ? dot(c, n) : c.x + c.y + c.z;
  return scale(c, (signe >= 0 ? 1 : -1) / l);
}

/**
 * Où la diagonale passe au droit de l'axe de la pièce — du plan de la ferme pour
 * un arbalétrier —, si c'est près du bout que la main lui a donné.
 */
function auDroitDeLAxe(ctx: Contexte, w: Vec3, dir: Vec3, n: Vec3, m: Member): Vec3 | null {
  const { ax, ay } = memberFrame(m);
  const pr = getProfile(m.profileId);
  const ferme = m.role === 'membrure-sup' && pr.shape === 'L';
  const ecart = ferme ? horsDuPlan(ctx, pr.cy) : 0;
  const e2 = ferme ? ay : cross(n, ax);
  const k = -(dot(sub(w, m.start), e2) + ecart) / dot(dir, e2);
  return Number.isFinite(k) && Math.abs(k) <= pr.h + 50 + ecart ? add(w, scale(dir, k)) : null;
}

/** Jusqu'où un gousset peut s'écarter de l'axe de sa pièce sans toucher une semelle, ou en dépasser (mm). */
function entreSemelles(m: Member, n: Vec3): number {
  const pr = getProfile(m.profileId);
  if (pr.shape !== 'I') return 0;
  return Math.abs(dot(n, memberFrame(m).az)) > 0.7 ? pr.h / 2 - pr.tf - pr.r - 15 : pr.b / 2 - 15;
}

/**
 * Altitude que les tôles d'attache ne doivent pas dépasser sur une pièce :
 *  - sur la SEMELLE d'un poteau de portique, le bas de sa platine de genou,
 *    plaquée sur cette même face ;
 *  - sur un potelet, la réserve de son attache de tête — boulons et écrous.
 */
function plafondDe({ p, traverses, jarrets }: Contexte, m: Member): ((type: TypeDAppui) => number | undefined) | undefined {
  if (m.role === 'potelet') {
    const f = memberFrame(m);
    const haut = m.start.z + f.ax.z * fibreAbscissa(f, m.start, m.cutEnd, { y: 0, z: 0 });
    const plafond = p.frame.enabled && !p.truss.enabled ? haut - reserveDeTete(p) : undefined;
    return () => plafond;
  }
  if (m.role !== 'poteau') return undefined;
  const genou = basDuGenou(p, m, traverses, jarrets) ?? undefined;
  return (type) => (type === 'semelle' ? genou : undefined);
}

/** Vecteur unitaire, ou l'axe Z si la direction fournie est dégénérée. */
function normale(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z);
  return l < 1e-9 ? v3(0, 0, 1) : v3(v.x / l, v.y / l, v.z / l);
}

function diagonale(
  profileId: string,
  grade: Member['grade'],
  id: string,
  a: Vec3,
  b: Vec3,
  position: string,
  normaleMaille: Vec3,
): Member {
  const axe = normalize(sub(b, a));
  /*
   * Orientée DANS le plan de la maille, perpendiculairement au tube : c'est le
   * plan de ses plats d'about. Le tube, de révolution, n'en est pas changé —
   * mais sa vue de face montre alors ses plats de face, perçages compris, au
   * lieu d'un biais quelconque.
   */
  const dansLaMaille = cross(normaleMaille, axe);
  return {
    id,
    role: 'contreventement',
    profileId,
    grade,
    start: a,
    end: b,
    up: Math.hypot(dansLaMaille.x, dansLaMaille.y, dansLaMaille.z) > 1e-6 ? normalize(dansLaMaille) : defaultUp(axe),
    mirrored: false,
    holes: [],
    notches: [],
    porteur: null,
    cutStart: squareCut(a, axe, -1),
    cutEnd: squareCut(b, axe, 1),
    mark: '',
    assemblage: '',
    position,
  };
}
