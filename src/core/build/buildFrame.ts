import { getProfile } from '../catalog/index';
import { miterCut, squareCut, type CutPlane, type Member } from '../geometry/member';
import { profilsDuPortique } from '../model/frame';
import { frameStations, leftSlopeRad, rafterLength, ridgeHeight, ridgeY } from '../model/grid';
import type { ProjectParams } from '../model/project';
import type { CoteDeVersant } from '../model/versants';
import { add, cross, dot, normalize, scale, sub, v3, EX, EY, type Vec3 } from '../math/vec3';
import { consoleDeDebord, genou, pointDeRive, sousTraverse, type Genou } from './genou';
import { tieLevel, tieZ } from './buildTruss';
import { sousLEntrait } from './connections/platines';
import { positionDuRaccord } from './raccord';
import { riveDeToiture } from './secondaire/pannes';
import type { Haunch } from './types';

/**
 * Ossature principale : poteaux, traverses à âme pleine, jarrets.
 *
 * Conventions géométriques, valables pour tout le générateur :
 *  - la PORTÉE est mesurée d'axe de poteau à axe de poteau ;
 *  - la HAUTEUR À L'ÉGOUT est l'altitude du point de travail, c'est-à-dire
 *    l'intersection de l'axe du poteau et de l'axe de la traverse.
 * Ces deux conventions rendent la trame indépendante des profils choisis :
 * changer d'IPE ne déplace pas le bâtiment.
 *
 * ⚠ Les POTEAUX sont construits dans tous les cas, que la toiture soit portée
 * par des traverses à âme pleine ou par des fermes treillis : `frame.enabled`
 * ne commande que les traverses. Une ferme treillis repose forcément sur des
 * poteaux, et ce sont ceux décrits par `frame.columnProfile`.
 */

/** Vrai si le poteau est coiffé d'une ferme (appui simple) et non d'une traverse. */
function appuiTreillis(p: ProjectParams): boolean {
  return p.truss.enabled;
}

/** Profils de la file `i` : les pignons peuvent être allégés. */
const profilsFile = (p: ProjectParams, i: number): { readonly poteau: string; readonly traverse: string } =>
  profilsDuPortique(p, i === 0 || i === p.grid.nBays);

/**
 * Relèvement du portique de la file `i` (mm, vertical).
 *
 * ⚠ Un portique de pignon DISTINCT n'a pas la hauteur de traverse des autres.
 * Monté sur les mêmes points de travail, le dessus de sa traverse n'était pas
 * dans le plan des pannes : ses échantignolles flottaient au-dessus d'une
 * traverse plus basse, ou entraient dans une plus haute. On l'aligne DESSUS DE
 * TRAVERSE sur les portiques courants, comme on le fait en atelier : tout le
 * portique monte (ou descend) de la différence de demi-hauteurs.
 */
export function releveDuPortique(p: ProjectParams, i: number): number {
  if (!p.frame.enabled || appuiTreillis(p)) return 0;
  const traverse = profilsFile(p, i).traverse;
  if (traverse === p.frame.rafterProfile) return 0;
  const ecart = (getProfile(p.frame.rafterProfile).h - getProfile(traverse).h) / 2;
  return ecart / Math.cos(leftSlopeRad(p.grid));
}

/**
 * Altitude de tête des poteaux.
 *
 * Sous une traverse à âme pleine, c'est le point de travail, donc la hauteur à
 * l'égout. Sous une ferme treillis, c'est l'ENTRAIT qui repose sur la tête du
 * poteau : celui-ci est plus court de la hauteur de ferme à l'appui.
 */
function teteGauche(p: ProjectParams): number {
  const g = p.grid;
  return appuiTreillis(p) ? tieLevel(g, p.truss) : g.eaveHeight;
}

function teteDroite(p: ProjectParams): number {
  const g = p.grid;
  const base = g.roofType === 'monopente' ? ridgeHeight(g) : g.eaveHeight;
  /*
   * ⚠ Sous une ferme, l'altitude de l'ENTRAIT au droit du poteau. Sur une ferme
   * monopente l'entrait reste droit : le poteau haut montait à la hauteur de
   * l'égout haut moins la hauteur d'appui, en travers de l'entrait et de la
   * dernière diagonale.
   */
  return appuiTreillis(p) ? tieZ(g, p.truss, g.span) : base;
}

/* ------------------------------------------------------------------ */
/* Poteaux                                                             */
/* ------------------------------------------------------------------ */

