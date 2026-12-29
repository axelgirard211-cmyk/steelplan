import { decimal } from '../../math/nombre';
import { getProfile } from '../../catalog/index';
import { abreger, employes, PORTEUSES } from '../../build/employes';
import { gabaritLibre, type GabaritLibre } from '../../build/gabarit';
import type { StructuralModel } from '../../build/types';
import { memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, dot, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { rad2deg } from '../../math/tolerance';
import { frameStations, leftSlopeRad, ridgeHeight, ridgeY, rightSlopeRad, type GridParams } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { cadrerSurFeuille, type Marges } from '../cadrage';
import { coteLineaire } from '../dimension';
import { dessinerCadre, type CartoucheData, type SheetFormat } from '../layout';
import { renvoisDeDetail } from '../coupeRepere';
import { poserAuMieux, type Boite } from '../encombrement';
import { DrawScene, pt, unionBbox, type Bbox, type Pt } from '../scene';
import { etiqueterPieces } from '../reperage';
import type { Sheet } from '../sheet';
import { coinsDeSection, embrasser, emprise, silhouette, tracer } from '../silhouette';
import { appliquer, project, VUE_TRANSVERSALE, type Transform2D, type ViewDir } from '../view';
import { axesDansLaVue, HAUTEUR_TRAME, LARGEUR_NIVEAUX, niveauxACote, solSous, trameSousLaVue } from './habillage';
import { contoursDesJarrets, tracerJarrets } from './reperageVues';

/**
 * COUPES TRANSVERSALES : le portique ou la ferme en vraie forme, les pannes et
 * les lisses coupées en section hachurée.
 *
 * Ces planches situent les pièces les unes par rapport aux autres et portent les
 * cotes de trame. Elles ne remplacent pas les plans de débit : les cotes de
 * fabrication (longueurs de coupe, angles, perçages) restent sur ceux-ci, ici on
 * cote la GÉOMÉTRIE DU BÂTIMENT.
 */

export interface EnsembleOptions {
  readonly format?: SheetFormat;
  readonly page: number;
  readonly total: number;
  readonly meta: CartoucheData['meta'];
}

/** Renvoi vers une planche de détail, tracé sur la coupe qui porte le nœud. */
export interface RenvoiDetail {
  readonly lettre: string;
  readonly point: Vec3;
  /** Rayon de la zone détaillée, en mm de modèle. */
  readonly rayon: number;
}

/** Les renvois d'une vue, leurs bulles tournées vers le dehors de l'ouvrage. Rend ce qu'elles occupent. */
export function tracerRenvois(s: DrawScene, t: Transform2D, v: ViewDir, renvois: readonly RenvoiDetail[], centreVue: Pt): Boite[] {
  return renvoisDeDetail(
    s,
    renvois.map((r) => {
      const centre = appliquer(t, project(r.point, v));
      return { centre, rayon: r.rayon * t.facteur, lettre: r.lettre, dehors: pt(centre.x - centreVue.x, centre.y - centreVue.y) };
    }),
  );
}

export function sheetCoupe(
  model: StructuralModel,
  p: ProjectParams,
  station: number,
  lettre: string,
  opts: EnsembleOptions,
  renvois: readonly RenvoiDetail[] = [],
): Sheet {
  const g = p.grid;
  const x0 = frameStations(g)[station] ?? 0;
  const v = VUE_TRANSVERSALE;
  const pignon = station === 0 || station === g.nBays;
  /*
   * ⚠ Le titre porte la LETTRE, pas seulement le numéro de file. C'est elle qui
   * fait le lien avec le trait de coupe tracé sur la vue en plan : « Coupe A-A »
   * se retrouve sans compter les files, ce qui est précisément le comptage dont
   * on se trompe.
   */
  const titre = `Coupe ${lettre}-${lettre} — file ${station + 1}${pignon ? ' (pignon)' : ''}`;

  const dansLePlan = model.members.filter((m) => estDansLePlan(m, x0));
  // Barres traversant le plan : elles se voient en section, là où il les tranche.
  const traversantes = model.members.filter((m) => traverse(m, x0)).map((m) => ({ m, ou: percee(m, x0) }));
  const jarrets = contoursDesJarrets(model, x0, v);

  /*
   * Le cercle d'un renvoi se mesure sur le bâtiment, sa bulle sur le papier : le
   * premier compte dans l'emprise, la seconde dans les marges.
   */
  const bati = embrasser(emprise(dansLePlan, v), [
    ...traversantes.flatMap(({ m, ou }) => coinsDeSection(m, v, ou)),
    ...jarrets.flat(),
    ...axesDansLaVue(g, v, ridgeHeight(g)),
  ]);
  const cercles = renvois.map((r) => ({ c: project(r.point, v), r: r.rayon }));
  const objet = cercles.reduce((e, { c, r }) => unionBbox(e, { min: pt(c.x - r, c.y - r), max: pt(c.x + r, c.y + r) }), bati);
  const { format, echelle, t, fenetre } = cadrerSurFeuille(objet, renvois.length > 0 ? MARGES_AVEC_RENVOIS : MARGES, opts.format);
  const s = new DrawScene();
  dessinerCadre(s, format, { meta: opts.meta, titre, echelle, page: opts.page, total: opts.total });
  const dessin: Bbox = { min: appliquer(t, bati.min), max: appliquer(t, bati.max) };

  for (const m of dansLePlan) tracer(s, t, silhouette(m, v), m.role === 'contreventement' ? 'contour-fin' : 'contour');
  for (const { m, ou } of traversantes) sectionCoupee(s, t, m, v, ou);
  tracerJarrets(s, t, jarrets, true);

  /*
   * Renvois de détail d'abord : les cotes passent dessous, et les étiquettes des
   * pièces les contournent — une bulle déplacée ne désignerait plus son nœud.
   */
  const centreVue = appliquer(t, project({ x: x0, y: g.span / 2, z: g.eaveHeight / 2 }, v));
  const bulles = tracerRenvois(s, t, v, renvois, centreVue);
  const ySol = appliquer(t, pt(0, 0)).y;
  const bas = Math.min(ySol, ...bulles.map((b) => b.y0 + 5), ...cercles.map(({ c, r }) => appliquer(t, pt(c.x, c.y - r)).y + 6));
  const potelets = pignon ? dansLePlan.filter((m) => m.role === 'potelet').map((m) => m.start.y) : [];
  coterCoupe(s, t, p, { dessin, bas, potelets });
  // Un pignon que ses potelets ou sa palée remplissent n'est pas un passage.
  if (!dansLePlan.some((m) => m.role === 'potelet' || m.role === 'contreventement')) {
    coterPassage(s, t, g, gabaritLibre(model, x0), cercles.map(({ c, r }) => ({ c: appliquer(t, c), r: r * t.facteur })));
  }

  for (const [i, l] of rappelDesProfils(dansLePlan).entries()) s.texte(pt(fenetre.min.x, fenetre.max.y - 5 - 4 * i), l, { hauteur: 2.5 });

  /*
   * ⚠ Repérage AVEC LE PROFIL, et pas seulement une bulle portant le repère.
   * Une bulle « TR1 » oblige à ouvrir la nomenclature pour savoir quel acier
   * commander ou vérifier ; « TR1 · IPE 360 » se lit sur place. Les pièces
   * TRAVERSANTES sont nommées elles aussi : sur une coupe transversale, les
   * pannes et les lisses vues en section sont la moitié de ce qu'on cherche à
   * situer, et elles n'avaient aucune étiquette.
   */
  const cotes = { x0: dessin.max.x + HAUTEURS.egout - 1, x1: fenetre.max.x + 40, y0: fenetre.min.y, y1: fenetre.max.y };
  const trame = { x0: fenetre.min.x - 40, x1: fenetre.max.x + 40, y0: fenetre.min.y - 40, y1: ySol - 1 };
  etiqueterPieces(s, t, v, [...dansLePlan, ...traversantes.map(({ m, ou }) => tranche(m, ou))], { fenetre, occupe: [...bulles, cotes, trame], cachent: dansLePlan });
  return { id: `coupe-${lettre}`, kind: 'coupe', titre, format, echelle, scene: s };
}

/** Rappel des profils de CE portique : celui du pignon, ou celui que la main a changé, n'a pas ceux des autres. */
function rappelDesProfils(membres: readonly Member[]): string[] {
  return PORTEUSES.flatMap(([nom, groupes]) => {
    const l = [...new Set(groupes.flatMap((roles) => employes(membres, roles)))];
    return l.length > 0 ? [`${nom} ${abreger(l).join(' / ')}`] : [];
  });
}

/** Reste-t-il une pièce à couper à cette file ? La main peut avoir effacé son portique, ou emporté le bâtiment ailleurs. */
export function coupeQuelqueChose(model: StructuralModel, p: ProjectParams, station: number): boolean {
  const x0 = frameStations(p.grid)[station] ?? 0;
  return model.members.some((m) => estDansLePlan(m, x0) || traverse(m, x0));
}

/** La barre passe-t-elle d'un côté à l'autre du plan de coupe, ou s'y arrête-t-elle ? */
const traverse = (m: Member, x0: number): boolean =>
  (m.start.x - x0) * (m.end.x - x0) < -1 || (Math.abs(m.start.x - x0) < 1) !== (Math.abs(m.end.x - x0) < 1);

/** Demi-gousset que deux cornières jumelées peuvent enserrer (mm). */
const DEMI_GOUSSET = 15;

/**
 * La pièce est-elle dans le plan de la coupe ? Parallèle à lui, et sa matière au
 * plus à un demi-gousset.
 * ⚠ Demander à son AXE d'être dans le plan excluait les cornières jumelées : la
 * coupe d'une halle à treillis montrait deux poteaux et des pannes en l'air.
 */
function estDansLePlan(m: Member, x0: number): boolean {
  if (Math.abs(m.start.x - m.end.x) > 1) return false;
  const f = memberFrame(m);
  const xs = sectionOutline(getProfile(m.profileId), 6).outer.map((q) => sectionPointAt(f, m.start, 0, q).x);
  return Math.min(...xs) <= x0 + DEMI_GOUSSET && Math.max(...xs) >= x0 - DEMI_GOUSSET;
}

/**
 * Où une barre perce le plan de la coupe.
 * ⚠ Une barre biaise, posée ou déplacée à la main, était dessinée à son ORIGINE :
 * parfois à cent mètres de la coupe, et de la feuille.
 */
function percee(m: Member, x0: number): Vec3 {
  const k = Math.min(1, Math.max(0, (x0 - m.start.x) / (m.end.x - m.start.x)));
  return add(m.start, scale(sub(m.end, m.start), k));
}

/** Ce que la coupe montre d'une barre biaise : la tranche où accrocher son repère, vue en bout. */
function tranche(m: Member, ou: Vec3): Member {
  const biaise = Math.hypot(m.end.y - m.start.y, m.end.z - m.start.z) > 1;
  return biaise ? { ...m, start: ou, end: add(ou, v3(1, 0, 0)) } : m;
}

/** Lignes de cote des hauteurs, à droite du dessin (mm papier). */
const HAUTEURS = { egout: 24, faitage: 32 } as const;
const MARGES: Marges = { gauche: 28, droite: HAUTEURS.faitage + 3 + LARGEUR_NIVEAUX, haut: 18, bas: HAUTEUR_TRAME };
/** Au-delà des cercles de renvoi : la ligne de rappel, la bulle et le mot « Détail ». */
const MARGES_AVEC_RENVOIS: Marges = { ...MARGES, gauche: 32, haut: 20, bas: HAUTEUR_TRAME + 2 };

/** Section hachurée d'une barre traversant le plan de coupe, au point où il la tranche. */
export function sectionCoupee(s: DrawScene, t: Transform2D, m: Member, v: ViewDir, ou: Vec3 = m.start): void {
  const profil = getProfile(m.profileId);
  const f = memberFrame(m);
  const contour = sectionOutline(profil, 6);
  const centre = project(ou, v);

  const en2d = (q: { y: number; z: number }): Pt => {
    const offset: Vec3 = {
      x: f.ay.x * q.y + f.az.x * q.z,
      y: f.ay.y * q.y + f.az.y * q.z,
      z: f.ay.z * q.y + f.az.z * q.z,
    };
    return appliquer(t, pt(centre.x + dot(offset, v.right), centre.y + dot(offset, v.up)));
  };
  const ext = contour.outer.map(en2d);
  const trous = contour.holes.map((r) => r.map(en2d));
  s.hachure(ext, trous, 1.2, 45);
  s.polyligne(ext, true, 'contour-fin');
  for (const r of trous) s.polyligne(r, true, 'contour-fin');
}

/** Cotation d'une coupe : files et portée dessous, hauteurs et niveaux à droite, pente sur le versant. */
function coterCoupe(
  s: DrawScene,
  t: Transform2D,
  p: ProjectParams,
  place: { readonly dessin: Bbox; readonly bas: number; readonly potelets: readonly number[] },
): void {
  const g = p.grid;
  const P = (y: number, z: number): Pt => appliquer(t, pt(y, z));
  const yr = ridgeY(g);
  const zr = ridgeHeight(g);
  const bipente = g.roofType === 'bipente';
  const { dessin, bas, potelets } = place;

  // Axes : les files de poteaux et le faîtage rattachent les cotes à la trame.
  for (const [y, haut] of [[0, g.eaveHeight], [g.span, bipente ? g.eaveHeight : zr], ...(bipente ? [[yr, zr]] : [])] as const) {
    s.ligne(pt(P(y, 0).x, bas), pt(P(y, 0).x, P(0, haut).y + 7), 'axe');
  }
  solSous(s, dessin, P(0, 0).y);
  const intermediaires = potelets.length > 0 ? potelets : bipente ? [yr] : [];
  trameSousLaVue(
    s,
    [{ x: P(0, 0).x, v: 0, file: 'A' }, ...intermediaires.map((y) => ({ x: P(y, 0).x, v: y })), { x: P(g.span, 0).x, v: g.span, file: 'B' }],
    bas,
  );

  // Hauteurs à droite du bâtiment, prolongées par leurs niveaux.
  const xd = dessin.max.x;
  const hauteurs = [{ z: g.eaveHeight, d: HAUTEURS.egout }, ...(zr - g.eaveHeight > 1 ? [{ z: zr, d: HAUTEURS.faitage }] : [])];
  for (const { z, d } of hauteurs) coteLineaire(s, pt(xd, P(0, 0).y), pt(xd, P(0, z).y), -d, z);
  niveauxACote(s, [0, ...hauteurs.map((h) => h.z)].map((z) => ({ y: P(0, z).y, altitude: z })), xd + HAUTEURS.faitage + 2, 1);

  // La pente au-dessus de chaque versant, une seule fois quand ils sont pareils.
  const versants = [
    { egout: 0, faitage: bipente ? yr : g.span, pente: g.slope, angle: leftSlopeRad(g) },
    ...(bipente && g.asymmetric ? [{ egout: g.span, faitage: yr, pente: g.slopeRight, angle: rightSlopeRad(g) }] : []),
  ];
  for (const x of versants) {
    // Aussi près du versant que les pannes le permettent : en son milieu, sinon à côté des renvois de détail.
    const ecrire = (part: number, h: number) => (b: DrawScene): void => {
      const y = x.egout + part * (x.faitage - x.egout);
      const z = g.eaveHeight + Math.abs(y - x.egout) * Math.tan(x.angle);
      b.texte(pt(P(y, 0).x, P(0, z).y + h), libelleDePente(g, x.pente, x.angle), { hauteur: 2.5, ancrage: 'centre' });
    };
    const [pres, loin] = [[9, 11, 13], [15, 18, 22]];
    const ailleurs = [0.4, 0.6, 0.3, 0.7, 0.2, 0.8];
    poserAuMieux(
      s,
      [...pres.map((h) => ecrire(0.5, h)), ...ailleurs.flatMap((part) => pres.map((h) => ecrire(part, h))), ...[0.5, ...ailleurs].flatMap((part) => loin.map((h) => ecrire(part, h)))],
      undefined,
      0.6,
    );
  }
}

/** Où se posent les cotes du passage libre (mm papier) : du poteau pour la hauteur, du sol pour la largeur. */
const PASSAGE = { duPoteau: [12, 18, 24, 30, 36], duSol: [20, 16, 24, 28, 12] } as const;

/**
 * LE PASSAGE LIBRE, coté dans le vide du portique : la hauteur qui dit si le camion entre
 * ne se lit ni à l'égout ni au faîtage. À côté des cercles de renvoi, et hors de l'axe.
 */
function coterPassage(s: DrawScene, t: Transform2D, g: GridParams, libre: GabaritLibre, cercles: readonly { readonly c: Pt; readonly r: number }[]): void {
  const P = (y: number, z: number): Pt => appliquer(t, pt(y, z));
  // Sans poteau d'un côté, il reste la hauteur à coter ; sans toiture, la largeur.
  const [y0, y1] = libre.largeur > 0 ? libre.nus : [0, g.span];
  const degage = (ecarts: readonly number[], touche: (d: number) => boolean): number => ecarts.find((d) => !touche(d)) ?? (ecarts[0] as number);

  const sol = P(0, 0).y;
  const h = degage(PASSAGE.duSol, (d) => cercles.some(({ c, r }) => Math.abs(sol + d - c.y) < r) || d > 0.4 * (P(0, libre.hauteur || g.eaveHeight).y - sol));
  if (libre.largeur > 0) {
    poserAuMieux(
      s,
      [0.5, 0.25, 0.75].map((position) => (b: DrawScene) => {
        coteLineaire(b, pt(P(y0, 0).x, sol), pt(P(y1, 0).x, sol), h, libre.largeur, { suffixe: ' entre poteaux', attaches: false, position });
      }),
    );
  }
  if (libre.hauteur === 0) return;

  const [y, sens] = libre.cote === 'droite' ? [y1, 1] : [y0, -1];
  const [pied, haut] = [P(y, 0), P(y, libre.hauteur)];
  const e = degage(PASSAGE.duPoteau, (d) => cercles.some(({ c, r }) => Math.abs(pied.x - sens * d - c.x) < r));
  poserAuMieux(
    s,
    [` sous ${libre.sous}`, ''].flatMap((suffixe) =>
      [0.65, 0.5].map((position) => (b: DrawScene) => coteLineaire(b, pied, haut, sens * e, libre.hauteur, { suffixe, position })),
    ),
  );
}

/**
 * La pente dans l'unité où elle a été saisie, et sa correspondance entre parenthèses.
 * ⚠ « pente 10 % » s'écrivait quelle que soit l'unité : 10 degrés font 17,6 %.
 */
function libelleDePente(g: GridParams, pente: number, angle: number): string {
  const saisie = decimal(pente, Number.isInteger(pente) ? 0 : 1);
  return g.slopeUnit === 'degres'
    ? `pente ${saisie}° (${decimal(100 * Math.tan(angle), 1)} %)`
    : `pente ${saisie} % (${decimal(rad2deg(angle), 1)}°)`;
}
