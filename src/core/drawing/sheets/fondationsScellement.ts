import { lotsDeTiges, surLeSol, type Pied, type Scellement } from '../../bom/scellements';
import { getProfile } from '../../catalog/index';
import { memberFrame } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { listeDeReperes } from '../../checks/fondations';
import type { ProjectParams } from '../../model/project';
import { chaineDeCotes, coteLineaire, coteNiveau, fleche, formatNiveau } from '../dimension';
import { dessinerCadre, fenetreDe, type CartoucheData } from '../layout';
import { couperEnLignes, largeurTexte } from '../metriques';
import { ECHELLES } from '../scale';
import { DrawScene, pt, type Bbox, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { rupture } from './detailVues';

/**
 * SCELLEMENT : une bande par type de pied, vue de dessus, coupe et texte.
 *
 * ⚠ Longueur prise dans le béton, dépassement et arase n'étaient écrits nulle
 * part. Le maçon les demandait au téléphone, ou les devinait ; une tige trop
 * basse de deux filets se rallonge au poste à souder, sur un acier doux que le
 * calcul croyait intact.
 */

const FORMAT = 'A3' as const;
const PAR_PLANCHE = 2;
/** Bande de notes sous les types (mm papier). */
const NOTES = 11;
const TITRE = 9;
/** Colonnes d'une bande : vue en plan, coupe, texte (mm papier, depuis la gauche). */
const PLAN = 108;
const COUPE = 268;
/** Béton dessiné de part et d'autre de la platine : la place d'une cote de niveau. */
const BETON = 17;
/** Place des cotes autour de la vue en plan, et de part et d'autre de la coupe. */
const COTES_PLAN = { gauche: 24, bas: 24, droite: 21, haut: 7 } as const;
const COTES_COUPE = { gauche: 22, droite: 13 } as const;

export function sheetsScellement(types: readonly Scellement[], p: ProjectParams, opts: { readonly page: number; readonly total: number; readonly meta: CartoucheData['meta'] }): Sheet[] {
  const { min, max } = fenetreDe(FORMAT);
  const hauteur = (max.y - min.y - NOTES) / PAR_PLANCHE;
  const vues = types.map(vueDe);
  const tient = (v: Vue, e: number): boolean =>
    (v.emprise.max.x - v.emprise.min.x) / e + COTES_PLAN.gauche + COTES_PLAN.droite <= PLAN &&
    (v.emprise.max.y - v.emprise.min.y) / e + COTES_PLAN.bas + COTES_PLAN.haut <= hauteur - TITRE &&
    (v.coupe.x1 - v.coupe.x0) / e + 2 * BETON + COTES_COUPE.gauche + COTES_COUPE.droite <= COUPE - PLAN &&
    (v.coupe.haut - v.coupe.bas) / e + 4 <= hauteur - TITRE;
  // Une seule échelle pour la planche : on compare les pieds d'un coup d'œil.
  const echelle = ECHELLES.find((e) => vues.every((v) => tient(v, e))) ?? (ECHELLES.at(-1) as number);

  const pages = Math.ceil(vues.length / PAR_PLANCHE);
  return Array.from({ length: pages }, (_, i) => {
    const s = new DrawScene();
    for (const [k, v] of vues.slice(i * PAR_PLANCHE, (i + 1) * PAR_PLANCHE).entries()) {
      const haut = max.y - k * hauteur;
      if (k > 0) s.ligne(pt(min.x, haut), pt(max.x, haut), 'contour-fin');
      bande(s, v, p, echelle, { min: pt(min.x, haut - hauteur), max: pt(max.x, haut) });
    }
    const y = min.y + NOTES;
    s.ligne(pt(min.x, y), pt(max.x, y), 'contour-fin');
    s.texte(pt(min.x, y - 4.6), 'Niveau 0,000 : dessus des platines de poteaux. Le calage se coule une fois la charpente réglée.', { hauteur: 2.2 });
    s.texte(pt(min.x, y - 9), 'Forme du pied de tige (crosse ou plaque), cône d’arrachement et ferraillage du massif : à l’étude béton (EN 1992-4).', { hauteur: 2.2 });

    const nu = 'Scellement des tiges d’ancrage';
    const titre = pages > 1 ? `${nu} (${i + 1}/${pages})` : nu;
    dessinerCadre(s, FORMAT, { meta: opts.meta, titre, echelle, page: opts.page, total: opts.total });
    return { id: pages > 1 ? `fondations-scellement-${i + 1}` : 'fondations-scellement', kind: 'fondations', titre, format: FORMAT, echelle, scene: s };
  });
}

/** Un type de pied, ramené au croisement de ses axes (mm). */
interface Vue {
  readonly t: Scellement;
  readonly platine: readonly Pt[];
  readonly section: readonly Pt[];
  /** Axe propre du pied : il quitte l'axe de façade quand le pied est déporté. */
  readonly centre: Pt;
  readonly emprise: Bbox;
  readonly coupe: {
    /** La coupe suit les tiges les plus écartées : selon Y quand vrai, selon X sinon. */
    readonly surY: boolean;
    /** Bords de la platine le long de la coupe. */
    readonly x0: number;
    readonly x1: number;
    readonly haut: number;
    readonly bas: number;
  };
}

function vueDe(t: Scellement): Vue {
  const { platine, porteur } = t.pieds[0] as Pied;
  const moyenne = (l: readonly Pt[]): Pt => pt(l.reduce((a, q) => a + q.x, 0) / l.length, l.reduce((a, q) => a + q.y, 0) / l.length);
  const trous = moyenne(platine.holes.map(({ at }) => surLeSol(platine, at.y, at.z)));
  const tiges = moyenne(t.tiges);
  const depuisLAxe = (q: Pt): Pt => pt(q.x - trous.x + tiges.x, q.y - trous.y + tiges.y);
  const f = memberFrame(porteur);
  const contour = platine.outline.map((c) => depuisLAxe(surLeSol(platine, c.y, c.z)));
  const section = sectionOutline(getProfile(porteur.profileId), 4).outer.map((q) =>
    depuisLAxe(pt(porteur.start.x + f.ay.x * q.y + f.az.x * q.z, porteur.start.y + f.ay.y * q.y + f.az.y * q.z)),
  );
  const xs = [...contour.map((q) => q.x), 0];
  const ys = [...contour.map((q) => q.y), 0];
  const etendue = (l: readonly number[]): number => Math.max(...l) - Math.min(...l);
  const surY = etendue(t.tiges.map((q) => q.y)) >= etendue(t.tiges.map((q) => q.x));
  const bords = contour.map((q) => (surY ? q.y : q.x));
  const dessus = platine.origin.z + platine.thickness / 2;
  return {
    t,
    platine: contour,
    section,
    centre: depuisLAxe(pt(platine.origin.x, platine.origin.y)),
    emprise: { min: pt(Math.min(...xs), Math.min(...ys)), max: pt(Math.max(...xs), Math.max(...ys)) },
    coupe: { surY, x0: Math.min(...bords), x1: Math.max(...bords), haut: Math.max(dessus, t.arase + t.depassement) + 90, bas: t.arase - t.scellement - 60 },
  };
}

function bande(s: DrawScene, v: Vue, p: ProjectParams, e: number, zone: Bbox): void {
  const { t } = v;
  // Une même platine sert à deux déports : c'est lui qui les distingue.
  const deport = t.deport > 0.5 ? `, à ${Math.round(t.deport)} mm de l’axe de façade` : '';
  s.texte(pt(zone.min.x, zone.max.y - 6), `${t.mark} — ${nomDesPieds(t, true)}${deport}`, { hauteur: 3.2, gras: true });
  const haut = zone.max.y - TITRE;
  vueEnPlan(s, v, e, { min: zone.min, max: pt(zone.min.x + PLAN, haut) });
  coupe(s, v, e, { min: pt(zone.min.x + PLAN, zone.min.y), max: pt(zone.min.x + COUPE, haut) });
  texte(s, v, p, { min: pt(zone.min.x + COUPE + 8, zone.min.y), max: pt(zone.max.x, haut) });
}

/** Vue de dessus, cotée depuis les axes : c'est elle qu'on pique au sol. */
function vueEnPlan(s: DrawScene, v: Vue, e: number, zone: Bbox): void {
  const { t, emprise: b } = v;
  const largeur = (b.max.x - b.min.x) / e;
  const hauteur = (b.max.y - b.min.y) / e;
  const ox = zone.min.x + COTES_PLAN.gauche + (zone.max.x - zone.min.x - COTES_PLAN.gauche - COTES_PLAN.droite - largeur) / 2 - b.min.x / e;
  const oy = zone.min.y + COTES_PLAN.bas + (zone.max.y - zone.min.y - COTES_PLAN.bas - COTES_PLAN.haut - hauteur) / 2 - b.min.y / e;
  const P = (q: Pt): Pt => pt(ox + q.x / e, oy + q.y / e);
  const [bas, haut, gauche, droite] = [P(b.min).y, P(b.max).y, P(b.min).x, P(b.max).x];

  // Les deux axes qui se croisent au pied, nommés à leur bout.
  const facadeEnX = facadeSelonX(v);
  s.ligne(pt(ox, bas - 2.5), pt(ox, haut + 3), 'axe');
  s.ligne(pt(gauche - 2.5, oy), pt(droite + 3, oy), 'axe');
  const file = (t.pieds[0] as Pied).porteur.role === 'poteau' ? 'file' : 'axe du pied';
  const nomDebout = facadeEnX ? file : 'axe de façade';
  // Un axe au ras de la vue a ses cotes à sa gauche : son nom part alors vers la droite.
  const auRas = ox - gauche < largeurTexte(nomDebout, 1.9) / 2;
  s.texte(pt(auRas ? ox - 1 : ox, haut + 4), nomDebout, { hauteur: 1.9, ancrage: auRas ? 'gauche' : 'centre' });
  s.texte(pt(droite + 4, oy), facadeEnX ? 'axe de façade' : file, { hauteur: 1.9, ligneDeBase: 'milieu' });

  s.polyligne(v.section.map(P), true, 'contour-fin');
  s.polyligne(v.platine.map(P), true, 'contour');
  for (const q of t.tiges) {
    s.cercle(P(q), q.trou / 2 / e, 'contour-fin');
    s.cercle(P(q), q.d / 2 / e, 'contour');
  }

  // Tiges depuis les axes, puis déport du pied, puis platine hors tout.
  const croissants = (l: readonly number[]): number[] => [...new Set(l.map((x) => Math.round(x * 10) / 10))].sort((a, b) => a - b);
  const deportEnY = facadeEnX && Math.abs(v.centre.y) > 0.5;
  const deportEnX = !facadeEnX && Math.abs(v.centre.x) > 0.5;
  const cotesX = [croissants([...t.tiges.map((q) => q.x), ...(deportEnX ? [v.centre.x] : [0])]), ...(deportEnX ? [croissants([v.centre.x, 0])] : []), croissants(v.platine.map((q) => q.x))];
  const cotesY = [croissants([...t.tiges.map((q) => q.y), ...(deportEnY ? [v.centre.y] : [0])]), ...(deportEnY ? [croissants([v.centre.y, 0])] : []), croissants(v.platine.map((q) => q.y))];
  const PAS = 7;
  for (const [i, xs] of cotesX.filter((l) => l.length > 1).entries()) {
    enChaine(s, xs, (x) => pt(P(pt(x, 0)).x, bas), -(6 + i * PAS));
  }
  for (const [i, ys] of cotesY.filter((l) => l.length > 1).entries()) {
    enChaine(s, ys, (y) => pt(gauche, P(pt(0, y)).y), 6 + i * PAS);
  }

  // De quel côté tombe le pied : posé du mauvais côté de l'axe, il ne se rattrape pas.
  if (deportEnX) versLeDehors(s, pt(droite + 4, Math.max(haut - 2, oy + 4)), Math.sign(v.centre.x), 0);
  if (deportEnY) versLeDehors(s, pt(droite + 4, P(v.centre).y), 0, Math.sign(v.centre.y));
}

/**
 * « extérieur », et la flèche qui y mène.
 *
 * ⚠ Le mot seul s'écrivait au-dessus du pied. À côté d'un potelet qui n'est qu'à 30 mm de
 * l'axe de façade, il ne montrait aucun côté.
 */
function versLeDehors(s: DrawScene, at: Pt, ux: number, uy: number): void {
  const l = 5;
  const milieu = pt(at.x + (ux ? l / 2 : 1), at.y);
  const pointe = pt(milieu.x + (ux * l) / 2, milieu.y + (uy * l) / 2);
  s.ligne(pt(milieu.x - (ux * l) / 2, milieu.y - (uy * l) / 2), pointe, 'cotation');
  fleche(s, pointe, -ux, -uy, 2.4);
  s.texte(pt(at.x + (ux ? l : 2) + 1.5, at.y), 'extérieur', { hauteur: 1.9, gras: true, ligneDeBase: 'milieu' });
}

/** Cotes bout à bout entre des abscisses du modèle, à `decalage` du dessin. */
function enChaine(s: DrawScene, l: readonly number[], P: (v: number) => Pt, decalage: number): void {
  const valeurs = l.slice(1).map((v, i) => v - (l[i] as number));
  if (l.length === 2) coteLineaire(s, P(l[0] as number), P(l[1] as number), decalage, valeurs[0] as number, { hauteurTexte: 2.2 });
  else chaineDeCotes(s, l.map(P), decalage, valeurs, { hauteurTexte: 2.2, pointe: 2.4, total: false });
}

/** Coupe par les tiges : béton, calage, platine, écrous ; les niveaux à gauche, les longueurs à droite. */
function coupe(s: DrawScene, v: Vue, e: number, zone: Bbox): void {
  const { t } = v;
  const { surY, x0, x1, haut, bas } = v.coupe;
  const { platine } = t.pieds[0] as Pied;
  const largeur = (x1 - x0) / e;
  const place = zone.max.x - zone.min.x - COTES_COUPE.gauche - COTES_COUPE.droite - 2 * BETON;
  const gauche = zone.min.x + COTES_COUPE.gauche + BETON + (place - largeur) / 2;
  const base = zone.min.y + (zone.max.y - zone.min.y - (haut - bas) / e) / 2;
  const P = (x: number, z: number): Pt => pt(gauche + (x - x0) / e, base + (z - bas) / e);
  const rect = (xa: number, xb: number, za: number, zb: number): Pt[] => [P(xa, za), P(xb, za), P(xb, zb), P(xa, zb)];
  const [bg, bd] = [gauche - BETON, P(x1, 0).x + BETON];
  const yArase = P(0, t.arase).y;
  const yFond = P(0, bas).y;

  // Béton : coupé, donc hachuré ; le massif continue au-delà du dessin.
  s.hachure([pt(bg, yFond), pt(bd, yFond), pt(bd, yArase), pt(bg, yArase)], [], 4, 45);
  s.ligne(pt(bg, yArase), pt(bd, yArase), 'contour');
  rupture(s, pt(bg, yFond), pt(bg, yArase));
  rupture(s, pt(bd, yFond), pt(bd, yArase));

  // Calage, platine, fût.
  const dessous = platine.origin.z - platine.thickness / 2;
  const dessus = platine.origin.z + platine.thickness / 2;
  const calage = [P(x0 - t.calage, t.arase), P(x1 + t.calage, t.arase), P(x1, dessous), P(x0, dessous)];
  s.hachure(calage, [], 1.1, 45);
  s.polyligne(calage, true, 'contour-fin');
  s.hachure(rect(x0, x1, dessous, dessus), [], 0.9, 135);
  s.polyligne(rect(x0, x1, dessous, dessus), true, 'contour');
  const fibres = [...new Set(v.section.map((q) => Math.round((surY ? q.y : q.x) * 10) / 10))].sort((a, b) => a - b);
  const [f0, f1] = [fibres[0] as number, fibres.at(-1) as number];
  for (const x of [f0, f1]) s.ligne(P(x, dessus), P(x, haut), 'contour-fin');
  rupture(s, P(f0, haut), P(f1, haut));

  // Tiges, rondelles et écrous.
  const le = (q: { readonly x: number; readonly y: number }): number => Math.round((surY ? q.y : q.x) * 10) / 10;
  const positions = [...new Set(t.tiges.map(le))].sort((a, b) => a - b).map((x) => ({ x, d: Math.max(...t.tiges.filter((q) => le(q) === x).map((q) => q.d)) }));
  // Une tige plus fine que ses voisines dépasse moins : son écrou est moins haut.
  const depassement = (d: number): number => t.depassement - 2 * (t.tige.d - d);
  for (const { x, d } of positions) {
    const tete = t.arase + depassement(d);
    s.remplissage(rect(x - d / 2, x + d / 2, t.arase - t.scellement, tete), [], 1, 'contour');
    s.polyligne(rect(x - d / 2, x + d / 2, t.arase - t.scellement, tete), true, 'contour');
    s.polyligne(rect(x - 1.1 * d, x + 1.1 * d, dessus, dessus + 4), true, 'contour-fin');
    s.polyligne(rect(x - 0.87 * d, x + 0.87 * d, dessus + 4, dessus + 4 + 0.8 * d), true, 'contour-fin');
    s.ligne(P(x, t.arase - t.scellement - 30), P(x, tete + 30), 'axe');
  }

  // Niveaux. Décalés l'un de l'autre : 55 mm ne font que 3 mm de papier au 1:20.
  coteNiveau(s, pt(bg + 3, P(0, dessus).y), dessus, gauche - bg - 3);
  coteNiveau(s, pt(bg - 17, yArase), t.arase, 17);

  // Longueur scellée et dépassement, relevés sur la tige de droite.
  const xc = bd + 7;
  const droite = positions.at(-1) as (typeof positions)[number];
  const sort = depassement(droite.d);
  const tige = P(droite.x + droite.d / 2, 0).x;
  for (const z of [t.arase - t.scellement, t.arase + sort]) s.ligne(pt(tige + 1, P(0, z).y), pt(xc + 1.5, P(0, z).y), 'cotation');
  s.ligne(pt(bd, yArase), pt(xc + 1.5, yArase), 'cotation');
  chaineDeCotes(
    s,
    [t.arase - t.scellement, t.arase, t.arase + sort].map((z) => pt(xc, P(0, z).y)),
    0,
    [t.scellement, sort],
    { hauteurTexte: 2.3, pointe: 2.6, attaches: false, total: false },
  );
}

/** Ce que les vues ne disent pas : combien, de quelle classe, avec quel calage, et sous quels pieds. */
function texte(s: DrawScene, v: Vue, p: ProjectParams, zone: Bbox): void {
  const { t } = v;
  const cb = p.connections.columnBase;
  const { platine, porteur } = t.pieds[0] as Pied;
  const cotes = (l: readonly number[]): number => Math.round(Math.max(...l) - Math.min(...l));
  const lots = lotsDeTiges(t);
  const trous = [...new Set(t.tiges.map((q) => q.trou))].sort((a, b) => a - b).map((d) => `Ø${d}`);
  const lignes: [string, boolean][] = [
    [`${designationDesTiges(t)} classe ${t.tige.classe} par pied`, true],
    ...lots.map((l): [string, boolean] => {
      const n = l.nombre * t.pieds.length;
      return [`${n} tige${n > 1 ? 's' : ''} ${lots.length > 1 ? `M${l.d} ` : ''}de ${l.longueur} mm, filetage compris`, false];
    }),
    [`Platine ${cotes(platine.outline.map((q) => q.y))} × ${cotes(platine.outline.map((q) => q.z))} × ${platine.thickness} mm, trous ${trous.join(' et ')}`, false],
    [`Calage : ${t.calage} mm de mortier sans retrait`, false],
    [`Béton arasé à ${formatNiveau(t.arase)} m`, false],
    ...(porteur.role === 'poteau' ? ([[`Platine vérifiée sur un béton ${cb.concrete}`, false]] as [string, boolean][]) : []),
    ...(porteur.role === 'poteau' && cb.shearKey ? ([['Bêche sous la platine : réserver son logement dans le massif. Ses dimensions restent à fixer.', false]] as [string, boolean][]) : []),
  ];
  let y = zone.max.y - 4;
  const ecrire = (texteDeLigne: string, gras: boolean): void => {
    for (const l of couperEnLignes(texteDeLigne, zone.max.x - zone.min.x, 2.4, gras)) {
      s.texte(pt(zone.min.x, y), l, { hauteur: 2.4, gras });
      y -= 4.6;
    }
  };
  for (const [l, gras] of lignes) ecrire(l, gras);
  y -= 3;
  ecrire(designationDesPieds(t), true);
  ecrire(listeDesPieds(t), false);
}

/** « A1 à A6, B1 à B6 » pour des poteaux ; « PT1A ×2, PT1B ×4 » pour des pièces qui se répètent. */
function listeDesPieds(t: Scellement): string {
  const reperes = t.pieds.map((q) => q.repere);
  const uniques = [...new Set(reperes)];
  if ((t.pieds[0] as Pied).porteur.role === 'poteau') return listeDeReperes(uniques);
  return uniques.map((r) => `${r} ×${reperes.filter((x) => x === r).length}`).join(', ');
}

/** La façade du pied court-elle le long de X ? Le premier axe de sa platine la suit. */
const facadeSelonX = (v: Vue): boolean => {
  const { u } = (v.t.pieds[0] as Pied).platine;
  return Math.abs(u.x) > Math.abs(u.y);
};

function nomDesPieds(t: Scellement, pluriel: boolean): string {
  const role = (t.pieds[0] as Pied).porteur.role;
  const s = pluriel ? 's' : '';
  if (role === 'poteau') return `pied${s} de poteau${pluriel ? 'x' : ''}`;
  return role === 'potelet' ? `pied${s} de potelet${s}` : `pied${s} de montant${s} d’ouverture`;
}

/** « 4 M24 » par pied, ou « 3 M24 et 1 M30 » quand ses trous diffèrent. */
export function designationDesTiges(t: Scellement): string {
  return lotsDeTiges(t)
    .map((l) => `${l.nombre} M${l.d}`)
    .join(' et ');
}

/** « 12 pieds de poteaux », « 1 pied de potelet » ; `nombre` quand plusieurs types partagent la platine. */
export function designationDesPieds(t: Scellement, nombre = t.pieds.length): string {
  return `${nombre} ${nomDesPieds(t, nombre > 1)}`;
}
