import { arcPar3Points } from '../../../core/drawing/operations2d';
import { contoursAHachurer } from '../../../core/drawing/contours2d';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { pt, type DrawEntity, type Pt } from '../../../core/drawing/scene';
import type { Suivi } from '../../../core/drawing/viseur2d';
import type { Option } from '../../dao/conversation';
import type { Commande, Dialogue, Poste } from './conversation';
import { auPapier, axesDuTrace, axesDuTrait, choisis, distance, ebaucheDe, ecart, ecrire, enVrai, mesure, mm, nombre, point, pointOuNombre, texte, type Choisie, type Fin, type Nombre, type Point } from './demandes';

/**
 * TRACER : lignes, contours, cercles, arcs, textes, repères et hachures.
 */

/** Deux points plus proches que cela n'en font qu'un (mm papier). */
const EGAUX = 0.005;
const FERMER: Option = { mot: 'C', libelle: 'fermer' };

export const ajouter = (poste: Poste, libelle: string, ...l: readonly EntiteDessin[]): readonly string[] => poste.ecrire(libelle, [], l)?.neuves ?? [];

const trait = (poste: Poste, a: Pt, b: Pt): EntiteDessin => ({ kind: 'ligne', a, b, layer: poste.reglages().calque });
const contour = (poste: Poste, points: readonly Pt[], fermee: boolean): EntiteDessin => ({ kind: 'polyligne', points, fermee, layer: poste.reglages().calque });
const rond = (poste: Poste, c: Pt, r: number): EntiteDessin => ({ kind: 'cercle', c, r, layer: poste.reglages().calque });

/* ---------------- Ligne, polyligne ---------------- */

/** Chaque segment se trace aussitôt : on peut s'arrêter à tout moment, et le reprendre seul. */
export function* ligne(poste: Poste): Commande {
  const sommets: Pt[] = [];
  let depart: readonly Suivi[] = [];
  for (;;) {
    const de = sommets.at(-1);
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: de ? 'Ligne — point suivant, ou longueur [Entrée pour finir]' : 'Ligne — premier point',
      ...(de ? { base: de, axes: axesDuTrace(sommets, depart) } : {}),
      options: [...(sommets.length > 2 ? [FERMER] : []), ...(sommets.length > 1 ? [{ mot: 'U', libelle: 'annuler la dernière' }] : [])],
      apercu: (v) => (de ? { traces: [trait(poste, de, v.p)], texte: mesure(poste, de, v.p) } : {}),
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      if (x.mot === 'U') {
        poste.annuler();
        sommets.pop();
        continue;
      }
      ajouter(poste, 'Ligne', trait(poste, de as Pt, sommets[0] as Pt));
      return;
    }
    if (!de) {
      depart = axesDuTrait(x);
      sommets.push(x.p);
    } else if (ecart(de, x.p) > EGAUX) {
      ajouter(poste, 'Ligne', trait(poste, de, x.p));
      sommets.push(x.p);
    }
  }
}

/** Des sommets, de point en point. `null` si l'on renonce. */
function* sommetsDe(
  poste: Poste,
  nom: string,
  d: { readonly mini: number; readonly fin: string; readonly fermable: boolean; readonly trace: (l: readonly Pt[]) => EntiteDessin },
): Dialogue<{ readonly points: readonly Pt[]; readonly fermee: boolean } | null> {
  const sommets: Pt[] = [];
  let depart: readonly Suivi[] = [];
  for (;;) {
    const de = sommets.at(-1);
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: de ? `${nom} — point suivant, ou longueur${sommets.length >= d.mini ? ` [Entrée pour ${d.fin}]` : ''}` : `${nom} — premier point`,
      ...(de ? { base: de, axes: axesDuTrace(sommets, depart) } : {}),
      ...ebaucheDe(sommets),
      options: [...(d.fermable && sommets.length > 2 ? [FERMER] : []), ...(sommets.length > 1 ? [{ mot: 'U', libelle: 'annuler le dernier' }] : [])],
      apercu: (v) => (de ? { traces: [d.trace([...sommets, v.p])], texte: mesure(poste, de, v.p) } : {}),
    });
    if (x.type === 'fin') return sommets.length >= d.mini ? { points: sommets, fermee: false } : null;
    if (x.type === 'option') {
      if (x.mot === 'C') return { points: sommets, fermee: true };
      sommets.pop();
      continue;
    }
    if (!de) depart = axesDuTrait(x);
    // Revenu au départ, le contour est fermé.
    if (d.fermable && sommets.length > 2 && ecart(sommets[0] as Pt, x.p) <= EGAUX) return { points: sommets, fermee: true };
    if (!de || ecart(de, x.p) > EGAUX) sommets.push(x.p);
  }
}

