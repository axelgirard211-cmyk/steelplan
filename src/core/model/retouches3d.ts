import type { SteelGradeId } from '../catalog/types';
import type { CoupeDAbout } from '../geometry/coupeDAbout';
import type { Hole, Oblong } from '../geometry/holes';
import { notch, type Notch } from '../geometry/notches';
import type { Pt2 } from '../geometry/section';
import type { WeldType } from '../geometry/weld';
import type { Vec3 } from '../math/vec3';
import type { PlateKind } from '../build/types';

/**
 * RETOUCHES DU MODÈLE 3D — ce que la main a changé, pièce par pièce.
 *
 * Le générateur tourne toujours : ces retouches se posent sur ce qu'il produit.
 * Rien n'est recopié de lui. Une pièce changée de profil garde sa place, un about
 * tiré de deux cents millimètres reste tiré de deux cents millimètres quand la
 * portée change, et la pièce se rend au générateur en effaçant sa ligne d'ici.
 *
 * ⚠ Tout ce qui se mesure DANS une pièce — coupe, trou, contour — s'écrit dans
 * le repère de cette pièce. Écrit dans celui du bâtiment, un trou ajouté sur un
 * poteau serait resté en l'air dès la première modification de trame.
 *
 * Les barres AJOUTÉES vivent dans `freeMembers`, où elles étaient déjà.
 */

/** Face de la section qui ne bouge pas quand le profil change : celle du haut, du bas, ou l'axe. */
export type Face = 'haut' | 'bas' | 'axe';

/** Retouche d'une barre du générateur. */
export interface RetoucheDeBarre {
  readonly efface?: true;
  readonly profil?: string;
  readonly nuance?: SteelGradeId;
  /**
   * La face d'appui que garde le profil changé : le dessous d'une panne, le dessus d'une
   * traverse, le nu extérieur d'un poteau.
   *
   * ⚠ Elle se choisit au changement, et y reste. Relue à chaque construction dans la place de la
   * barre, elle changeait de côté quand le bâtiment était déplacé d'un bloc : ce qui était dehors
   * se trouvait dedans, et le poteau quittait ses lisses.
   */
  readonly face?: Face;
  /** Déplacements des deux abouts, dans le repère du bâtiment (mm). */
  readonly debut?: Vec3;
  readonly fin?: Vec3;
  /** Direction de la hauteur de section, quand la barre a tourné. */
  readonly haut?: Vec3;
  /** Section retournée par rapport à celle du générateur. */
  readonly miroir?: true;
  readonly coupeDebut?: CoupeDAbout;
  readonly coupeFin?: CoupeDAbout;
  readonly entailles?: readonly Entaille[];
  /** Barre ajoutée que le générateur laisse brute là où elle arrive sur une poutre. */
  readonly sansGrugeage?: true;
}

/** Grugeage taillé à la main : un rectangle retiré d'une fibre, sur une portion de la barre. */
export type Entaille = Pick<Notch, 's0' | 's1' | 'depth' | 'side'> & {
  /** Présent, `s0` et `s1` se comptent depuis l'extrémité, vers l'intérieur. */
  readonly depuis?: DepuisLAbout;
};

/** Retouche d'un jarret du générateur. */
export interface RetoucheDeJarret {
  readonly efface?: true;
  readonly profil?: string;
  readonly nuance?: SteelGradeId;
  /** Longueur, de la racine à la pointe, sur l'axe de la traverse (mm). */
  readonly longueur?: number;
  /** Hauteur du renfort à la racine, sous la semelle de la traverse (mm). */
  readonly hauteur?: number;
}

/** Retouche d'une tôle posée par un assemblage. */
export interface RetoucheDeTole {
  readonly efface?: true;
  readonly epaisseur?: number;
  readonly nuance?: SteelGradeId;
  /** Contour redessiné, dans le repère de la tôle : il ne suit plus l'assemblage. */
  readonly contour?: readonly Pt2[];
  /** Déplacement, dans le repère du bâtiment (mm). */
  readonly deplacement?: Vec3;
  /** Axes de la tôle, quand elle a tourné. */
  readonly u?: Vec3;
  readonly v?: Vec3;
}

/**
 * About depuis lequel une place se compte sur une barre : l'origine à défaut.
 *
 * Percé à cinquante millimètres du bout d'une panne, un trou doit rester à
 * cinquante millimètres du bout quand la travée change. On compte donc depuis
 * l'about le plus proche au moment où la main l'a posé.
 */
