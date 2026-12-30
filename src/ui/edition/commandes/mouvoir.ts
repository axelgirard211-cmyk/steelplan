import { memberFrame, type Member } from '../../../core/geometry/member';
import type { Bout } from '../../../core/geometry/coupeDAbout';
import { add, cross, distance, dot, EX, EY, EZ, normalize, scale, sub, v3, ZERO, type Vec3 } from '../../../core/math/vec3';
import { buildingLength } from '../../../core/model/grid';
import { plateFrame } from '../../../core/build/connections/geom';
import type { StructuralModel } from '../../../core/build/types';
import { boutVisible } from '../../../core/edition3d/barres';
import { copierTout, deplacerTout, etirerTout, retrouver } from '../../../core/edition3d/ensemble';
import { alignement, rotation as tourner, symetrie, translation, type Mouvement } from '../../../core/edition3d/mouvement';
import type { AboutDesigne, Designation } from '../../../core/edition3d/mouvoir';
import { apercuDesOuvertures, prendUneOuverture } from '../../../core/edition3d/ouvertures';
import type { PlanDeTravail } from '../../../core/edition3d/plan';
import { AXES_DU_BATIMENT, type NatureDePoint, type Suivi, type Visee } from '../../../core/edition3d/visee';
import { angleAutour, base, choisies, choix, ecrire, nombre, piece, point, pointOuNombre, vers, type Choisie, type Fin, type Nombre, type Pas, type Point } from './demandes';
import type { Apercu, BarreDApercu, Commande, Dialogue, Option, Poste, Reponse } from './conversation';

/**
 * DÉPLACER, COPIER, TOURNER, RETOURNER, ÉTIRER, RÉPÉTER, DÉCALER, ALIGNER.
 */

export const combien = (ids: readonly string[]): string => (ids.length === 1 ? '1 objet' : `${ids.length} objets`);

/** Mène la sélection, et la garde : ses pièces ont pu changer de nom. */
function mener(poste: Poste, nom: string, ids: readonly string[], t: Mouvement, barresSeules = false): void {
  const avant = { p: poste.projet(), m: poste.modele() };
  const r = poste.executer(`${nom} ${combien(ids)}`, (p, m) => deplacerTout(p, m, ids, t, barresSeules));
  if (r) poste.choisir(retrouver(ids, avant, { p: r, m: poste.modele() }, t));
}

function recopier(poste: Poste, nom: string, ids: readonly string[], ts: readonly Mouvement[]): readonly string[] | null {
  const r = poste.executer(`${nom} ${combien(ids)}`, (p, m) => {
    const c = copierTout(p, m, ids, ts);
    if (c.crees.length === 0 && c.manques === 0 && c.doubles > 0) poste.dire(`${nom} : ces pièces y sont déjà, rien n’est doublé.`);
    if (c.manques > 0) poste.dire(`${nom} : ${c.manques} boulon(s) tombent à côté de toute pièce, ils ne sont pas percés.`);
    for (const x of new Set(c.refusees)) poste.dire(`${nom} : une ouverture n’est pas posée. Elle ${x}.`);
    return c;
  });
  return r && r.crees;
}

const barreDe = (m: StructuralModel, id: string): Member | undefined => m.members.find((x) => x.id === id);

/** Direction propre à la sélection — la pente d'une traverse — que le pointeur peut suivre. */
export function axesDe(m: StructuralModel, ids: readonly string[]): readonly Suivi[] {
  const b = ids.length === 1 ? barreDe(m, ids[0] as string) : undefined;
  if (!b) return [];
  const { ax } = memberFrame(b);
  return AXES_DU_BATIMENT.some((x) => Math.abs(dot(x.dir, ax)) > 0.9999) ? [] : [{ dir: ax, nom: 'axe de la barre', axe: null }];
}

/** Là où la main ne vise pas un point précis : dans le vide, sur une face, le long d'une barre. */
const A_PEU_PRES: ReadonlySet<NatureDePoint> = new Set<NatureDePoint>(['libre', 'face', 'axe', 'arete']);
const auCentimetre = ({ x, y, z }: Vec3): Vec3 => {
  const rond = (v: number): number => Math.round(v / 10) * 10 + 0;
  return v3(rond(x), rond(y), rond(z));
};

