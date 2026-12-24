import { getProfile } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import type { Member } from '../../geometry/member';
import { cross, dot, EX, EY, EZ, scale, v3, type Vec3 } from '../../math/vec3';
import { profilsDuPortique } from '../../model/frame';
import { buildingLength, frameStations } from '../../model/grid';
import {
  longueurFacade,
  refusOuverture,
  seChevauchent,
  type FaceOuverture,
  type Ouverture,
} from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { ailesBoulonnees } from '../../model/trusquinage';
import { barre } from './commun';
import { appuisDePignon, debordDesLisses } from './facades';
import { lissesCourantes, plafondDesLisses } from './niveaux';
import { sectionOutline } from '../../geometry/section';

/**
 * CHEVÊTRES D'OUVERTURE — ce qui borde le vide.
 *
 * ⚠ Percer une façade ne consiste pas à effacer des lisses : les lisses
 * interrompues doivent trouver un appui, et le bardage au-dessus de l'ouverture
 * doit être porté. D'où deux MONTANTS aux jambages et un LINTEAU en tête, plus
 * une traverse basse quand il y a une allège.
 *
 * ⚠⚠ LES MONTANTS MONTENT PLUS HAUT QUE LE LINTEAU, et ce n'est pas un excès de
 * matière. Un montant qui s'arrêterait au linteau serait une console encastrée
 * dans le sol : il reprendrait le vent des lisses coupées sans avoir d'appui en
 * tête. On le prolonge jusqu'à la première lisse CONTINUE au-dessus de
 * l'ouverture — celle-là passe au-dessus du vide, elle est tenue à ses deux
 * bouts par les poteaux, et c'est elle qui tient la tête du montant. Quand aucune
 * ne passe au-dessus, on en pose une dans la travée.
 *
 * ⚠⚠ L'ACIER BORDE LE VIDE, IL N'Y ENTRE PAS. L'axe des montants se posait sur les
 * bords demandés : un portail de 4 000 laissait 3 930 de passage, et sa menuiserie,
 * commandée à la cote du plan, n'entrait pas. La largeur et la hauteur d'une
 * ouverture sont celles du PASSAGE, entre faces d'acier.
 */

/** Jeu entre l'about d'une lisse et la rive du montant qui la reçoit, ou entre deux pièces posées l'une sur l'autre (mm). */
const JEU = 10;
/** Jeu du linteau et de la traverse basse à chaque bout : ils s'engagent entre des montants déjà fixés (mm). */
const JEU_DE_POSE = 5;
/** Hauteur de montant laissée au-dessus du linteau au plat de tête : 60 mm à souder, 5 mm de jeu (mm). */
const PRISE_DE_TETE = 65;

/**
 * Ce qu'occupe le chevêtre autour du vide (mm) : du centre de gravité de son profil à la
 * face tournée vers le vide — le dos d'un U —, et en tout.
 */
function encombrement(p: ProjectParams): { dos: number; largeur: number } {
  const ys = sectionOutline(getProfile(p.ouvertures.profile), 1).outer.map((q) => q.y);
  return { dos: -Math.min(...ys), largeur: Math.max(...ys) - Math.min(...ys) };
}

/**
 * L'ouverture rencontre-t-elle un poteau ou un potelet ?
 *
 * ⚠ Une ouverture se perce ENTRE les appuis du bardage. Posée devant un poteau,
 * le poteau restait dans le passage, et ses lisses comme le montant du chevêtre
 * se disputaient sa semelle. On garde aussi la place des attaches : le tronçon de
 * lisse entre le poteau et le montant doit pouvoir se boulonner à ses deux bouts.
 */