export type DepuisLAbout = 'fin';

/** Trou percé à la main dans une barre. */
export type TrouDeBarre = Pick<Hole, 's' | 'at' | 'd' | 'through'> & {
  /** Présent, `s` se compte depuis l'extrémité, vers l'intérieur. */
  readonly depuis?: DepuisLAbout;
};

/** Trou percé à la main dans une tôle. */
export interface TrouDeTole {
  readonly at: Pt2;
  readonly d: number;
  readonly oblong?: Oblong;
}

/**
 * Perçages retouchés d'une pièce : ceux du générateur que l'on rebouche, par leur
 * place, et ceux que l'on ajoute.
 *
 * ⚠ Par leur PLACE, et non par leur rang : si l'assemblage passe de quatre à cinq
 * rangées, un rang désignerait un autre trou, et c'est lui qui disparaîtrait. Une
 * place qui n'existe plus ne rebouche rien, et se signale.
 */
export interface RetoucheDePercages<T> {
  readonly rebouches: readonly string[];
  readonly ajoutes: readonly T[];
}

/** Retouche d'un cordon de soudure. */
export interface RetoucheDeSoudure {
  readonly efface?: true;
  readonly gorge?: number;
  readonly longueur?: number;
  readonly type?: WeldType;
  readonly continu?: boolean;
}

/** Tôle ajoutée à la main, ou recopiée. */
export interface ToleLibre {
  readonly id: string;
  /** Nature de la tôle qu'elle recopie, ou `libre`. */
  readonly nature: PlateKind;
  readonly nuance: SteelGradeId;
  readonly epaisseur: number;
  readonly contour: readonly Pt2[];
  readonly trous: readonly TrouDeTole[];
  /** Barre sur laquelle elle est soudée en atelier, ou `null` si elle part en vrac. */
  readonly porteur: string | null;
  /**
   * Origine et axes de la tôle : dans le repère de sa BARRE porteuse — le long de
   * l'axe, en largeur, en hauteur, depuis son about —, ou dans celui du bâtiment
   * si rien ne la porte.
   */
  readonly origine: Vec3;
  readonly u: Vec3;
  readonly v: Vec3;
  /** Présent, l'origine se compte depuis l'extrémité de la barre porteuse. */
  readonly depuis?: DepuisLAbout;
  readonly libelle: string;
}

/** Jarret recopié sous une autre traverse. */
export interface JarretLibre {
  readonly id: string;
  readonly profil: string;
  readonly nuance: SteelGradeId;
  readonly racine: Vec3;
  readonly pointe: Vec3;
  readonly bas: Vec3;
  readonly hauteur: number;
  readonly libelle: string;
}

/** Cordon ajouté entre deux pièces. */
export interface SoudureLibre {
  readonly id: string;
  readonly type: WeldType;
  readonly gorge: number;
  readonly longueur: number;
  readonly continu: boolean;
  /** Pièce porteuse, puis pièce soudée sur elle. */
  readonly entre: readonly [string, string];
  readonly at: Vec3;
}

type Fiches<T> = Readonly<Record<string, T>>;

export interface Retouches3d {
  readonly barres: Fiches<RetoucheDeBarre>;
  readonly jarrets: Fiches<RetoucheDeJarret>;
  readonly toles: Fiches<RetoucheDeTole>;
  /** Trous des barres, ajoutées ou non, par identifiant de barre. */
  readonly trousDeBarre: Fiches<RetoucheDePercages<TrouDeBarre>>;
  /** Trous des tôles du générateur ; une tôle ajoutée porte les siens. */
  readonly trousDeTole: Fiches<RetoucheDePercages<TrouDeTole>>;
  readonly soudures: Fiches<RetoucheDeSoudure>;
  readonly tolesLibres: readonly ToleLibre[];
  readonly jarretsLibres: readonly JarretLibre[];
  readonly souduresLibres: readonly SoudureLibre[];
}

export const SANS_RETOUCHE_3D: Retouches3d = {
  barres: {},
  jarrets: {},
  toles: {},
  trousDeBarre: {},
  trousDeTole: {},
  soudures: {},
  tolesLibres: [],
  jarretsLibres: [],
  souduresLibres: [],
};

export const FAMILLES_DE_FICHES = ['barres', 'jarrets', 'toles', 'trousDeBarre', 'trousDeTole', 'soudures'] as const;
export const FAMILLES_AJOUTEES = ['tolesLibres', 'jarretsLibres', 'souduresLibres'] as const;

