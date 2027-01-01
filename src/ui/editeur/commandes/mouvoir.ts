import { etirer as etirerLesSommets } from '../../../core/drawing/ensemble2d';
import { homothetie, rotationAutour, similitude, symetrie, transformer, translation, type Affine } from '../../../core/drawing/geometrie2d';
import { decaler as decalerUnTrait } from '../../../core/drawing/operations2d';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { pt, type Bbox, type Pt } from '../../../core/drawing/scene';
import { directionAu, type Suivi } from '../../../core/drawing/viseur2d';
import type { Apercu, Changement, Commande, Dialogue, Poste, Recopie, Reponse, Visee2d } from './conversation';
import { auPapier, base, choisis, choix, distance, ecart, ecrire, lieuDe, mm, nombre, objet, point, pointOuNombre, type Choisie, type Fin, type Nombre, type Point } from './demandes';

/**
 * DÉPLACER, COPIER, TOURNER, RETOURNER, METTRE À L'ÉCHELLE, ÉTIRER, RÉPÉTER, DÉCALER,
 * ALIGNER.
 */

export const combien = (l: readonly unknown[]): string => (l.length === 1 ? '1 objet' : `${l.length} objets`);
const par = (a: Pt, b: Pt): Affine => translation(b.x - a.x, b.y - a.y);

/** Des objets menés ailleurs, et leurs fonds avec eux. Agrandis, ils font ce que dit la vue où ils sont. */
export function mener(poste: Poste, nom: string, cles: readonly string[], t: Affine): void {
  const changes = poste.planche().avecLeurFond(cles).map((x) => ({ cle: x.cle, par: [transformer(x.source, t)] }));
  poste.ecrire(`${nom} ${combien(cles)}`, changes, [], Math.abs(t.facteur - 1) < 1e-9 ? {} : { papier: t.facteur, vrai: null });
}

/** ⚠ Une copie agrandie l'est en vrai aussi : on a voulu un trou deux fois plus gros, et non une autre échelle. */
export function recopier(poste: Poste, nom: string, cles: readonly string[], ts: readonly Affine[]): void {
  const planche = poste.planche();
  const modeles = planche.avecLeurFond(cles).map((x) => x.source);
  const copies = ts.map((t): Recopie => ({ modeles, copies: modeles.map((e) => transformer(e, t)), regle: planche.regle, papier: t.facteur, vrai: t.facteur }));
  poste.ecrire(`${nom} ${combien(cles)}`, [], [], { copies });
}

/** Direction propre à la sélection, si elle n'a qu'un trait, que le pointeur peut suivre. */
function axesDe(poste: Poste, cles: readonly string[]): readonly Suivi[] {
  const x = cles.length === 1 ? poste.planche().objet(cles[0]) : undefined;
  const u = x && (x.source.kind === 'ligne' || x.source.kind === 'polyligne') ? directionAu(x.source, x.boite.min) : null;
  return u ? [{ dir: u, nom: 'le long du trait' }, { dir: pt(-u.y, u.x), nom: 'perpendiculaire' }] : [];
}

/** Ce qui se lit d'un déplacement : sa longueur, et ses deux composantes. `lieu` : là où il se compte. */
export function pasEcrit(poste: Poste, a: Pt, b: Pt, lieu?: Pt): string {
  const { x, y } = poste.planche().regle.chemin(a, b, lieu);
  return `${mm(Math.hypot(x, y))} mm (${mm(x)} ; ${mm(y)})`;
}

export function* deplacer(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Déplacer');
  if (!cles) return;
  const lieu = lieuDe(poste, cles);
  const a = yield* base(poste, { invite: 'Déplacer — point de base, ou déplacement (@dx,dy)', lieu });
  if (a.type === 'pas') return mener(poste, 'Déplacer', cles, translation(a.d.x, a.d.y));
  if (a.type !== 'point') return;
  const b = yield* point(poste, {
    invite: 'Déplacer — point de destination, ou distance',
    base: a.p,
    lieu,
    axes: axesDe(poste, cles),
    apercu: (v) => ({ mouvements: [par(a.p, v.p)], texte: pasEcrit(poste, a.p, v.p, lieu) }),
  });
  if (b.type === 'point') mener(poste, 'Déplacer', cles, par(a.p, b.p));
}

