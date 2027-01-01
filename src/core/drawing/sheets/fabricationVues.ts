import { getProfile } from '../../catalog/index';
import { contourJarret } from '../../build/jarret';
import { plateFrame } from '../../build/connections/geom';
import { cutLengths, fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { auCoeur } from '../../geometry/polygone';
import { add, dot, scale } from '../../math/vec3';
import { contourDeTrou } from '../../geometry/holes';
import { ligneDeTrace } from '../../model/trusquinage';
import { coterBiais } from '../barre/angles';
import { miseEnPageAxiale } from '../barre/axial';
import { coteDeLongueur, cotesCumulees, noterRives, type CoteCumulee } from '../barre/cotes';
import { aTracer } from '../barre/trace';
import {
  dansLaBarre,
  dessinerVue,
  encombrementSection,
  pointe,
  transversale,
  type Accessoire,
  type Face,
} from '../barre/vue';
import { poserAuMieux } from '../encombrement';
import { pt, type Bbox, type DrawScene, type Pt } from '../scene';
import { etendue, interetsDeLaBarre } from './debit';
import { ordonnees, type Coupe, type PlanDeVues } from './coupes';
import { bulleRepere, rayonDeBulle } from '../dimension';
import { contourDansBarre, implantations, piecesSur, type ElementFabrication } from './element';
import { engageDansSonTube, fenteDuPlat } from '../../build/connections/contreventement';

/**
 * VUES DE L'ÉLÉMENT ASSEMBLÉ — ce que l'assembleur pointe et soude.
 *
 * La barre principale en vue interrompue, avec À LEUR PLACE ses tôles, son
 * jarret et ses pièces soudées, chacun repéré et coté en implantation cumulée
 * depuis la pointe de l'about d'origine — la même origine que le plan de pièce et
 * que la machine. Une vue de dessus dès qu'il y a des pièces soudées sur la semelle :
 * une échantignolle se positionne en long ET en travers.
 */

const BANDE_TITRE = 6;
/** Au-dessus de la vue de face : traits de coupe, bulles de repère, cote de longueur. */
const BANDE_DESSUS = 29.5;
/** Sous une vue, jusqu'à la ligne de cotes ; davantage quand des traits de coupe y descendent. */
const SOUS_LA_VUE = 7;
const SOUS_LES_COUPES = 15;
const SOUS_LES_PLATS = 20;
/** Sous la ligne de cotes : ses valeurs écrites debout, un peu d'air s'il n'y en a pas ; et le blanc avant la vue suivante. */
const VALEURS = 10;
const SANS_VALEUR = 2;
const ENTRE_VUES = 3;
const MARGE_GAUCHE = 24;

interface AccessoireRepere extends Accessoire {
  /** Abscisse cotée en implantation, ou `null` pour une tôle posée sur un about. */
  readonly sCote: number | null;
  /** La vue qui ne montre d'une tôle que sa tranche, dans la longueur de la barre. */
  readonly tranche: Face | null;
  /** Identifiant de la pièce, pour retrouver son cordon. */
  readonly id: string;
  /** Où sa bulle de repère la désigne : un point de son métal. */
  readonly coeur: { readonly s: number; readonly y: number; readonly z: number };
}

export function dessinerVuesAssemblage(
  s: DrawScene,
  e: ElementFabrication,
  zone: Bbox,
  plan: PlanDeVues = { gauche: null, deuxBouts: false, droite: null, dessus: false, coupes: [], enTravers: new Set() },
): { echelle: number; raccourci: (s: number) => number } {
  const coupes = plan.coupes;
  const m = e.membre;
  const f = memberFrame(m);
  const accessoires = accessoiresDe(e);
  const enc = encombrementSection(m);

  // Vue de face, et vue de dessus projetée SOUS elle quand quelque chose se voit
  // d'en haut : c'est là que se cote la position en travers.
  const faces: Face[] = plan.dessus ? ['v', 'o'] : ['v'];

  const hauteurs = accessoires.flatMap((a) => a.points.map((q) => q.z));
  const tMaxV = Math.max(enc.zMax, ...hauteurs);
  const tMinV = Math.min(enc.zMin, ...hauteurs);
  const largeur = zone.max.x - zone.min.x - MARGE_GAUCHE - 6;
  /*
   * Les deux vues partagent une échelle : la hauteur papier se répartit selon ce
   * que chacune doit contenir — le profil et ses tôles en vue de face, sa largeur
   * et ce qui la déborde en vue de dessus —, pas à parts égales.
   */
  const accY = accessoires.flatMap((a) => a.points.map((q) => q.y));
  const etendues = faces.map((f) =>
    f === 'v' ? tMaxV - tMinV : Math.max(enc.yMax, ...accY) - Math.min(enc.yMin, ...accY),
  );
  /*
   * ⚠ Ce que prennent les cotes, au plus juste : la vue de dessus, qui n'a pas de
   * trait de coupe sous elle, réservait la même place que la vue de face. Un
   * demi-millimètre manquait à huit traverses, dessinées au 1:50 au lieu du 1:20.
   */
  const platsDeTube = e.toles.filter((x) => x.kind === 'plat-tube' && engageDansSonTube(m, x));
  const sousLaVue = (face: Face): number =>
    face !== 'v' ? SOUS_LA_VUE : platsDeTube.length > 0 ? SOUS_LES_PLATS : coupes.length > 0 ? SOUS_LES_COUPES : SOUS_LA_VUE;
  /*
   * Ce qui se cote sous chaque vue : tôles intermédiaires et pointe de jarret en vue
   * de face, pièces soudées en vue de dessus quand il y en a une. ⚠ Une console de
   * onze centimètres, dont rien ne se cote en vue de face, sortait au 1:20 : la
   * planche y gardait la place des nombres.
   */
  const soudees = new Set(e.pieces.map((x) => x.id));
  const aCoter = (face: Face): AccessoireRepere[] =>
    accessoires.filter((a) => a.sCote !== null && ((face === 'o') === soudees.has(a.id) || (face === 'v' && !plan.dessus)));
  const valeurs = (face: Face): number => (aCoter(face).length > 0 || (face === 'v' && platsDeTube.length > 0) ? VALEURS : SANS_VALEUR);
  const parVue =
    zone.max.y -
    zone.min.y -
    BANDE_DESSUS -
    faces.reduce((h, face) => h + BANDE_TITRE + sousLaVue(face) + valeurs(face) + ENTRE_VUES, 0);
  /*
   * ⚠ L'échelle se règle sur ce qui S'ASSEMBLE — tôles, jarrets, pièces
   * soudées, abouts —, et non sur chaque perçage : les trous des lisses,
   * répartis sur toute la hauteur d'un poteau, multipliaient les zones et
   * ramenaient l'élément au 1:100, six centimètres de poteau sur une feuille A3.
   * Les perçages sont cotés au plan de pièce, d'où la barre arrive percée.
   */
  // Les plats d'un tube dépassent ses abouts : l'étendue dessinée les comprend.
  const metal = etendue(m);
  const sAcc = accessoires.flatMap((a) => a.points.map((q) => q.s));
  const ax = miseEnPageAxiale({
    sMin: Math.min(metal.sMin, ...sAcc),
    sMax: Math.max(metal.sMax, ...sAcc),
    interets: interetsDeLaBarre({ ...m, holes: [], notches: [] }, accessoires.map((a) => a.points)),
    largeur,
    hauteurProfil: etendues.reduce((a, b) => a + b, 0),
    hauteurMaxi: parVue,
    plafond: parVue,
    marge: Math.max(60, 0.25 * (enc.zMax - enc.zMin)),
  });
  const k = 1 / ax.echelle;
  const l = cutLengths(m);
  const [sOrigine, sFin] = [l.s0, l.s0 + l.horsTout];
  const xOrigine = zone.min.x + MARGE_GAUCHE;

  let y = zone.max.y;
  for (const face of faces) {
    const ts = face === 'v' ? [tMinV, tMaxV] : face === 'o' ? [enc.yMin, enc.yMax] : [-enc.yMax, -enc.yMin];
    const [tMin, tMax] = [
      Math.min(...accessoiresT(accessoires, face), ts[0] as number),
      Math.max(...accessoiresT(accessoires, face), ts[1] as number),
    ];
    const dessus = face === 'v' ? BANDE_DESSUS : 0;
    const forme = getProfile(m.profileId).shape;
    const libelle = face === 'v' && forme !== 'I' && forme !== 'U' ? 'VUE DE FACE' : LIBELLE_ASSEMBLAGE[face];
    s.texte(pt(zone.min.x, y - 3), `${libelle} — 1:${ax.echelle}`, { hauteur: 2.2, gras: true });
    const yAxe = y - BANDE_TITRE - dessus - tMax * k;
    const v = dessinerVue(s, m, face, ax, pt(xOrigine, yAxe), accessoires);
    const yHaut = yAxe + tMax * k;
    const yBas = yAxe + tMin * k;
    // Plus bas atteint par les cotes des plats de tube, sous la vue de face.
    let basPlats = Infinity;
    // Lettres des coupes et des vues : écrites en dernier, là où rien ne passe.
    const lettres: Essais[] = [];

    // Les tôles vues de face montrent leurs perçages, à leur place.
    for (const pl of e.toles) {
      if (Math.abs(dot(plateFrame(pl).n, face === 'v' ? f.ay : f.az)) < 0.9) continue;
      for (const h of pl.holes) {
        const vers = (q: { y: number; z: number }) => {
          const p = dansLaBarre(f, m.start, add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z))));
          return v.P(p.s, transversale(face, p));
        };
        if (h.oblong) s.polyligne(contourDeTrou(h, 16).map(vers), true, 'contour');
        else s.trou(vers(h.at), (h.d / 2) * k, 0.4);
      }
    }

    if (face === 'v') {
      /*
       * Plat engagé dans un tube : ce que l'assembleur règle avant de pointer —
       * la saillie hors de l'about, les trous, la longueur engagée dans la fente.
       */
      for (const pl of platsDeTube) {
        const fd = fenteDuPlat(m, pl);
        const pts = contourDansBarre(pl, f, m.start);
        const zBord = Math.min(...pts.map((q) => q.z));
        const sAbout = fd.about === 'origine' ? sOrigine : sFin;
        const sTrous = pl.holes.map((h) => dansLaBarre(f, m.start, add(pl.origin, add(scale(pl.u, h.at.y), scale(pl.v, h.at.z)))).s);
        // Cotes cumulées depuis le bout libre du plat, celui qu'on mesure.
        const sMin = Math.min(...pts.map((q) => q.s));
        const sMax = Math.max(...pts.map((q) => q.s));
        const libreAGauche = Math.abs(sMin - sAbout) > Math.abs(sMax - sAbout);
        const sLibre = libreAGauche ? sMin : sMax;
        const sens = libreAGauche ? 1 : -1;
        const valeurs = [...sTrous, sAbout, libreAGauche ? sMax : sMin].map((x) => Math.round(sens * (x - sLibre)));
        ordonnees(s, valeurs, (val) => v.P(sLibre + sens * val, zBord), v.P(sLibre, zBord), yBas - SOUS_LES_PLATS, 'h');
        basPlats = Math.min(basPlats, yBas - SOUS_LES_PLATS - VALEURS);
      }
      // Traits de coupe : à chaque endroit où se pose une pièce, sa lettre ;
      // deux traits voisins décalent leurs lettres pour ne pas se chevaucher.
      const traits = coupes.flatMap((c) => c.abscisses.map((sc) => ({ c, x: v.P(sc, 0).x }))).sort((a, b) => a.x - b.x);
      // Flèches de vue aux abouts qui ont leur vue de bout.
      if (plan.gauche) lettres.push(flecheDeVue(s, v.P(sOrigine, 0).x, yHaut, 1, plan.gauche.lettre));
      if (plan.gauche && plan.deuxBouts) lettres.push(flecheDeVue(s, v.P(sFin, 0).x, yHaut, -1, plan.gauche.lettre));
      if (plan.droite) lettres.push(flecheDeVue(s, v.P(sFin, 0).x, yHaut, -1, plan.droite.lettre));
      let xPrec = -Infinity;
      let rang = 0;
      for (const t of traits) {
        rang = t.x - xPrec < 9 ? (rang + 1) % 3 : 0;
        lettres.push(...traitDeCoupe(s, t.x, yHaut, yBas, t.c, rang * 3.2));
        xPrec = t.x;
      }
      bullesDeRepere(s, accessoires, (q) => v.P(q.s, q.z), yHaut + 15.5, zone.max.x - 4);
      const [a, b] = [pointe(v, 'start', 1), pointe(v, 'end', 1)];
      coteDeLongueur(s, a, b, yHaut + 23.5, l.horsTout, ax, xOrigine, '', 2.8);
      noterRives(s, b.x, yHaut + 20.7, l, 1.9, zone);
    }

    // Cotes cumulées d'implantation, depuis l'about d'origine.
    const points = aCoter(face).map((a): CoteCumulee => ({ s: a.sCote as number, vise: pt(v.P(a.sCote as number, 0).x, yBas) }));
    const zero = pointe(v, 'start', -1);
    const bas = cotesCumulees(
      s,
      { s: sOrigine, x: zero.x, depuis: zero.y },
      points,
      yBas - sousLaVue(face),
      -1,
      undefined,
      { de: zone.min.x + 1, a: zone.max.x - 3 },
    );
    /*
     * Position EN TRAVERS, depuis la ligne de trace, une fois par repère et par place : ce qui
     * déborde du profil vu d'en haut, et dans les deux vues la tôle qu'on ne voit que par la tranche.
     *
     * ⚠ Un gousset de contreventement se soude à 25 mm de l'axe, d'un côté ou de l'autre selon le
     * brin de la croix qu'il tient, et rien ne le cotait.
     */
    const t0 = transversale(face, ligneDeTrace(getProfile(m.profileId)));
    if (face === 'o') s.ligne(v.P(sOrigine, t0), v.P(sFin, t0), 'axe');
    const [bas0, haut0] = face === 'v' ? [enc.zMin, enc.zMax] : [enc.yMin, enc.yMax];
    const enTravers = accessoires.map((a) => {
      const tt = a.points.map((q) => transversale(face, q));
      const [t1, t2] = [Math.min(...tt), Math.max(...tt)];
      const deborde = face === 'o' && (plan.enTravers.has(a.id) || Math.max(-t1, t2) > enc.yMax + 1);
      const parLaTranche = a.tranche === face && t1 > bas0 - 0.5 && t2 < haut0 + 0.5 && Math.abs((t1 + t2) / 2 - t0) > 1;
      const valeurs = [...new Set([t1, t2].map((t) => aTracer(t - t0)))];
      // Une tranche, tout près de l'axe, se cote contre elle ou se lit mal : elle prend sa place la première.
      return { a, valeurs, cle: [a.repere, ...valeurs].join(' '), rang: parLaTranche ? 0 : deborde ? 1 : 2 };
    });
    // Les platines d'about ont leur vue de bout, et ce que montre une coupe s'y cote : on ne le répète pas ici.
    const deBout = new Set([plan.gauche?.repere, plan.droite?.repere]);
    const enCoupe = new Set(coupes.map((c) => (c.objet.kind === 'tole' ? c.objet.pl.id : c.objet.m.id)));
    const cotees = new Set(enTravers.filter((x) => enCoupe.has(x.a.id)).map((x) => x.cle));
    for (const { a, valeurs, cle, rang } of [...enTravers].sort((x, y) => x.rang - y.rang)) {
      if (rang === 2 || deBout.has(a.repere) || cotees.has(cle)) continue;
      cotees.add(cle);
      const [sG, sD] = [Math.min(...a.points.map((q) => q.s)), Math.max(...a.points.map((q) => q.s))];
      const echelleA = (bord: number, cote: 1 | -1, ecart: number) => (b: DrawScene): void =>
        ordonnees(b, valeurs, (t) => v.P(bord, t0 + t), v.P(bord, t0), v.P(bord, 0).x + cote * ecart, 'v', cote);
      // À droite de la pièce, sinon à gauche, sinon un cran plus loin : deux
      // goussets voisins s'écrivaient leurs cotes l'un sur l'autre.
      poserAuMieux(s, [3, 9, 15].flatMap((ecart) => [echelleA(sD, 1, ecart), echelleA(sG, -1, ecart)]), zone);
    }
    for (const essais of lettres) poserAuMieux(s, essais);
    coterBiais(s, m, v, ax.echelle, zone);
    y = Math.min(bas, v.cadre.min.y - SOUS_LA_VUE - SANS_VALEUR, basPlats) - ENTRE_VUES;
  }
  // L'abscisse « raccourcie » de la vue de face, en mm de modèle — les vides
  // réduits à la longueur d'une interruption : la vue 3D les resserre comme elle.
  return { echelle: ax.echelle, raccourci: (sAbs: number): number => ax.x(sAbs) * ax.echelle };
}

