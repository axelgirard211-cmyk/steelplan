import { getProfile } from '../../catalog/index';
import { plateFrame } from '../../build/connections/geom';
import type { Plate } from '../../build/types';
import { contourDeTrou } from '../../geometry/holes';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { sectionOutline, type Pt2 } from '../../geometry/section';
import { add, dot, scale } from '../../math/vec3';
import { ligneDeTrace } from '../../model/trusquinage';
import { aTracer, nombreDeTrace } from '../barre/trace';
import { dansLaBarre } from '../barre/vue';
import { bordDeTole, enveloppeConvexe } from '../bord';
import { etaler } from '../encombrement';
import { aireDe } from '../geometrie2d';
import { largeurTexte } from '../metriques';
import { ECHELLES } from '../scale';
import { bboxDe, pt, type Bbox, type DrawScene, type Pt } from '../scene';
import { annoterPiece } from './annotationsDeCoupe';
import { piecesSur, type ElementFabrication } from './element';
import { annoterPlatine, cordonsDeLaPlatine, jarretsDerriere } from './platineAbout';

/**
 * COUPES DE L'ÉLÉMENT ASSEMBLÉ — une par repère soudé, à grande échelle.
 *
 * ⚠ La vue de face d'un poteau de six mètres dit À QUELLE HAUTEUR souder un
 * gousset, jamais DE QUEL CÔTÉ de l'âme, à quelle distance de l'axe, ni ce qui
 * dépasse des semelles. Le soudeur le devinait. Comme sur un plan d'atelier
 * tracé à la main, chaque pièce soudée reçoit sa coupe repérée — A-A, B-B… —,
 * dont le trait est porté sur la vue de face à chaque endroit où elle se pose.
 *
 * Une tôle perpendiculaire à la barre — platine d'about, de pied, gousset de
 * tête — se montre en VUE, de face : son contour, ses trous, le profil derrière
 * elle. Une tôle ou une pièce parallèle à la barre se montre en COUPE : le
 * profil tranché et hachuré, la pièce à sa place. Toutes les cotes partent de
 * l'AXE du profil, d'où le traceur pointe.
 */

export interface Coupe {
  readonly lettre: string;
  readonly mode: 'coupe' | 'vue';
  /** Sens de vision le long de l'axe de la barre : +1 de l'origine vers l'extrémité. */
  readonly sens: 1 | -1;
  /** Abscisses de chaque occurrence, dans le repère de la barre : où se pose le trait. */
  readonly abscisses: readonly number[];
  readonly repere: string;
  /** Repères du même type que la coupe représente aussi : « idem GT2 ». */
  readonly idem: readonly string[];
  /** Première occurrence : c'est elle qui est dessinée. */
  readonly objet: { readonly kind: 'tole'; readonly pl: Plate } | { readonly kind: 'piece'; readonly m: Member };
  /** Identifiants de toutes ses occurrences. */
  readonly ids: readonly string[];
  /**
   * Autres pièces du même repère, au MÊME endroit de la barre : la seconde tôle
   * d'une paire de raidisseurs, de l'autre côté de l'âme. ⚠ La coupe n'en
   * montrait qu'une, et la nomenclature en annonçait deux.
   */
  readonly jumelles: readonly Coupe['objet'][];
  /** Pièces soudées sur la platine d'about que montre cette vue : elles se voient devant elle. */
  readonly posees: readonly Member[];
}

/** Lettres de coupe, sans I ni O : on les confondrait avec 1 et 0. */
const LETTRES = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Point 3D de l'objet, dans le repère de la barre. */
type PointBarre = { s: number; y: number; z: number };