export function obstacleDOuverture(p: ProjectParams, o: Ouverture): string | null {
  const g = p.grid;
  const m = encombrement(p).largeur + JEU + MARGE_D_ATTACHE;
  const poteau = (pignon: boolean): Profile => getProfile(profilsDuPortique(p.frame, pignon).poteau);
  const obstacles: { s: number; demi: number; nom: string }[] = o.face.startsWith('pignon')
    ? [
        { s: 0, demi: poteau(true).h / 2, nom: 'poteau d’angle' },
        { s: g.span, demi: poteau(true).h / 2, nom: 'poteau d’angle' },
        ...appuisDePignon(p)
          .slice(1, -1)
          .map((y) => ({ s: y, demi: getProfile(p.secondary.gablePosts.profile).b / 2, nom: 'potelet' })),
      ]
    : frameStations(g).map((x, i) => ({ s: x, demi: poteau(i === 0 || i === g.nBays).b / 2, nom: `poteau de la file ${i + 1}` }));
  for (const ob of obstacles) {
    if (o.position - m < ob.s + ob.demi && o.position + o.largeur + m > ob.s - ob.demi) {
      return `rencontre le ${ob.nom} à ${(ob.s / 1000).toFixed(2).replace('.', ',')} m : décaler ou réduire l’ouverture`;
    }
  }
  const trop = (lisseReclamee(p, o) ?? 0) - plafondDesLisses(p, o.face, ...traveeDe(p, o), profilDeTete(p));
  return trop > 0
    ? `n’a pas la place de tenir ses montants en tête : réduire la hauteur de ${Math.ceil(trop / 10) * 10} mm`
    : null;
}

/** Place laissée entre un poteau et le montant voisin, pour les attaches de la lisse (mm). */
const MARGE_D_ATTACHE = 150;

/**
 * Deux ouvertures de la même façade trop proches pour que chacune ait ses
 * montants et, entre eux, un tronçon de lisse boulonnable — accolées, elles
 * posaient deux montants au même endroit.
 */
function tropProches(p: ProjectParams, a: Ouverture, b: Ouverture): boolean {
  if (a.face !== b.face) return false;
  const ecart = 2 * (encombrement(p).largeur + JEU) + MARGE_D_ATTACHE;
  return a.position < b.position + b.largeur + ecart && b.position < a.position + a.largeur + ecart;
}

/** Ouvertures effectivement posables, dans l'ordre donné. */
export function ouverturesValides(p: ProjectParams): Ouverture[] {
  const o = p.ouvertures;
  if (!o.enabled) return [];
  const gardees: Ouverture[] = [];
  for (const item of o.items) {
    if (refusOuverture(item, p.grid) !== null || obstacleDOuverture(p, item) !== null) continue;
    if (gardees.some((g) => seChevauchent(g, item) || tropProches(p, g, item))) continue;
    gardees.push(item);
  }
  return gardees;
}

/**
 * Ouvertures écartées, avec la raison.
 *
 * ⚠ Nommées, jamais tues. Une ouverture demandée qui n'apparaît nulle part —
 * ni sur le plan, ni dans un message — se découvre sur le chantier, quand le
 * bardage est posé plein là où le portail devait être.
 */
export function ouverturesRefusees(
  p: ProjectParams,
): { readonly ouverture: Ouverture; readonly raison: string }[] {
  if (!p.ouvertures.enabled) return [];
  const out: { ouverture: Ouverture; raison: string }[] = [];
  const gardees: Ouverture[] = [];
  for (const item of p.ouvertures.items) {
    const refus = refusOuverture(item, p.grid) ?? obstacleDOuverture(p, item);
    if (refus !== null) {
      out.push({ ouverture: item, raison: refus });
      continue;
    }
    const conflit = gardees.find((g) => seChevauchent(g, item));
    if (conflit) {
      out.push({ ouverture: item, raison: `chevauche l’ouverture ${conflit.id}` });
      continue;
    }
    const voisine = gardees.find((g) => tropProches(p, g, item));
    if (voisine) {
      out.push({
        ouverture: item,
        raison: `trop proche de l’ouverture ${voisine.id} : leurs montants et les attaches de lisse entre eux n’y tiennent pas`,
      });
      continue;
    }
    gardees.push(item);
  }
  return out;
}