/** Titres des vues de l'élément assemblé. */
const LIBELLE_ASSEMBLAGE: Readonly<Record<Face, string>> = {
  v: 'VUE DE FACE (âme)',
  o: 'VUE DE DESSUS',
  u: 'VUE DE DESSOUS',
};

/** Les places où écrire une lettre, de la préférée à la dernière. */
type Essais = readonly ((b: DrawScene) => void)[];

/**
 * Flèche de vue (ISO 128-30) : à l'about, pointée vers lui depuis l'extérieur.
 * Rend les places de sa lettre, celle de la vue de bout qui le montre.
 */
function flecheDeVue(s: DrawScene, x: number, yHaut: number, sens: 1 | -1, lettre: string): Essais {
  const y = yHaut + 3.5;
  const pointe = pt(x - sens * 1.5, y);
  const queue = pt(x - sens * 11, y);
  s.ligne(queue, pointe, 'contour');
  s.remplissage([pointe, pt(pointe.x - sens * 2.4, y + 1), pt(pointe.x - sens * 2.4, y - 1)], [], 0, 'contour');
  return [7, 9.5, 5].map((d) => (b: DrawScene): void => {
    b.texte(pt(x - sens * d, y + 1.6), lettre, { hauteur: 2.6, gras: true, ancrage: 'centre' });
  });
}