/** Le grugeage que donne une entaille sur une barre de longueur `l`. */
export const grugeage = (e: Entaille, l: number): Notch =>
  e.depuis === 'fin' ? notch(l - e.s1, l - e.s0, e.depth, e.side, GRUGE_A_LA_MAIN) : notch(e.s0, e.s1, e.depth, e.side, GRUGE_A_LA_MAIN);
const GRUGE_A_LA_MAIN = 'grugeage à la main';

/** Ni pièce retouchée, ni pièce ajoutée. */
export const rienDeRetouche = (r: Retouches3d): boolean =>
  FAMILLES_DE_FICHES.every((k) => Object.keys(r[k]).length === 0) && FAMILLES_AJOUTEES.every((k) => r[k].length === 0);

/** Le modèle a-t-il été retouché ou complété à la main ? */
export const aLaMain = (p: { readonly freeMembers: readonly unknown[]; readonly retouches3d: Retouches3d }): boolean =>
  p.freeMembers.length > 0 || !rienDeRetouche(p.retouches3d);

/** Préfixes d'identifiant des pièces ajoutées : le générateur n'en produit aucun. */
export const PREFIXE = { barre: 'LIBRE-', tole: 'TOLE-', jarret: 'JARRET-', soudure: 'CORDON-' } as const;

/**
 * Cette pièce, la main l'a-t-elle ajoutée ?
 *
 * ⚠ « LIBRE-L3-PLA » ne l'est pas : c'est la platine que le GÉNÉRATEUR pose sur la
 * barre ajoutée L3. Elle suit cette barre, s'efface et se retouche comme les siennes.
 */
export const estAjoutee = (id: string): boolean => AJOUTEE.test(id);
const AJOUTEE = new RegExp(`^(?:${Object.values(PREFIXE).join('|')})[^-]*$`);

/** Barres et tôles que la main a posées, déplacées ou redessinées : rien ne dit qu'elles ressemblent aux autres de leur type. */
export const piecesALaMain = (r: Retouches3d): ReadonlySet<string> =>
  new Set([...Object.keys(r.barres), ...Object.keys(r.toles), ...Object.keys(r.trousDeTole), ...r.tolesLibres.map((t) => PREFIXE.tole + t.id)]);

/** Ajoutée, ou posée par le générateur sur une pièce ajoutée. */
export const tientAUneAjoutee = (id: string): boolean => Object.values(PREFIXE).some((p) => id.startsWith(p));

/** Provenance d'un trou percé à la main : il ne reçoit de boulon que s'il a un vis-à-vis. */
export const A_LA_MAIN = 'à la main';

/**
 * Place d'un trou dans une barre de longueur `l`, au demi-millimètre : ce qui le
 * désigne pour le reboucher. Comptée depuis l'about le plus proche, pour qu'un
 * trou de bout de panne garde la sienne quand la travée change.
 */
export const placeDuTrou = (h: Pick<Hole, 's' | 'at' | 'through'>, l: number): string =>
  `${h.through}:${h.s > l / 2 + 0.25 ? `f${demi(l - h.s)}` : demi(h.s)}:${demi(h.at.y)}:${demi(h.at.z)}`;
export const placeDansLaTole = (h: { readonly at: Pt2 }): string => `${demi(h.at.y)}:${demi(h.at.z)}`;

/** Le trou que désigne une place : l'inverse de `placeDuTrou`, au demi-millimètre ; `null` si ce n'en est pas une. */
export function trouALaPlace(place: string, l: number): Pick<Hole, 's' | 'at' | 'through'> | null {
  const [through, s, y, z] = place.split(':');
  if ((through !== 'y' && through !== 'z') || s === undefined) return null;
  const [n, at] = [Number(s.replace('f', '')), { y: Number(y), z: Number(z) }];
  return [n, at.y, at.z].every(Number.isFinite) ? { s: s.startsWith('f') ? l - n : n, at, through } : null;
}

/** Au demi-millimètre, sans zéro négatif : « -0 » et « 0 » seraient deux places. */
const demi = (v: number): number => Math.round(v * 2) / 2 + 0;

/** Premier numéro libre d'une série « B1, B2… ». */
export function numeroLibre(prefixe: string, pris: Iterable<string>): string {
  const deja = new Set(pris);
  let n = 1;
  while (deja.has(`${prefixe}${n}`)) n += 1;
  return `${prefixe}${n}`;
}
