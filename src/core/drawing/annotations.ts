import { decimal } from '../math/nombre';
import { deg2rad, rad2deg, roundMm } from '../math/tolerance';
import { angleLisible, coteLineaire, coteProjetee, fleche, FLECHE_L, HAUTEUR_TEXTE } from './dimension';
import { DrawScene, pt, type DrawEntity, type Pt } from './scene';

/**
 * COTES ET REPÈRES DU DESSINATEUR — gardés entiers, pour rester modifiables.
 *
 * Une cote retient ce qu'elle mesure, pas ses traits : on tire une de ses origines,
 * et son chiffre suit. Les traits ne naissent qu'au moment de dessiner, ici, les
 * mêmes pour l'écran, le PDF et le DXF.
 *
 * ⚠ Tout est en millimètres papier ; seul le chiffre inscrit est en millimètres réels. Une
 * planche a plusieurs échelles : la cote retient celle de la vue qu'elle mesure (`regle.ts`).
 */

/**
 * Échelle de la vue que mesure une cote : 1 mm de papier en vaut autant. ⚠ 0 : à relire là où
 * elle est. Les dossiers d'avant ne la disaient pas, et cotaient tout à celle du cartouche.
 */
export type EchelleDeCote = number;

/** Longueur entre deux points. */
export interface CoteDessin {
  readonly kind: 'cote';
  readonly a: Pt;
  readonly b: Pt;
  /** Décalage de la ligne de cote, compté de `a`, à gauche de la direction mesurée (mm papier). */
  readonly decalage: number;
  /** Texte imposé ; vide : la valeur réelle. */
  readonly texte: string;
  readonly layer: 'cotation';
  /** Direction mesurée (rad) : 0 pour l'horizontale. Absente, c'est celle de `a` vers `b`. */
  readonly direction?: number;
  readonly echelle: EchelleDeCote;
  /** Ce que la vue, interrompue, saute entre `a` et `b` (mm réels). */
  readonly saut?: Pt;
}

/** Rayon ou diamètre d'un cercle ou d'un arc. */
export interface CoteDeRayon {
  readonly kind: 'cote-rayon';
  readonly c: Pt;
  readonly r: number;
  /** Rayon à l'échelle, si le cercle est dessiné plus gros que nature. */
  readonly reel?: number;
  /** Où se lit le chiffre. */
  readonly vers: Pt;
  readonly diametre: boolean;
  readonly texte: string;
  readonly layer: 'cotation';
  readonly echelle: EchelleDeCote;
}

/** Angle entre deux directions, du côté balayé de `a` vers `b` dans le sens trigonométrique. */
export interface CoteDAngle {
  readonly kind: 'cote-angle';
  readonly sommet: Pt;
  readonly a: Pt;
  readonly b: Pt;
  /** Rayon de l'arc de cote (mm papier). */
  readonly r: number;
  readonly texte: string;
  readonly layer: 'cotation';
}

/** Ligne de repère : une flèche, un coude, un texte. */
export interface Repere {
  readonly kind: 'repere';
  /** De la pointe au bout de la ligne. */
  readonly points: readonly Pt[];
  readonly texte: string;
  readonly hauteur: number;
  readonly layer: 'texte';
}

export type Annotation = CoteDessin | CoteDeRayon | CoteDAngle | Repere;

const ANNOTATIONS: ReadonlySet<string> = new Set<Annotation['kind']>(['cote', 'cote-rayon', 'cote-angle', 'repere']);
export const estAnnotation = (e: { readonly kind: string }): e is Annotation => ANNOTATIONS.has(e.kind);

/** Tiret horizontal sous le chiffre d'un rayon ou au bout d'un repère. */
const TIRET = 4;

/** Direction que mesure une cote. */
export const directionDe = (c: CoteDessin): number => c.direction ?? Math.atan2(c.b.y - c.a.y, c.b.x - c.a.x);

/** Ce que mesure une annotation : mm réels, ou degrés pour un angle. */
export function valeurDe(e: Annotation): number {
  switch (e.kind) {
    case 'cote': {
      const [x, y] = [(e.b.x - e.a.x) * e.echelle + (e.saut?.x ?? 0), (e.b.y - e.a.y) * e.echelle + (e.saut?.y ?? 0)];
      return e.direction === undefined ? Math.hypot(x, y) : Math.abs(x * Math.cos(e.direction) + y * Math.sin(e.direction));
    }
    case 'cote-rayon':
      return (e.reel ?? e.r) * (e.diametre ? 2 : 1) * e.echelle;
    case 'cote-angle':
      return rad2deg(balayage(e));
    case 'repere':
      return 0;
  }
}

/** Dans un texte imposé, la place de la mesure : « 2 × <> » suit encore ce que la cote mesure. */
export const MESURE = '<>';

/** Ce qui s'inscrit : la mesure, ou le texte imposé, qui peut la contenir. */
export function inscription(e: Annotation): string {
  if (e.kind === 'repere') return e.texte;
  const v = valeurDe(e);
  // « 90° », et non « 90,0° » : un angle rond s'écrit rond.
  const mesure = e.kind === 'cote-angle' ? `${decimal(v, 1).replace(/,0$/, '')}°` : `${e.kind === 'cote' ? '' : e.diametre ? 'Ø' : 'R'}${roundMm(v)}`;
  return e.texte === '' ? mesure : e.texte.split(MESURE).join(mesure);
}

/** Angle balayé de `a` vers `b`, dans ]0, 2π]. */
function balayage(e: CoteDAngle): number {
  const de = Math.atan2(e.a.y - e.sommet.y, e.a.x - e.sommet.x);
  let v = Math.atan2(e.b.y - e.sommet.y, e.b.x - e.sommet.x) - de;
  while (v <= 1e-9) v += 2 * Math.PI;
  return v;
}

