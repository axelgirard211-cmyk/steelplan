import { getProfile } from '../catalog/index';
import type { CutPlane } from '../geometry/member';
import { auDessus, enDessous } from '../math/arrondis';
import { add, dot, EZ, normalize, scale, sub, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { teteFermee } from '../model/teteDePoteau';

/**
 * GÉOMÉTRIE DU GENOU — poteau, traverse, jarret et platine d'about.
 *
 * Détail retenu, le plus courant en portique jarreté : le POTEAU MONTE jusqu'en
 * tête ; la TRAVERSE et son JARRET s'arrêtent sur une platine d'about verticale,
 * soudée sur eux et boulonnée sur la SEMELLE INTÉRIEURE du poteau. Le débord de
 * toiture, s'il y en a un, est une CONSOLE distincte boulonnée sur la semelle
 * extérieure.
 *
 * ⚠⚠ Le détail précédent faisait passer la traverse PAR-DESSUS le poteau, tout
 * en boulonnant une platine sur la semelle intérieure : le jarret pénétrait le
 * poteau sur une demi-hauteur, et la moitié des boulons de la platine tombaient
 * sous le jarret, face à rien. Aucun chiffre ne le trahissait — seul le dessin
 * du détail, lu comme un atelier le lirait, montrait une pièce infabricable.
 *
 * ⚠ UNE SEULE fonction pour toutes les cotes du genou. Le poteau y prend sa
 * coupe de tête, la traverse sa coupe d'about, le jarret sa racine et la platine
 * son contour et ses perçages : calculées à part, ces quatre cotes divergeraient
 * dès la première modification d'un profil.
 *
 * Les LIGNES D'ÉPURE ne bougent pas : le point de travail reste l'intersection
 * des axes du poteau et de la traverse. Seuls les PLANS DE COUPE changent, et le
 * modèle de calcul — qui lit les points de travail — n'en est pas affecté.
 */
export interface PlatineDuNoeud {
  /** Centre de la tôle, à mi-épaisseur. */
  readonly centre: Vec3;
  readonly epaisseur: number;
  readonly hauteur: number;
  readonly largeur: number;
  /** Hauteur où se répartissent les boulons : la traverse et son jarret. */
  readonly hauteurUtile: number;
  /** Milieu de cette bande, sur la tôle — le centre de la grille de boulons. */
  readonly grille: Vec3;
}

export interface Genou {
  /** Plan de coupe de la traverse : face d'appui contre la platine, parallèle au poteau. */
  readonly coupeTraverse: CutPlane;
  /** Racine du jarret : sur l'axe de la traverse, dans ce même plan. */
  readonly racineJarret: Vec3;
  /**
   * Plan de coupe en tête du poteau : parallèle au dessus de la traverse, et sous le
   * plat qui le ferme. La panne sablière se pose à son aplomb, comme sur la traverse.
   */
  readonly coupePoteau: CutPlane;
  /** Le plat soudé sur cette coupe, qui affleure le dessus de traverse ; `null` : tête ouverte. */
  readonly platDeTete: PlatDeTete | null;
  /** Du poteau vers la travée, perpendiculairement à son axe : le côté de la semelle boulonnée. */
  readonly vers: Vec3;
  readonly platine: PlatineDuNoeud;
}

export interface PlatDeTete {
  /** À mi-épaisseur, sur l'axe du poteau. */
  readonly centre: Vec3;
  readonly epaisseur: number;
  /** Le long du rampant, du poteau vers la travée (unitaire). */
  readonly sens: Vec3;
  readonly longueur: number;
}

/** Ce que la main peut changer à un nœud ; à défaut, les réglages du projet. */
export interface ReglagesDuNoeud {
  /** Épaisseur de la platine d'about (mm). */
  readonly epaisseur?: number;
  /** Épaisseur du plat qui ferme la tête du poteau (mm). */
  readonly epaisseurDuPlat?: number;
  /** Axe du poteau, vers sa tête ; vertical à défaut. */
  readonly axePoteau?: Vec3;
}

/** Hauteur du jarret de genou sous la semelle basse d'une traverse (mm), selon le projet. */
export function sousTraverse(p: ProjectParams, profilTraverse: string): number {
  return p.frame.haunch.enabled ? Math.max(0, p.frame.haunch.depth - getProfile(profilTraverse).h) : 0;
}

/**
 * Genou au point de travail `travail`, la traverse partant vers `versTravee`.
 *
 * ⚠ Écrit en VECTEURS, dans le plan du poteau et de la traverse, et non en y et
 * en z : un poteau incliné à la main, un portique tourné en plan ont le même
 * genou que les autres, sa platine à plat sur la semelle du poteau.
 *
 * @param profilPoteau  profil du poteau de CETTE file (les pignons peuvent différer)
 * @param profilTraverse profil de la traverse de cette file
 * @param sousJarret    hauteur du jarret sous la traverse (mm) ; 0 sans jarret
 */
export function genou(
  p: ProjectParams,
  travail: Vec3,
  versTravee: Vec3,
  profilPoteau: string,
  profilTraverse: string,
  sousJarret: number,
  reglages: ReglagesDuNoeud = {},
): Genou {
  const ep = p.connections.rafterToColumn;
  const t = reglages.epaisseur ?? ep.thickness;
  const po = getProfile(profilPoteau);
  const tr = getProfile(profilTraverse);
  const d = normalize(versTravee);
  const c = reglages.axePoteau ?? EZ;
  const vers = normalize(sub(d, scale(c, dot(d, c))));

  /*
   * Hauteurs mesurées le long du POTEAU : la coupe lui est parallèle, et une
   * section inclinée de α y présente une hauteur h / cos α. Prendre h laissait la
   * semelle haute de la traverse dépasser de la platine d'une dizaine de millimètres.
   */
  const cosA = Math.max(0.2, dot(d, vers));
  // Face de coupe de la traverse : semelle intérieure du poteau, plus l'épaisseur
  // de la platine qui s'y plaque.
  const recul = po.h / 2 + t;
  const racine = add(travail, scale(d, recul / cosA));
  const demiTraverse = tr.h / 2 / cosA;

  /*
   * La platine AFFLEURE le dessus de traverse et ne déborde que vers le bas. Un
   * débord en tête aurait dépassé de la tête de poteau, coupée dans le plan de
   * la couverture, et heurté l'échantignolle de la panne sablière.
   */
  const hauteurUtile = 2 * demiTraverse + sousJarret;
  const hauteur = auDessus(hauteurUtile + ep.overhang);
  // Milieu de la tôle, à mi-épaisseur, au niveau de la racine ; tout s'y compte le long du poteau.
  const surLaTole = (k: number): Vec3 => add(racine, add(scale(vers, -t / 2), scale(c, k)));
  const haut = normalize(sub(c, scale(d, dot(c, d))));
  const plat = po.shape === 'I' && teteFermee(p) ? (reglages.epaisseurDuPlat ?? p.connections.raidisseurs.epaisseur) : 0;

  return {
    // Vers l'extérieur de la traverse, c'est-à-dire vers le poteau.
    coupeTraverse: { point: racine, normal: scale(vers, -1) },
    racineJarret: racine,
    coupePoteau: { point: add(travail, scale(haut, tr.h / 2 - plat)), normal: haut },
    platDeTete:
      plat > 0
        ? {
            centre: add(travail, scale(c, (tr.h - plat) / 2 / cosA)),
            epaisseur: plat,
            sens: d,
            // Ses bouts sont d'équerre : couché sur la pente, il dépasserait des semelles, où se
            // plaquent les platines. Au millimètre inférieur, comme on le découpe.
            longueur: enDessous((po.h - plat * Math.abs(dot(d, c))) / cosA),
          }
        : null,
    vers,
    platine: {
      centre: surLaTole(demiTraverse - hauteur / 2),
      epaisseur: t,
      hauteur,
      largeur: po.b + 2 * ep.overhang,
      hauteurUtile,
      grille: surLaTole(-sousJarret / 2),
    },
  };
}

/**
 * CONSOLE DE DÉBORD : le porte-à-faux de toiture, du nu extérieur du poteau à
 * la rive. Pièce à part, boulonnée par sa platine sur la semelle extérieure.
 */
export interface Console {
  readonly coupe: CutPlane;
  readonly vers: Vec3;
  readonly platine: PlatineDuNoeud;
}

export function consoleDeDebord(
  p: ProjectParams,
  travail: Vec3,
  versRive: Vec3,
  profilPoteau: string,
  profilTraverse: string,
  reglages: ReglagesDuNoeud = {},
): Console {
  // Affleurante en tête, comme celle du genou : même tête de poteau. Elle n'a
  // jamais de jarret.
  const g = genou(p, travail, versRive, profilPoteau, profilTraverse, 0, reglages);
  return { coupe: g.coupeTraverse, vers: g.vers, platine: g.platine };
}

/**
 * Point de rive d'un porte-à-faux : `debord` est mesuré en PROJECTION
 * HORIZONTALE, comme un débord de toiture se lit sur un plan, donc la longueur
 * suivant le rampant est plus grande de 1/cos(pente).
 */
export function pointDeRive(genouOuAppui: Vec3, versLeFaitage: Vec3, debord: number): Vec3 {
  if (debord <= 0) return genouOuAppui;
  const horizontal = Math.hypot(versLeFaitage.y, versLeFaitage.x);
  if (horizontal < 1e-9) return genouOuAppui;
  return sub(genouOuAppui, scale(versLeFaitage, debord / horizontal));
}
