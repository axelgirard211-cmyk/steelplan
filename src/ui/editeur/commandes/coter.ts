import { valeurDe, type Annotation, type CoteDAngle, type CoteDeRayon, type CoteDessin } from '../../../core/drawing/annotations';
import { segmentDe } from '../../../core/drawing/geometrie2d';
import { intersectionDroites } from '../../../core/drawing/operations2d';
import { pt, type Pt } from '../../../core/drawing/scene';
import type { Option } from '../../dao/conversation';
import type { Commande, Dialogue, Poste } from './conversation';
import { auPapier, ecart, mm, objet, point, pointOuNombre, texte, type Choisie, type Designe, type Fin, type Nombre, type Point } from './demandes';
import { ajouter } from './tracer';

/**
 * COTER — longueurs, rayons, angles. Le chiffre se lit à l'échelle de la vue que l'on cote,
 * et suit la cote quand on la tire ; on peut toujours en imposer un autre.
 */

const TEXTE: Option = { mot: 'T', libelle: 'imposer le texte' };

function* demanderLeTexte(e: Annotation): Dialogue<string> {
  const mesure = mm(valeurDe(e));
  return (yield* texte({ invite: `Cote — texte à inscrire [Entrée pour garder la mesure, ${mesure}]` })) ?? '';
}

/** ⚠ Une perspective n'a pas d'échelle : ce que l'on y cote ne vaudrait rien à l'atelier. */
function prevenir(poste: Poste, nom: string, p: Pt): void {
  if (poste.planche().regle.annonce(p).sansEchelle) poste.dire(`⚠ ${nom} : cette vue n’est pas à l’échelle. Le chiffre y est en millimètres de papier : imposez le texte.`);
}

/* ---------------- Longueurs ---------------- */

/** Horizontale, verticale, ou dans l'alignement de ses deux points ; `null` : selon l'endroit où l'on pose la ligne. */
type Sens = 'H' | 'V' | 'A' | null;
const SENS: readonly Option[] = [
  { mot: 'H', libelle: 'horizontale' },
  { mot: 'V', libelle: 'verticale' },
  { mot: 'A', libelle: 'alignée' },
];

/** Décalage d'une ligne de cote passant par `p`, compté de `a` à gauche de la direction. */
export const decalageVers = (a: Pt, direction: number, p: Pt): number => (p.y - a.y) * Math.cos(direction) - (p.x - a.x) * Math.sin(direction);

/**
 * Le sens que montre la main : au-dessus ou au-dessous des deux points, la cote est
 * horizontale ; à côté, verticale ; entre les deux, elle prend la plus grande mesure.
 */
function sensMontre(a: Pt, b: Pt, p: Pt): 'H' | 'V' {
  const dehors = (v: number, x: number, y: number): number => Math.max(Math.min(x, y) - v, v - Math.max(x, y), 0);
  const [dx, dy] = [dehors(p.x, a.x, b.x), dehors(p.y, a.y, b.y)];
  if (Math.abs(b.x - a.x) < 0.005) return 'V';
  if (Math.abs(b.y - a.y) < 0.005) return 'H';
  return dx === dy ? (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'H' : 'V') : dy > dx ? 'H' : 'V';
}

/** ⚠ Son échelle est à lire là où elle est : `Regle.mesurer`. */
function coteEntre(a: Pt, b: Pt, sens: 'H' | 'V' | 'A', p: Pt, texteImpose: string): CoteDessin {
  const commun = { kind: 'cote', a, b, texte: texteImpose, layer: 'cotation', echelle: 0 } as const;
  if (sens === 'A') return { ...commun, decalage: decalageVers(a, Math.atan2(b.y - a.y, b.x - a.x), p) };
  const direction = sens === 'H' ? 0 : Math.PI / 2;
  return { ...commun, direction, decalage: decalageVers(a, direction, p) };
}

/** Deux points, ou un trait que l'on désigne. */
function* origines(poste: Poste, nom: string): Dialogue<readonly [Pt, Pt] | null> {
  const a = yield* point(poste, { invite: `${nom} — première origine`, options: [{ mot: 'O', libelle: 'un trait entier' }] });
  if (a.type === 'fin') return null;
  if (a.type === 'option') {
    const x = yield* objet(poste, { invite: `${nom} — le trait à coter` }, (e) => (segmentDe(e, pt(0, 0)) ? null : `${nom} : une ligne ou un côté de contour.`));
    return x.type === 'objet' ? segmentDe(x.objet.source, x.p) : null;
  }
  for (;;) {
    const b = yield* point(poste, { invite: `${nom} — seconde origine`, base: a.p, apercu: (v) => ({ aides: [[a.p, v.p]] }) });
    if (b.type !== 'point') return null;
    if (ecart(a.p, b.p) > 0.005) return [a.p, b.p];
    poste.dire(`${nom} : les deux origines se confondent.`);
  }
}

