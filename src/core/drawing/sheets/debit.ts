import { milliers } from '../../math/nombre';
import { getProfile } from '../../catalog/index';
import { phraseDeCoupe } from '../../geometry/coupe';
import {
  cutLengths,
  fibreAbscissa,
  memberFrame,
  memberMassKg,
  type Member,
} from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { roundMm } from '../../math/tolerance';
import { biaiseDansLesSemelles, coterBiais, noterEquerres } from '../barre/angles';
import { miseEnPageAxiale, type Axial, type Interet } from '../barre/axial';
import { chaineTransversale, coteDeLongueur, cotesCumulees, noterRives, type CoteCumulee } from '../barre/cotes';
import { traceEnTravers } from '../barre/trace';
import {
  dessinerVue,
  encombrementSection,
  faceDuTrou,
  pointe,
  titreDeFace,
  transversale,
  type Face,
} from '../barre/vue';
import { coinLibre, dessinerCadre, fenetreDe, type CartoucheData, type SheetFormat } from '../layout';
import { couperEnLignes, largeurTexte } from '../metriques';
import { choisirEchelle, ECHELLES, SANS_ECHELLE } from '../scale';
import { ordonnees } from './coupes';
import { DrawScene, pt, type Bbox, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { appliquer, type Transform2D } from '../view';

/**
 * PLAN DE PIÈCE — la barre telle qu'on la débite et la perce.
 *
 * C'est la planche du poste de DÉBIT et du poste de PERÇAGE. Elle donne, sans
 * interprétation possible : la longueur de coupe, les angles de coupe aux deux
 * abouts, et l'implantation de chaque perçage, face par face.
 *
 * ⚠ Une vue PAR FACE PERCÉE, et la pièce INTERROMPUE là où il n'y a rien à
 * lire. La planche précédente dessinait un poteau de 6,2 m au 1:50 sur un A4 :
 * six rangées de boulons à 122 mm tombaient à 2,4 mm l'une de l'autre, et les
 * trous des deux semelles se superposaient sur la même vue de dessus. Les cotes
 * se chevauchaient — l'atelier ne pouvait rien en tirer.
 *
 * Cotes CUMULÉES depuis la POINTE de l'about d'origine, là où s'accroche le
 * mètre : c'est l'origine que prend aussi le fichier de commande numérique, si
 * bien que le plan et la machine disent la même chose dans la même référence.
 *
 * ⚠ Toutes les valeurs cotées viennent du modèle, pas du dessin.
 */

/** Hauteur papier réservée sous chaque vue à sa cotation cumulée. */
const BANDE_COTES = 17;
/** Titre de vue au-dessus de chaque dessin. */
const BANDE_TITRE = 6;
/** Bandeau du haut : fiche technique et section. */
const BANDEAU = 44;
/** Marge gauche réservée aux chaînes transversales. */
const MARGE_GAUCHE = 26;

export interface DebitOptions {
  readonly format?: SheetFormat;
  readonly quantite: number;
  readonly page: number;
  readonly total: number;
  readonly meta: CartoucheData['meta'];
}

/** En deçà de cette hauteur papier (mm), un profil et ses trous ne se lisent plus. */
const PROFIL_LISIBLE = 7;

/** Fenêtre et vue interrompue de la pièce sur une feuille de ce format. */
function miseEnPage(m: Member, faces: readonly Face[], format: SheetFormat): { fenetre: Bbox; ax: Axial; hauteur: number } {
  const fenetre = fenetreDe(format);
  const e = encombrementSection(m);
  const hauteurProfil = Math.max(e.zMax - e.zMin, e.yMax - e.yMin);
  const ax = miseEnPageAxiale({
    ...etendue(m),
    interets: interetsDeLaBarre(m, []),
    largeur: fenetre.max.x - fenetre.min.x - MARGE_GAUCHE - 8,
    hauteurProfil,
    hauteurMaxi: (fenetre.max.y - BANDEAU - fenetre.min.y) / faces.length - BANDE_COTES - BANDE_TITRE - 6,
    marge: Math.max(80, 0.6 * hauteurProfil),
  });
  return { fenetre, ax, hauteur: hauteurProfil / ax.echelle };
}

export function sheetDebit(m: Member, opts: DebitOptions): Sheet {
  // A4 d'abord ; en A3 une pièce percée sur ses trois faces, ou si longue et si
  // percée que l'A4 la réduirait à un trait — une membrure de 18 m, vingt-six trous.
  const faces = facesADessiner(m);
  let format = opts.format ?? (faces.length >= 3 ? 'A3' : 'A4');
  let page = miseEnPage(m, faces, format);
  if (!opts.format && format === 'A4' && page.hauteur < PROFIL_LISIBLE) {
    const enA3 = miseEnPage(m, faces, 'A3');
    if (enA3.ax.echelle < page.ax.echelle) [format, page] = ['A3', enA3];
  }
  const { fenetre, ax } = page;
  const profil = getProfile(m.profileId);
  const l = cutLengths(m);
  const e = encombrementSection(m);
  const s = new DrawScene();
  const k = 1 / ax.echelle;
  const xOrigine = fenetre.min.x + MARGE_GAUCHE;

  /* ---------------- Vues, de haut en bas ---------------- */
  let y = fenetre.max.y - BANDEAU;
  for (const face of faces) {
    const [tMin, tMax] = face === 'v' ? [e.zMin, e.zMax] : face === 'o' ? [e.yMin, e.yMax] : [-e.yMax, -e.yMin];
    // Place de la cote de longueur au-dessus de l'élévation.
    const dessus = face === 'v' ? 14 : 0;
    // Le perceur lit ici CE qu'il perce sur la face — nombre et diamètre —, et
    // sur la vue OÙ : les deux ensemble, sans aller chercher la nomenclature.
    const parDiametre = new Map<number, number>();
    for (const h of m.holes.filter((x) => faceDuTrou(x) === face)) parDiametre.set(h.d, (parDiametre.get(h.d) ?? 0) + 1);
    const percage = [...parDiametre.entries()].sort((a, b) => a[0] - b[0]).map(([d, n]) => `${n} trou${n > 1 ? 's' : ''} Ø${d}`).join(', ');
    s.texte(pt(fenetre.min.x + 2, y - 3), `${titreDeFace(face, profil.shape)} — 1:${ax.echelle}${percage ? ` — ${percage}` : ''}`, { hauteur: 2.2, gras: true });
    const yAxe = y - BANDE_TITRE - dessus - tMax * k;
    const v = dessinerVue(s, m, face, ax, pt(xOrigine, yAxe));

    if (face === 'v') {
      // Longueur d'une pointe à l'autre, et celle de ses bords si une coupe est biaise.
      const [a, b] = [pointe(v, 'start', 1), pointe(v, 'end', 1)];
      coteDeLongueur(s, a, b, yAxe + tMax * k + 9, l.horsTout, ax, xOrigine, '', 3);
      noterRives(s, b.x, yAxe + tMax * k + 4, l, 2, fenetre);
    }

    // Perçages vus en vraie forme sur cette face : cotes cumulées et chaîne
    // transversale au premier groupe.
    const trous = m.holes.filter((h) => faceDuTrou(h) === face);
    const yCotes = yAxe + tMin * k - 4;
    // Une semelle peut s'arrêter avant la pointe, que l'autre semelle porte : on la situe aussi.
    const retrait = fibreAbscissa(memberFrame(m), m.start, m.cutStart, { y: 0, z: face === 'o' ? e.zMax : e.zMin });
    const abscisses = [
      ...trous.map((h) => h.s),
      ...(face === 'v' ? m.notches.flatMap((n) => [n.s0, n.s1]) : trous.length > 0 && retrait - l.s0 > 1 ? [retrait] : []),
    ];
    const points = abscisses.map((x): CoteCumulee => ({ s: x, vise: pt(v.P(x, 0).x, yAxe + tMin * k) }));
    const zero = pointe(v, 'start', -1);
    // Jusqu'à la section percée, dessinée à droite des vues.
    const place = { de: fenetre.min.x + 1, a: Math.min(fenetre.max.x - 3, xOrigine + ax.longueur + 20) };
    const bas = cotesCumulees(s, { s: l.s0, x: zero.x, depuis: zero.y }, points, yCotes, -1, undefined, place);
    if (trous.length > 0) {
      const sPremier = Math.min(...trous.map((h) => h.s));
      const groupe = trous.filter((h) => Math.abs(h.s - sPremier) < 1);
      chaineTransversale(s, v, sPremier, groupe.map((h) => transversale(face, h.at)), xOrigine - 10);
    }
    /*
     * Grugeages : profondeur et longueur écrites EN CLAIR, hors de la semelle.
     * ⚠ Une cote de 12 mm de profondeur fait 0,6 mm au 1:20 : son texte sortait
     * de la ligne de cote et se posait sur celui du grugeage voisin. L'abscisse
     * des deux bords, elle, est portée par les cotes cumulées.
     */
    if (face === 'v') {
      for (const n of m.notches) {
        const haut = n.side === 'sup';
        const c = v.P((n.s0 + n.s1) / 2, haut ? tMax : tMin);
        s.texte(pt(c.x, c.y + (haut ? 1.6 : -1.6)), `grugeage ${roundMm(n.depth)} × ${roundMm(n.s1 - n.s0)}`, {
          hauteur: 1.8,
          ancrage: 'centre',
          ligneDeBase: haut ? 'bas' : 'haut',
        });
      }
    }
    if (face === 'v') noterEquerres(s, m, v, ax.echelle);
    coterBiais(s, m, v, ax.echelle, fenetre);
    y = Math.min(bas, v.cadre.min.y) - 6;
  }

  /* ---------------- Bandeau : fiche, section, repère ---------------- */
  /*
   * La SECTION en grand, avec l'axe de chaque perçage, coté en travers depuis
   * sa ligne de trace : ce que le perceur reporte avant de pointer. Sur la
   * vue de dessus, elles n'étaient qu'une chaîne au premier groupe de trous.
   * La petite section du bandeau ne reste que faute de place pour celle-là.
   */
  const section = m.holes.length > 0 ? placeDeLaSection(m, format, xOrigine + ax.longueur + 24, y) : null;
  if (section && section.d <= ax.echelle) dessinerSectionPercee(s, m, section.zone, section.d);
  else dessinerSection(s, m, fenetre, ax.echelle);
  ficheTechnique(s, m, opts.quantite, fenetre);
  const cartouche: CartoucheData = {
    meta: opts.meta,
    titre: `Pièce ${m.mark} — ${profil.id}`,
    echelle: ax.echelle,
    page: opts.page,
    total: opts.total,
  };
  dessinerCadre(s, format, cartouche);

  return { id: `debit-${m.mark}`, kind: 'debit', titre: cartouche.titre, format, echelle: ax.echelle, scene: s };
}

/**
 * Faces à dessiner : toujours l'élévation, plus chaque semelle qui porte des
 * perçages. Une semelle sans trou n'a rien à dire de plus que l'élévation, sauf
 * si la coupe est biaise dans son plan : l'élévation la montre d'équerre — la
 * tête d'un potelet de pignon.
 */
export function facesADessiner(m: Member): Face[] {
  const percees = (['o', 'u'] as const).filter((f) => m.holes.some((h) => faceDuTrou(h) === f));
  return ['v', ...(percees.length === 0 && biaiseDansLesSemelles(m) ? (['o'] as const) : percees)];
}

/** Étendue du métal, toutes fibres confondues. */
export function etendue(m: Member): { sMin: number; sMax: number } {
  const f = memberFrame(m);
  const e = encombrementSection(m);
  const coins = [e.zMin, e.zMax].flatMap((z) => [e.yMin, e.yMax].map((y) => ({ y, z })));
  const a = coins.map((c) => fibreAbscissa(f, m.start, m.cutStart, c));
  const b = coins.map((c) => fibreAbscissa(f, m.start, m.cutEnd, c));
  return { sMin: Math.min(...a), sMax: Math.max(...b) };
}

/** Ce qui doit se lire sur la barre : abouts, perçages, grugeages, accessoires. */
export function interetsDeLaBarre(m: Member, accessoires: readonly (readonly { s: number }[])[]): Interet[] {
  const f = memberFrame(m);
  const e = encombrementSection(m);
  const coins = [e.zMin, e.zMax].flatMap((z) => [e.yMin, e.yMax].map((y) => ({ y, z })));
  const bout = (c: 'start' | 'end'): Interet => {
    const ss = coins.map((q) => fibreAbscissa(f, m.start, c === 'start' ? m.cutStart : m.cutEnd, q));
    return { a: Math.min(...ss), b: Math.max(...ss) };
  };
  return [
    bout('start'),
    bout('end'),
    ...m.holes.map((h) => ({ a: h.s - h.d, b: h.s + h.d })),
    ...m.notches.map((n) => ({ a: n.s0, b: n.s1 })),
    ...accessoires.map((pts) => ({ a: Math.min(...pts.map((q) => q.s)), b: Math.max(...pts.map((q) => q.s)) })),
  ];
}

/* ------------------------------------------------------------------ */

/** Croix d'axe d'un perçage : c'est elle qui porte la cote, pas le cercle. */
export function marquerAxe(s: DrawScene, centre: Pt, taille: number): void {
  s.ligne(pt(centre.x - taille, centre.y), pt(centre.x + taille, centre.y), 'axe');
  s.ligne(pt(centre.x, centre.y - taille), pt(centre.x, centre.y + taille), 'axe');
}

/**
 * Section transversale de la pièce, hachurée, posée en haut à droite.
 *
 * `cote` est le côté du cadre PAPIER qu'elle occupe : une planche qui n'a rien
 * d'autre à montrer lui en donne davantage, et la section s'y lit à une échelle
 * plus grande — normalisée dans tous les cas.
 */
export function dessinerSection(
  s: DrawScene,
  m: Member,
  fenetre: Bbox,
  _echelleVue: number,
  cote = 34,
): void {
  const profil = getProfile(m.profileId);
  const contour = sectionOutline(profil, 8);
  // La section est un détail, tracée plus grande que les vues — mais son échelle
  // doit rester NORMALISÉE, comme toute échelle portée sur un plan : la section
  // se mesure à la règle elle aussi.
  const denom = choisirEchelle(
    { min: pt(-profil.b / 2, -profil.h / 2), max: pt(profil.b / 2, profil.h / 2) },
    { min: pt(0, 0), max: pt(cote, cote) },
    1.1,
  );
  const cx = fenetre.max.x - (profil.b / denom) / 2 - 14;
  const cy = fenetre.max.y - (profil.h / denom) / 2 - 12;
  const tSection: Transform2D = { facteur: 1 / denom, dx: cx, dy: cy };

  const debut = s.length;
  const ext = contour.outer.map((q) => appliquer(tSection, pt(q.y, q.z)));
  const trous = contour.holes.map((r) => r.map((q) => appliquer(tSection, pt(q.y, q.z))));
  s.hachure(ext, trous, 1.6, 45);
  s.polyligne(ext, true, 'contour');
  for (const r of trous) s.polyligne(r, true, 'contour');
  s.vue(debut, { echelle: denom });

  s.texte(pt(cx, cy - (profil.h / denom) / 2 - 5), `Section ${profil.id} — 1:${denom}`, {
    hauteur: 2,
    ancrage: 'centre',
  });
}

/**
 * Où dessiner la section percée : à droite des vues, sous elles, ou dans le coin
 * que le cartouche laisse à gauche — là où elle est la plus grande. Null si elle ne
 * serait lisible nulle part.
 */
function placeDeLaSection(m: Member, format: SheetFormat, xDroite: number, yBas: number): { zone: Bbox; d: number } | null {
  const f = fenetreDe(format);
  const coin = coinLibre(format);
  const zones: Bbox[] = [
    { min: pt(xDroite, f.min.y), max: pt(f.max.x - 2, f.max.y - BANDEAU) },
    { min: pt(f.min.x + 2, f.min.y), max: pt(f.min.x + 150, yBas) },
    ...(coin ? [{ min: pt(f.min.x + 2, coin.min.y), max: pt(coin.max.x, yBas) }] : []),
  ];
  const lisibles = zones.flatMap((zone) => {
    const d = echelleDeSection(m, zone);
    return d === null ? [] : [{ zone, d }];
  });
  return lisibles.sort((a, b) => a.d - b.d)[0] ?? null;
}

const TITRE = 2.2;
const PAS_DU_TITRE = 3.2;

/** Titre de la section, coupé quand la place à droite des vues est trop étroite pour lui. */
function titreDeSection(m: Member, d: number, largeur: number): string[] {
  const quoi = `perçages en travers, depuis ${traceEnTravers(m).ligne.nom}`;
  const entier = `SECTION — ${quoi} — 1:${d}`;
  if (largeurTexte(entier, TITRE, true) <= largeur) return [entier];
  return [`SECTION — 1:${d}`, ...couperEnLignes(quoi, largeur, TITRE)];
}

/** Place des cotes en travers autour de la section, là seulement où il y a des trous à coter. */
function margesDeSection(m: Member, titre: readonly string[]): { haut: number; bas: number; gauche: number; droite: number } {
  const semelle = (haute: boolean): boolean => m.holes.some((h) => h.through === 'z' && h.at.z >= 0 === haute);
  return {
    // Le titre au-dessus, puis la ligne de cote et ses nombres écrits debout.
    haut: 8 + (titre.length - 1) * PAS_DU_TITRE + (semelle(true) ? 13 : 4),
    bas: semelle(false) ? 13 : 4,
    // Sous les vues, la section s'aligne sur leur about d'origine.
    gauche: MARGE_GAUCHE - 2,
    droite: 5,
  };
}

/** Échelle normalisée de la section dans cette zone ; null si elle n'y serait qu'une tache. */
function echelleDeSection(m: Member, zone: Bbox): number | null {
  const profil = getProfile(m.profileId);
  const largeur = zone.max.x - zone.min.x;
  const d = ECHELLES.find((k) => {
    const marge = margesDeSection(m, titreDeSection(m, k, largeur));
    return profil.b / k <= largeur - marge.gauche - marge.droite && profil.h / k <= zone.max.y - zone.min.y - marge.haut - marge.bas;
  });
  return d !== undefined && Math.max(profil.h, profil.b) / d >= 15 ? d : null;
}

/**
 * Section de la pièce à grande échelle, avec l'axe de chaque perçage dans sa
 * paroi et ses positions en travers, cotées depuis sa ligne de trace.
 */
function dessinerSectionPercee(s: DrawScene, m: Member, zone: Bbox, d: number): void {
  const contour = sectionOutline(getProfile(m.profileId), 8);
  const ys = contour.outer.map((q) => q.y);
  const zs = contour.outer.map((q) => q.z);
  const [y0, y1, z0, z1] = [Math.min(...ys), Math.max(...ys), Math.min(...zs), Math.max(...zs)];
  const titre = titreDeSection(m, d, zone.max.x - zone.min.x);
  const marge = margesDeSection(m, titre);
  const cx = zone.min.x + marge.gauche - y0 / d;
  const cy = zone.max.y - marge.haut - z1 / d;
  const P = (y: number, z: number): Pt => pt(cx + y / d, cy + z / d);
  const ext = contour.outer.map((q) => P(q.y, q.z));
  const creux = contour.holes.map((r) => r.map((q) => P(q.y, q.z)));
  const debut = s.length;
  s.hachure(ext, creux, 1.4, 45);
  s.polyligne(ext, true, 'contour');
  for (const r of creux) s.polyligne(r, true, 'contour');
  // La ligne de trace : l'axe d'un I, le talon d'une cornière — celle que l'on marque.
  const trace = traceEnTravers(m);
  const { ligne } = trace;
  s.ligne(pt(P(y0, 0).x - 3, P(0, ligne.z).y), pt(P(y1, 0).x + 3, P(0, ligne.z).y), 'axe');
  s.ligne(pt(P(ligne.y, 0).x, P(0, z0).y - 3), pt(P(ligne.y, 0).x, P(0, z1).y + 3), 'axe');

  // Axe de chaque position de perçage, à travers sa paroi.
  for (const h of m.holes) {
    if (h.through === 'z') {
      s.ligne(P(h.at.y, h.at.z >= 0 ? z1 + 4 : z0 - 4), P(h.at.y, h.at.z >= 0 ? z1 - 24 : z0 + 24), 'axe');
    } else {
      // Arrêté avant la colonne des cotes : à grande échelle, l'axe les barrait.
      const dehors = Math.min(24, 4 * d);
      const versLeBord = h.at.y <= (y0 + y1) / 2 ? -1 : 1;
      s.ligne(P(h.at.y + versLeBord * dehors, h.at.z), P(h.at.y - versLeBord * 24, h.at.z), 'axe');
    }
  }
  s.vue(debut, { echelle: d });
  const o = P(ligne.y, ligne.z);
  // Trous de la semelle haute cotés au-dessus, de la semelle basse au-dessous :
  // une seule ligne mêlait les deux, et l'on ne savait plus quelle cote allait où.
  ordonnees(s, trace.haut, (v) => P(ligne.y + v, z1), o, P(0, z1).y + 7, 'h', 1);
  ordonnees(s, trace.bas, (v) => P(ligne.y + v, z0), o, P(0, z0).y - 7, 'h');
  ordonnees(s, trace.ame, (v) => P(y0, ligne.z + v), o, P(y0, 0).x - 6, 'v');
  titre.forEach((t, i) => s.texte(pt(zone.min.x, zone.max.y - 3 - i * PAS_DU_TITRE), t, { hauteur: TITRE, gras: i === 0 }));
}

/** Bloc d'identification de la pièce, en haut à gauche de la feuille. */
function ficheTechnique(s: DrawScene, m: Member, quantite: number, fenetre: Bbox): void {
  const profil = getProfile(m.profileId);
  const coupes = [phraseDeCoupe(m, 'start'), phraseDeCoupe(m, 'end')] as const;
  const lignes: [string, string][] = [
    ['Repère', m.mark],
    ['Profil', profil.id],
    ['Nuance', m.grade],
    ['Quantité', `${quantite}`],
    ['Longueur hors tout', `${roundMm(cutLengths(m).horsTout)} mm`],
    ...(coupes[0] === 'd’équerre' && coupes[1] === 'd’équerre'
      ? ([['Coupes', 'd’équerre aux deux abouts']] as [string, string][])
      : ([['Coupe d’origine', coupes[0]], ['Coupe d’extrémité', coupes[1]]] as [string, string][])),
    ['Masse', `${milliers(memberMassKg(m), 1)} kg${quantite > 1 ? ` — lot de ${quantite} : ${milliers(memberMassKg(m) * quantite)} kg` : ''}`],
    ['Perçages', `${m.holes.length}`],
    ...(m.fentes && m.fentes.length > 0
      ? ([['Fentes d’about', m.fentes.map((f) => `${f.about === 'origine' ? 'origine' : 'extrémité'} ${roundMm(f.longueur)} × ${f.largeur}`).join(', ')]] as [string, string][])
      : []),
    ...(m.notches.length > 0
      ? ([['Grugeages', `${m.notches.length}${m.notches[0]?.reason ? ` — ${m.notches[0].reason}` : ''}`]] as [string, string][])
      : []),
  ];
  ecrireFiche(s, lignes, fenetre);
}

/** La fiche technique d'une pièce, rubrique par rubrique. */
export function ecrireFiche(s: DrawScene, lignes: readonly (readonly [string, string])[], fenetre: Bbox): void {
  const x = fenetre.min.x + 18;
  const debut = s.length;
  let y = fenetre.max.y - 6;
  for (const [k, v] of lignes) {
    s.texte(pt(x, y), `${k} :`, { hauteur: 2.2 });
    s.texte(pt(x + 32, y), v, { hauteur: 2.2, gras: true });
    y -= 3.6;
  }
  s.vue(debut, SANS_ECHELLE);
}