/** Les huit coins de l'objet, épaisseur comprise, dans le repère de la barre. */
function coins(e: ElementFabrication, o: Coupe['objet']): PointBarre[] {
  const m = e.membre;
  const f = memberFrame(m);
  if (o.kind === 'tole') {
    const { n } = plateFrame(o.pl);
    return o.pl.outline.flatMap((q) =>
      [-1, 1].map((k) =>
        dansLaBarre(f, m.start, add(add(o.pl.origin, add(scale(o.pl.u, q.y), scale(o.pl.v, q.z))), scale(n, (k * o.pl.thickness) / 2))),
      ),
    );
  }
  const x = o.m;
  const fx = memberFrame(x);
  const c = sectionOutline(getProfile(x.profileId), 4).outer;
  return (['cutStart', 'cutEnd'] as const).flatMap((cote) =>
    c.map((q) => {
      const sAbs = fibreAbscissa(fx, x.start, x[cote], q);
      return dansLaBarre(f, m.start, add(add(x.start, scale(fx.ax, sAbs)), add(scale(fx.ay, q.y), scale(fx.az, q.z))));
    }),
  );
}

const idDe = (o: Coupe['objet']): string => (o.kind === 'tole' ? o.pl.id : o.m.id);

/**
 * Où une pièce se pose en travers de la barre, à une symétrie près : la seconde d'une
 * paire de raidisseurs se pose comme la première.
 */
function poseEnTravers(e: ElementFabrication, o: Coupe['objet']): number[] {
  const c = coins(e, o);
  return (['y', 'z'] as const).flatMap((axe) => {
    const l = c.map((q) => q[axe]);
    return [Math.max(...l.map(Math.abs)), Math.max(...l) - Math.min(...l)];
  });
}

/** Abscisse moyenne d'un objet le long de la barre. */
function abscisse(e: ElementFabrication, o: Coupe['objet']): number {
  const c = coins(e, o);
  return c.reduce((t, q) => t + q.s, 0) / Math.max(1, c.length);
}

/** Les coupes d'un élément, dans l'ordre où l'on rencontre leurs pièces depuis l'origine. */
export function coupesDe(e: ElementFabrication): Coupe[] {
  const m = e.membre;
  const f = memberFrame(m);
  const axe = { y: 0, z: 0 };
  const s0 = fibreAbscissa(f, m.start, m.cutStart, axe);
  const s1 = fibreAbscissa(f, m.start, m.cutEnd, axe);
  /*
   * ⚠ Ce qui est posé sur une platine d'about est AU-DELÀ de la barre : sa coupe montrait,
   * tranché et hachuré, un profil qui n'y est plus. La vue de bout le montre.
   */
  const surPlatine = new Map(e.toles.filter((pl) => surUnAbout(m, pl)).map((pl) => [pl.id, piecesSur(e, pl)]));
  const posees = new Set([...surPlatine.values()].flat());
  /*
   * Une coupe vaut pour les pièces d'un même repère posées pareil. ⚠ Deux fois la même
   * équerre, l'une contre la semelle, l'autre en travers de l'âme : la coupe ne montrait
   * que la première.
   */
  const groupes: { repere: string; pose: readonly number[]; objets: Coupe['objet'][] }[] = [];
  const objets: Coupe['objet'][] = [
    ...e.toles.map((pl) => ({ kind: 'tole' as const, pl })),
    ...e.pieces.filter((x) => !posees.has(x)).map((x) => ({ kind: 'piece' as const, m: x })),
  ];
  for (const o of objets) {
    const repere = o.kind === 'tole' ? o.pl.mark : o.m.mark;
    const pose = poseEnTravers(e, o);
    const g = groupes.find((x) => x.repere === repere && x.pose.every((v, i) => Math.abs(v - (pose[i] as number)) < 1));
    if (g) g.objets.push(o);
    else groupes.push({ repere, pose, objets: [o] });
  }
  const brutes = groupes.map(({ repere, objets }) => {
    const premier = objets[0] as Coupe['objet'];
    const abscisses = objets.map((o) => abscisse(e, o)).sort((a, b) => a - b);
    const ici = abscisse(e, premier);
    const perpendiculaire = premier.kind === 'tole' && Math.abs(dot(plateFrame(premier.pl).n, f.ax)) > 0.9;
    const auBout = (abscisses[0] as number) > (s0 + s1) / 2;
    return {
      repere,
      idem: [] as string[],
      objet: premier,
      ids: objets.map(idDe),
      jumelles: objets.slice(1).filter((o) => Math.abs(abscisse(e, o) - ici) < 1),
      posees: premier.kind === 'tole' ? (surPlatine.get(premier.pl.id) ?? []) : [],
      abscisses,
      mode: perpendiculaire ? ('vue' as const) : ('coupe' as const),
      // Une platine se regarde depuis l'extérieur de son about.
      sens: perpendiculaire && auBout ? (-1 as const) : (1 as const),
    };
  });
  return brutes
    .sort((a, b) => (a.abscisses[0] as number) - (b.abscisses[0] as number))
    .map((c, i) => ({ ...c, lettre: LETTRES[i % LETTRES.length] as string }));
}