/**
 * Trait de coupe : deux amorces fortes au-delà de la vue, la flèche dans le sens
 * où l'on regarde — comme on le trace à la main. Rend les places de ses deux
 * lettres.
 */
function traitDeCoupe(s: DrawScene, x: number, yHaut: number, yBas: number, c: Coupe, decalage = 0): Essais[] {
  return ([
    [yHaut + 1.5, yHaut + 6 + decalage],
    [yBas - 1.5, yBas - 6 - decalage],
  ] as const).map(([y0, y1]) => {
    s.ligne(pt(x, y0), pt(x, y1), 'contour');
    const bout = pt(x + c.sens * 4, y1);
    s.ligne(pt(x, y1), bout, 'contour');
    s.remplissage(
      [bout, pt(bout.x - c.sens * 1.6, y1 + 0.7), pt(bout.x - c.sens * 1.6, y1 - 0.7)],
      [],
      0,
      'contour',
    );
    // Au bout de la flèche ; sinon de l'autre côté du trait, ou un peu plus loin.
    return [5.5, -1.5, 7.5, -3.5].map((d) => (b: DrawScene): void => {
      b.texte(pt(x + c.sens * d, y1), c.lettre, { hauteur: 2.4, gras: true, ancrage: c.sens * d > 0 ? 'gauche' : 'droite', ligneDeBase: 'milieu' });
    });
  });
}