/**
 * Intervalles de façade interrompus à une altitude donnée.
 *
 * ⚠ Une lisse que le linteau ou la traverse basse TOUCHERAIT est remplacée par
 * celui-ci, elle n'est pas conservée en plus : à 40 mm au-dessus d'un linteau, les
 * deux barres se traversaient — invisible en 3D, mais compté deux fois au débit.
 */
export function intervallesInterrompus(
  p: ProjectParams,
  face: FaceOuverture,
  z: number,
): [number, number][] {
  /*
   * ⚠ Les lisses s'arrêtent à la RIVE des montants, avec un jeu. Sous l'allège d'un
   * châssis et au-dessus du linteau, les montants passent : les lisses de ces niveaux
   * sont coupées autour d'eux.
   */
  const percees = ouverturesValides(p).filter((o) => o.face === face);
  if (percees.length === 0) return [];
  const { largeur } = encombrement(p);
  const autour = largeur + demiLargeur(p.secondary.rails.profile) + JEU;
  const out: [number, number][] = [];
  for (const o of percees) {
    const g = o.position;
    const d = o.position + o.largeur;
    const [rg, rd] = [g - largeur - JEU, d + largeur + JEU];
    const bas = o.allege > 0 ? o.allege - autour : -Infinity;
    if (z > bas && z < o.allege + o.hauteur + autour) out.push([rg, rd]);
    else if (z < niveauDAppui(p, o)) out.push([rg, g + JEU], [d - JEU, rd]);
  }
  return out;
}

/** Demi-encombrement d'un profil dans le plan de façade (mm), côté le plus large. */
export function demiLargeur(profil: string): number {
  return Math.max(...sectionOutline(getProfile(profil), 1).outer.map((q) => Math.abs(q.y)));
}

/**
 * Ce qui reste d'un segment une fois les intervalles retirés.
 *
 * ⚠ Un segment peut se retrouver COUPÉ EN DEUX, et les deux morceaux comptent.
 * Ne garder que le plus long — ou n'en garder aucun dès qu'il y a recoupement —
 * ferait disparaître du bardage à côté du portail.
 */
export function soustraire(
  a: number,
  b: number,
  trous: readonly [number, number][],
): [number, number][] {
  let morceaux: [number, number][] = [[Math.min(a, b), Math.max(a, b)]];
  for (const [t0, t1] of trous) {
    const suivant: [number, number][] = [];
    for (const [s0, s1] of morceaux) {
      if (t1 <= s0 || t0 >= s1) {
        suivant.push([s0, s1]);
        continue;
      }
      if (t0 > s0) suivant.push([s0, t0]);
      if (t1 < s1) suivant.push([t1, s1]);
    }
    morceaux = suivant;
  }
  // Un résidu de quelques millimètres n'est pas une lisse : on ne le débite pas.
  return morceaux.filter(([s0, s1]) => s1 - s0 > LONGUEUR_MINIMALE);
}

/** En deçà, le morceau de lisse restant ne se fabrique pas. */
const LONGUEUR_MINIMALE = 100;

/**
 * Profil des lisses de tête : celui du chevêtre, dès qu'il a une aile où se boulonner.
 *
 * ⚠ Une lisse de tête porte les deux montants en plus de son bardage. Du profil des autres,
 * elle ne se renforçait qu'en changeant toutes les lisses du bâtiment.
 */
export function profilDeTete(p: ProjectParams): string {
  const chevetre = p.ouvertures.profile;
  return ailesBoulonnees(getProfile(chevetre), p.connections.secondaryBolt).length > 0 ? chevetre : p.secondary.rails.profile;
}

