import { decimal } from '../math/nombre';
import { rad2deg, roundMm } from '../math/tolerance';
import { largeurTexte } from './metriques';
import { pt, type DrawScene, type Pt } from './scene';

/**
 * Primitives de cotation.
 *
 * ⚠ Règle absolue : les POINTS sont en millimètres papier, la VALEUR inscrite est
 * en millimètres modèle. Les deux sont dissociés exprès. Si la cote se déduisait
 * de la distance papier, toute erreur d'échelle ou de cadrage se transformerait
 * en cote fausse sur le plan ; en portant la valeur du modèle, un défaut de
 * cadrage reste un défaut de présentation, jamais une cote fausse.
 */

/** Dimensions d'habillage, constantes sur le papier quelle que soit l'échelle. */
export const FLECHE_L = 3.2;
const FLECHE_D = 1.0;
const JEU_ATTACHE = 1.5;
const DEPASSEMENT = 2.0;
export const HAUTEUR_TEXTE = 2.5;

export interface CoteOptions {
  readonly hauteurTexte?: number;
  readonly prefixe?: string;
  readonly suffixe?: string;
  /** Remplace la valeur mesurée par un texte libre (ex. « 6 × 1675 = 10050 »). */
  readonly texte?: string;
  /** Trace les lignes d'attache jusqu'à l'objet coté. */
  readonly attaches?: boolean;
  /** Longueur des pointes (mm) : une chaîne serrée en demande de plus courtes. */
  readonly pointe?: number;
  /** Où s'écrit le nombre, de 0 à 1 le long de la cote : au milieu, sauf si un axe y passe. */
  readonly position?: number;
}

const norme = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * Cote linéaire entre deux points, ligne de cote décalée de `decalage`
 * (positif = à gauche du sens a→b).
 */
export function coteLineaire(
  s: DrawScene,
  a: Pt,
  b: Pt,
  decalage: number,
  valeur: number,
  opts: CoteOptions = {},
): void {
  const l = norme(a, b);
  if (l < 1e-9) return;
  const ux = (b.x - a.x) / l;
  const uy = (b.y - a.y) / l;
  const nx = -uy;
  const ny = ux;

  const a2 = pt(a.x + nx * decalage, a.y + ny * decalage);
  const b2 = pt(b.x + nx * decalage, b.y + ny * decalage);

  // Lignes d'attache : elles partent de l'objet, avec un jeu, et dépassent la
  // ligne de cote — c'est ce dépassement qui rend la cote lisible.
  if (opts.attaches !== false) {
    const signe = Math.sign(decalage) || 1;
    for (const [p, p2] of [
      [a, a2],
      [b, b2],
    ] as const) {
      s.ligne(
        pt(p.x + nx * signe * JEU_ATTACHE, p.y + ny * signe * JEU_ATTACHE),
        pt(p2.x + nx * signe * DEPASSEMENT, p2.y + ny * signe * DEPASSEMENT),
        'cotation',
      );
    }
  }

  const texte = opts.texte ?? `${opts.prefixe ?? ''}${roundMm(valeur)}${opts.suffixe ?? ''}`;
  const hauteur = opts.hauteurTexte ?? HAUTEUR_TEXTE;
  const pointe = opts.pointe ?? FLECHE_L;
  const placeInterieure = l > 2 * pointe + texte.length * hauteur * 0.6;

  if (placeInterieure) {
    s.ligne(a2, b2, 'cotation');
    fleche(s, a2, ux, uy, pointe);
    fleche(s, b2, -ux, -uy, pointe);
  } else {
    // Cote serrée : flèches tournées vers l'extérieur et texte reporté à côté.
    s.ligne(pt(a2.x - ux * pointe * 2, a2.y - uy * pointe * 2), a2, 'cotation');
    s.ligne(b2, pt(b2.x + ux * pointe * 2, b2.y + uy * pointe * 2), 'cotation');
    s.ligne(a2, b2, 'cotation');
    fleche(s, a2, -ux, -uy, pointe);
    fleche(s, b2, ux, uy, pointe);
  }

  const angle = angleLisible(ux, uy);
  // ⚠ Tracée à rebours, la cote garde son texte à l'endroit : il change alors de
  // côté du trait, et de bout. Sans cela le trait barrait le nombre.
  const rebours = ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uy < 0);
  const part = opts.position ?? 0.5;
  const milieu = placeInterieure
    ? pt(a2.x + part * (b2.x - a2.x), a2.y + part * (b2.y - a2.y))
    : pt(b2.x + ux * (pointe * 2 + 1), b2.y + uy * (pointe * 2 + 1));

  const dTexte = placeInterieure ? (rebours ? -1 : 1) : 0;
  s.texte(pt(milieu.x + nx * dTexte, milieu.y + ny * dTexte), texte, {
    hauteur,
    ancrage: placeInterieure ? 'centre' : rebours ? 'droite' : 'gauche',
    ligneDeBase: placeInterieure ? 'bas' : 'milieu',
    rotation: angle,
  });
}