/**
 * Bulles de repère, une par repère, rangées sur une ligne au-dessus de la vue
 * et reliées chacune à sa pièce : les étiquettes posées SUR les pièces se
 * chevauchaient dès que deux goussets étaient voisins.
 */
function bullesDeRepere(
  s: DrawScene,
  accessoires: readonly AccessoireRepere[],
  versPapier: (q: { s: number; z: number }) => Pt,
  yLigne: number,
  xMax: number,
): void {
  const parRepere = new Map<string, Pt>();
  for (const a of accessoires) if (!parRepere.has(a.repere)) parRepere.set(a.repere, versPapier(a.coeur));
  const tries = [...parRepere.entries()].sort((p, q) => p[1].x - q[1].x);
  const pas = 2 * Math.max(0, ...tries.map(([repere]) => rayonDeBulle(repere))) + 1;
  let xLibre = -Infinity;
  const places = tries.map(([repere, cible]) => {
    xLibre = Math.max(cible.x, xLibre + pas);
    return { repere, cible, x: xLibre };
  });
  // Rangée trop longue : on repousse depuis la droite, et seulement celles qui gênent.
  let borne = xMax;
  for (const p of places.reverse()) {
    const x = Math.min(p.x, borne);
    borne = x - pas;
    bulleRepere(s, pt(x, yLigne), p.cible, p.repere);
  }
}