export function* polyligne(poste: Poste): Commande {
  const r = yield* sommetsDe(poste, 'Polyligne', { mini: 2, fin: 'finir', fermable: true, trace: (l) => contour(poste, l, false) });
  if (r) ajouter(poste, 'Polyligne', contour(poste, r.points, r.fermee));
}

/* ---------------- Rectangle, polygone ---------------- */

/** Les quatre coins, d'un coin ou du centre à un autre coin. */
function coins(de: Pt, a: Pt, centre: boolean): Pt[] {
  const o = centre ? pt(2 * de.x - a.x, 2 * de.y - a.y) : de;
  return [o, pt(a.x, o.y), a, pt(o.x, a.y)];
}

export function* rectangle(poste: Poste): Commande {
  let centre = false;
  let de: Pt | null = null;
  while (!de) {
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: `Rectangle — ${centre ? 'centre' : 'premier coin'}`,
      options: [centre ? { mot: 'R', libelle: 'par deux coins' } : { mot: 'C', libelle: 'par son centre' }],
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') centre = x.mot === 'C';
    else de = x.p;
  }
  const [o, parLeCentre] = [de, centre];
  for (;;) {
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: `Rectangle — coin opposé, ou « ${parLeCentre ? 'demi-largeur,demi-hauteur' : 'largeur,hauteur'} »`,
      base: o,
      apercu: (v) => {
        const c = coins(o, v.p, parLeCentre);
        return { traces: [contour(poste, c, true)], texte: `${mm(distance(poste, c[0] as Pt, c[1] as Pt))} × ${mm(distance(poste, c[1] as Pt, c[2] as Pt))}` };
      },
    });
    if (x.type !== 'point') return;
    if (Math.abs(x.p.x - o.x) > EGAUX && Math.abs(x.p.y - o.y) > EGAUX) {
      ajouter(poste, 'Rectangle', contour(poste, coins(o, x.p, parLeCentre), true));
      return;
    }
    poste.dire('Rectangle : les deux coins sont alignés, il serait plat.');
  }
}

/** Un polygone régulier autour de `c` ; `vers` est un sommet, ou le milieu d'un côté. */
function polygoneRegulier(c: Pt, vers: Pt, n: number, parLesCotes: boolean): Pt[] {
  const r = ecart(c, vers) / (parLesCotes ? Math.cos(Math.PI / n) : 1);
  const a0 = Math.atan2(vers.y - c.y, vers.x - c.x) + (parLesCotes ? Math.PI / n : 0);
  return Array.from({ length: n }, (_, i) => pt(c.x + r * Math.cos(a0 + (2 * Math.PI * i) / n), c.y + r * Math.sin(a0 + (2 * Math.PI * i) / n)));
}