/**
 * LE PLAN DES VUES d'un élément — ce que chaque vue doit montrer, et rien de plus.
 *
 * ⚠ Une coupe par pièce soudée faisait sept coupes pour une traverse : le
 * soudeur ne savait plus laquelle regarder. Comme sur un plan d'atelier :
 *  - une platine posée sur un about se montre en VUE DE BOUT, désignée par une
 *    flèche repérée sur la vue de face (ISO 128-30) et dessinée SOUS
 *    l'extrémité qu'elle montre : la vue A sous l'about d'origine, à gauche, la
 *    dernière sous l'about d'extrémité, à droite ;
 *  - ce qui dépasse du profil se voit et se cote sur la VUE DE DESSUS ;
 *  - il ne reste en COUPE que ce qu'aucune de ces vues ne montre — une équerre
 *    entre les semelles, un gousset sous la traverse —, et UNE coupe par type
 *    de pièce : les autres du même type se posent pareil. Sauf sur une cornière :
 *    aucune vue ne dit contre quelle aile, ni de quel côté, se soude une tôle. Et
 *    ce que la main a posé ou redessiné a la sienne.
 */
export interface PlanDeVues {
  readonly gauche: Coupe | null;
  /** La même platine ferme les DEUX abouts : une seule vue, une flèche à chacun. */
  readonly deuxBouts: boolean;
  readonly droite: Coupe | null;
  readonly dessus: boolean;
  readonly coupes: readonly Coupe[];
  /** Pièces posées à la main que seule la vue de dessus montre : leur place en travers s'y cote. */
  readonly enTravers: ReadonlySet<string>;
}