export function* copier(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Copier');
  if (!cles) return;
  const lieu = lieuDe(poste, cles);
  const a = yield* base(poste, { invite: 'Copier — point de base, ou déplacement (@dx,dy)', lieu });
  if (a.type === 'pas') return recopier(poste, 'Copier', cles, [translation(a.d.x, a.d.y)]);
  if (a.type !== 'point') return;
  // Une copie à chaque point, toutes depuis la même base, jusqu'à Entrée.
  for (;;) {
    const b = yield* point(poste, {
      invite: 'Copier — point de destination, ou distance [Entrée pour finir]',
      base: a.p,
      lieu,
      axes: axesDe(poste, cles),
      apercu: (v) => ({ mouvements: [par(a.p, v.p)], texte: pasEcrit(poste, a.p, v.p, lieu) }),
    });
    if (b.type !== 'point') return;
    recopier(poste, 'Copier', cles, [par(a.p, b.p)]);
  }
}

/* ---------------- Rotation, miroir, échelle ---------------- */

/** Un angle donné à la main (degrés) : rond, sauf si le point visé est accroché à quelque chose. */
function angleVise(centre: Pt, de: Pt, v: Pick<Visee2d, 'p' | 'nature'>): number | null {
  if (ecart(centre, v.p) < 1e-6 || ecart(centre, de) < 1e-6) return null;
  let a = ((Math.atan2(v.p.y - centre.y, v.p.x - centre.x) - Math.atan2(de.y - centre.y, de.x - centre.x)) * 180) / Math.PI;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  if (v.nature !== 'libre') return a;
  const quinze = Math.round(a / 15) * 15;
  return Math.abs(a - quinze) < 2.5 ? quinze : Math.round(a);
}

export function* rotation(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Rotation');
  if (!cles) return;
  const c = yield* point(poste, { invite: 'Rotation — centre' });
  if (c.type !== 'point') return;
  let depart: Pt | null = null;
  let copie = false;
  const tourner = (degres: number): Affine => rotationAutour(c.p, (degres * Math.PI) / 180);
  for (;;) {
    const de: Pt | null = depart;
    const r: Point | Nombre | Choisie | Fin = yield* pointOuNombre(poste, {
      invite: `Rotation${copie ? ' d’une copie' : ''} — ${de ? 'direction d’arrivée, ou angle (degrés)' : 'angle (degrés), ou direction de départ'}`,
      base: c.p,
      options: [{ mot: 'C', libelle: copie ? 'tourner l’original' : 'garder l’original' }],
      apercu: (v): Apercu => {
        const a = de && angleVise(c.p, de, v);
        if (a === null) return { aides: [[c.p, v.p]] };
        return { aides: [[c.p, de as Pt], [c.p, v.p]], mouvements: [tourner(a)], texte: `${mm(a)}°` };
      },
    });
    if (r.type === 'fin') return;
    if (r.type === 'option') {
      copie = !copie;
      continue;
    }
    if (r.type === 'point' && !de) {
      depart = r.p;
      continue;
    }
    const a = r.type === 'nombre' ? r.v : angleVise(c.p, de as Pt, r.visee ?? { p: r.p, nature: 'extremite' });
    if (a === null) continue;
    if (copie) recopier(poste, 'Tourner une copie de', cles, [tourner(a)]);
    else mener(poste, 'Tourner', cles, tourner(a));
    return;
  }
}

export function* miroir(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Miroir');
  if (!cles) return;
  const a = yield* point(poste, { invite: 'Miroir — premier point de l’axe' });
  if (a.type !== 'point') return;
  for (;;) {
    const b = yield* point(poste, {
      invite: 'Miroir — second point de l’axe',
      base: a.p,
      apercu: (v) => (ecart(a.p, v.p) < 1e-6 ? {} : { mouvements: [symetrie(a.p, v.p)], aides: [[a.p, v.p]] }),
    });
    if (b.type !== 'point') return;
    if (ecart(a.p, b.p) < 1e-6) {
      poste.dire('Miroir : les deux points se confondent, ils ne donnent pas d’axe.');
      continue;
    }
    const t = symetrie(a.p, b.p);
    const mot = yield* choix(poste, { invite: 'Miroir — effacer les objets d’origine ?', options: [{ mot: 'O', libelle: 'oui' }, { mot: 'N', libelle: 'non' }], defaut: 'N' });
    if (mot === 'O') mener(poste, 'Retourner', cles, t);
    else recopier(poste, 'Miroir de', cles, [t]);
    return;
  }
}

