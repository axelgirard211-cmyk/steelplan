import { GRADE_IDS } from '../catalog/grades';
import type { SteelGradeId } from '../catalog/types';
import type { PlateKind } from '../build/types';
import { LIBELLE_TOLE } from '../build/types';
import { coupePossible, type Bout, type CoupeDAbout } from '../geometry/coupeDAbout';
import type { Oblong } from '../geometry/holes';
import type { MemberRole } from '../geometry/member';
import { polygonArea, type Pt2 } from '../geometry/section';
import type { WeldType } from '../geometry/weld';
import { dot, normalize, scale, sub, v3, type Vec3 } from '../math/vec3';
import { PLAFONDS } from '../model/plafonds';
import { SANS_RETOUCHE_3D } from '../model/retouches3d';
import type {
  Entaille,
  Face,
  JarretLibre,
  RetoucheDeBarre,
  RetoucheDeJarret,
  RetoucheDePercages,
  RetoucheDeSoudure,
  RetoucheDeTole,
  Retouches3d,
  SoudureLibre,
  ToleLibre,
  TrouDeBarre,
  TrouDeTole,
} from '../model/retouches3d';
import type { FreeMember } from '../model/project';
import { borne, booleen, echec, facultatif, liste, objet, parmi, texte } from './lecture';

/**
 * RELECTURE DES RETOUCHES 3D — à la frontière du système.
 *
 * ⚠ Une retouche se pose sur la géométrie : un nombre manquant y devient un NaN,
 * et un NaN dans l'axe d'une barre fait disparaître la charpente entière de la
 * vue 3D. Chaque champ est contrôlé et borné, et un fichier corrompu est refusé
 * en nommant l'endroit fautif.
 */

/** Un kilomètre : au-delà, aucune pièce de charpente. */
const LOIN = PLAFONDS.eloignement;

const ROLES: Readonly<Record<MemberRole, true>> = {
  poteau: true,
  traverse: true,
  console: true,
  jarret: true,
  panne: true,
  lisse: true,
  potelet: true,
  chevetre: true,
  'membrure-sup': true,
  'membrure-inf': true,
  montant: true,
  diagonale: true,
  contreventement: true,
  lierne: true,
  attache: true,
  equerre: true,
  libre: true,
};
const TYPES_DE_SOUDURE: readonly WeldType[] = ['angle', 'angle-double', 'bout-a-bout', 'bouchon'];

const longueur = (v: unknown, path: string): number => borne(v, path, -LOIN, LOIN);
const positive = (v: unknown, path: string): number => borne(v, path, 0.1, LOIN);
const vrai = (v: unknown, path: string): true => {
  if (v !== true) throw echec(path, 'vrai', v);
  return true;
};
const extremite = (v: unknown, path: string): 'fin' => parmi(v, ['fin'], path);
const nuance = (v: unknown, path: string): SteelGradeId => parmi(v, GRADE_IDS, path);

function vecteur(v: unknown, path: string): Vec3 {
  const o = objet(v, path);
  return v3(longueur(o['x'], `${path}.x`), longueur(o['y'], `${path}.y`), longueur(o['z'], `${path}.z`));
}

/** Direction : un vecteur nul n'en est pas une. */
function direction(v: unknown, path: string): Vec3 {
  const d = vecteur(v, path);
  if (Math.hypot(d.x, d.y, d.z) < 1e-6) throw echec(path, 'une direction', v);
  return normalize(d);
}

function point(v: unknown, path: string): Pt2 {
  const o = objet(v, path);
  return { y: longueur(o['y'], `${path}.y`), z: longueur(o['z'], `${path}.z`) };
}

const coupe =
  (bout: Bout) =>
  (v: unknown, path: string): CoupeDAbout => {
    const o = objet(v, path);
    const c: CoupeDAbout = {
      retrait: longueur(o['retrait'], `${path}.retrait`),
      normale: direction(o['normale'], `${path}.normale`),
      ...facultatif(o, 'franche', path, vrai),
    };
    if (!coupePossible(c, bout)) throw echec(`${path}.normale`, 'une coupe d’about de moins de 80°', o['normale']);
    return c;
  };

/** Contour fermé d'une tôle : trois sommets au moins, et une aire. */
function contour(v: unknown, path: string): Pt2[] {
  const l = liste(v, path);
  if (l.length < 3 || l.length > 500) throw echec(path, 'un contour de 3 à 500 sommets', l.length);
  const pts = l.map((q, i) => point(q, `${path}[${i}]`));
  if (Math.abs(polygonArea(pts)) < 1) throw echec(path, 'un contour non aplati', v);
  return pts;
}

function oblong(v: unknown, path: string): Oblong {
  const o = objet(v, path);
  return { longueur: borne(o['longueur'], `${path}.longueur`, 1, 1000), sens: parmi(o['sens'], ['y', 'z'], `${path}.sens`) };
}

