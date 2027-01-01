import { findProfile, getProfile } from '../catalog/index';
import { rad2deg } from '../math/tolerance';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../math/vec3';

/**
 * CONTOUR D'UN JARRET — l'unique définition de sa forme.
 *
 * ⚠ Elle était écrite quatre fois, et quatre fois différemment : la vue 3D
 * mesurait la hauteur perpendiculairement à la traverse, le détail et la coupe
 * verticalement, et la fiche de fabrication la faisait partir de l'AXE de la
 * traverse au lieu de sa semelle basse — une demi-hauteur de profil d'écart sur
 * le plan même d'après lequel on découpe la pièce.
 *
 * Le jarret est un triangle d'âme bordé d'une semelle sur l'hypoténuse :
 *  - `haut`   : racine, sous la semelle inférieure de la traverse ;
 *  - `bas`    : racine, au bas du renfort — `rootDepth` plus loin suivant `down` ;
 *  - `pointe` : extrémité, sous la semelle inférieure de la traverse.
 *
 * La racine suit `down` : verticale au genou, pour s'appliquer d'aplomb contre la
 * platine d'about. Perpendiculaire à la traverse, elle laissait un coin vide de
 * cinq centimètres au bas de la platine — là où le cordon devait être déposé.
 */
export interface ContourJarret {
  readonly haut: Vec3;
  readonly bas: Vec3;
  readonly pointe: Vec3;
}

/** Ce qui fait la forme d'un jarret, posé dans un modèle ou seulement saisi. */
export interface FormeDeJarret {
  /** Profil dans lequel il se découpe : celui de la traverse, sauf si la main en a choisi un autre. */
  readonly profileId: string;
  /** Racine et pointe, sur l'axe de la traverse. */
  readonly root: Vec3;
  readonly tip: Vec3;
  /** Direction de la racine, vers le bas. */
  readonly down: Vec3;
  /** Hauteur à la racine, sous la semelle basse de la traverse (mm). */
  readonly rootDepth: number;
  /** De l'axe de la traverse à sa semelle basse (mm) ; absent, le jarret sort du profil de sa traverse. */
  readonly sousAxe?: number;
}

export function contourJarret(h: FormeDeJarret): ContourJarret {
  const sousAxe = h.sousAxe ?? getProfile(h.profileId).h / 2;
  const ax = normalize(sub(h.tip, h.root));
  const down = normalize(h.down);
  // Normale de la traverse, vers le haut de sa section : la composante de −down
  // perpendiculaire à l'axe.
  const n = normalize(sub(scale(down, -1), scale(ax, dot(scale(down, -1), ax))));
  const cos = Math.max(0.2, -dot(down, n));
  const haut = add(h.root, scale(down, sousAxe / cos));
  return {
    haut,
    bas: add(haut, scale(down, h.rootDepth)),
    pointe: sub(h.tip, scale(n, sousAxe)),
  };
}

/** Épaisseur de sa semelle mesurée le long de la racine, qui la coupe de biais (mm). */
export function semelleALaRacine(h: FormeDeJarret): number {
  const p = getProfile(h.profileId);
  const c = contourJarret(h);
  const [racine, semelle] = [normalize(sub(c.haut, c.bas)), normalize(sub(c.pointe, c.bas))];
  return p.shape === 'I' ? p.tf / length(cross(racine, semelle)) : 0;
}

/** Longueur de la semelle du jarret, de la racine à la pointe (mm). */
export function longueurSemelleJarret(h: FormeDeJarret): number {
  const c = contourJarret(h);
  return length(sub(c.pointe, c.bas));
}

/**
 * LE JARRET COUCHÉ SUR SA SEMELLE, tel qu'on le trace sur le profil d'où il sort :
 * abscisses et hauteurs (mm) comptées depuis le bas de sa racine.
 */
export interface JarretCouche {
  /** Sa semelle, du bas de la racine à la pointe. */
  readonly semelle: number;
  /** Le haut de sa racine : `avance` le long de la semelle, `hauteur` au-dessus d'elle. */
  readonly avance: number;
  readonly hauteur: number;
  /** Ce qu'il occupe le long du profil. */
  readonly longueur: number;
}

export function jarretCouche(h: FormeDeJarret): JarretCouche {
  const { haut, bas, pointe } = contourJarret(h);
  const semelle = length(sub(pointe, bas));
  const racine = sub(haut, bas);
  const avance = dot(racine, scale(sub(pointe, bas), 1 / semelle));
  return {
    semelle,
    avance,
    hauteur: Math.sqrt(Math.max(0, dot(racine, racine) - avance * avance)),
    longueur: Math.max(semelle, avance) - Math.min(0, avance),
  };
}

/** Angles que font sa racine et sa rive d'âme avec sa semelle (degrés) : les deux coupes à tracer. */
export function anglesDuJarret(c: JarretCouche): { readonly racine: number; readonly pointe: number } {
  return {
    racine: rad2deg(Math.atan2(c.hauteur, c.avance)),
    pointe: rad2deg(Math.atan2(c.hauteur, c.semelle - c.avance)),
  };
}

/** Un jarret garde du profil une semelle et l'âme qui la borde : il ne se taille que dans un I. */
export const donneUnJarret = (profileId: string): boolean => findProfile(profileId)?.shape === 'I';

/**
 * Le jarret sort-il du profil de sa traverse ? Il en garde une semelle et ce qu'il y
 * a d'âme au-dessus d'elle, jusqu'à l'autre semelle.
 */
export function seDecoupeDansSonProfil(h: FormeDeJarret): boolean {
  return jarretCouche(h).hauteur <= hauteurOfferte(h.profileId) + 0.5;
}

/** Hauteur qu'un profil offre au jarret qu'on y découpe (mm). */
export function hauteurOfferte(profileId: string): number {
  const p = getProfile(profileId);
  return p.shape === 'I' ? p.h - p.tf : 0;
}