/** Les traits d'une annotation. */
export function traitsDAnnotation(e: Annotation): DrawEntity[] {
  const s = new DrawScene();
  switch (e.kind) {
    case 'cote':
      if (e.direction === undefined) coteLineaire(s, e.a, e.b, e.decalage, valeurDe(e), { texte: inscription(e) });
      else coteProjetee(s, e.a, e.b, e.direction, e.decalage, valeurDe(e), { texte: inscription(e) });
      break;
    case 'cote-rayon':
      tracerUnRayon(s, e, inscription(e));
      break;
    case 'cote-angle':
      tracerUnAngle(s, e, inscription(e));
      break;
    case 'repere':
      tracerUnRepere(s, e);
      break;
  }
  return [...s.entities];
}

function tracerUnRayon(s: DrawScene, e: CoteDeRayon, texte: string): void {
  const d = Math.hypot(e.vers.x - e.c.x, e.vers.y - e.c.y);
  const [ux, uy] = d < 1e-9 ? [1, 0] : [(e.vers.x - e.c.x) / d, (e.vers.y - e.c.y) / d];
  const bord = pt(e.c.x + ux * e.r, e.c.y + uy * e.r);
  const dedans = d < e.r;
  // Un diamètre traverse ; un rayon part du centre, ou touche l'arc du dehors.
  const depart = e.diametre ? pt(e.c.x - ux * e.r, e.c.y - uy * e.r) : dedans ? e.c : bord;
  s.ligne(depart, dedans ? bord : e.vers, 'cotation');
  const corps = dedans || e.diametre ? -1 : 1;
  if (e.r > FLECHE_L || corps === 1) fleche(s, bord, corps * ux, corps * uy);
  else fleche(s, bord, ux, uy);
  if (e.diametre && e.r > FLECHE_L) fleche(s, depart, ux, uy);
  if (dedans) {
    // Dans le cercle, le chiffre se lit le long de son trait : un tiret irait couper le bord.
    const rotation = angleLisible(ux, uy);
    const [nx, ny] = [-Math.sin(deg2rad(rotation)), Math.cos(deg2rad(rotation))];
    s.texte(pt(e.vers.x + nx, e.vers.y + ny), texte, { hauteur: HAUTEUR_TEXTE, ancrage: 'centre', ligneDeBase: 'bas', rotation });
    return;
  }
  const cote = ux >= 0 ? 1 : -1;
  s.ligne(e.vers, pt(e.vers.x + cote * TIRET, e.vers.y), 'cotation');
  s.texte(pt(e.vers.x + cote * (TIRET + 1), e.vers.y), texte, { hauteur: HAUTEUR_TEXTE, ancrage: cote > 0 ? 'gauche' : 'droite', ligneDeBase: 'milieu' });
}

function tracerUnAngle(s: DrawScene, e: CoteDAngle, texte: string): void {
  const a0 = Math.atan2(e.a.y - e.sommet.y, e.a.x - e.sommet.x);
  const v = balayage(e);
  const sur = (a: number, r = e.r): Pt => pt(e.sommet.x + r * Math.cos(a), e.sommet.y + r * Math.sin(a));
  // Un côté plus court que l'arc de cote se prolonge jusqu'à lui.
  for (const [p, a] of [
    [e.a, a0],
    [e.b, a0 + v],
  ] as const) {
    const l = Math.hypot(p.x - e.sommet.x, p.y - e.sommet.y);
    if (l < e.r) s.ligne(sur(a, l + 1), sur(a, e.r + 1.5), 'cotation');
  }
  s.arc(e.sommet, e.r, a0, a0 + v, 'cotation');
  if (e.r * v > 2.5 * FLECHE_L) {
    fleche(s, sur(a0), -Math.sin(a0 + FLECHE_L / 2 / e.r), Math.cos(a0 + FLECHE_L / 2 / e.r));
    fleche(s, sur(a0 + v), Math.sin(a0 + v - FLECHE_L / 2 / e.r), -Math.cos(a0 + v - FLECHE_L / 2 / e.r));
  }
  const m = a0 + v / 2;
  s.texte(sur(m, e.r + 1.6 + Math.abs(Math.cos(m)) * texte.length * 0.6), texte, { hauteur: HAUTEUR_TEXTE, ancrage: 'centre', ligneDeBase: 'milieu' });
}

function tracerUnRepere(s: DrawScene, e: Repere): void {
  const [pointe, suivant] = e.points;
  const bout = e.points[e.points.length - 1];
  const avant = e.points[e.points.length - 2];
  if (!pointe || !suivant || !bout || !avant) return;
  if (e.points.length > 2) s.polyligne(e.points, false, 'texte');
  else s.ligne(pointe, suivant, 'texte');
  const l = Math.hypot(suivant.x - pointe.x, suivant.y - pointe.y) || 1;
  fleche(s, pointe, (suivant.x - pointe.x) / l, (suivant.y - pointe.y) / l);
  const cote = bout.x >= avant.x ? 1 : -1;
  // Une ligne qui finit à l'horizontale porte déjà le texte à son bout.
  const plat = Math.abs(bout.y - avant.y) < 1e-6;
  const at = pt(bout.x + (plat ? 0 : cote * TIRET), bout.y);
  if (!plat) s.ligne(bout, at, 'texte');
  s.texte(pt(at.x + cote, at.y), e.texte, { hauteur: e.hauteur, ancrage: cote > 0 ? 'gauche' : 'droite', ligneDeBase: 'milieu', layer: 'texte' });
}
