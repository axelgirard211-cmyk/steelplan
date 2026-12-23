import { hauteurDuPan, type PanneauEnveloppe, type TrouDePan } from '../../build/enveloppe';
import { porteesDuPan, type ElementEnveloppe, type EnveloppeBom } from '../../bom/enveloppe';
import { milliers } from '../../math/nombre';
import { roundMm } from '../../math/tolerance';
import { cross, dot, scale } from '../../math/vec3';
import { LIBELLE_TYPE } from '../../model/ouvertures';
import { coteLineaire, coteRepetee } from '../dimension';
import { dessinerCadre, fenetreDe, type CartoucheData } from '../layout';
import { largeurTexte } from '../metriques';
import { choisirEchelle } from '../scale';
import { DrawScene, pt, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { appliquer, cadrer, empriseProjetee, project, type ViewDir } from '../view';
import { Curseur, noterAuCoin, planchesDe, tableauAuFil } from './curseur';
import type { Colonne } from './nomenclature';

/**
 * PLANCHES DE COUVERTURE ET DE BARDAGE — la feuille du couvreur-bardeur.
 *
 * Un pan par planche, vu DE L'EXTÉRIEUR et rabattu dans son propre plan : un
 * versant s'y mesure donc en vraie grandeur, ce qu'aucune vue en plan ne donne.
 * Chaque élément y est à sa place avec son repère ; les appuis — pannes ou
 * lisses — y sont cotés, parce que c'est sur eux que tombent les vis.
 *
 * Une planche de commande suit : les longueurs, les façonnés, les fixations.
 */

const TEXTE = 2.0;
/** Bandes laissées autour du pan pour les cotes (mm papier). */
const MARGES = { gauche: 26, droite: 18, bas: 15 } as const;

/** Du repère du pan — distance suivant la pose, distance suivant les ondes — au papier. */
type Reperage = (sv: readonly [number, number]) => Pt;

export function sheetsEnveloppe(e: EnveloppeBom, meta: CartoucheData['meta']): Sheet[] {
  if (e.pans.length === 0) return [];
  return [...e.pans.map((p) => sheetDuPan(p, e, meta)), ...sheetsCommandeEnveloppe(e, meta)];
}

/* ------------------------------------------------------------------ */
/* Un pan                                                              */
/* ------------------------------------------------------------------ */

function sheetDuPan(pan: PanneauEnveloppe, e: EnveloppeBom, meta: CartoucheData['meta']): Sheet {
  const format = 'A3' as const;
  const fenetre = fenetreDe(format);
  const poses = e.poses.filter((x) => x.pan === pan.id);
  const lot = e.lots.find((l) => l.nature === pan.nature);
  const s = new DrawScene();

  const entete = [
    ...plier(nomenclatureDuPan(poses), 190),
    `Vu de l’extérieur, dans le plan du pan. ${lireLesAppuis(pan, poses)} Poser en commençant du côté opposé aux vents dominants.`,
  ];
  let y = fenetre.max.y - 4;
  s.texte(
    pt(fenetre.min.x, y),
    `${pan.libelle} — ${lot ? `${lot.systeme.nom}, ${lot.teinte}` : ''} — ${m2(pan.surfaceNette)} m² posés`,
    { hauteur: 3, gras: true },
  );
  for (const l of entete) {
    y -= 4;
    s.texte(pt(fenetre.min.x, y), l, { hauteur: TEXTE });
  }

  // Le regard vient de l'extérieur : l'axe horizontal suit la pose, ou la retourne.
  const direct = dot(cross(pan.pose, pan.ondes), pan.normale) > 0;
  const vue: ViewDir = { origin: pan.origine, right: direct ? pan.pose : scale(pan.pose, -1), up: pan.ondes };
  const emprise = empriseProjetee(pan.contour, vue);
  const libre = {
    min: pt(fenetre.min.x + MARGES.gauche, fenetre.min.y + MARGES.bas),
    max: pt(fenetre.max.x - MARGES.droite, y - 5),
  };
  const echelle = choisirEchelle(emprise, libre);
  const t = cadrer(emprise, libre, echelle);
  const at: Reperage = (sv) => appliquer(t, pt(direct ? sv[0] : -sv[0], sv[1]));

  for (const x of poses) dessinerElement(s, pan, x, at);
  for (const { v, s0, s1 } of pan.appuis) {
    const l = largeurA(pan, v);
    if (l) s.ligne(at([Math.max(l[0], s0), v]), at([Math.min(l[1], s1), v]), 'axe');
  }
  s.polyligne(pan.contour.map((q) => appliquer(t, project(q, vue))), true, 'contour');
  for (const o of pan.percements) {
    const coins = [at([o.s0, o.v0]), at([o.s1, o.v0]), at([o.s1, o.v1]), at([o.s0, o.v1])];
    // Le vide reste vide : l'élément échancré ne se dessine pas au travers.
    s.remplissage(coins, [], 1);
    s.polyligne(coins, true, 'contour');
    etiqueterOuverture(s, o, at);
  }
  coter(s, pan, lot?.systeme.largeurUtile ?? pan.largeur, at, direct);

  const titre = `Calepinage — ${pan.libelle}`;
  dessinerCadre(s, format, { meta, titre, echelle, page: 0, total: 0 });
  return { id: `enveloppe-${pan.id}`, kind: 'enveloppe', titre, format, echelle, scene: s };
}

/** Ce que sont les traits mixtes, et la portée qu'ils laissent à la tôle. */
function lireLesAppuis(pan: PanneauEnveloppe, poses: readonly ElementEnveloppe[]): string {
  const { entre, enTete } = porteesDuPan(pan, poses);
  const [les, un] = pan.nature === 'couverture' ? ['Pannes', 'une panne'] : ['Lisses', 'une lisse'];
  const portees = [
    ...(entre > 0 ? [`${milliers(entre)} mm au plus d’${un} à l’autre`] : []),
    ...(enTete > 0 ? [`${milliers(enTete)} mm au-dessus de la dernière`] : []),
  ];
  return `${les} en trait mixte${portees.map((x) => `, ${x}`).join('')}.`;
}

/** Repère de l'ouverture et, si le vide les reçoit, sa nature et ses dimensions. */
function etiqueterOuverture(s: DrawScene, o: TrouDePan, at: Reperage): void {
  const c = at([(o.s0 + o.s1) / 2, (o.v0 + o.v1) / 2]);
  const largeur = Math.abs(at([o.s1, 0]).x - at([o.s0, 0]).x);
  const cotes = `${roundMm(o.ouverture.largeur)} × ${roundMm(o.ouverture.hauteur)}`;
  const tient = largeur > cotes.length * 1.8 * 0.58;
  const centre = { ancrage: 'centre', ligneDeBase: 'milieu' } as const;
  s.texte(pt(c.x, c.y + (tient ? 3 : 0)), o.ouverture.id, { hauteur: 2.2, gras: true, ...centre });
  if (!tient) return;
  s.texte(c, LIBELLE_TYPE[o.ouverture.type], { hauteur: 1.8, ...centre });
  s.texte(pt(c.x, c.y - 2.8), cotes, { hauteur: 1.8, ...centre });
}

/** Un élément à sa place, coupé par le bord du pan, avec son repère. */
function dessinerElement(
  s: DrawScene,
  pan: PanneauEnveloppe,
  e: ElementEnveloppe,
  at: Reperage,
): void {
  const haut = (x: number): number => Math.min(e.v1, hauteurDuPan(pan, x));
  const cassures = pan.haut.map(([x]) => x).filter((x) => x > e.s0 && x < e.s1);
  const bord: [number, number][] = [e.s0, ...cassures, e.s1].map((x) => [x, haut(x)]);
  s.polyligne([at([e.s0, e.v0]), at([e.s1, e.v0]), ...bord.reverse().map(at)], true, 'contour-fin');

  const milieu = (e.s0 + e.s1) / 2;
  const largeur = Math.abs(at([e.s1, 0]).x - at([e.s0, 0]).x);
  // Le repère se couche le long de l'élément quand sa largeur ne le reçoit pas.
  const couche = largeur < e.repere.length * TEXTE * 0.65 + 0.8;
  const hauteur = Math.min(TEXTE, couche ? largeur * 0.8 : TEXTE);
  const demi = (((couche ? hauteur : largeurTexte(e.repere, hauteur)) / 2 + 0.4) * (e.s1 - e.s0)) / largeur;
  s.texte(at([milieu, hauteurDuRepere(pan, e, [milieu - demi, milieu + demi], haut(milieu))]), e.repere, {
    hauteur,
    ancrage: 'centre',
    ligneDeBase: 'milieu',
    rotation: couche ? 90 : 0,
    layer: 'reperage',
  });
}

/**
 * Où écrire le repère d'un élément, large de [g, d] : entre deux appuis, au plus près de son
 * milieu, et jamais dans une ouverture ni sur son bord — le vide y effacerait le repère.
 */
function hauteurDuRepere(pan: PanneauEnveloppe, e: ElementEnveloppe, [g, d]: readonly [number, number], haut: number): number {
  const auDroit = (x: { readonly s0: number; readonly s1: number }): boolean => x.s0 < d && x.s1 > g;
  const vides = pan.percements.filter(auDroit);
  const croises = pan.appuis.filter((a) => auDroit(a) && a.v > e.v0 && a.v < haut).map((a) => a.v);
  const bornes = [e.v0, ...croises, ...vides.flatMap((t) => [t.v0, t.v1]), haut].sort((a, b) => a - b);
  const centre = (e.v0 + haut) / 2;
  let choix = centre;
  let ecart = Infinity;
  for (let i = 1; i < bornes.length; i++) {
    const [a, b] = [bornes[i - 1] as number, bornes[i] as number];
    const v = (a + b) / 2;
    // Un intervalle trop court ne contient pas un repère ; un vide non plus.
    if (b - a < 400 || vides.some((t) => v > t.v0 && v < t.v1)) continue;
    if (Math.abs(v - centre) < ecart) [choix, ecart] = [v, Math.abs(v - centre)];
  }
  return choix;
}

/** Étendue du pan à la hauteur `v` : toute la largeur, ou ce que laisse la pente du pignon. */
function largeurA(pan: PanneauEnveloppe, v: number): [number, number] | null {
  let s0: number | null = null;
  let s1: number | null = null;
  for (let i = 1; i < pan.haut.length; i++) {
    const [a, va] = pan.haut[i - 1] as readonly [number, number];
    const [b, vb] = pan.haut[i] as readonly [number, number];
    if (va < v && vb < v) continue;
    const coupe = a + ((v - va) / (vb - va)) * (b - a);
    s0 ??= va >= v ? a : coupe;
    s1 = vb >= v ? b : coupe;
  }
  return s0 !== null && s1 !== null && s1 - s0 > 1 ? [s0, s1] : null;
}

/** Appuis cumulés à gauche, hauteurs à droite, largeurs utiles en bas. */
function coter(
  s: DrawScene,
  pan: PanneauEnveloppe,
  largeurUtile: number,
  at: Reperage,
  direct: boolean,
): void {
  const sGauche = direct ? 0 : pan.largeur;
  const sDroite = pan.largeur - sGauche;
  const xGauche = at([sGauche, 0]).x;
  const xDroite = at([sDroite, 0]).x;
  const hMax = Math.max(...pan.haut.map(([, v]) => v));
  const niveau = (x: number, v: number): Pt => pt(x, at([0, v]).y);

  coteLineaire(s, niveau(xGauche, 0), niveau(xGauche, hMax), 17, hMax, { attaches: false });
  // Attaches interrompues au droit des cotes d'appui : elles les barreraient.
  for (const v of [0, hMax]) s.ligne(niveau(xGauche - 19, v), niveau(xGauche - 14.5, v), 'cotation');
  /*
   * Appuis en cotes CUMULÉES depuis le bas : le poseur tend son décamètre une
   * fois et trace chaque ligne de vis. Des cotes partielles l'obligeraient à les
   * additionner — et deux pannes voisines, à l'égout, s'écriraient l'une sur l'autre.
   */
  const xLigne = xGauche - 6;
  // Une lisse coupée par une ouverture est deux appuis, et une seule cote.
  const niveaux = pan.appuis.map((a) => a.v).filter((v, i, l) => l.findIndex((x) => Math.abs(x - v) < 1) === i);
  s.ligne(niveau(xLigne, 0), niveau(xLigne, Math.max(0, ...niveaux)), 'cotation');
  let plancher = -Infinity;
  for (const v of niveaux) {
    const q = niveau(xLigne, v);
    const y = Math.max(q.y, plancher);
    plancher = y + 2.5;
    s.ligne(pt(xGauche - 1.5, q.y), q, 'cotation');
    s.ligne(q, pt(xLigne - 1.5, y), 'cotation');
    s.texte(pt(xLigne - 2, y), String(roundMm(v)), { hauteur: TEXTE, ancrage: 'droite', ligneDeBase: 'milieu' });
  }
  // Au pignon, la hauteur de rive diffère de celle du faîtage.
  const hDroite = hauteurDuPan(pan, sDroite);
  if (hMax - hDroite > 5) coteLineaire(s, niveau(xDroite, 0), niveau(xDroite, hDroite), -8, hDroite);

  const n = Math.floor(pan.largeur / largeurUtile + 1e-6);
  const reste = pan.largeur - n * largeurUtile;
  const [a, b, c] = [at([0, 0]), at([n * largeurUtile, 0]), at([pan.largeur, 0])];
  // Une cote se lit de gauche à droite : sur un pan retourné, les bouts s'échangent.
  const sous = (p: Pt, q: Pt): [Pt, Pt] => (p.x <= q.x ? [p, q] : [q, p]);
  if (n > 0) coteRepetee(s, ...sous(a, b), -5, n, largeurUtile);
  if (reste > 1) {
    // Largeur recoupée : trop courte pour porter sa cote, elle l'écrit dessous.
    const [g, d] = sous(b, c);
    coteLineaire(s, g, d, -5, reste, { texte: '' });
    s.texte(pt((g.x + d.x) / 2, g.y - 9.3), String(roundMm(reste)), { hauteur: TEXTE, ancrage: 'centre' });
  }
  coteLineaire(s, ...sous(a, c), -12, pan.largeur, { attaches: false });
}

/** « 24 × C1 (10 400) ; 2 × C2 (3 250) », dans l'ordre des repères. */
function nomenclatureDuPan(poses: readonly ElementEnveloppe[]): string[] {
  const parRepere = new Map<string, { nombre: number; longueur: number }>();
  for (const e of poses) parRepere.set(e.repere, { nombre: (parRepere.get(e.repere)?.nombre ?? 0) + 1, longueur: e.longueur });
  return [...parRepere].sort((a, b) => b[1].longueur - a[1].longueur).map(([r, x]) => `${x.nombre} × ${r} (${milliers(x.longueur)})`);
}

/** Assemble des morceaux en lignes d'au plus `max` caractères. */
function plier(morceaux: readonly string[], max: number): string[] {
  const lignes: string[] = [];
  for (const m of morceaux) {
    const derniere = lignes[lignes.length - 1];
    if (derniere !== undefined && derniere.length + m.length + 3 <= max) lignes[lignes.length - 1] = `${derniere} ; ${m}`;
    else lignes.push(m);
  }
  return lignes;
}

/* ------------------------------------------------------------------ */
/* Commande                                                            */
/* ------------------------------------------------------------------ */

const COL_ELEMENTS: Colonne[] = [
  { titre: 'Rep.', poids: 0.8 },
  { titre: 'Élément', poids: 2.6 },
  { titre: 'Teinte', poids: 1.3 },
  { titre: 'Longueur (mm)', poids: 1.6, aDroite: true },
  { titre: 'Nombre', poids: 1.1, aDroite: true },
  { titre: 'Surface (m²)', poids: 1.4, aDroite: true },
  { titre: 'Masse (kg)', poids: 1.3, aDroite: true },
  { titre: 'Emplacement', poids: 5 },
];
const COL_FACONNES: Colonne[] = [
  { titre: 'Lot', poids: 1.4 },
  { titre: 'Façonné', poids: 4 },
  { titre: 'Longueur (m)', poids: 1.6, aDroite: true },
  { titre: 'Pièces de 3 m', poids: 1.6, aDroite: true },
];
const COL_DIVERS: Colonne[] = [
  { titre: 'Lot', poids: 1.4 },
  { titre: 'Article', poids: 6 },
  { titre: 'Quantité', poids: 1.6, aDroite: true },
];

const NOMS = { couverture: 'Couverture', bardage: 'Bardage' } as const;

function sheetsCommandeEnveloppe(e: EnveloppeBom, meta: CartoucheData['meta']): Sheet[] {
  const k = new Curseur(fenetreDe('A3'));
  const teinte = new Map(e.lots.map((l) => [l.nature, l.teinte]));
  tableauAuFil(
    k,
    'ÉLÉMENTS À COMMANDER, EN LARGEURS ENTIÈRES',
    COL_ELEMENTS,
    e.elements.map((l) => [
      l.repere,
      l.systeme,
      teinte.get(l.nature) ?? '',
      milliers(l.longueur),
      String(l.nombre),
      m2(l.surface),
      milliers(l.masse),
      l.emplacements,
    ]),
  );
  tableauAuFil(
    k,
    'FAÇONNÉS',
    COL_FACONNES,
    e.faconnes.map((f) => [NOMS[f.nature], f.designation, m2(f.metres), String(f.pieces)]),
  );
  tableauAuFil(k, 'FIXATIONS, EAUX PLUVIALES ET FERMETURES', COL_DIVERS, [
    ...e.fixations.map((f) => [NOMS[f.nature], f.designation, milliers(f.nombre)]),
    ...(e.gouttieres > 0
      ? [
          ['Couverture', 'Gouttière', `${m2(e.gouttieres)} m`],
          ['Couverture', 'Descente d’eaux pluviales, une tous les 20 m de gouttière au plus', String(e.descentes)],
        ]
      : []),
    ...e.fermetures.map((f) => ['Fermetures', `${f.designation} ${f.dimensions}`, String(f.nombre)]),
  ]);
  noterAuCoin(k, [
    'Fixations sans réserve : prévoir la casse et les pertes. Façonnés recouverts de 100 mm entre deux pièces.',
    `Plus grande portée entre deux rangs de vis, à comparer à celle qu’admet la fiche du fabricant : ${e.lots.map((l) => `${NOMS[l.nature].toLowerCase()} ${milliers(l.portee)} mm`).join(', ')}.`,
    'Densité de fixation en rive et section des gouttières : à valider sur la fiche du fabricant et selon le DTU 40.35.',
  ]);
  return planchesDe(k, 'enveloppe-commande', 'Commande couverture et bardage', meta, 'enveloppe');
}

const m2 = (v: number): string => milliers(v, 1);