/**
 * Angle (degrés) d'un texte posé le long de (ux, uy), ramené dans (−90°, 90°] : une
 * cote se lit toujours de gauche à droite ou de bas en haut, jamais tête en bas.
 */
export function angleLisible(ux: number, uy: number): number {
  let angle = rad2deg(Math.atan2(uy, ux));
  while (angle > 90) angle -= 180;
  while (angle <= -90) angle += 180;
  return angle;
}

/**
 * Cote mesurée le long d'une direction imposée — l'horizontale, la verticale — entre
 * deux points qui n'y sont pas alignés : chaque ligne d'attache a sa longueur.
 */
export function coteProjetee(s: DrawScene, a: Pt, b: Pt, direction: number, decalage: number, valeur: number, opts: CoteOptions = {}): void {
  const [ux, uy] = [Math.cos(direction), Math.sin(direction)];
  const [nx, ny] = [-uy, ux];
  const ecart = (b.x - a.x) * nx + (b.y - a.y) * ny;
  const a2 = pt(a.x + nx * decalage, a.y + ny * decalage);
  const b2 = pt(b.x + nx * (decalage - ecart), b.y + ny * (decalage - ecart));
  for (const [p, p2] of [
    [a, a2],
    [b, b2],
  ] as const) {
    const long = (p2.x - p.x) * nx + (p2.y - p.y) * ny;
    const signe = Math.sign(long) || Math.sign(decalage) || 1;
    if (Math.abs(long) <= JEU_ATTACHE) continue;
    s.ligne(pt(p.x + nx * signe * JEU_ATTACHE, p.y + ny * signe * JEU_ATTACHE), pt(p2.x + nx * signe * DEPASSEMENT, p2.y + ny * signe * DEPASSEMENT), 'cotation');
  }
  // La ligne de cote va toujours dans le sens de la direction : le texte reste du même côté.
  const direct = (b2.x - a2.x) * ux + (b2.y - a2.y) * uy >= 0;
  coteLineaire(s, direct ? a2 : b2, direct ? b2 : a2, 0, valeur, { ...opts, attaches: false });
}

/**
 * Chaîne de cotes : les cotes partielles alignées sur une même ligne, plus la
 * cote totale au-dessus. C'est la présentation attendue sur un plan d'atelier.
 *
 * La première se trace à rebours : trop courte pour son nombre, elle l'écrit
 * alors hors de la chaîne, et non sur la cote suivante.
 *
 * ⚠ Les valeurs s'arrondissent en CUMULÉ, depuis le début de la chaîne : chacune
 * pour soi, « 55 + 589 + 55 » faisait 699 sous une platine de 700.
 */
export function chaineDeCotes(
  s: DrawScene,
  points: readonly Pt[],
  decalage: number,
  valeurs: readonly number[],
  opts: CoteOptions & { readonly total?: boolean; readonly decalageTotal?: number } = {},
): void {
  if (points.length < 2) return;
  const { total: avecTotal, decalageTotal, ...cote } = opts;
  let cumul = 0;
  const entieres = valeurs.map((v) => {
    const avant = roundMm(cumul);
    cumul += v;
    return roundMm(cumul) - avant;
  });
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i] as Pt;
    const b = points[i + 1] as Pt;
    const options = { attaches: true, ...cote };
    if (i === 0 && points.length > 2) coteLineaire(s, b, a, -decalage, entieres[i] ?? 0, options);
    else coteLineaire(s, a, b, decalage, entieres[i] ?? 0, options);
  }
  if (avecTotal !== false && points.length > 2) {
    coteLineaire(
      s,
      points[0] as Pt,
      points[points.length - 1] as Pt,
      decalageTotal ?? decalage + 10,
      cumul,
      { ...cote, attaches: false },
    );
  }
}