/** Altitude la plus basse où une lisse laisse, au-dessus du linteau, de quoi souder un plat de tête (mm). */
function appuiMinimal(p: ProjectParams, o: Ouverture): number {
  return o.allege + o.hauteur + encombrement(p).largeur + PRISE_DE_TETE + JEU + demiLargeur(profilDeTete(p));
}

/** Niveau qu'une ouverture réclame à elle seule : `null` quand une lisse courante lui suffit. */
function lisseReclamee(p: ProjectParams, o: Ouverture): number | null {
  const mini = appuiMinimal(p, o);
  return lissesCourantes(p, o.face, ...traveeDe(p, o)).some((z) => z >= mini) ? null : Math.ceil(mini / 10) * 10;
}

/** Une lisse, et si elle tient la tête des montants d'une ouverture. */
export interface NiveauDeLisse {
  readonly z: number;
  readonly deTete: boolean;
}

/**
 * Lisses de la travée [a, b] d'une façade, du bas vers le haut : les courantes, et au besoin
 * celle qui tient la tête des montants.
 *
 * ⚠ Au-dessus de la dernière lisse, rien ne passait : les montants d'un portail de 5 m,
 * sous un égout de 6 m, montaient à 5,99 m et s'arrêtaient en l'air. L'ouverture reçoit
 * alors une lisse à elle ; une courante trop proche au-dessous lui cède la place.
 */
export function lissesDeTravee(p: ProjectParams, face: FaceOuverture, a: number, b: number): NiveauDeLisse[] {
  const siennes = ouverturesValides(p).filter((o) => o.face === face && o.position > a && o.position < b);
  const reclamees = siennes.flatMap((o) => lisseReclamee(p, o) ?? []);
  let niveaux = lissesCourantes(p, face, a, b);
  if (reclamees.length > 0) {
    const z = Math.max(...reclamees);
    const place = demiLargeur(p.secondary.rails.profile) + demiLargeur(profilDeTete(p)) + JEU;
    niveaux = [...niveaux.filter((n) => n <= z - place), z];
  }
  const deTete = new Set(siennes.map((o) => premierAuDessus(niveaux, appuiMinimal(p, o))));
  return niveaux.map((z) => ({ z, deTete: deTete.has(z) }));
}

const premierAuDessus = (niveaux: readonly number[], mini: number): number => Math.min(...niveaux.filter((z) => z >= mini));

/** Ce qui porte les lisses de part et d'autre d'une ouverture : deux poteaux ou deux potelets (mm). */
export function traveeDe(p: ProjectParams, o: Ouverture): [number, number] {
  const appuis = o.face.startsWith('long-pan') ? frameStations(p.grid) : appuisDePignon(p);
  return [Math.max(...appuis.filter((s) => s <= o.position)), Math.min(...appuis.filter((s) => s > o.position))];
}

/** Altitude de la lisse continue qui tient la tête des montants : la première qui en laisse la place. */
export function niveauDAppui(p: ProjectParams, o: Ouverture): number {
  const niveaux = lissesDeTravee(p, o.face, ...traveeDe(p, o)).map((n) => n.z);
  return premierAuDessus(niveaux, appuiMinimal(p, o));
}

/**
 * Repère d'une façade : où est son plan, et dans quelle direction court son
 * abscisse.
 *
 * ⚠ Le plan est celui des LISSES, débord compris, et non le nu du poteau. Un
 * chevêtre posé sur l'axe du poteau serait en retrait d'une demi-hauteur de
 * profil derrière les lisses qu'il doit recevoir. Une pièce d'un autre `profil`
 * s'y place par sa propre face d'appui.
 *
 * ⚠⚠ EXPORTÉ, parce que le DESSIN en a besoin autant que la construction : le
 * rectangle de l'ouverture tracé sur la façade doit tomber exactement sur les
 * montants qui le bordent. Recopier le calcul dans le module de dessin — ce que
 * j'ai failli faire — donnerait deux plans de façade qu'une modification de
 * profil suffirait à désaccorder, et le rectangle glisserait devant son chevêtre
 * sans que rien ne le signale.
 */