/** Ce que l'on tient par le cadre d'une ouverture l'emmène : la demande le dit, et laisse n'en déplacer que les barres. */
export function tenueDuCadre(poste: Poste, d: Designation) {
  const tenue = prendUneOuverture(poste.projet(), poste.modele(), d);
  return {
    dit: (seules: boolean): string => (tenue && !seules ? ', l’ouverture suit' : ''),
    options: (seules: boolean): readonly Option[] => (tenue ? [{ mot: 'B', libelle: seules ? 'l’ouverture suit' : 'ces barres seules' }] : []),
    /** ⚠ Une porte glisse devant ses lisses : accroché à l'une d'elles, le pointeur lui donnait 1 807,3 mm de large. */
    pas: (de: Vec3, vers: Vec3, visee: Visee | null, seules: boolean): Vec3 => {
      const pas = sub(vers, de);
      return tenue && !seules && visee && A_PEU_PRES.has(visee.nature) ? auCentimetre(pas) : pas;
    },
    apercu: (pas: Vec3, seules: boolean): { readonly pas: Vec3; readonly texte?: string } => {
      const o = tenue && !seules ? apercuDesOuvertures(poste.projet(), poste.modele(), d, translation(pas)) : null;
      return { pas: o?.pas ?? pas, ...(o ? { texte: o.texte } : {}) };
    },
  };
}

export function* deplacer(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Déplacer');
  if (!ids) return;
  const cadre = tenueDuCadre(poste, { pieces: ids });
  let seules = false;
  let depuis: Vec3 | null = null;
  for (;;) {
    const de: Vec3 | null = depuis;
    const nom = `Déplacer${cadre.dit(seules)}`;
    const r: Point | Pas | Choisie | Fin = de
      ? yield* point(poste, {
          invite: `${nom} — point de destination, ou distance`,
          base: de,
          axes: axesDe(poste.modele(), ids),
          options: cadre.options(seules),
          apercu: (v) => {
            const { pas, ...x } = cadre.apercu(cadre.pas(de, v.p, v, seules), seules);
            return { mouvements: [translation(pas)], ...x };
          },
        })
      : yield* base(poste, { invite: `${nom} — point de base, ou déplacement (@dx,dy,dz)`, options: cadre.options(seules) });
    if (r.type === 'fin') return;
    if (r.type === 'option') seules = !seules;
    else if (r.type === 'pas') return mener(poste, 'Déplacer', ids, translation(r.d), seules);
    else if (de) return mener(poste, 'Déplacer', ids, translation(cadre.pas(de, r.p, r.visee, seules)), seules);
    else depuis = r.p;
  }
}

export function* copier(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Copier');
  if (!ids) return;
  const a = yield* base(poste, { invite: 'Copier — point de base, ou déplacement (@dx,dy,dz)' });
  if (a.type === 'pas') return void recopier(poste, 'Copier', ids, [translation(a.d)]);
  if (a.type !== 'point') return;
  yield* poserLesCopies(poste, ids, a.p);
}

/** Une copie à chaque point, toutes depuis la même base, jusqu'à Entrée. */
export function* poserLesCopies(poste: Poste, ids: readonly string[], depuis: Vec3): Commande {
  for (;;) {
    const b = yield* point(poste, {
      invite: 'Copier — point de destination, ou distance [Entrée pour finir]',
      base: depuis,
      axes: axesDe(poste.modele(), ids),
      apercu: (v) => ({ mouvements: [translation(sub(v.p, depuis))] }),
    });
    if (b.type !== 'point') return;
    recopier(poste, 'Copier', ids, [translation(sub(b.p, depuis))]);
  }
}

/* ---------------- Rotation ---------------- */

const DIRECTIONS: Readonly<Record<string, Suivi>> = Object.fromEntries(AXES_DU_BATIMENT.map((x) => [x.nom, x]));
const CHOIX_D_AXE = AXES_DU_BATIMENT.map((x) => ({ mot: x.nom, libelle: `axe ${x.nom}` }));

/** L'axe du bâtiment que suit cette direction, ou une direction quelconque. */
const nommer = (d: Vec3): Suivi => AXES_DU_BATIMENT.find((x) => Math.abs(dot(x.dir, d)) > 0.9999) ?? { dir: normalize(d), nom: 'la normale au plan', axe: null };

/** Plan où l'on lit un angle autour de cet axe. */
function planAutour(axe: Vec3, o: Vec3): PlanDeTravail {
  const u = Math.abs(axe.z) > 0.9 ? EX : normalize(cross(EZ, axe));
  return { sorte: 'face', o, u, v: cross(normalize(axe), u), n: normalize(axe) };
}