export function planDeVues(e: ElementFabrication, aLaMain: ReadonlySet<string> = new Set()): PlanDeVues {
  const toutes = coupesDe(e);
  const enc = sectionOutline(getProfile(e.membre.profileId), 4).outer;
  const yMax = Math.max(...enc.map((q) => Math.abs(q.y)));
  const zMax = Math.max(...enc.map((q) => q.z));
  const m = e.membre;
  const f = memberFrame(m);
  const axe = { y: 0, z: 0 };
  const s0 = fibreAbscissa(f, m.start, m.cutStart, axe);
  const s1 = fibreAbscissa(f, m.start, m.cutEnd, axe);

  let gauche: Coupe | null = null;
  let droite: Coupe | null = null;
  let deuxBouts = false;
  const restantes: Coupe[] = [];
  for (const c of toutes) {
    const pres = (x: number): boolean => Math.abs(x - s0) < Math.abs(x - s1);
    if (aLAbout(e, c) && c.abscisses.some(pres) && c.abscisses.some((x) => !pres(x)) && !gauche && !droite) {
      gauche = { ...c, sens: 1 };
      deuxBouts = true;
      continue;
    }
    if (aLAbout(e, c)) {
      const aLOrigine = Math.abs((c.abscisses[0] as number) - s0) < Math.abs((c.abscisses[0] as number) - s1);
      if (aLOrigine && !gauche) gauche = { ...c, sens: 1 };
      else if (!aLOrigine && !droite) droite = { ...c, sens: -1 };
      else restantes.push(c);
    } else restantes.push(c);
  }
  // ⚠ Un plat de tube se voit d'en haut, mais pas COMMENT il traverse le tube
  // fendu : celui-là garde sa coupe.
  const visibleDuDessus = (c: Coupe): boolean =>
    !(c.objet.kind === 'tole' && (c.objet.pl.kind === 'plat-tube' || (c.mode === 'vue' && !dEquerre(e, c.objet.pl, 'x')))) &&
    coins(e, c.objet).some((q) => Math.abs(q.y) > yMax + 1 || q.z > zMax - 1);
  // Une tôle à plat, découpée autrement qu'en rectangle, n'a sa forme que vue du dessus.
  const aPlat = (c: Coupe): boolean =>
    c.objet.kind === 'tole' && Math.abs(dot(plateFrame(c.objet.pl).n, f.az)) > 0.9 && !dEquerre(e, c.objet.pl, 'z');
  const dessus = restantes.some((c) => visibleDuDessus(c) || aPlat(c));
  const enTravers = new Set(restantes.filter(visibleDuDessus).flatMap((c) => c.ids.filter((id) => aLaMain.has(id))));
  // Une coupe par TYPE de pièce cachée ; la première rencontrée vaut pour les autres.
  const surUneAile = (c: Coupe): boolean => c.objet.kind === 'tole' && getProfile(m.profileId).shape === 'L';
  const parType = new Map<string, Coupe>();
  for (const c of restantes.filter((x) => surUneAile(x) || !visibleDuDessus(x))) {
    const famille = surUneAile(c) ? c.repere : c.objet.kind === 'tole' ? `tole:${c.objet.pl.kind}:${c.mode}` : `piece:${c.objet.m.role}`;
    const type = c.ids.some((id) => aLaMain.has(id)) ? `${famille}:${idDe(c.objet)}` : famille;
    const deja = parType.get(type);
    if (!deja) parType.set(type, { ...c, abscisses: [c.abscisses[0] as number], idem: [] });
    else parType.set(type, { ...deja, idem: [...deja.idem, c.repere] });
  }
  // Lettres dans l'ordre de lecture : vue de l'origine, coupes, vue de l'extrémité.
  let rang = 0;
  const lettre = (): string => LETTRES[rang++ % LETTRES.length] as string;
  const g = gauche ? { ...gauche, lettre: lettre() } : null;
  const coupes = [...parType.values()].map((c) => ({ ...c, lettre: lettre() }));
  const d = droite ? { ...droite, lettre: lettre() } : null;
  return { gauche: g, droite: d, deuxBouts, dessus, coupes, enTravers };
}

/** Titre d'une coupe, tel qu'il s'écrit sous elle et se cherche sur la vue de face. */
export function titreDeCoupe(c: Coupe): string {
  return c.mode === 'vue' ? `VUE ${c.lettre}` : `COUPE ${c.lettre}-${c.lettre}`;
}

/** La vue de la planche où se cote un repère soudé : « vue de bout », « coupe B-B », « vue de dessus ». */
export function vueDuRepere(plan: PlanDeVues, repere: string): string {
  if ([plan.gauche, plan.droite].some((v) => v?.repere === repere || v?.posees.some((x) => x.mark === repere))) return 'vue de bout';
  const c = plan.coupes.find((x) => x.repere === repere || x.idem.includes(repere));
  return c ? titreDeCoupe(c).replace(/^\p{Lu}+/u, (mot) => mot.toLowerCase()) : 'vue de dessus';
}

/* ------------------------------------------------------------------ */

const MARGE_G = 14;
const MARGE_D = 30;
const MARGE_B = 14;
const MARGE_H = 9;
const TITRE = 2.2;

/**
 * Trace une coupe dans sa case : titre, profil, pièce, perçages, cotes depuis
 * l'axe, symbole de soudure au joint et bulle de repère.
 */
export interface OptionsCoupe {
  /**
   * Ordonnée papier de l'axe du profil : une vue de bout se place à la hauteur
   * de la vue de face, comme le veut la projection.
   */
  readonly axeY?: number;
  /** Titre à la place de « COUPE A-A » : « VUE DE GAUCHE », par exemple. */
  readonly titre?: string;
}