export function buildColumns(p: ProjectParams): Member[] {
  const g = p.grid;
  const out: Member[] = [];
  const surTreillis = appuiTreillis(p);

  for (const [i, x] of frameStations(g).entries()) {
    const profil = profilsFile(p, i).poteau;
    const file = `file ${i + 1}`;
    const [teteG, teteD] = [teteDuPoteau(p, i, x, 'gauche'), teteDuPoteau(p, i, x, 'droite')];
    out.push(
      poteau(`${i}-PG`, profil, p, v3(x, 0, 0), teteG, surTreillis, `${file} — long pan gauche`, genouDuPoteau(p, i, x, 'gauche')),
      poteau(`${i}-PD`, profil, p, v3(x, g.span, 0), teteD, surTreillis, `${file} — long pan droit`, genouDuPoteau(p, i, x, 'droite')),
    );
  }
  return out;
}

type Cote = 'gauche' | 'droite';

/** Tête d'un poteau : le point de travail de la traverse, ou l'appui de la ferme. */
function teteDuPoteau(p: ProjectParams, i: number, x: number, cote: Cote): Vec3 {
  const releve = releveDuPortique(p, i);
  return cote === 'gauche' ? v3(x, 0, teteGauche(p) + releve) : v3(x, p.grid.span, teteDroite(p) + releve);
}

/** Genou d'un poteau, ou `null` quand aucune traverse à âme pleine ne s'y boulonne. */
function genouDuPoteau(p: ProjectParams, i: number, x: number, cote: Cote): Genou | null {
  if (!p.frame.enabled || appuiTreillis(p)) return null;
  const profils = profilsFile(p, i);
  return genou(p, teteDuPoteau(p, i, x, cote), directionsDeTraverse(p, x)[cote], profils.poteau, profils.traverse, sousTraverse(p, profils.traverse));
}

/**
 * Altitude du bas de la platine de genou d'un poteau de la file `i`, ou `null` sans genou : au-dessus,
 * rien d'autre ne se pose sur sa semelle intérieure.
 *
 * ⚠ Selon les RÉGLAGES, avant que la main ne passe : les pièces posées ensuite lisent `basDuGenou`.
 */
export function basDePlatineDeGenou(p: ProjectParams, i: number, cote: Cote): number | null {
  const x = frameStations(p.grid)[i];
  const platine = x === undefined ? undefined : genouDuPoteau(p, i, x, cote)?.platine;
  return platine ? platine.centre.z - platine.hauteur / 2 : null;
}

/**
 * Direction de la traverse depuis chaque genou, vers l'intérieur de la travée.
 * Bipente : vers le faîtage ; monopente : vers le genou opposé.
 */
function directionsDeTraverse(p: ProjectParams, x: number): { gauche: Vec3; droite: Vec3 } {
  const g = p.grid;
  const genouG = v3(x, 0, g.eaveHeight);
  if (g.roofType === 'monopente') {
    const genouD = v3(x, g.span, ridgeHeight(g));
    return { gauche: normalize(sub(genouD, genouG)), droite: normalize(sub(genouG, genouD)) };
  }
  const genouD = v3(x, g.span, g.eaveHeight);
  const faitage = v3(x, ridgeY(g), ridgeHeight(g));
  return { gauche: normalize(sub(faitage, genouG)), droite: normalize(sub(faitage, genouD)) };
}

/**
 * Poteau : coupe droite en pied ; en tête, coupe horizontale au ras du haut de
 * la platine de genou — le poteau MONTE jusqu'en tête et la traverse vient s'y
 * boulonner —, ou coupe droite si une ferme vient s'appuyer dessus.
 */
function poteau(
  id: string,
  profileId: string,
  p: ProjectParams,
  pied: Vec3,
  tete: Vec3,
  surTreillis: boolean,
  position: string,
  k: Genou | null,
): Member {
  const axe = normalize(sub(tete, pied));
  return {
    id,
    role: 'poteau',
    profileId,
    grade: p.frame.grade,
    start: pied,
    end: tete,
    // Section dressée dans le plan du portique : la hauteur du profil est
    // orientée selon Y, l'inertie forte travaille donc dans le portique.
    up: EY,
    mirrored: false,
    holes: [],
    notches: [],
    porteur: null,
    cutStart: squareCut(pied, axe, -1),
    // Le plan de coupe passe au-dessus du point de travail ; l'about `end`, lui,
    // reste au point de travail — c'est lui que lit le modèle de calcul. Sous
    // une ferme, il s'arrête sous l'entrait et sa platine de tête.
    cutEnd: surTreillis
      ? squareCut(sub(tete, scale(axe, sousLEntrait(p))), axe, 1)
      : (k?.coupePoteau ?? squareCut(tete, axe, 1)),
    mark: '',
    assemblage: '',
    position,
  };
}