function* longueur(poste: Poste, nom: string, depart: Sens): Commande {
  const o = yield* origines(poste, nom);
  if (!o) return;
  const [a, b] = o;
  prevenir(poste, nom, a);
  let sens = depart;
  let impose = '';
  const sur = (p: Pt): CoteDessin => poste.planche().regle.mesurer(coteEntre(a, b, sens ?? sensMontre(a, b, p), p, impose));
  for (;;) {
    const x: Point | Nombre | Choisie | Fin = yield* pointOuNombre(poste, {
      invite: `${nom} — où passe la ligne de cote, ou sa distance`,
      accroche: 'cotes',
      options: [...SENS.filter((s) => s.mot !== sens), TEXTE],
      apercu: (v) => ({ traces: [sur(v.p)] }),
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      if (x.mot === 'T') impose = yield* demanderLeTexte(sur(poste.visee()?.p ?? b));
      else sens = x.mot as Sens;
      continue;
    }
    if (x.type === 'point') ajouter(poste, 'Cote', sur(x.p));
    else {
      // La distance tapée se prend du côté où est le pointeur.
      const c = sur(poste.visee()?.p ?? pt(a.x, a.y + 1));
      ajouter(poste, 'Cote', { ...c, decalage: (Math.sign(c.decalage) || 1) * auPapier(poste, x.v, a) });
    }
    return;
  }
}

export const cote = (poste: Poste): Commande => longueur(poste, 'Cote', 'A');
export const coteDroite = (poste: Poste): Commande => longueur(poste, 'Cote droite', null);

/** Des cotes en chaîne, sur la même ligne que la dernière. */
export function* coteContinue(poste: Poste): Commande {
  const coteDe = (cle: string | null | undefined): CoteDessin | null => {
    const e = poste.planche().objet(cle ?? undefined)?.source;
    return e?.kind === 'cote' ? e : null;
  };
  let de = coteDe(poste.selection().length === 1 ? poste.selection()[0] : poste.derniereCote());
  for (;;) {
    if (!de) {
      const x = yield* objet(poste, { invite: 'Cote continue — cote à prolonger' }, (e) => (e.kind === 'cote' ? null : 'Cote continue : cliquez une cote de longueur que vous avez posée.'));
      if (x.type !== 'objet') return;
      de = x.objet.source as CoteDessin;
    }
    const avant: CoteDessin = de;
    const direction = avant.direction ?? Math.atan2(avant.b.y - avant.a.y, avant.b.x - avant.a.x);
    // ⚠ La ligne de cote reste où elle est : le décalage se recompte depuis la nouvelle origine.
    const suivante = (b: Pt): CoteDessin => ({ kind: 'cote', a: avant.b, b, direction, decalage: avant.decalage + decalageVers(avant.b, direction, avant.a), texte: '', layer: 'cotation', echelle: 0 });
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: 'Cote continue — origine suivante [Entrée pour finir]',
      options: [{ mot: 'S', libelle: 'repartir d’une autre cote' }],
      apercu: (v) => ({ traces: [poste.planche().regle.mesurer(suivante(v.p))] }),
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      de = null;
      continue;
    }
    const c = suivante(x.p);
    if (Math.abs(valeurDe({ ...c, echelle: 1 })) < 0.005) {
      poste.dire('Cote continue : ce point est au droit du précédent, il n’y a rien à mesurer.');
      continue;
    }
    ajouter(poste, 'Cote continue', c);
    de = c;
  }
}

/* ---------------- Rayons ---------------- */

function* rayon(poste: Poste, nom: string, diametre: boolean): Commande {
  const o = yield* objet(poste, { invite: `${nom} — le cercle ou l’arc à coter` }, (e) => (e.kind === 'cercle' || e.kind === 'arc' ? null : `${nom} : cliquez un cercle ou un arc.`));
  if (o.type !== 'objet') return;
  const { source } = o.objet;
  const { c, r, reel } = source as { readonly c: Pt; readonly r: number; readonly reel?: number };
  const echelle = poste.planche().regle.de(source);
  prevenir(poste, nom, o.p);
  let impose = '';
  const sur = (vers: Pt): CoteDeRayon => ({ kind: 'cote-rayon', c, r, ...(reel === undefined ? {} : { reel }), vers, diametre, texte: impose, layer: 'cotation', echelle });
  for (;;) {
    const x: Point | Choisie | Fin = yield* point(poste, { invite: `${nom} — où se lit le chiffre`, base: c, accroche: 'rien', options: [TEXTE], apercu: (v) => ({ traces: [sur(v.p)] }) });
    if (x.type === 'fin') return;
    if (x.type === 'point') {
      ajouter(poste, nom, sur(x.p));
      return;
    }
    impose = yield* demanderLeTexte(sur(poste.visee()?.p ?? pt(c.x + 2 * r, c.y)));
  }
}