/** Le profil et les pièces d'une coupe, vus dans le sens de sa flèche, et ce qu'ils occupent (mm). */
function silhouettes(e: ElementFabrication, c: Coupe): { profilPts: Pt[]; paire: { o: Coupe['objet']; pts: Pt[] }[]; posees: { m: Member; pts: Pt[] }[] } & Bbox {
  const vu = (y: number, z: number): Pt => pt(-c.sens * y, z);
  const profilPts = sectionOutline(getProfile(e.membre.profileId), 8).outer.map((q) => vu(q.y, q.z));
  // La pièce désignée est celle de DROITE : la bulle et les soudures y sont.
  const paire = [c.objet, ...c.jumelles]
    .map((o) => ({ o, pts: bord(o, coins(e, o).map((q) => vu(q.y, q.z))) }))
    .sort((a, b) => milieuX(b.pts) - milieuX(a.pts));
  const posees = c.posees.map((x) => ({ m: x, pts: enveloppeConvexe(coins(e, { kind: 'piece', m: x }).map((q) => vu(q.y, q.z))) }));
  return { profilPts, paire, posees, ...bboxDe([profilPts, ...paire.map((x) => x.pts), ...posees.map((x) => x.pts)].flat()) };
}

/** Le bord d'une pièce projetée : `coins` donne les sommets d'une tôle face après face. */
function bord(o: Coupe['objet'], coins: readonly Pt[]): Pt[] {
  if (o.kind !== 'tole') return enveloppeConvexe(coins);
  return bordDeTole([coins.filter((_, i) => i % 2 === 0), coins.filter((_, i) => i % 2 === 1)]);
}

/** Une tôle vue de face est-elle un rectangle d'équerre avec la barre ? Deux vues par la tranche en disent alors toute la forme. */
function dEquerre(e: ElementFabrication, pl: Plate, vueSelon: 'x' | 'z'): boolean {
  const pts = coins(e, { kind: 'tole', pl })
    .filter((_, i) => i % 2 === 0)
    .map((q) => (vueSelon === 'x' ? pt(q.y, q.z) : pt(q.s, q.y)));
  const { min, max } = bboxDe(pts);
  return Math.abs(aireDe(pts)) > 0.995 * (max.x - min.x) * (max.y - min.y);
}

/** Ce qui s'écrit au-dessus d'une coupe : son nom, les repères qu'elle montre, son échelle. */
function titreDeCase(c: Coupe, echelle: number, titre = titreDeCoupe(c)): string {
  const autres = c.idem.length > 0 ? ` (idem ${c.idem.join(', ')})` : c.abscisses.length > 1 ? ` (×${c.abscisses.length})` : '';
  return `${titre} — ${[...new Set([c.repere, ...c.posees.map((x) => x.mark)])].join(', ')}${autres} — 1:${echelle}`;
}

/** Case que demande une coupe à une échelle donnée, cotes, titre et symboles compris (mm papier). */
export function caseDeCoupe(e: ElementFabrication, c: Coupe, echelle: number, titre?: string): { largeur: number; hauteur: number } {
  const { min, max } = silhouettes(e, c);
  // Un centième de plus : réglée au plus juste, un arrondi la ferait passer à l'échelle suivante.
  return {
    largeur: Math.max((max.x - min.x) / echelle + MARGE_G + MARGE_D + 0.01, largeurTexte(titreDeCase(c, echelle, titre), TITRE, true) + 2),
    hauteur: (max.y - min.y) / echelle + MARGE_B + MARGE_H + 0.01,
  };
}