/** Un angle donné à la main : rond, sauf si le point visé est accroché à quelque chose. */
export function angleVise(centre: Vec3, axe: Vec3, de: Vec3, v: Visee): number | null {
  const a = angleAutour(centre, axe, de, v.p);
  if (a === null || (v.nature !== 'libre' && v.nature !== 'face')) return a;
  const quinze = Math.round(a / 15) * 15;
  return Math.abs(a - quinze) < 2.5 ? quinze : Math.round(a);
}

export function* rotation(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Rotation');
  if (!ids) return;
  const c = yield* point(poste, { invite: 'Rotation — centre' });
  if (c.type !== 'point') return;
  let axe = nommer(poste.plan().n);
  let depart: Vec3 | null = null;
  let copie = false;
  const propre = barreDe(poste.modele(), ids[0] as string);
  for (;;) {
    const de: Vec3 | null = depart;
    const { dir } = axe;
    const r: Point | Nombre | Choisie | Fin = yield* pointOuNombre(poste, {
      invite: `Rotation${copie ? ' d’une copie' : ''} autour de ${axe.nom} — ${de ? 'direction d’arrivée, ou angle (degrés)' : 'angle (degrés), ou direction de départ'}`,
      base: c.p,
      plan: planAutour(dir, c.p),
      options: [...CHOIX_D_AXE, ...(propre ? [{ mot: 'P', libelle: 'axe de la pièce' }] : []), { mot: 'C', libelle: copie ? 'tourner l’original' : 'garder l’original' }],
      apercu: (v): Apercu => {
        const cercles = [{ centre: c.p, axe: dir, rayon: Math.max(distance(c.p, v.p), 1) }];
        const a = de && angleVise(c.p, dir, de, v);
        if (a === null) return { cercles, traits: [[c.p, v.p]] };
        return { cercles, traits: [[c.p, de as Vec3], [c.p, v.p]], mouvements: [tourner(c.p, dir, a)], texte: `${ecrire(a)}°` };
      },
    });
    if (r.type === 'fin') return;
    if (r.type === 'option') {
      if (r.mot === 'C') copie = !copie;
      else if (r.mot === 'P' && propre) axe = { dir: memberFrame(propre).ax, nom: 'l’axe de la pièce', axe: null };
      else axe = DIRECTIONS[r.mot] ?? axe;
      depart = null;
      continue;
    }
    if (r.type === 'point' && !de) {
      depart = r.p;
      continue;
    }
    const a = r.type === 'nombre' ? r.v : angleVise(c.p, dir, de as Vec3, r.visee ?? { p: r.p, nature: 'sommet', sous: null, suivi: null });
    if (a === null) continue;
    const t = tourner(c.p, dir, a);
    if (copie) recopier(poste, 'Tourner une copie de', ids, [t]);
    else mener(poste, 'Tourner', ids, t);
    return;
  }
}

/* ---------------- Miroir ---------------- */

export function* miroir(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Miroir');
  if (!ids) return;
  const plan = yield* planDeSymetrie(poste);
  if (!plan) return;
  const t = symetrie(plan.o, plan.n);
  const mot = yield* choix(poste, { invite: 'Miroir — effacer les pièces d’origine ?', options: [{ mot: 'O', libelle: 'oui' }, { mot: 'N', libelle: 'non' }], defaut: 'N' });
  if (mot === 'O') mener(poste, 'Retourner', ids, t);
  else recopier(poste, 'Miroir de', ids, [t]);
}

type PlanDeMiroir = { readonly o: Vec3; readonly n: Vec3 };

function* planDeSymetrie(poste: Poste): Dialogue<PlanDeMiroir | null> {
  const a = yield* point(poste, {
    invite: 'Miroir — premier point du plan de symétrie',
    options: [...AXES_DU_BATIMENT.map((x) => ({ mot: x.nom, libelle: `plan en travers de ${x.nom}` })), { mot: 'F', libelle: 'milieu de la portée' }, { mot: 'L', libelle: 'milieu de la longueur' }],
  });
  if (a.type === 'fin') return null;
  if (a.type === 'option') {
    const { grid } = poste.projet();
    if (a.mot === 'F') return { o: v3(0, grid.span / 2, 0), n: EY };
    if (a.mot === 'L') return { o: v3(buildingLength(grid) / 2, 0, 0), n: EX };
    const { dir, nom } = DIRECTIONS[a.mot] as Suivi;
    const q = yield* point(poste, { invite: `Miroir — point du plan en travers de ${nom}`, apercu: (v) => ({ mouvements: [symetrie(v.p, dir)] }) });
    return q.type === 'point' ? { o: q.p, n: dir } : null;
  }
  for (;;) {
    const { n } = poste.plan();
    const normale = (q: Vec3): Vec3 | null => vers(ZERO, cross(sub(q, a.p), n));
    const b = yield* point(poste, {
      invite: 'Miroir — second point du plan de symétrie',
      base: a.p,
      apercu: (v) => {
        const k = normale(v.p);
        return k ? { mouvements: [symetrie(a.p, k)], traits: [[a.p, v.p]] } : {};
      },
    });
    if (b.type !== 'point') return null;
    const k = normale(b.p);
    if (k) return { o: a.p, n: k };
    poste.dire('Miroir : les deux points se confondent, ils ne donnent pas de plan.');
  }
}