const diametre = (v: unknown, path: string): number => borne(v, path, 1, 500);

function trouDeBarre(v: unknown, path: string): TrouDeBarre {
  const o = objet(v, path);
  return {
    s: longueur(o['s'], `${path}.s`),
    at: point(o['at'], `${path}.at`),
    d: diametre(o['d'], `${path}.d`),
    through: parmi(o['through'], ['y', 'z'], `${path}.through`),
    ...facultatif(o, 'depuis', path, extremite),
  };
}

function trouDeTole(v: unknown, path: string): TrouDeTole {
  const o = objet(v, path);
  return { at: point(o['at'], `${path}.at`), d: diametre(o['d'], `${path}.d`), ...facultatif(o, 'oblong', path, oblong) };
}

const percages =
  <T>(lire: (v: unknown, path: string) => T) =>
  (v: unknown, path: string): RetoucheDePercages<T> => {
    const o = objet(v, path);
    return {
      rebouches: (o['rebouches'] === undefined ? [] : liste(o['rebouches'], `${path}.rebouches`)).map((x, i) => texte(x, `${path}.rebouches[${i}]`)),
      ajoutes: (o['ajoutes'] === undefined ? [] : liste(o['ajoutes'], `${path}.ajoutes`)).map((x, i) => lire(x, `${path}.ajoutes[${i}]`)),
    };
  };

const face = (v: unknown, path: string): Face => parmi(v, ['haut', 'bas', 'axe'], path);

function barre(v: unknown, path: string): RetoucheDeBarre {
  const o = objet(v, path);
  return {
    ...facultatif(o, 'efface', path, vrai),
    ...facultatif(o, 'profil', path, texte),
    ...facultatif(o, 'nuance', path, nuance),
    ...facultatif(o, 'face', path, face),
    ...facultatif(o, 'debut', path, vecteur),
    ...facultatif(o, 'fin', path, vecteur),
    ...facultatif(o, 'haut', path, direction),
    ...facultatif(o, 'miroir', path, vrai),
    ...facultatif(o, 'coupeDebut', path, coupe('start')),
    ...facultatif(o, 'coupeFin', path, coupe('end')),
    ...facultatif(o, 'entailles', path, entailles),
    ...facultatif(o, 'sansGrugeage', path, vrai),
  };
}

function entailles(v: unknown, path: string): Entaille[] {
  return liste(v, path).map((x, i) => {
    const [o, ici] = [objet(x, `${path}[${i}]`), `${path}[${i}]`];
    return {
      s0: longueur(o['s0'], `${ici}.s0`),
      s1: longueur(o['s1'], `${ici}.s1`),
      depth: positive(o['depth'], `${ici}.depth`),
      side: parmi(o['side'], ['sup', 'inf', 'gauche', 'droite'], `${ici}.side`),
      ...facultatif(o, 'depuis', ici, extremite),
    };
  });
}

function jarret(v: unknown, path: string): RetoucheDeJarret {
  const o = objet(v, path);
  return {
    ...facultatif(o, 'efface', path, vrai),
    ...facultatif(o, 'profil', path, texte),
    ...facultatif(o, 'nuance', path, nuance),
    ...facultatif(o, 'longueur', path, positive),
    ...facultatif(o, 'hauteur', path, positive),
  };
}

function tole(v: unknown, path: string): RetoucheDeTole {
  const o = objet(v, path);
  const lue: RetoucheDeTole = {
    ...facultatif(o, 'efface', path, vrai),
    ...facultatif(o, 'epaisseur', path, positive),
    ...facultatif(o, 'nuance', path, nuance),
    ...facultatif(o, 'contour', path, contour),
    ...facultatif(o, 'deplacement', path, vecteur),
  };
  // Les deux axes vont ensemble : un seul ne dit pas comment la tôle est tournée.
  return o['u'] === undefined && o['v'] === undefined ? lue : { ...lue, ...axes(o, path) };
}

/** Deux axes perpendiculaires, redressés s'ils ne le sont qu'à peu près. */
function axes(o: Record<string, unknown>, path: string): { u: Vec3; v: Vec3 } {
  const u = direction(o['u'], `${path}.u`);
  const brut = direction(o['v'], `${path}.v`);
  const v = sub(brut, scale(u, dot(brut, u)));
  if (Math.hypot(v.x, v.y, v.z) < 0.5) throw echec(`${path}.v`, 'un axe perpendiculaire au premier', o['v']);
  return { u, v: normalize(v) };
}

function soudure(v: unknown, path: string): RetoucheDeSoudure {
  const o = objet(v, path);
  return {
    ...facultatif(o, 'efface', path, vrai),
    ...facultatif(o, 'gorge', path, (x, q) => borne(x, q, 1, 100)),
    ...facultatif(o, 'longueur', path, positive),
    ...facultatif(o, 'type', path, (x, q) => parmi(x, TYPES_DE_SOUDURE, q)),
    ...facultatif(o, 'continu', path, booleen),
  };
}