export function dessinerCoupe(s: DrawScene, e: ElementFabrication, c: Coupe, zone: Bbox, opts: OptionsCoupe = {}): number {
  const m = e.membre;
  const profil = getProfile(m.profileId);
  const section = sectionOutline(profil, 8);
  const X = (y: number): number => -c.sens * y;
  const pts2 = (l: readonly Pt2[]): Pt[] => l.map((q) => pt(X(q.y), q.z));
  const { profilPts, paire, posees, min: { x: xMin, y: yMin }, max: { x: xMax, y: yMax } } = silhouettes(e, c);
  const { o: designe, pts: objetPts } = paire[0] as (typeof paire)[number];
  const autresPts = paire.slice(1).map((x) => x.pts);

  // Échelle : la plus grande qui loge profil et pièce dans la case, cotes comprises.
  const largeur = zone.max.x - zone.min.x - MARGE_G - MARGE_D;
  const hauteur = zone.max.y - zone.min.y - MARGE_B - MARGE_H;
  const axeY = opts.axeY;
  const tient = (k: number): boolean =>
    (xMax - xMin) / k <= largeur &&
    (axeY === undefined
      ? (yMax - yMin) / k <= hauteur
      : yMax / k <= zone.max.y - MARGE_H - axeY && -yMin / k <= axeY - zone.min.y - MARGE_B);
  const d = ECHELLES.find(tient) ?? (ECHELLES[ECHELLES.length - 1] as number);
  const cx = zone.min.x + MARGE_G + (largeur - (xMax - xMin) / d) / 2 - xMin / d;
  const cy = axeY ?? zone.min.y + MARGE_B + (hauteur - (yMax - yMin) / d) / 2 - yMin / d;
  const P = (q: { x: number; y: number }): Pt => pt(cx + q.x / d, cy + q.y / d);
  const versPapier = (q: PointBarre): Pt => P({ x: X(q.y), y: q.z });

  /* --- Profil : tranché et hachuré en coupe, caché derrière une platine en vue --- */
  const debut = s.length;
  const derriere = c.mode === 'vue' && aLAbout(e, c);
  const ext = profilPts.map(P);
  const trous = section.holes.map((r) => pts2(r).map(P));
  if (derriere) {
    s.polyligne(ext, true, 'cachee');
    if (designe.kind === 'tole') for (const l of jarretsDerriere(e, designe.pl)) s.polyligne(pts2(l).map(P), false, 'cachee');
  } else {
    s.hachure(ext, trous, 1.2, 45);
    s.polyligne(ext, true, 'contour');
    for (const r of trous) s.polyligne(r, true, 'contour');
  }
  // Lignes de trace du profil : c'est d'elles que partent les cotes.
  const trace = ligneDeTrace(profil);
  const [xTrace, yTrace] = [X(trace.y), trace.z];
  const o = P({ x: xTrace, y: yTrace });
  s.ligne(pt(P({ x: xMin, y: 0 }).x - 3, o.y), pt(P({ x: xMax, y: 0 }).x + 3, o.y), 'axe');
  s.ligne(pt(o.x, P({ x: 0, y: yMin }).y - 3), pt(o.x, P({ x: 0, y: yMax }).y + 3), 'axe');

  /* --- La pièce à sa place --- */
  const contour = objetPts.map(P);
  for (const pts of autresPts) s.polyligne(pts.map(P), true, 'contour');
  // Une tôle tranchée se hachure ; une pièce soudée — cornière, échantignolle —
  // se montre par sa silhouette : la hachurer en bloc la ferait croire pleine.
  if (c.mode === 'coupe' && c.objet.kind === 'tole') s.hachure(contour, [], 0.9, 135);
  s.polyligne(contour, true, 'contour');
  for (const { pts } of posees) s.polyligne(pts.map(P), true, 'contour');

  /* --- Perçages : en vraie forme s'ils sont vus de face, par leur axe sinon --- */
  const bornes = (v: (q: { x: number; y: number }) => number): number[] =>
    [objetPts, ...autresPts, ...posees.map((x) => x.pts)].flatMap((pts) => [Math.min(...pts.map(v)), Math.max(...pts.map(v))]).map(aTracer);
  const cotesX = new Set<number>(bornes((q) => q.x - xTrace));
  const cotesY = new Set<number>(bornes((q) => q.y - yTrace));
  if (designe.kind === 'tole') {
    const pl = designe.pl;
    const f = memberFrame(m);
    const { n } = plateFrame(pl);
    const local = (q: Pt2): PointBarre => dansLaBarre(f, m.start, add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z))));
    const deFace = Math.abs(dot(n, f.ax)) > 0.9;
    for (const h of pl.holes) {
      const centre = versPapier(local(h.at));
      if (deFace) {
        if (h.oblong) s.polyligne(contourDeTrou(h, 16).map((q) => versPapier(local(q))), true, 'contour');
        else s.trou(centre, h.d / 2 / d, 0.4);
        const q = local(h.at);
        cotesX.add(aTracer(X(q.y) - xTrace));
        cotesY.add(aTracer(q.z - yTrace));
      } else {
        // L'axe du boulon, à travers la tôle et un peu au-delà.
        const a = versPapier(dansLaBarre(f, m.start, add(add(pl.origin, add(scale(pl.u, h.at.y), scale(pl.v, h.at.z))), scale(n, pl.thickness + 6))));
        const b = versPapier(dansLaBarre(f, m.start, add(add(pl.origin, add(scale(pl.u, h.at.y), scale(pl.v, h.at.z))), scale(n, -(pl.thickness + 6)))));
        s.ligne(a, b, 'axe');
      }
    }
  }
  s.vue(debut, { echelle: d });

  /* --- Cotes depuis la ligne de trace : en travers sous le dessin, en hauteur à gauche --- */
  const yLigne = P({ x: 0, y: yMin }).y - 6;
  const xLigne = P({ x: xMin, y: 0 }).x - 6;
  ordonnees(s, [...cotesX].sort((a, b) => a - b), (v) => P({ x: xTrace + v, y: yMin }), o, yLigne, 'h');
  ordonnees(s, [...cotesY].sort((a, b) => a - b), (v) => P({ x: xMin, y: yTrace + v }), o, xLigne, 'v');

  s.texte(pt((zone.min.x + zone.max.x) / 2, zone.max.y - 4), titreDeCase(c, d, opts.titre), { hauteur: TITRE, gras: true, ancrage: 'centre' });

  /* --- Soudure au joint, repère de la pièce --- */
  if (derriere && designe.kind === 'tole' && cordonsDeLaPlatine(e, designe.pl).length > 0) {
    const [xs, ys] = [[...contour, ...ext].map((q) => q.x), contour.map((q) => q.y)];
    annoterPlatine(s, e, designe.pl, {
      papier: (x, y) => P({ x, y }),
      boite: { min: pt(Math.min(...xs), Math.min(...ys)), max: pt(Math.max(...xs), Math.max(...ys)) },
      zone: { min: zone.min, max: pt(zone.max.x, zone.max.y - MARGE_H - 1) },
      posees: posees.map((x) => ({ id: x.m.id, repere: x.m.mark, contour: x.pts.map(P) })),
    });
    return d;
  }
  const id = designe.kind === 'tole' ? designe.pl.id : designe.m.id;
  // Un raidisseur porte DEUX cordons — semelles et âme, à des gorges différentes :
  // un symbole chacun, empilés. Un seul aurait laissé l'âme au jugement du soudeur.
  // Des deux semelles, celle du haut : la flèche de l'autre barrait toute la pièce.
  const cordons = [...new Map(e.soudures.filter((x) => x.between[1] === id).map((x) => [`${x.type}|${x.throat}`, x])).values()]
    .map((w) => {
      const q = dansLaBarre(memberFrame(m), m.start, w.at);
      return { w, at: versPapier(w.lieu === 'semelles' ? { ...q, z: Math.abs(q.z) } : q) };
    })
    .sort((a, b) => b.at.y - a.at.y);
  annoterPiece(s, {
    repere: c.repere,
    contour,
    profil: ext,
    axe: o,
    cordons,
    auCordon: designe.kind === 'tole' && designe.pl.kind === 'raidisseur',
    zone: { min: pt(zone.min.x, zone.min.y + MARGE_B), max: pt(zone.max.x, zone.max.y - MARGE_H - 1) },
  });
  return d;
}