export function* polygone(poste: Poste): Commande {
  const n = yield* nombre(poste, { invite: 'Polygone — nombre de côtés', defaut: poste.reglages().cotes, mini: 3, maxi: 200, entier: true });
  if (n === null) return;
  poste.regler({ cotes: n });
  const c = yield* point(poste, { invite: 'Polygone — centre' });
  if (c.type !== 'point') return;
  let parLesCotes = false;
  for (;;) {
    const surUnCote: boolean = parLesCotes;
    const x: Point | Nombre | Choisie | Fin = yield* pointOuNombre(poste, {
      invite: `Polygone — ${surUnCote ? 'milieu d’un côté, ou distance du centre aux côtés' : 'un sommet, ou rayon'}`,
      base: c.p,
      options: [surUnCote ? { mot: 'S', libelle: 'par un sommet' } : { mot: 'M', libelle: 'par le milieu d’un côté' }],
      apercu: (v) => ({ traces: [contour(poste, polygoneRegulier(c.p, v.p, n, surUnCote), true)], texte: `${mm(enVrai(poste, ecart(c.p, v.p), c.p))} mm` }),
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      parLesCotes = x.mot === 'M';
      continue;
    }
    // Un rayon tapé pose le polygone sur un côté horizontal.
    const r = x.type === 'nombre' ? auPapier(poste, x.v, c.p) : 0;
    const bas = surUnCote ? 0 : Math.PI / n;
    const vers = x.type === 'point' ? x.p : pt(c.p.x + r * Math.cos(-Math.PI / 2 + bas), c.p.y + r * Math.sin(-Math.PI / 2 + bas));
    if (ecart(c.p, vers) <= EGAUX || (x.type === 'nombre' && x.v <= 0)) {
      poste.dire('Polygone : le rayon doit être positif.');
      continue;
    }
    ajouter(poste, 'Polygone', contour(poste, polygoneRegulier(c.p, vers, n, surUnCote), true));
    return;
  }
}

/* ---------------- Cercle, arc ---------------- */

export function* cercle(poste: Poste): Commande {
  const c = yield* point(poste, {
    invite: 'Cercle — centre',
    options: [
      { mot: '2P', libelle: 'par un diamètre' },
      { mot: '3P', libelle: 'par trois points' },
    ],
  });
  if (c.type === 'fin') return;
  if (c.type === 'option') return yield* c.mot === '2P' ? cercleParUnDiametre(poste) : cercleParTroisPoints(poste);
  let diametre = false;
  for (;;) {
    const enDiametre: boolean = diametre;
    const x: Point | Nombre | Choisie | Fin = yield* pointOuNombre(poste, {
      invite: `Cercle — ${enDiametre ? 'diamètre' : 'rayon'}, ou point du cercle`,
      base: c.p,
      options: [enDiametre ? { mot: 'R', libelle: 'rayon' } : { mot: 'D', libelle: 'diamètre' }],
      apercu: (v) => {
        const r = ecart(c.p, v.p);
        return { traces: [rond(poste, c.p, r)], aides: [[c.p, v.p]], texte: enDiametre ? `Ø${mm(enVrai(poste, 2 * r, c.p))}` : `R${mm(enVrai(poste, r, c.p))}` };
      },
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      diametre = x.mot === 'D';
      continue;
    }
    const r = x.type === 'point' ? ecart(c.p, x.p) : auPapier(poste, enDiametre ? x.v / 2 : x.v, c.p);
    if (r > EGAUX) {
      ajouter(poste, 'Cercle', rond(poste, c.p, r));
      return;
    }
    poste.dire('Cercle : le rayon doit être positif.');
  }
}

function* cercleParUnDiametre(poste: Poste): Commande {
  const a = yield* point(poste, { invite: 'Cercle — premier bout du diamètre' });
  if (a.type !== 'point') return;
  const sur = (b: Pt): EntiteDessin => rond(poste, pt((a.p.x + b.x) / 2, (a.p.y + b.y) / 2), ecart(a.p, b) / 2);
  const b = yield* point(poste, { invite: 'Cercle — second bout du diamètre', base: a.p, apercu: (v) => ({ traces: [sur(v.p)], texte: `Ø${mm(distance(poste, a.p, v.p))}` }) });
  if (b.type === 'point' && ecart(a.p, b.p) > EGAUX) ajouter(poste, 'Cercle', sur(b.p));
}

/** Trois points, le dernier demandé jusqu'à ce qu'il ne soit plus dans l'alignement des autres. */
function* parTroisPoints(poste: Poste, nom: string, invites: readonly [string, string, string], tracer: (a: Pt, b: Pt, c: Pt) => EntiteDessin | null): Commande {
  const a = yield* point(poste, { invite: `${nom} — ${invites[0]}`, options: nom === 'Arc' ? [{ mot: 'C', libelle: 'par son centre' }] : [] });
  if (a.type === 'option') return yield* arcParSonCentre(poste);
  if (a.type !== 'point') return;
  const b = yield* point(poste, { invite: `${nom} — ${invites[1]}`, base: a.p, apercu: (v) => ({ aides: [[a.p, v.p]] }) });
  if (b.type !== 'point') return;
  for (;;) {
    const c = yield* point(poste, {
      invite: `${nom} — ${invites[2]}`,
      base: b.p,
      apercu: (v) => {
        const e = tracer(a.p, b.p, v.p) as Extract<DrawEntity, { kind: 'arc' | 'cercle' }> | null;
        return e ? { traces: [e], texte: `R${mm(enVrai(poste, e.r, a.p))}` } : {};
      },
    });
    if (c.type !== 'point') return;
    const e = tracer(a.p, b.p, c.p);
    if (e) {
      ajouter(poste, nom, e);
      return;
    }
    poste.dire(`${nom} : les trois points sont alignés.`);
  }
}

const arcDe = (poste: Poste, a: Pt, b: Pt, c: Pt): Extract<DrawEntity, { kind: 'arc' }> | null => arcPar3Points(a, b, c, poste.reglages().calque) as Extract<DrawEntity, { kind: 'arc' }> | null;

const cercleParTroisPoints = (poste: Poste): Commande =>
  parTroisPoints(poste, 'Cercle', ['premier point', 'deuxième point', 'troisième point'], (a, b, c) => {
    const e = arcDe(poste, a, b, c);
    return e && rond(poste, e.c, e.r);
  });

export const arc = (poste: Poste): Commande => parTroisPoints(poste, 'Arc', ['point de départ', 'point de passage', 'point d’arrivée'], (a, b, c) => arcDe(poste, a, b, c));

function* arcParSonCentre(poste: Poste): Commande {
  const c = yield* point(poste, { invite: 'Arc — centre' });
  if (c.type !== 'point') return;
  const a = yield* point(poste, { invite: 'Arc — point de départ', base: c.p, apercu: (v) => ({ aides: [[c.p, v.p]], texte: `R${mm(enVrai(poste, ecart(c.p, v.p), c.p))}` }) });
  if (a.type !== 'point' || ecart(c.p, a.p) <= EGAUX) return;
  const a0 = Math.atan2(a.p.y - c.p.y, a.p.x - c.p.x);
  const jusqua = (v: number): EntiteDessin => ({ kind: 'arc', c: c.p, r: ecart(c.p, a.p), a0, a1: a0 + v, layer: poste.reglages().calque });
  // Dans le sens trigonométrique, comme en DAO ; un angle négatif tourne dans l'autre.
  const balayage = (q: Pt): number => {
    const v = Math.atan2(q.y - c.p.y, q.x - c.p.x) - a0;
    return v <= 1e-9 ? v + 2 * Math.PI : v;
  };
  const b = yield* pointOuNombre(poste, {
    invite: 'Arc — direction d’arrivée, ou angle (degrés)',
    base: c.p,
    apercu: (v) => ({ traces: [jusqua(balayage(v.p))], aides: [[c.p, a.p], [c.p, v.p]], texte: `${mm((balayage(v.p) * 180) / Math.PI)}°` }),
  });
  if (b.type === 'point') ajouter(poste, 'Arc', jusqua(balayage(b.p)));
  else if (b.type === 'nombre' && b.v !== 0) ajouter(poste, 'Arc', jusqua((Math.max(-360, Math.min(360, b.v)) * Math.PI) / 180));
}

/* ---------------- Texte, repère ---------------- */

const HAUTEUR: Option = { mot: 'H', libelle: 'hauteur' };

function* demanderHauteur(poste: Poste): Dialogue<void> {
  const h = yield* nombre(poste, { invite: 'Hauteur des textes, sur le papier (mm)', defaut: poste.reglages().hauteurTexte, mini: 0.5, maxi: 100 });
  if (h !== null) poste.regler({ hauteurTexte: h });
}

/** Interligne, en hauteurs de texte. */
const INTERLIGNE = 1.6;

/** Des lignes de texte, l'une sous l'autre, jusqu'à Entrée. */
export function* ecrireUnTexte(poste: Poste): Commande {
  let at: Pt | null = null;
  while (!at) {
    const { hauteurTexte, angleTexte } = poste.reglages();
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: `Texte de ${ecrire(hauteurTexte)} mm${angleTexte === 0 ? '' : `, incliné de ${ecrire(angleTexte)}°`} — point d’insertion`,
      options: [HAUTEUR, { mot: 'A', libelle: 'angle' }],
    });
    if (x.type === 'fin') return;
    if (x.type === 'point') at = x.p;
    else if (x.mot === 'H') yield* demanderHauteur(poste);
    else {
      const a = yield* nombre(poste, { invite: 'Texte — angle (degrés)', defaut: angleTexte });
      if (a !== null) poste.regler({ angleTexte: a });
    }
  }
  const { hauteurTexte: hauteur, angleTexte: rotation } = poste.reglages();
  const a = (rotation * Math.PI) / 180;
  for (let n = 0; ; n++) {
    const k = n * INTERLIGNE * hauteur;
    const p = pt(at.x + k * Math.sin(a), at.y - k * Math.cos(a));
    const ecrit = (t: string): EntiteDessin => ({ kind: 'texte', at: p, texte: t, hauteur, ancrage: 'gauche', ligneDeBase: 'bas', rotation, gras: false, layer: 'texte' });
    const mot = yield* texte({ invite: n === 0 ? 'Texte — ce qu’il faut écrire' : 'Texte — ligne suivante [Entrée pour finir]', apercu: (_, deja) => ({ traces: [ecrit(`${deja}|`)] }) });
    if (!mot) return;
    ajouter(poste, 'Texte', ecrit(mot));
  }
}

