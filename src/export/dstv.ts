import { getProfile } from '../core/catalog/index';
import type { Profile } from '../core/catalog/types';
import type { PieceDeDebit } from '../core/drawing/sheets/element';
import type { Hole } from '../core/geometry/holes';
import { cutLengths, inclinaisonDeCoupe, type Fente, type Member } from '../core/geometry/member';
import { sectionOutline } from '../core/geometry/section';
import { rad2deg } from '../core/math/tolerance';
import type { ProjectMeta } from '../core/model/project';
import { contoursGruges, type Contour } from './dstvContours';

/**
 * EXPORT DSTV (NC1) — le format que lisent les perceuses-scies à commande
 * numérique.
 *
 * ⚠ C'est le fichier qui fait passer du plan papier à la fabrication
 * automatisée. Sans lui, un atelier équipé d'une ligne de perçage doit ressaisir
 * à la main les abscisses de chaque trou de chaque barre, en les relevant sur un
 * plan — et une halle courante en compte plusieurs centaines. C'est là que se
 * fabriquent les erreurs qui ne se voient qu'au montage.
 *
 * CONVENTIONS, relues dans la norme et dans son exemple du HEB 400 :
 * - l'abscisse zéro est la POINTE de l'about d'origine, et la longueur de
 *   l'en-tête va d'une pointe à l'autre — pas d'un axe à l'autre ;
 * - chaque face se regarde de l'extérieur. L'ordonnée de l'âme part du bas ;
 *   celle d'une semelle, haute ou basse, part de son bord ARRIÈRE ;
 * - un angle de coupe est positif dans le sens trigonométrique, celui de l'âme
 *   vu de face et celui des semelles vu de dessous.
 *
 * ⚠⚠ LIMITE DE VÉRIFICATION, à connaître avant d'employer ces fichiers. Les
 * contrôles automatiques relisent chaque fichier avec un lecteur écrit d'après
 * la norme, rebâtissent la pièce et la superposent à celle du modèle. Mais AUCUN
 * de ces fichiers n'a été lu par une machine réelle. Avant de lancer une série,
 * contrôler une pièce : la faire percer, la mesurer, comparer au plan de débit.
 */

/**
 * Longueur maximale des champs d'identification de l'en-tête ST.
 *
 * ⚠ Volontairement large : tronquer court (10 caractères) pouvait donner le
 * MÊME repère à deux pièces différentes, ce qui est pire qu'un champ long que
 * la machine coupera elle-même. Seul l'emballement est borné ici.
 */
export const LONGUEUR_IDENTIFIANT = 64;
/** Longueur maximale du champ nuance de l'en-tête ST. */
const LONGUEUR_NUANCE = 16;

/**
 * Texte saisi par l'utilisateur, rendu sûr pour une ligne de l'en-tête ST.
 *
 * ⚠ L'en-tête est positionnel : un retour à la ligne dans le nom du projet
 * créait une ligne de plus et DÉCALAIT tous les champs suivants — la machine
 * lisait alors la quantité comme une désignation et la longueur comme une
 * hauteur. Caractères de contrôle et séparateurs de ligne sont remplacés par
 * une espace, le champ est tronqué à la longueur du format, et un champ vide
 * reçoit son repli plutôt que de laisser une ligne blanche.
 */