/* ---------------- Étirer ---------------- */

/** L'about de la barre le plus proche d'un point. */
export function aboutProche(b: Member, q: Vec3): Bout {
  return distance(boutVisible(b, 'start'), q) <= distance(boutVisible(b, 'end'), q) ? 'start' : 'end';
}

/** La barre telle qu'elle serait, un bout ou les deux menés ailleurs. */
export function barreEtiree(b: Member, bouts: Iterable<Bout>, pas: Vec3): BarreDApercu {
  const pris = new Set(bouts);
  const la = (bout: Bout): Vec3 => (pris.has(bout) ? add(boutVisible(b, bout), pas) : boutVisible(b, bout));
  return { profil: b.profileId, start: la('start'), end: la('end'), up: memberFrame(b).az, miroir: b.mirrored };
}

export function* etirer(poste: Poste): Commande {
  const bouts = new Map<string, Set<Bout>>();
  const pieces = new Set<string>();
  const points = (): Vec3[] => {
    const m = poste.modele();
    return [...bouts].flatMap(([id, l]) => {
      const b = barreDe(m, id);
      return b ? [...l].map((x) => boutVisible(b, x)) : [];
    });
  };
  const prendre = (id: string, bout: Bout): void => void bouts.set(id, new Set([...(bouts.get(id) ?? []), bout]));
  for (;;) {
    const n = [...bouts.values()].reduce((s, l) => s + l.size, 0);
    const r: Reponse = yield {
      invite: `Étirer — cliquez les barres près du bout à tirer, ou entourez les abouts d’une fenêtre tirée vers la gauche${n + pieces.size > 0 ? ` (${n} about(s)${pieces.size > 0 ? `, ${pieces.size} pièce(s) entières` : ''}) [Entrée pour continuer]` : ''}`,
      attend: 'abouts',
      apercu: () => ({ points: points(), surligne: [...pieces] }),
    };
    if (r.type === 'entree') break;
    if (r.type === 'point' && r.visee.sous) {
      const b = barreDe(poste.modele(), r.visee.sous.id);
      if (b) prendre(b.id, aboutProche(b, r.visee.sous.point));
      else pieces.add(r.visee.sous.id);
    } else if (r.type === 'abouts') {
      for (const x of r.designation.pieces) pieces.add(x);
      for (const x of r.designation.bouts ?? []) prendre(x.piece, x.bout);
    }
  }
  const m = poste.modele();
  // Prise par ses deux bouts, une barre se déplace.
  for (const [id, l] of bouts) if (l.size === 2) pieces.add(id);
  for (const id of pieces) bouts.delete(id);
  if (bouts.size + pieces.size === 0) return;
  const abouts: AboutDesigne[] = [...bouts].flatMap(([id, l]) => [...l].map((bout) => ({ piece: id, bout })));
  const a = yield* base(poste, { invite: 'Étirer — point de base, ou déplacement (@dx,dy,dz)' });
  if (a.type !== 'point' && a.type !== 'pas') return;
  const seule = bouts.size === 1 && pieces.size === 0 ? axesDe(m, [...bouts.keys()]) : [];
  const cadre = tenueDuCadre(poste, { pieces, bouts: abouts });
  let pas = a.type === 'pas' ? a.d : ZERO;
  if (a.type === 'point') {
    const b = yield* point(poste, {
      invite: `Étirer${cadre.dit(false)} — point de destination, ou distance`,
      base: a.p,
      axes: seule,
      apercu: (v) => {
        const { pas: d, ...x } = cadre.apercu(cadre.pas(a.p, v.p, v, false), false);
        return {
          mouvements: [translation(d)],
          pieces: [...pieces],
          barres: [...bouts].flatMap(([id, l]) => {
            const y = barreDe(m, id);
            return y ? [barreEtiree(y, l, d)] : [];
          }),
          ...x,
        };
      },
    });
    if (b.type !== 'point') return;
    pas = cadre.pas(a.p, b.p, b.visee, false);
  }
  poste.executer(`Étirer ${combien([...bouts.keys(), ...pieces])}`, (p, n) => etirerTout(p, n, { pieces, bouts: abouts }, pas));
}