export function* echelle(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Échelle');
  if (!cles) return;
  const c = yield* point(poste, { invite: 'Échelle — point de base' });
  if (c.type !== 'point') return;
  let copie = false;
  let ref: Reference | null = null;
  for (;;) {
    const de: Reference | null = ref;
    const x: Point | Nombre | Choisie | Fin = yield* pointOuNombre(poste, {
      invite: `Échelle${copie ? ' d’une copie' : ''} — ${de === null ? 'facteur (2, ou 0.5)' : `ce que deviennent les ${mm(de.vrai)} mm de référence`}`,
      base: c.p,
      options: [{ mot: 'C', libelle: copie ? 'changer l’original' : 'garder l’original' }, { mot: 'R', libelle: 'par une longueur de référence' }],
      apercu: (v) => {
        const k = ecart(c.p, v.p) / (de?.papier ?? 0);
        return de === null || k < 1e-6 ? {} : { mouvements: [homothetie(c.p, k)], aides: [[c.p, v.p]], texte: `× ${ecrire(k)}` };
      },
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      if (x.mot === 'C') copie = !copie;
      else ref = yield* longueurDeReference(poste, lieuDe(poste, cles));
      continue;
    }
    if (x.type === 'point' && de === null) {
      poste.dire('Échelle : tapez le facteur, « 2 » ou « 0.5 », ou R pour partir d’une longueur connue.');
      continue;
    }
    const k = x.type === 'point' ? ecart(c.p, x.p) / (de as Reference).papier : x.v / (de?.vrai ?? 1);
    if (!(k > 1e-6)) {
      poste.dire('Échelle : le facteur doit être positif.');
      continue;
    }
    if (copie) recopier(poste, 'Mettre à l’échelle une copie de', cles, [homothetie(c.p, k)]);
    else mener(poste, 'Mettre à l’échelle', cles, homothetie(c.p, k));
    return;
  }
}

/** Une longueur connue, sur le papier et en vrai (mm) : ce qu'elle devient donne le facteur. */
interface Reference {
  readonly papier: number;
  readonly vrai: number;
}

function* longueurDeReference(poste: Poste, lieu: Pt): Dialogue<Reference | null> {
  const a = yield* pointOuNombre(poste, { invite: 'Échelle — longueur de référence (mm), ou son premier point' });
  if (a.type === 'nombre') return a.v > 0 ? { papier: auPapier(poste, a.v, lieu), vrai: a.v } : null;
  if (a.type !== 'point') return null;
  const b = yield* point(poste, { invite: 'Échelle — second point de la longueur de référence', base: a.p, apercu: (v) => ({ aides: [[a.p, v.p]], texte: `${mm(distance(poste, a.p, v.p))} mm` }) });
  return b.type === 'point' && ecart(a.p, b.p) > 1e-6 ? { papier: ecart(a.p, b.p), vrai: distance(poste, a.p, b.p) } : null;
}

/* ---------------- Étirer ---------------- */

const dansLa = (f: Bbox, p: Pt): boolean => p.x >= f.min.x && p.x <= f.max.x && p.y >= f.min.y && p.y <= f.max.y;

/** Ce que devient chaque objet, ses points pris dans la fenêtre tirés de `d`. */
function etires(poste: Poste, cles: Iterable<string>, dedans: (cle: string, p: Pt) => boolean, d: Pt): Changement[] {
  const planche = poste.planche();
  return [...cles].flatMap((cle) => {
    const x = planche.objet(cle);
    const neuf = x && etirerLesSommets(x.source, (p) => dedans(cle, p), d);
    return !neuf || neuf === x.source ? [] : planche.change(cle, neuf);
  });
}

export function* etirer(poste: Poste): Commande {
  const fenetres: Bbox[] = [];
  const touches = new Set<string>();
  const entiers = new Set<string>();
  for (;;) {
    const n = touches.size + entiers.size;
    const r: Reponse = yield {
      invite: `Étirer — entourez d’une fenêtre les sommets à tirer, ou cliquez des objets à emmener entiers${n > 0 ? ` (${combien([...touches, ...entiers])}) [Entrée pour continuer]` : ''}`,
      attend: 'fenetre',
      apercu: () => ({ surligne: [...touches, ...entiers] }),
    };
    if (r.type === 'entree') break;
    if (r.type === 'fenetre') {
      fenetres.push(r.f);
      for (const cle of r.objets) touches.add(cle);
    } else if (r.type === 'point' && r.visee.sous) entiers.add(r.visee.sous.cle);
  }
  if (touches.size + entiers.size === 0) return;
  const cles = new Set([...touches, ...entiers]);
  const tires = (d: Pt): Changement[] => etires(poste, cles, (cle, p) => entiers.has(cle) || fenetres.some((f) => dansLa(f, p)), d);
  const lieu = lieuDe(poste, cles);
  const a = yield* base(poste, { invite: 'Étirer — point de base, ou déplacement (@dx,dy)', lieu });
  if (a.type !== 'point' && a.type !== 'pas') return;
  let d: Pt | null = a.type === 'pas' ? a.d : null;
  if (a.type === 'point') {
    const b = yield* point(poste, {
      invite: 'Étirer — point de destination, ou distance',
      base: a.p,
      lieu,
      axes: axesDe(poste, [...cles]),
      apercu: (v) => ({ traces: tires(pt(v.p.x - a.p.x, v.p.y - a.p.y)).flatMap((x) => x.par), texte: pasEcrit(poste, a.p, v.p, lieu) }),
    });
    if (b.type === 'point') d = pt(b.p.x - a.p.x, b.p.y - a.p.y);
  }
  if (!d) return;
  const l = tires(d);
  if (l.length === 0) poste.dire('Étirer : la fenêtre ne contient aucun sommet, elle ne fait que traverser ces objets.');
  else poste.ecrire(`Étirer ${combien(l.map((x) => x.cle).filter((cle) => cles.has(cle)))}`, l);
}

/* ---------------- Réseau ---------------- */

/** Au-delà, une seule commande écrirait plus d'objets qu'une planche n'en porte. */
const RESEAU_MAXI = 4000;

export function* reseau(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Réseau');
  if (!cles) return;
  const sorte = yield* choix(poste, {
    invite: 'Réseau — quelle disposition ?',
    options: [
      { mot: 'L', libelle: 'en ligne' },
      { mot: 'R', libelle: 'en rangées et colonnes' },
      { mot: 'P', libelle: 'autour d’un point' },
    ],
    defaut: 'L',
  });
  const ts = sorte === 'P' ? yield* autourDUnPoint(poste) : yield* enLigne(poste, cles, sorte === 'R');
  if (!ts || ts.length === 0) return;
  if (ts.length * cles.length > RESEAU_MAXI) poste.dire(`Réseau : ${ts.length * cles.length} objets d’un coup, c’est trop. Procédez en plusieurs fois.`);
  else recopier(poste, 'Réseau de', cles, ts);
}

type Mouvements = Dialogue<readonly Affine[] | null>;

function* enLigne(poste: Poste, cles: readonly string[], deuxSens: boolean): Mouvements {
  const lieu = lieuDe(poste, cles);
  const a = yield* base(poste, { invite: `Réseau — point de base, ou écart entre deux ${deuxSens ? 'rangées' : 'copies'} (@dx,dy)`, lieu });
  if (a.type !== 'point' && a.type !== 'pas') return null;
  const de = a.type === 'point' ? a.p : pt(0, 0);
  const sens: { readonly pas: Pt; readonly n: number }[] = [];
  for (const quoi of deuxSens ? ['rangée', 'colonne'] : ['copie']) {
    const connus = [...sens];
    let pas: Pt;
    if (a.type === 'pas' && sens.length === 0) pas = a.d;
    else {
      const b = yield* point(poste, {
        invite: `Réseau — où va la deuxième ${quoi} ?`,
        base: de,
        lieu,
        axes: axesDe(poste, cles),
        apercu: (v) => ({ mouvements: grille([...connus, { pas: pt(v.p.x - de.x, v.p.y - de.y), n: 2 }]), texte: pasEcrit(poste, de, v.p, lieu) }),
      });
      if (b.type !== 'point') return null;
      pas = pt(b.p.x - de.x, b.p.y - de.y);
    }
    const n = yield* nombre(poste, {
      invite: `Réseau — nombre ${quoi === 'copie' ? 'd’exemplaires' : `de ${quoi}s`}, original compris`,
      defaut: 3,
      mini: 2,
      maxi: 200,
      entier: true,
      apercu: (): Apercu => ({ mouvements: grille([...connus, { pas, n: 3 }]) }),
    });
    if (n === null) return null;
    sens.push({ pas, n });
  }
  return grille(sens);
}

/** Toutes les cases d'une grille, sauf celle d'origine. */
function grille(sens: readonly { readonly pas: Pt; readonly n: number }[]): Affine[] {
  const [a, b = { pas: pt(0, 0), n: 1 }] = sens;
  if (!a) return [];
  const out: Affine[] = [];
  for (let j = 0; j < b.n; j++) for (let i = 0; i < a.n; i++) if (i + j > 0) out.push(translation(a.pas.x * i + b.pas.x * j, a.pas.y * i + b.pas.y * j));
  return out;
}

function* autourDUnPoint(poste: Poste): Mouvements {
  const c = yield* point(poste, { invite: 'Réseau — centre' });
  if (c.type !== 'point') return null;
  const n = yield* nombre(poste, { invite: 'Réseau — nombre d’exemplaires, original compris', defaut: 6, mini: 2, maxi: 200, entier: true });
  if (n === null) return null;
  // Un tour entier ne repose pas le dernier sur le premier.
  const enRond = (total: number): Affine[] => Array.from({ length: n - 1 }, (_, i) => rotationAutour(c.p, ((i + 1) * total * Math.PI) / 180 / (Math.abs(total) >= 360 ? n : n - 1)));
  const total = yield* nombre(poste, { invite: 'Réseau — angle à couvrir (degrés)', defaut: 360, apercu: (): Apercu => ({ mouvements: enRond(360) }) });
  return total === null || total === 0 ? null : enRond(total);
}

/* ---------------- Décaler, aligner ---------------- */

export function* decaler(poste: Poste): Commande {
  const d = yield* nombre(poste, { invite: 'Décaler — distance (mm)', defaut: poste.reglages().decalage, mini: 0.1 });
  if (d === null) return;
  poste.regler({ decalage: d });
  for (;;) {
    const x = yield* objet(poste, { invite: 'Décaler — trait à copier en parallèle [Entrée pour finir]' }, (s) =>
      ['ligne', 'polyligne', 'cercle', 'arc'].includes(s.kind) ? null : 'Décaler : une ligne, un contour, un cercle ou un arc.',
    );
    if (x.type !== 'objet') return;
    const { source } = x.objet;
    const { regle } = poste.planche();
    const parallele = (vers: Pt): EntiteDessin | null => decalerUnTrait(source, d / regle.de(source), vers);
    for (;;) {
      const cote = yield* point(poste, {
        invite: 'Décaler — de quel côté ?',
        accroche: 'rien',
        apercu: (v): Apercu => {
          const copie = parallele(v.brut);
          return { surligne: [x.objet.cle], texte: `${mm(d)} mm`, ...(copie ? { traces: [copie] } : {}) };
        },
      });
      if (cote.type !== 'point') return;
      const copie = parallele(cote.p);
      if (copie) {
        poste.ecrire('Décaler', [], [], { copies: [{ modeles: [source], copies: [copie], regle, papier: 1, vrai: 1 }] });
        break;
      }
      poste.dire(`Décaler : à ${mm(d)} mm vers le dedans, il ne reste rien de ce cercle.`);
    }
  }
}

export function* aligner(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Aligner');
  if (!cles) return;
  const paires: (readonly [Pt, Pt])[] = [];
  const t = (avecEchelle: boolean, l: readonly (readonly [Pt, Pt])[] = paires): Affine | null => {
    const [un, deux] = l;
    return !un ? null : deux ? similitude(un[0], un[1], deux[0], deux[1], avecEchelle) : par(un[0], un[1]);
  };
  for (const nom of ['premier', 'deuxième'] as const) {
    const s = yield* point(poste, { invite: `Aligner — ${nom} point de l’objet${paires.length > 0 ? ' [Entrée pour aligner]' : ''}` });
    if (s.type !== 'point') break;
    const c = yield* point(poste, {
      invite: `Aligner — où va le ${nom} point ?`,
      base: s.p,
      apercu: (v) => {
        const m = t(false, [...paires, [s.p, v.p]]);
        return { aides: [[s.p, v.p]], ...(m ? { mouvements: [m] } : {}) };
      },
    });
    if (c.type !== 'point') break;
    paires.push([s.p, c.p]);
  }
  if (paires.length === 0) return;
  const sans = t(false);
  if (!sans) return poste.dire('Aligner : les points donnés se confondent.');
  const k = paires.length === 2 ? (t(true) as Affine).facteur : 1;
  if (Math.abs(k - 1) < 1e-4) return mener(poste, 'Aligner', cles, sans);
  const mot = yield* choix(poste, {
    invite: `Aligner — mettre aussi à l’échelle (× ${ecrire(k)}) pour que les deux points tombent juste ?`,
    options: [{ mot: 'O', libelle: 'oui' }, { mot: 'N', libelle: 'non' }],
    defaut: 'N',
  });
  mener(poste, 'Aligner', cles, mot === 'O' ? (t(true) as Affine) : sans);
}