/**
 * La tôle de cette vue est-elle posée sur un about de la barre ?
 *
 * ⚠ Elle l'est si elle est PARALLÈLE au plan de coupe et plaquée contre lui —
 * pas si son centre tombe sur l'about : la platine de genou, verticale sous une
 * traverse en pente, descend jusqu'au bas du jarret, et son centre se projette
 * à plusieurs centimètres de l'about.
 */
function aLAbout(e: ElementFabrication, c: Coupe): boolean {
  return c.objet.kind === 'tole' && surUnAbout(e.membre, c.objet.pl);
}

function surUnAbout(m: Member, pl: Plate): boolean {
  const n = plateFrame(pl).n;
  return [m.cutStart, m.cutEnd].some(
    (plan) =>
      Math.abs(dot(n, plan.normal)) > 0.99 &&
      Math.abs(dot({ x: pl.origin.x - plan.point.x, y: pl.origin.y - plan.point.y, z: pl.origin.z - plan.point.z }, plan.normal)) <=
        pl.thickness,
  );
}

/** Entre deux nombres de 1,8 mm écrits côte à côte (mm papier). */
const ECART_DES_NOMBRES = 2.6;

/**
 * Cotes en ordonnées depuis la ligne de trace : une ligne d'attache par valeur,
 * la valeur ABSOLUE écrite près de la ligne de cote — le traceur pointe de part
 * et d'autre de l'axe —, les textes écartés quand ils se toucheraient, chacun
 * du côté de ce qu'il cote : aucun sur la ligne de trace.
 */