function accessoiresT(acc: readonly Accessoire[], face: Face): number[] {
  return acc.flatMap((a) => a.points.map((q) => transversale(face, q)));
}

function centre(points: Accessoire['points']): AccessoireRepere['coeur'] {
  const moyenne = (v: (q: Accessoire['points'][number]) => number): number => points.reduce((t, q) => t + v(q), 0) / Math.max(1, points.length);
  return { s: moyenne((q) => q.s), y: moyenne((q) => q.y), z: moyenne((q) => q.z) };
}

/** Tôles, jarrets et pièces soudées, exprimés dans le repère de la barre. */
function accessoiresDe(e: ElementFabrication): AccessoireRepere[] {
  const m = e.membre;
  const f = memberFrame(m);
  const out: AccessoireRepere[] = [];

  const implant = new Map(implantations(e).map((x) => [x.pl.id, x]));
  for (const pl of e.toles) {
    const { n } = plateFrame(pl);
    const c = contourDansBarre(pl, f, m.start);
    const d = dansLaBarre(f, { x: 0, y: 0, z: 0 }, scale(n, pl.thickness / 2));
    const face = (k: 1 | -1): Accessoire['points'] => c.map((q) => ({ s: q.s + k * d.s, y: q.y + k * d.y, z: q.z + k * d.z }));
    const faces = [face(1), face(-1)] as const;
    const sommets = pl.outline.length;
    const milieu = auCoeur(pl.outline, {
      y: pl.outline.reduce((t, q) => t + q.y, 0) / sommets,
      z: pl.outline.reduce((t, q) => t + q.z, 0) / sommets,
    });
    const im = implant.get(pl.id);
    out.push({
      id: pl.id,
      repere: pl.mark,
      points: faces.flat(),
      faces,
      coeur: dansLaBarre(f, m.start, add(pl.origin, add(scale(pl.u, milieu.y), scale(pl.v, milieu.z)))),
      sCote: im && im.about === null ? im.s : null,
      tranche: Math.abs(dot(n, f.az)) > 0.9 ? 'v' : Math.abs(dot(n, f.ay)) > 0.9 ? 'o' : null,
    });
  }

  for (const j of e.jarrets) {
    const c = contourJarret(j);
    const b = getProfile(j.profileId).b / 2;
    const points = [c.haut, c.bas, c.pointe].flatMap((q) => [
      dansLaBarre(f, m.start, add(q, scale(f.ay, b))),
      dansLaBarre(f, m.start, add(q, scale(f.ay, -b))),
    ]);
    // On cote la POINTE du jarret : sa racine est contre la platine d'about.
    out.push({ id: j.id, repere: j.mark, points, coeur: centre(points), sCote: dansLaBarre(f, m.start, c.pointe).s, tranche: null });
  }

  // Ce qui est posé sur une tôle se cote sur elle, depuis l'axe : sa vue de bout le fait.
  const surTole = new Set(e.toles.flatMap((pl) => piecesSur(e, pl)));
  for (const x of e.pieces) out.push({ ...pieceSoudee(m, x), ...(surTole.has(x) ? { sCote: null } : {}) });
  return out;
}

/** Les huit coins d'une pièce soudée — coupes comprises —, dans le repère de la barre. */
function pieceSoudee(m: Member, x: Member): AccessoireRepere {
  const fm = memberFrame(m);
  const fx = memberFrame(x);
  const enc = encombrementSection(x);
  const points = [enc.yMin, enc.yMax].flatMap((y) =>
    [enc.zMin, enc.zMax].flatMap((z) =>
      (['cutStart', 'cutEnd'] as const).map((c) => {
        const sAbs = fibreAbscissa(fx, x.start, x[c], { y, z });
        return dansLaBarre(fm, m.start, sectionPointAt(fx, x.start, sAbs, { y, z }));
      }),
    ),
  );
  // Implantation à l'AXE de la pièce soudée : c'est l'axe de la panne qu'elle
  // reçoit, la cote que le monteur retrouvera sur le plan de repérage.
  const milieu = dansLaBarre(fm, m.start, scale(add(x.start, x.end), 0.5));
  return { id: x.id, repere: x.mark, points, coeur: centre(points), sCote: milieu.s, tranche: null };
}