export function champTexte(v: string | undefined, repli: string, max = LONGUEUR_IDENTIFIANT): string {
  const propre = (v ?? '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Troncature par points de code : une lettre accentuée ne se coupe pas en deux.
  const tronque = Array.from(propre).slice(0, max).join('').trim();
  return tronque || repli;
}

/** Faces d'un profil, notation DSTV : âme vue de face, semelle haute, semelle basse. */
type Face = 'v' | 'o' | 'u';

export interface OptionsDstv {
  readonly meta: ProjectMeta;
  /** Phase de fabrication portée à l'en-tête ; « 1 » par défaut. */
  readonly phase?: string;
}

/**
 * Code de profil DSTV.
 *
 * ⚠ Il commande l'interprétation de TOUTES les coordonnées qui suivent : une
 * cornière déclarée « I » verrait ses perçages placés dans une âme qu'elle n'a
 * pas. Les formes que le format ne sait pas décrire sont refusées plutôt que
 * traduites approximativement.
 */
function codeProfil(p: Profile): string | null {
  switch (p.shape) {
    case 'I':
      return 'I';
    case 'U':
      return 'U';
    case 'L':
      return 'L';
    case 'CHS':
      return 'RO';
    case 'BOX':
      return 'M';
    case 'RECT':
      return 'B';
    default:
      return null;
  }
}

/** Le profil peut-il être décrit en DSTV ? Sinon la pièce est écartée, nommée. */
export function exportable(profileId: string): boolean {
  return codeProfil(getProfile(profileId)) !== null;
}

/**
 * Fichier NC1 d'une pièce.
 *
 * Un fichier par REPÈRE DE DÉBIT, comme un plan de pièce : toutes les pièces
 * d'un repère sont identiques, la machine en produit la quantité demandée à
 * partir du même programme.
 */
export function elementToDstv(e: PieceDeDebit, opts: OptionsDstv): string | null {
  const m = e.membre;
  const p = getProfile(m.profileId);
  const code = codeProfil(p);
  if (!code) return null;
  const d = dimensions(p);
  const [ame, semelles] = anglesDeCoupe(m, p);

  /*
   * ⚠ L'en-tête ST est POSITIONNEL : chaque ligne a un sens fixé par son rang,
   * il n'y a pas de nom de champ. Insérer ou omettre une ligne décale tout ce
   * qui suit — la machine lirait l'épaisseur d'âme comme une hauteur de profil.
   */
  const entete = [
    champTexte(opts.meta.nom, 'SteelPlan'), // commande
    champTexte(opts.meta.chantier, champTexte(opts.meta.nom, 'SteelPlan')), // dessin
    champTexte(opts.phase, '1'), // phase
    champTexte(m.mark, '-'), // repère de la pièce
    champTexte(m.grade, '-', LONGUEUR_NUANCE), // nuance
    String(e.quantite), // quantité
    p.id, // désignation du profil
    code, // code de forme
    /*
     * ⚠ D'une pointe à l'autre. La longueur à l'axe, écrite ici auparavant,
     * sortait une traverse coupée de biais 36 mm trop courte.
     */
    nombre(cutLengths(m).horsTout),
    nombre(d.hauteur),
    nombre(d.largeur),
    nombre(d.semelle),
    nombre(d.ame),
    nombre(d.conge),
    nombre(p.G, 3), // masse linéique
    // ⚠ En m² par mètre, unité du format. Le catalogue porte un périmètre en
    // millimètres : le livrer tel quel annoncerait 1466 m² de peinture au mètre.
    nombre(p.perimeter / 1000, 3),
    ...ame.map((a) => nombre(a, 3)),
    ...semelles.map((a) => nombre(a, 3)),
    ...textesLibres(m),
  ];

  const lignes = ['ST', ...entete.map((x) => `  ${x}`)];
  const trous = percages(m, p);
  if (trous.length > 0) {
    lignes.push('BO', ...trous.map((t) => ligne(t.face, t.x, reference(p, t.face), t.y, t.d) + nombre(0).padStart(9)));
  }
  for (const c of contoursGruges(m)) lignes.push('AK', ...lignesDeContour(c));
  lignes.push('EN');
  return `${lignes.join('\n')}\n`;
}

/** Nombre au format DSTV : point décimal, jamais de zéro négatif. */
function nombre(v: number, decimales = 2): string {
  const t = v.toFixed(decimales);
  return Number(t) === 0 ? (0).toFixed(decimales) : t;
}

/** Une ligne de coordonnées : la face en troisième colonne, puis l'abscisse et sa référence. */
function ligne(face: Face | ' ', x: number, ref: string, y: number, valeur: number): string {
  return `  ${face}${nombre(x).padStart(10)}${ref}${nombre(y).padStart(10)}${nombre(valeur).padStart(10)}`;
}

/**
 * Dimensions de la section, au rang où la machine les attend.
 *
 * ⚠ Un plat est une TÔLE pour le format : sa largeur s'écrit à la place de la
 * hauteur, son épaisseur à celle de l'âme, et il n'a pas de semelles. Sous le
 * code des tubes, la machine cherchait un vide au milieu.
 */
function dimensions(p: Profile): { hauteur: number; largeur: number; semelle: number; ame: number; conge: number } {
  switch (p.shape) {
    case 'I':
    case 'U':
      return { hauteur: p.h, largeur: p.b, semelle: p.tf, ame: p.tw, conge: p.r };
    case 'L':
      return { hauteur: p.h, largeur: p.b, semelle: p.t, ame: p.t, conge: p.r };
    case 'RECT':
      return { hauteur: p.b, largeur: 0, semelle: 0, ame: p.t, conge: 0 };
    case 'CHS':
    case 'BOX':
      return { hauteur: p.h, largeur: p.b, semelle: p.t, ame: p.t, conge: 0 };
    default:
      return { hauteur: p.h, largeur: p.b, semelle: 0, ame: 0, conge: 0 };
  }
}

type Angles = readonly [number, number];

/**
 * Angles de coupe des deux abouts (degrés) : dans l'âme, puis dans les semelles.
 *
 * ⚠ SIGNÉS, et chacun dans son plan. L'export écrivait quatre fois l'écart à
 * l'équerre, sans signe : une traverse en parallélogramme sortait en trapèze, et
 * un potelet biseauté dans ses semelles l'était aussi dans son âme.
 */
function anglesDeCoupe(m: Member, p: Profile): [Angles, Angles] {
  const bouts = [inclinaisonDeCoupe(m, 'start'), inclinaisonDeCoupe(m, 'end')] as const;
  // Vue de face, monter le long d'une coupe qui avance tourne dans le sens horaire.
  const ame = bouts.map((b) => -rad2deg(b.ame)) as unknown as Angles;
  // Vue de dessous, l'arrière est en bas : le même geste s'y lit à l'envers.
  const semelles = bouts.map((b) => rad2deg(b.semelles)) as unknown as Angles;
  // La face d'un plat est celle de ses « semelles », vue de dessus.
  return p.shape === 'RECT' ? [semelles.map((a) => -a) as unknown as Angles, ame] : [ame, semelles];
}

interface Percage {
  readonly face: Face;
  readonly x: number;
  readonly y: number;
  readonly d: number;
}

/**
 * Les perçages, chacun dans le repère de sa FACE, dans l'ordre où la machine
 * avance le long de la barre.
 *
 * ⚠ Chaque face a sa propre origine, et c'est la source d'erreur principale du
 * format. Notre modèle place tout depuis le centre de gravité. Sur l'âme,
 * l'ordonnée se mesure depuis le bas ; sur une semelle, depuis son bord arrière —
 * la prendre du bord avant perçait une échantignolle 81 mm du mauvais côté.
 */
function percages(m: Member, p: Profile): Percage[] {
  const c = sectionOutline(p, 8).outer;
  const yMin = Math.min(...c.map((q) => q.y));
  const yMax = Math.max(...c.map((q) => q.y));
  const zMin = Math.min(...c.map((q) => q.z));
  /*
   * ⚠ ORIGINE DES ABSCISSES : la pointe de la pièce. Le modèle, lui, place les
   * perçages depuis le POINT DE TRAVAIL. Sur une barre éboutée les deux diffèrent
   * de plusieurs centimètres, et une barre percée depuis la mauvaise origine sort
   * de la machine inutilisable — les trous ne tombent en face de rien.
   */
  const { s0 } = cutLengths(m);
  const face = (h: Hole): Face => (h.through === 'y' || p.shape === 'RECT' ? 'v' : h.at.z >= 0 ? 'o' : 'u');
  const y = (h: Hole): number =>
    p.shape === 'RECT' ? h.at.y - yMin : h.through === 'y' ? h.at.z - zMin : yMax - h.at.y;
  return m.holes
    .map((h) => ({ face: face(h), x: h.s - s0, y: y(h), d: h.d }))
    .sort((a, b) => 'vou'.indexOf(a.face) - 'vou'.indexOf(b.face) || a.x - b.x || a.y - b.y);
}

/**
 * Bord où la machine tient la cote quand le laminé n'est pas à ses dimensions
 * nominales : `u` le bas de la vue, `o` son haut, `s` l'axe.
 *
 * Celui d'où se trace la pièce à la main : la semelle basse d'une âme, l'axe
 * d'une semelle, le talon d'une cornière et le dos d'un U.
 */
function reference(p: Profile, face: Face): 'o' | 's' | 'u' {
  if (face === 'v') return p.shape === 'RECT' ? 's' : 'u';
  // Le talon et le dos sont DEVANT : en haut de la vue de dessous, en bas de la vue de dessus.
  if (p.shape === 'L' || p.shape === 'U') return face === 'u' ? 'o' : 'u';
  return 's';
}

/** Un contour : la face sur la première ligne seulement, chaque point tenu depuis son bord le plus proche. */
function lignesDeContour(c: Contour): string[] {
  return c.points.map((q, i) => ligne(i === 0 ? c.face : ' ', q.x, q.y > c.bord / 2 ? 'o' : 'u', q.y, 0));
}

/**
 * Les quatre lignes libres de l'en-tête, que l'opérateur lit à l'écran.
 *
 * ⚠ La fente d'un tube n'a de bloc dans aucun de ces fichiers : écrite ici, elle
 * part au moins avec la pièce. En majuscules sans accent, seules lettres que
 * toutes les commandes affichent.
 */
function textesLibres(m: Member): string[] {
  const cote = (f: Fente): string => `${nombre(f.longueur, 0)} x ${nombre(f.largeur, 0)}`;
  const textes = (m.fentes ?? []).map((f) => `FENTE A SCIER ${f.about === 'origine' ? 'A L ORIGINE' : 'A L EXTREMITE'} ${cote(f)}`);
  return Array.from({ length: 4 }, (_, i) => textes[i] ?? '-');
}

/* ------------------------------------------------------------------ */

export interface FichierDstv {
  readonly nom: string;
  readonly contenu: string;
}

export interface LotDstv {
  readonly fichiers: readonly FichierDstv[];
  /**
   * Repères écartés, avec la raison.
   *
   * ⚠ Nommés, jamais tus. Un repère absent du lot serait un repère que l'atelier
   * croit programmé et qui n'arrivera jamais à la machine.
   */
  readonly ecartes: readonly { readonly mark: string; readonly raison: string }[];
  /** Repères dont la machine ne fera pas tout, avec ce qui reste à faire. */
  readonly aFinir: readonly { readonly mark: string; readonly raison: string }[];
}

/** Pourquoi une forme n'a pas de fichier. */
function motifDEcart(p: Profile): string {
  switch (p.shape) {
    case 'ROND':
      return 'tige à couper et à fileter, hors de la ligne de perçage';
    case 'Z':
    case 'C':
      return 'profil à froid, livré coupé et percé par son fabricant';
    default:
      return 'forme non descriptible en DSTV';
  }
}

/** Le lot complet : un fichier NC1 par repère exportable. */
export function lotDstv(
  elements: readonly PieceDeDebit[],
  opts: OptionsDstv,
): LotDstv {
  const fichiers: FichierDstv[] = [];
  const ecartes: { mark: string; raison: string }[] = [];
  const aFinir: { mark: string; raison: string }[] = [];

  for (const e of elements) {
    const { mark, profileId, fentes = [] } = e.membre;
    const contenu = elementToDstv(e, opts);
    if (contenu === null) {
      const p = getProfile(profileId);
      ecartes.push({ mark, raison: `${p.id} : ${motifDEcart(p)}` });
      continue;
    }
    fichiers.push({ nom: `${mark}.nc1`, contenu });
    if (fentes.length > 0) aFinir.push({ mark, raison: fentes.length > 1 ? 'fentes d’about à scier' : 'fente d’about à scier' });
  }
  return { fichiers, ecartes, aFinir };
}