export const coteDeRayon = (poste: Poste): Commande => rayon(poste, 'Cote de rayon', false);
export const coteDeDiametre = (poste: Poste): Commande => rayon(poste, 'Cote de diamètre', true);

/* ---------------- Angles ---------------- */

/** Ce qu'il faut pour coter un angle : son sommet, et un point sur chacun de ses côtés. */
type Angle = { readonly sommet: Pt; readonly a: Pt; readonly b: Pt };

function* angleACoter(poste: Poste): Dialogue<Angle | null> {
  const nom = 'Cote d’angle';
  const refus = (e: Parameters<typeof segmentDe>[0]): string | null => (segmentDe(e, pt(0, 0)) ? null : `${nom} : une ligne ou un côté de contour.`);
  const x: Designe | Choisie | Fin = yield* objet(poste, { invite: `${nom} — premier côté`, options: [{ mot: 'P', libelle: 'par trois points' }] }, refus);
  if (x.type === 'fin') return null;
  if (x.type === 'option') {
    const sommet = yield* point(poste, { invite: `${nom} — sommet` });
    if (sommet.type !== 'point') return null;
    const a = yield* point(poste, { invite: `${nom} — un point du premier côté`, base: sommet.p, apercu: (v) => ({ aides: [[sommet.p, v.p]] }) });
    if (a.type !== 'point') return null;
    const b = yield* point(poste, { invite: `${nom} — un point du second côté`, base: sommet.p, apercu: (v) => ({ aides: [[sommet.p, a.p], [sommet.p, v.p]] }) });
    return b.type === 'point' ? { sommet: sommet.p, a: a.p, b: b.p } : null;
  }
  const premier = segmentDe(x.objet.source, x.p) as readonly [Pt, Pt];
  for (;;) {
    const y: Designe | Choisie | Fin = yield* objet(poste, { invite: `${nom} — second côté`, apercu: () => ({ surligne: [x.objet.cle] }) }, refus);
    if (y.type !== 'objet') return null;
    const second = segmentDe(y.objet.source, y.p) as readonly [Pt, Pt];
    const sommet = intersectionDroites(...premier, ...second);
    if (sommet) return { sommet, a: ecart(sommet, x.p) > 0.05 ? x.p : premier[1], b: ecart(sommet, y.p) > 0.05 ? y.p : second[1] };
    poste.dire(`${nom} : les deux côtés sont parallèles.`);
  }
}

/** Des quatre angles que font deux droites, celui où se trouve `p`. */
function secteur({ sommet, a, b }: Angle, p: Pt, texteImpose: string): CoteDAngle {
  const vers = (q: Pt): number => Math.atan2(q.y - sommet.y, q.x - sommet.x);
  const tour = (v: number): number => v - Math.floor(v / (2 * Math.PI)) * 2 * Math.PI;
  const r = Math.max(2, ecart(sommet, p));
  const directions = [vers(a), vers(b), vers(a) + Math.PI, vers(b) + Math.PI].sort((u, v) => tour(u - vers(p)) - tour(v - vers(p)));
  const sur = (angle: number): Pt => pt(sommet.x + r * Math.cos(angle), sommet.y + r * Math.sin(angle));
  // La première direction après la main ferme l'angle ; la dernière l'ouvre.
  return { kind: 'cote-angle', sommet, a: sur(directions[3] as number), b: sur(directions[0] as number), r, texte: texteImpose, layer: 'cotation' };
}

export function* coteDAngle(poste: Poste): Commande {
  const angle = yield* angleACoter(poste);
  if (!angle) return;
  let impose = '';
  for (;;) {
    const x: Point | Choisie | Fin = yield* point(poste, { invite: 'Cote d’angle — où passe l’arc de cote', accroche: 'rien', options: [TEXTE], apercu: (v) => ({ traces: [secteur(angle, v.p, impose)] }) });
    if (x.type === 'fin') return;
    if (x.type === 'point') {
      ajouter(poste, 'Cote d’angle', secteur(angle, x.p, impose));
      return;
    }
    impose = yield* demanderLeTexte(secteur(angle, poste.visee()?.p ?? angle.a, ''));
  }
}