export function* repere(poste: Poste): Commande {
  const { hauteurTexte: hauteur } = poste.reglages();
  const fleche = (points: readonly Pt[], mot: string): EntiteDessin => ({ kind: 'repere', points, texte: mot, hauteur, layer: 'texte' });
  const r = yield* sommetsDe(poste, 'Repère', { mini: 2, fin: 'écrire', fermable: false, trace: (l) => fleche(l, '') });
  if (!r) return;
  const mot = yield* texte({ invite: 'Repère — ce qu’il faut écrire', apercu: (_, deja) => ({ traces: [fleche(r.points, `${deja}|`)] }) });
  if (mot) ajouter(poste, 'Repère', fleche(r.points, mot));
}

/* ---------------- Hachures ---------------- */

export function* hachurer(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Hachurer', 'choisissez ce qui borde la surface, puis Entrée');
  if (!cles) return;
  const { hachure } = poste.reglages();
  const surfaces = contoursAHachurer(cles.flatMap((cle) => poste.planche().objet(cle)?.source ?? []));
  if (surfaces.length === 0) return poste.dire('Hachurer : ces traits n’enferment aucune surface. Choisissez un rectangle, un cercle, ou des lignes qui se touchent par leurs bouts.');
  poste.choisir(ajouter(poste, 'Hachurer', ...surfaces.map((s): EntiteDessin => ({ kind: 'hachure', ...s, pas: hachure.pas, angle: hachure.angle, layer: 'hachure' }))));
}