/** Le déplacement jusqu'à un point, depuis une base. */
export function* destination(
  poste: Poste,
  d: { readonly invite: string; readonly base: Vec3; readonly axes?: readonly Suivi[]; readonly apercu: (pas: Vec3) => Apercu },
): Dialogue<Vec3 | null> {
  const b = yield* point(poste, { invite: d.invite, base: d.base, axes: d.axes ?? [], apercu: (v) => d.apercu(sub(v.p, d.base)) });
  return b.type === 'point' ? sub(b.p, d.base) : null;
}

/* ---------------- Réseau ---------------- */

export function* reseau(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Réseau');
  if (!ids) return;
  const sorte = yield* choix(poste, {
    invite: 'Réseau — quelle disposition ?',
    options: [
      { mot: 'L', libelle: 'en ligne' },
      { mot: 'R', libelle: 'en rangées et colonnes' },
      { mot: 'P', libelle: 'autour d’un axe' },
    ],
    defaut: 'L',
  });
  const ts = sorte === 'P' ? yield* autourDUnAxe(poste) : yield* enLigne(poste, ids, sorte === 'R');
  if (ts && ts.length > 0) recopier(poste, 'Réseau de', ids, ts);
}

type Mouvements = Dialogue<readonly Mouvement[] | null>;

function* enLigne(poste: Poste, ids: readonly string[], deuxSens: boolean): Mouvements {
  const a = yield* base(poste, { invite: `Réseau — point de base, ou ${deuxSens ? 'écart entre deux rangées' : 'écart entre deux copies'} (@dx,dy,dz)` });
  if (a.type !== 'point' && a.type !== 'pas') return null;
  const sens: { readonly pas: Vec3; readonly n: number }[] = [];
  for (let k = 0; k < (deuxSens ? 2 : 1); k++) {
    const quoi = deuxSens ? (k === 0 ? 'rangées' : 'colonnes') : 'pièces';
    const connus = sens[0];
    let pas: Vec3 | null;
    if (a.type === 'pas' && k === 0) pas = a.d;
    else {
      const de = a.type === 'point' ? a.p : ZERO;
      pas = yield* destination(poste, {
        invite: `Réseau — où va la deuxième ${deuxSens ? (k === 0 ? 'rangée' : 'colonne') : 'copie'} ?`,
        base: de,
        axes: axesDe(poste.modele(), ids),
        apercu: (d) => ({ mouvements: connus ? grille([connus, { pas: d, n: 2 }]) : [translation(d)] }),
      });
    }
    if (!pas) return null;
    const p = pas;
    const n = yield* nombre(poste, {
      invite: `Réseau — nombre de ${quoi}, celle d’origine comprise`,
      defaut: 3,
      mini: 2,
      maxi: 200,
      entier: true,
      apercu: () => ({ mouvements: grille([...(connus ? [connus] : []), { pas: p, n: 3 }]) }),
    });
    if (n === null) return null;
    sens.push({ pas, n });
  }
  const ts = grille(sens);
  if (ts.length * ids.length > 4000) {
    poste.dire(`Réseau : ${ts.length * ids.length} pièces d’un coup, c’est trop. Procédez en plusieurs fois.`);
    return null;
  }
  return ts;
}

/** Toutes les cases d'une grille, sauf celle d'origine. */
function grille(sens: readonly { readonly pas: Vec3; readonly n: number }[]): Mouvement[] {
  const [a, b = { pas: ZERO, n: 1 }] = sens;
  if (!a) return [];
  const out: Mouvement[] = [];
  for (let j = 0; j < b.n; j++) for (let i = 0; i < a.n; i++) if (i + j > 0) out.push(translation(add(scale(a.pas, i), scale(b.pas, j))));
  return out;
}