function toleLibre(v: unknown, path: string): ToleLibre {
  const o = objet(v, path);
  return {
    id: texte(o['id'], `${path}.id`),
    nature: parmi(o['nature'], Object.keys(LIBELLE_TOLE) as PlateKind[], `${path}.nature`),
    nuance: nuance(o['nuance'], `${path}.nuance`),
    epaisseur: positive(o['epaisseur'], `${path}.epaisseur`),
    contour: contour(o['contour'], `${path}.contour`),
    trous: liste(o['trous'], `${path}.trous`).map((x, i) => trouDeTole(x, `${path}.trous[${i}]`)),
    origine: vecteur(o['origine'], `${path}.origine`),
    ...axes(o, path),
    ...facultatif(o, 'depuis', path, extremite),
    porteur: o['porteur'] === null ? null : texte(o['porteur'], `${path}.porteur`),
    libelle: texte(o['libelle'], `${path}.libelle`),
  };
}

function jarretLibre(v: unknown, path: string): JarretLibre {
  const o = objet(v, path);
  return {
    id: texte(o['id'], `${path}.id`),
    profil: texte(o['profil'], `${path}.profil`),
    nuance: nuance(o['nuance'], `${path}.nuance`),
    racine: vecteur(o['racine'], `${path}.racine`),
    pointe: vecteur(o['pointe'], `${path}.pointe`),
    bas: direction(o['bas'], `${path}.bas`),
    hauteur: positive(o['hauteur'], `${path}.hauteur`),
    libelle: texte(o['libelle'], `${path}.libelle`),
  };
}

function soudureLibre(v: unknown, path: string): SoudureLibre {
  const o = objet(v, path);
  const entre = liste(o['entre'], `${path}.entre`);
  if (entre.length !== 2) throw echec(`${path}.entre`, 'deux pièces', o['entre']);
  return {
    id: texte(o['id'], `${path}.id`),
    type: parmi(o['type'], TYPES_DE_SOUDURE, `${path}.type`),
    gorge: borne(o['gorge'], `${path}.gorge`, 1, 100),
    longueur: positive(o['longueur'], `${path}.longueur`),
    continu: booleen(o['continu'], `${path}.continu`),
    entre: [texte(entre[0], `${path}.entre[0]`), texte(entre[1], `${path}.entre[1]`)],
    at: vecteur(o['at'], `${path}.at`),
  };
}

export function lireRetouches3d(v: unknown, path: string): Retouches3d {
  if (v === undefined) return SANS_RETOUCHE_3D;
  const o = objet(v, path);
  const fiches = <T>(cle: keyof Retouches3d, lire: (x: unknown, q: string) => T): Readonly<Record<string, T>> =>
    Object.fromEntries(Object.entries(o[cle] === undefined ? {} : objet(o[cle], `${path}.${cle}`)).map(([id, x]) => [id, lire(x, `${path}.${cle}.${id}`)]));
  const ajouts = <T extends { readonly id: string }>(cle: keyof Retouches3d, lire: (x: unknown, q: string) => T): readonly T[] => {
    const lus = (o[cle] === undefined ? [] : liste(o[cle], `${path}.${cle}`)).map((x, i) => lire(x, `${path}.${cle}[${i}]`));
    const vus = new Set<string>();
    for (const x of lus) {
      if (x.id === '' || vus.has(x.id)) throw echec(`${path}.${cle}`, 'un identifiant par pièce', x.id);
      vus.add(x.id);
    }
    return lus;
  };
  return {
    barres: fiches('barres', barre),
    jarrets: fiches('jarrets', jarret),
    toles: fiches('toles', tole),
    trousDeBarre: fiches('trousDeBarre', percages(trouDeBarre)),
    trousDeTole: fiches('trousDeTole', percages(trouDeTole)),
    soudures: fiches('soudures', soudure),
    tolesLibres: ajouts('tolesLibres', toleLibre),
    jarretsLibres: ajouts('jarretsLibres', jarretLibre),
    souduresLibres: ajouts('souduresLibres', soudureLibre),
  };
}

/** Champs facultatifs d'une barre ajoutée : ils n'ont pas de gabarit par défaut. */
export function lireFacultatifsDeBarre(raw: unknown, path: string): Pick<FreeMember, 'role' | 'miroir' | 'coupeDebut' | 'coupeFin'> {
  const o = objet(raw, path);
  return {
    ...facultatif(o, 'role', path, (x, q) => parmi(x, Object.keys(ROLES) as MemberRole[], q)),
    ...facultatif(o, 'miroir', path, vrai),
    ...facultatif(o, 'coupeDebut', path, coupe('start')),
    ...facultatif(o, 'coupeFin', path, coupe('end')),
  };
}