export function ordonnees(
  s: DrawScene,
  valeurs: readonly number[],
  papierDe: (v: number) => Pt,
  origine: Pt,
  ligne: number,
  sens: 'h' | 'v',
  /** Côté de la ligne de cote par rapport au dessin : −1 dessous ou à gauche, +1 dessus. */
  cote: 1 | -1 = -1,
): void {
  const vals = [...new Set(valeurs)].filter((v) => Math.abs(v) > 0.5);
  if (vals.length === 0) return;
  const pos = (v: number): number => (sens === 'h' ? papierDe(v).x : papierDe(v).y);
  const o = sens === 'h' ? origine.x : origine.y;
  const extremes = [Math.min(o, ...vals.map(pos)), Math.max(o, ...vals.map(pos))];
  // Ligne de cote et repère d'origine, sur l'axe.
  if (sens === 'h') {
    s.ligne(pt(extremes[0] as number, ligne), pt(extremes[1] as number, ligne), 'cotation');
    s.cercle(pt(o, ligne), 0.8, 'cotation');
  } else {
    s.ligne(pt(ligne, extremes[0] as number), pt(ligne, extremes[1] as number), 'cotation');
    s.cercle(pt(ligne, o), 0.8, 'cotation');
  }
  const nombres = ([1, -1] as const).flatMap((c) => {
    const l = vals.filter((v) => c * (pos(v) - o) > 0).sort((a, b) => c * (pos(a) - pos(b)));
    return etaler(l.map((v) => c * (pos(v) - o)), ECART_DES_NOMBRES, ECART_DES_NOMBRES / 2).map((e, i) => [l[i] as number, o + c * e] as const);
  });
  for (const [v, t] of nombres) {
    const p = papierDe(v);
    const q = pos(v);
    const ecarte = Math.abs(t - q) > 0.05;
    if (sens === 'h') {
      s.ligne(pt(q, p.y + cote), pt(q, ligne - cote * 0.8), 'cotation');
      if (ecarte) s.ligne(pt(q, ligne), pt(t, ligne + cote * 1.4), 'cotation');
      s.texte(pt(t + 0.6, ligne + cote * 1.6), nombreDeTrace(v), {
        hauteur: 1.8,
        rotation: 90,
        ancrage: cote < 0 ? 'droite' : 'gauche',
        ligneDeBase: 'milieu',
      });
    } else {
      s.ligne(pt(p.x - cote, q), pt(ligne + cote * 0.8, q), 'cotation');
      if (ecarte) s.ligne(pt(ligne, q), pt(ligne + cote * 1.2, t), 'cotation');
      s.texte(pt(ligne + cote * 1.4, t), nombreDeTrace(v), {
        hauteur: 1.8,
        ancrage: cote < 0 ? 'droite' : 'gauche',
        ligneDeBase: 'milieu',
      });
    }
  }
}

const milieuX = (pts: readonly { x: number }[]): number => pts.reduce((t, q) => t + q.x, 0) / Math.max(1, pts.length);