export function repereFacade(
  p: ProjectParams,
  face: FaceOuverture,
  profil = p.secondary.rails.profile,
  retourne = false,
): { point: (s: number, z: number) => Vec3; up: Vec3 } {
  const g = p.grid;
  const debord = debordDesLisses(p, face, profil, retourne);
  switch (face) {
    case 'long-pan-gauche':
      return { point: (s, z) => v3(s, -debord, z), up: EY };
    case 'long-pan-droit':
      return { point: (s, z) => v3(s, g.span + debord, z), up: EY };
    case 'pignon-ouest':
      return { point: (s, z) => v3(-debord, s, z), up: EX };
    case 'pignon-est':
      return { point: (s, z) => v3(buildingLength(g) + debord, s, z), up: EX };
  }
}

/** Montants, linteaux et traverses basses de toutes les ouvertures posables. */
export function buildOuvertures(p: ProjectParams, out: Member[]): void {
  const par = p.ouvertures;
  const percees = ouverturesValides(p);
  if (percees.length === 0) return;
  const { dos } = encombrement(p);
  for (const o of percees) {
    const lelong = o.face.startsWith('long-pan') ? EX : EY;
    /**
     * Pose une barre de [s0, z0] à [s1, z1], ses ailes vers `dehors` et son dos au vide :
     * une face plane où fixer la menuiserie et la tôle de tableau.
     */
    const poser = (id: string, bouts: readonly [[number, number], [number, number]], axe: Vec3, dehors: Vec3, position: string): void => {
      const haut = cross(axe, dehors);
      const droit = repereFacade(p, o.face, par.profile);
      const { point } = dot(haut, droit.up) > 0 ? droit : repereFacade(p, o.face, par.profile, true);
      const [a, b] = bouts;
      out.push(barre(`${o.id}-${id}`, 'chevetre', par.profile, par.grade, point(...a), point(...b), haut, `${position} — ${o.id}`));
    };
    const gauche = o.position;
    const droite = o.position + o.largeur;
    const tete = o.allege + o.hauteur;
    /*
     * MONTANTS : du sol jusque sous la lisse continue qui les tient, au jeu près.
     *
     * ⚠ Ils partent du SOL même pour un châssis en allège. Un montant suspendu
     * entre deux lisses tiendrait par ses seules attaches, et c'est le portail
     * de 4 m de large qui décide du dimensionnement, pas la fenêtre.
     */
    const sommet = Math.floor(niveauDAppui(p, o) - demiLargeur(profilDeTete(p)) - JEU);
    poser('MG', [[gauche - dos, 0], [gauche - dos, sommet]], EZ, scale(lelong, -1), 'montant gauche');
    poser('MD', [[droite + dos, 0], [droite + dos, sommet]], EZ, lelong, 'montant droit');

    // LINTEAU : il ferme l'ouverture en tête et porte le bardage au-dessus.
    const travers = (z: number): [[number, number], [number, number]] => [[gauche + JEU_DE_POSE, z], [droite - JEU_DE_POSE, z]];
    poser('LT', travers(tete + dos), lelong, EZ, 'linteau');

    // TRAVERSE BASSE : seulement s'il y a une allège, c'est-à-dire du bardage sous
    // l'ouverture à porter. Une porte descend au sol et n'en a pas.
    if (o.allege > 0) poser('TB', travers(o.allege - dos), lelong, scale(EZ, -1), 'traverse basse');
  }
}

/** Longueur de façade réellement bardée, ouvertures déduites (m²). */
export function surfaceOuvertures(p: ProjectParams): number {
  return ouverturesValides(p).reduce((s, o) => s + (o.largeur * o.hauteur) / 1e6, 0);
}

/** Longueur de la façade concernée, exposée pour la saisie et les contrôles. */
export { longueurFacade };