/* ------------------------------------------------------------------ */
/* Traverses à âme pleine et jarrets                                   */
/* ------------------------------------------------------------------ */

export function buildSolidRafters(p: ProjectParams): { members: Member[]; haunches: Haunch[] } {
  const files = p.frame.enabled ? frameStations(p.grid).map((x, i) => traversesDeFile(p, x, i)) : [];
  return { members: files.flatMap((f) => f.members), haunches: files.flatMap((f) => f.haunches) };
}

/**
 * Les traverses de la file `i`, à l'abscisse `x`, avec leurs consoles et leurs jarrets.
 *
 * `joint` à faux les pose d'une pièce : la place du joint dépend de celle des potelets, qui se
 * règlent eux-mêmes sur la traverse.
 */
export function traversesDeFile(p: ProjectParams, x: number, i: number, joint = p.connections.splice.enabled): { members: Member[]; haunches: Haunch[] } {
  const members: Member[] = [];
  const haunches: Haunch[] = [];
  const poser = p.grid.roofType === 'monopente' ? monopente : bipente;
  poser(members, haunches, p, x, i, `file ${i + 1}`, profilsFile(p, i).traverse, joint);
  return { members, haunches };
}

function bipente(
  members: Member[],
  haunches: Haunch[],
  p: ProjectParams,
  x: number,
  i: number,
  file: string,
  profilTraverse: string,
  joint: boolean,
): void {
  const g = p.grid;
  const f = p.frame;
  const releve = releveDuPortique(p, i);
  const genouG = v3(x, 0, g.eaveHeight + releve);
  const genouD = v3(x, g.span, g.eaveHeight + releve);
  const faitage = v3(x, ridgeY(g), ridgeHeight(g) + releve);

  const rampantG = normalize(sub(faitage, genouG));
  const rampantD = normalize(sub(faitage, genouD));
  const faitageVersG = normalize(sub(genouG, faitage));
  const faitageVersD = normalize(sub(genouD, faitage));
  const profilPoteau = profilsFile(p, i).poteau;
  const sousJarret = sousTraverse(p, profilTraverse);
  const kneeG = genou(p, genouG, rampantG, profilPoteau, profilTraverse, sousJarret);
  const kneeD = genou(p, genouD, rampantD, profilPoteau, profilTraverse, sousJarret);

  /*
   * ⚠ Au faîtage, chaque traverse s'arrête à UNE ÉPAISSEUR DE PLATINE du point
   * de travail, comme au genou : les deux platines se plaquent l'une sur l'autre
   * dans le plan du faîtage. Coupées au point de travail, chacune portait sa
   * platine dans le métal de la traverse d'en face.
   */
  const coupeFaitageG = recul(miterCut(faitage, faitageVersG, faitageVersD), p.connections.ridge.thickness);
  const coupeFaitageD = recul(miterCut(faitage, faitageVersD, faitageVersG), p.connections.ridge.thickness);
  pousserTraverse(members, p, `${i}-TG`, profilTraverse, genouG, faitage, upRampant(rampantG), kneeG.coupeTraverse, coupeFaitageG, `${file} — versant gauche`, joint ? pointDuRaccord(p, 'gauche', genouG, rampantG) : null);
  pousserTraverse(members, p, `${i}-TD`, profilTraverse, faitage, genouD, upRampant(normalize(sub(genouD, faitage))), coupeFaitageD, kneeD.coupeTraverse, `${file} — versant droit`, joint ? pointDuRaccord(p, 'droite', genouD, rampantD) : null);

  /*
   * DÉBORD DE TOITURE À L'ÉGOUT : une CONSOLE, pièce distincte boulonnée sur la
   * semelle extérieure du poteau. La couverture seule ne se porte pas en
   * porte-à-faux ; mais prolonger la traverse au-delà du poteau, comme on le
   * faisait, l'empêchait de s'arrêter sur sa platine de genou.
   */
  poserConsole(members, p, i, file, 'G', genouG, rampantG, profilPoteau, profilTraverse);
  poserConsole(members, p, i, file, 'D', genouD, rampantD, profilPoteau, profilTraverse);

  const hTraverse = getProfile(profilTraverse).h;
  if (f.haunch.enabled) {
    haunches.push(
      jarret(`${i}-JG`, f.haunch.length, f.haunch.depth, hTraverse, profilTraverse, p, kneeG.racineJarret, rampantG, `${file} — jarret gauche`),
      jarret(`${i}-JD`, f.haunch.length, f.haunch.depth, hTraverse, profilTraverse, p, kneeD.racineJarret, rampantD, `${file} — jarret droit`),
    );
  }
  if (f.ridgeHaunch.enabled) {
    haunches.push(
      jarret(`${i}-JFG`, f.ridgeHaunch.length, f.ridgeHaunch.depth, hTraverse, profilTraverse, p, surLaCoupe(faitage, faitageVersG, coupeFaitageG), faitageVersG, `${file} — renfort faîtage gauche`, versLeBas(coupeFaitageG)),
      jarret(`${i}-JFD`, f.ridgeHaunch.length, f.ridgeHaunch.depth, hTraverse, profilTraverse, p, surLaCoupe(faitage, faitageVersD, coupeFaitageD), faitageVersD, `${file} — renfort faîtage droit`, versLeBas(coupeFaitageD)),
    );
  }
}