/**
 * Cote d'entraxes répétés, notée « n × entraxe = total ». Une seule cote
 * remplace n cotes identiques : c'est plus court à lire et sans ambiguïté.
 *
 * L'entraxe prend une décimale quand, au millimètre, l'égalité serait fausse.
 */
export function coteRepetee(
  s: DrawScene,
  a: Pt,
  b: Pt,
  decalage: number,
  nombre: number,
  entraxe: number,
  opts: CoteOptions = {},
): void {
  const total = nombre * entraxe;
  const texte = `${foisLePas(nombre, entraxe)} = ${roundMm(total)}`;
  coteLineaire(s, a, b, decalage, total, nombre > 1 ? { ...opts, texte } : opts);
}

/** « 5 × 6000 » ; au dixième quand le millimètre rond n'y retomberait pas sur le total. */
export function foisLePas(nombre: number, entraxe: number): string {
  const juste = nombre * roundMm(entraxe) === roundMm(nombre * entraxe);
  return `${nombre} × ${juste ? roundMm(entraxe) : decimal(entraxe, 1)}`;
}

/**
 * Cote de niveau : le triangle normalisé posé sur la ligne, avec l'altitude en
 * mètres. C'est la notation utilisée pour les hauteurs d'un bâtiment. `sens` dit
 * de quel côté du triangle elle s'écrit : +1 à droite, −1 à gauche.
 */
export function coteNiveau(s: DrawScene, at: Pt, altitudeMm: number, longueurTrait = 18, sens: 1 | -1 = 1): void {
  const t = 2.4;
  s.polyligne([pt(at.x, at.y), pt(at.x - t, at.y + t * 1.6), pt(at.x + t, at.y + t * 1.6)], true, 'cotation');
  s.ligne(at, pt(at.x + sens * longueurTrait, at.y), 'cotation');
  s.texte(pt(at.x + sens * (longueurTrait - 1), at.y + 1.2), formatNiveau(altitudeMm), {
    hauteur: 2.2,
    ancrage: sens > 0 ? 'droite' : 'gauche',
  });
}

/** Altitude en mètres, trois décimales et signe explicite : « +7,000 », et « ±0,000 » pour le niveau de référence. */
export function formatNiveau(mm: number): string {
  const arrondi = Math.round(mm);
  const signe = arrondi === 0 ? '±' : arrondi > 0 ? '+' : '−';
  return `${signe}${decimal(Math.abs(arrondi) / 1000, 3)}`;
}

const HAUTEUR_REPERE = 2.5;
/** Trois signes y tiennent : toutes les bulles d'un dossier courant ont la même taille. */
const RAYON_BULLE = 4.2;

/**
 * Rayon d'une bulle : le repère tient dedans, coins compris.
 * ⚠ Choisi planche par planche (3,2 mm sur les plans d'assemblage), il laissait
 * « GC3 » dépasser des deux côtés, le cercle passant sur ses lettres.
 */
export function rayonDeBulle(repere: string): number {
  return Math.max(RAYON_BULLE, Math.hypot(largeurTexte(repere, HAUTEUR_REPERE, true), HAUTEUR_REPERE) / 2 + 0.35);
}

/** Bulle de repère : le cercle contenant le repère de la pièce, et son attache. */
export function bulleRepere(s: DrawScene, at: Pt, vers: Pt, repere: string): void {
  const rayon = rayonDeBulle(repere);
  const l = norme(at, vers);
  if (l > 1e-9) {
    const ux = (vers.x - at.x) / l;
    const uy = (vers.y - at.y) / l;
    s.ligne(pt(at.x + ux * rayon, at.y + uy * rayon), vers, 'reperage');
  }
  s.cercle(at, rayon, 'reperage');
  s.texte(at, repere, {
    hauteur: HAUTEUR_REPERE,
    ancrage: 'centre',
    ligneDeBase: 'milieu',
    gras: true,
    layer: 'reperage',
  });
}

/** Pointe de flèche pleine en `at` ; (ux, uy) va de la pointe vers la queue. */
export function fleche(s: DrawScene, at: Pt, ux: number, uy: number, l = FLECHE_L): void {
  const bx = at.x + ux * l;
  const by = at.y + uy * l;
  const demi = (FLECHE_D * l) / FLECHE_L;
  const nx = -uy * demi;
  const ny = ux * demi;
  s.remplissage(
    [pt(at.x, at.y), pt(bx + nx, by + ny), pt(bx - nx, by - ny)],
    [],
    0,
    'cotation',
  );
}