function* autourDUnAxe(poste: Poste): Mouvements {
  let axe = nommer(poste.plan().n);
  let centre: Vec3 | null = null;
  while (!centre) {
    const c = yield* point(poste, { invite: `Réseau autour de ${axe.nom} — centre`, options: CHOIX_D_AXE });
    if (c.type === 'fin') return null;
    if (c.type === 'option') axe = DIRECTIONS[c.mot] ?? axe;
    else centre = c.p;
  }
  const [c, dir] = [centre, axe.dir];
  const n = yield* nombre(poste, { invite: 'Réseau — nombre de pièces, celle d’origine comprise', defaut: 6, mini: 2, maxi: 200, entier: true });
  if (n === null) return null;
  const total = yield* nombre(poste, {
    invite: 'Réseau — angle à couvrir (degrés)',
    defaut: 360,
    apercu: () => ({ mouvements: enRond(c, dir, n, 360) }),
  });
  return total === null || total === 0 ? null : enRond(c, dir, n, total);
}

function enRond(c: Vec3, dir: Vec3, n: number, total: number): Mouvement[] {
  // Un tour entier ne repose pas la dernière sur la première.
  const pas = Math.abs(total) >= 360 ? total / n : total / (n - 1);
  return Array.from({ length: n - 1 }, (_, i) => tourner(c, dir, pas * (i + 1)));
}

/* ---------------- Décaler, aligner ---------------- */

/** Direction où une pièce se décale : en travers d'une barre, dans l'épaisseur d'une tôle. */
function traversDe(m: StructuralModel, id: string, n: Vec3): { readonly o: Vec3; readonly dir: Vec3 } | null {
  const b = barreDe(m, id);
  if (b) {
    const { ax } = memberFrame(b);
    const d = cross(n, ax);
    return Math.hypot(d.x, d.y, d.z) < 0.05 ? null : { o: b.start, dir: normalize(d) };
  }
  const pl = m.plates.find((x) => x.id === id);
  return pl ? { o: pl.origin, dir: plateFrame(pl).n } : null;
}

export function* decaler(poste: Poste): Commande {
  const d = yield* nombre(poste, { invite: 'Décaler — distance (mm)', defaut: poste.reglages().decalage, mini: 0.1 });
  if (d === null) return;
  poste.regler({ decalage: d });
  for (;;) {
    const x = yield* piece(poste, { invite: 'Décaler — pièce à copier en parallèle [Entrée pour finir]' }, (id) =>
      barreDe(poste.modele(), id) || poste.modele().plates.some((pl) => pl.id === id) ? null : 'Décaler : une barre ou une tôle seulement.',
    );
    if (x.type !== 'piece') return;
    const { id } = x.sous;
    // Un poteau, vu en bout depuis le ciel, se décale dans le plan où tombe le clic.
    const travers = traversDe(poste.modele(), id, poste.plan().n) ?? traversDe(poste.modele(), id, poste.planDuPointeur().n);
    if (!travers) {
      poste.dire('Décaler : la barre est vue en bout. Tournez la vue, ou changez de plan de travail (SCU).');
      continue;
    }
    const pas = (v: Vec3): Vec3 => scale(travers.dir, dot(sub(v, travers.o), travers.dir) < 0 ? -d : d);
    const cote = yield* point(poste, { invite: 'Décaler — de quel côté ?', apercu: (v) => ({ pieces: [id], mouvements: [translation(pas(v.p))], texte: `${ecrire(d)} mm` }) });
    if (cote.type !== 'point') return;
    recopier(poste, 'Décaler', [id], [translation(pas(cote.p))]);
  }
}

export function* aligner(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Aligner');
  if (!ids) return;
  const paires: (readonly [Vec3, Vec3])[] = [];
  const rang = ['premier', 'deuxième', 'troisième'] as const;
  while (paires.length < 3) {
    const nom = rang[paires.length] as string;
    const s = yield* point(poste, { invite: `Aligner — ${nom} point de la pièce${paires.length > 0 ? ' [Entrée pour aligner]' : ''}` });
    if (s.type !== 'point') break;
    const c = yield* point(poste, {
      invite: `Aligner — où va le ${nom} point ?`,
      base: s.p,
      apercu: (v) => {
        const t = alignement([...paires, [s.p, v.p]]);
        return t ? { mouvements: [t], traits: [[s.p, v.p]] } : { traits: [[s.p, v.p]] };
      },
    });
    if (c.type !== 'point') break;
    paires.push([s.p, c.p]);
  }
  if (paires.length === 0) return;
  const t = alignement(paires);
  if (t) mener(poste, 'Aligner', ids, t);
  else poste.dire('Aligner : les points donnés se confondent, ou sont en ligne.');
}