function monopente(
  members: Member[],
  haunches: Haunch[],
  p: ProjectParams,
  x: number,
  i: number,
  file: string,
  profilTraverse: string,
  joint: boolean,
): void {
  const g = p.grid;
  const f = p.frame;
  const releve = releveDuPortique(p, i);
  const genouG = v3(x, 0, g.eaveHeight + releve);
  const genouD = v3(x, g.span, ridgeHeight(g) + releve);
  const rampant = normalize(sub(genouD, genouG));
  const rampantInverse = normalize(sub(genouG, genouD));
  // Deux genoux, bas et haut : la traverse s'arrête sur une platine à chacun.
  const profilPoteau = profilsFile(p, i).poteau;
  const sousJarret = sousTraverse(p, profilTraverse);
  const kneeG = genou(p, genouG, rampant, profilPoteau, profilTraverse, sousJarret);
  const kneeD = genou(p, genouD, rampantInverse, profilPoteau, profilTraverse, sousJarret);
  // Le débord n'existe qu'à l'égout, côté bas : c'est là que la panne de rive est posée.
  poserConsole(members, p, i, file, 'G', genouG, rampant, profilPoteau, profilTraverse);

  pousserTraverse(members, p, `${i}-TR`, profilTraverse, genouG, genouD, upRampant(rampant), kneeG.coupeTraverse, kneeD.coupeTraverse, `${file} — versant`, joint ? pointDuRaccord(p, 'gauche', genouG, rampant) : null);

  if (f.haunch.enabled) {
    const h = getProfile(profilTraverse).h;
    haunches.push(
      jarret(`${i}-JG`, f.haunch.length, f.haunch.depth, h, profilTraverse, p, kneeG.racineJarret, rampant, `${file} — jarret bas`),
      jarret(`${i}-JD`, f.haunch.length, f.haunch.depth, h, profilTraverse, p, kneeD.racineJarret, rampantInverse, `${file} — jarret haut`),
    );
  }
}

/**
 * CONSOLE DE DÉBORD : une pièce distincte, boulonnée sur la semelle extérieure
 * du poteau. La couverture seule ne se porte pas en porte-à-faux ; mais
 * prolonger la traverse au-delà du poteau, comme on le faisait, l'empêchait de
 * s'arrêter sur sa platine de genou.
 */
function poserConsole(
  members: Member[],
  p: ProjectParams,
  i: number,
  file: string,
  cote: 'G' | 'D',
  travail: Vec3,
  versLeFaitage: Vec3,
  profilPoteau: string,
  profilTraverse: string,
): void {
  const debord = riveDeToiture(p).porteur;
  if (debord <= 0) return;
  const rive = pointDeRive(travail, versLeFaitage, debord);
  const versRive = normalize(sub(rive, travail));
  const c = consoleDeDebord(p, travail, versRive, profilPoteau, profilTraverse);
  members.push({
    id: `${i}-C${cote}`,
    role: 'console',
    profileId: profilTraverse,
    grade: p.frame.grade,
    start: travail,
    end: rive,
    // Même « haut » que la traverse qu'elle prolonge : la console part vers
    // l'extérieur, son axe est inversé, pas sa section.
    up: upRampant(versLeFaitage.y >= 0 ? versLeFaitage : scale(versLeFaitage, -1)),
    mirrored: false,
    holes: [],
    notches: [],
    porteur: null,
    cutStart: c.coupe,
    cutEnd: squareCut(rive, versRive, 1),
    mark: '',
    assemblage: '',
    position: `${file} — console de débord ${cote === 'G' ? 'gauche' : 'droite'}`,
  });
}

/** Le point de travail du joint d'une traverse livrée en deux tronçons. */
function pointDuRaccord(p: ProjectParams, cote: CoteDeVersant, egout: Vec3, versLeHaut: Vec3): Vec3 {
  return add(egout, scale(versLeHaut, positionDuRaccord(p, cote)));
}

/**
 * Pose une traverse — en une pièce, ou en deux tronçons, quand elle est trop longue pour le
 * camion ou pour le bain de galvanisation.
 *
 * Le joint est un point de travail comme un autre : les deux tronçons y sont sciés d'équerre,
 * chacun à une épaisseur de platine, comme au faîtage. ⚠ Le modèle de calcul lit les points de
 * travail : il voit donc une traverse continue, et le joint reçoit ses efforts.
 */
function pousserTraverse(
  members: Member[],
  p: ProjectParams,
  id: string,
  profileId: string,
  a: Vec3,
  b: Vec3,
  up: Vec3,
  cutA: ReturnType<typeof squareCut>,
  cutB: ReturnType<typeof squareCut>,
  position: string,
  joint: Vec3 | null,
): void {
  const commun = {
    role: 'traverse' as const,
    profileId,
    grade: p.frame.grade,
    up,
    mirrored: false,
    holes: [],
    notches: [],
    porteur: null,
    mark: '',
    assemblage: '',
  };

  if (!joint) {
    members.push({ ...commun, id, start: a, end: b, cutStart: cutA, cutEnd: cutB, position });
    return;
  }

  const axe = normalize(sub(b, a));
  const ep = p.connections.splice.thickness;
  // ⚠ La traverse de droite se dessine du faîtage à l'égout : son premier tronçon est celui du haut.
  const lieux = b.z >= a.z ? ['bas', 'haut'] : ['haut', 'bas'];
  members.push({
    ...commun,
    id: `${id}a`,
    start: a,
    end: joint,
    cutStart: cutA,
    cutEnd: recul(squareCut(joint, axe, 1), ep),
    position: `${position} (tronçon ${lieux[0]})`,
  });
  members.push({
    ...commun,
    id: `${id}b`,
    start: joint,
    end: b,
    cutStart: recul(squareCut(joint, axe, -1), ep),
    cutEnd: cutB,
    position: `${position} (tronçon ${lieux[1]})`,
  });
}

/**
 * Direction « haut de section » d'une traverse : perpendiculaire au rampant,
 * dans le plan du portique, tournée vers le ciel.
 */
export function upRampant(rampant: Vec3): Vec3 {
  return normalize(cross(EX, normalize(rampant)));
}

/** Plan de coupe ramené de `t` vers l'intérieur de la barre (sa normale sort de la barre). */
function recul(c: CutPlane, t: number): CutPlane {
  return { point: sub(c.point, scale(c.normal, t)), normal: c.normal };
}

/** Direction qui descend dans un plan de coupe d'about, sans quitter le plan du portique. */
function versLeBas(c: CutPlane): Vec3 {
  const d = v3(0, c.normal.z, -c.normal.y);
  return normalize(d.z <= 0 ? d : scale(d, -1));
}

/** Point où l'axe parti de `origine` selon `direction` rencontre le plan de coupe. */
function surLaCoupe(origine: Vec3, direction: Vec3, c: CutPlane): Vec3 {
  const d = normalize(direction);
  const k = dot(d, c.normal);
  return Math.abs(k) < 1e-9 ? origine : add(origine, scale(d, dot(sub(c.point, origine), c.normal) / k));
}

function jarret(
  id: string,
  longueur: number,
  hauteurTotale: number,
  hTraverse: number,
  profileId: string,
  p: ProjectParams,
  origine: Vec3,
  direction: Vec3,
  position: string,
  down = v3(0, 0, -1),
): Haunch {
  const d = normalize(direction);
  return {
    id,
    profileId,
    grade: p.frame.grade,
    root: origine,
    tip: v3(origine.x + d.x * longueur, origine.y + d.y * longueur, origine.z + d.z * longueur),
    /*
     * ⚠ La racine suit la PLATINE d'about, contre laquelle elle s'applique : d'aplomb au genou,
     * dans le plan bissecteur au faîtage. Perpendiculaire à la traverse, elle laissait un coin
     * vide au bas de la platine, à l'endroit même du cordon ; d'aplomb sous un faîtage qui
     * penche, elle s'en écartait de neuf centimètres.
     */
    down,
    rootDepth: hauteurTotale - hTraverse,
    // Rattaché à sa traverse par la géométrie, une fois tout le modèle construit.
    porteur: null,
    mark: '',
    position,
  };
}

/** Longueur théorique d'un versant, exposée pour les contrôles. */
export { rafterLength };
