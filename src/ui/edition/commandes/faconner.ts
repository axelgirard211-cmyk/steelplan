import { getProfile } from '../../../core/catalog/index';
import { sortant, type Bout } from '../../../core/geometry/coupe';
import { memberFrame, type Member } from '../../../core/geometry/member';
import type { NotchSide } from '../../../core/geometry/notches';
import { add, distance, dot, normalize, scale, sub, type Vec3 } from '../../../core/math/vec3';
import { plateFrame } from '../../../core/build/connections/geom';
import type { Plate, StructuralModel } from '../../../core/build/types';
import { ajuster as ajusterLAbout, raccorder as raccorderLesAbouts, type Face, type RefusDAjuster } from '../../../core/edition3d/ajuster';
import { boutVisible } from '../../../core/edition3d/barres';
import type { Retouche } from '../../../core/edition3d/carnet';
import { couper as couperLaBarre, joindre as joindreLesBarres } from '../../../core/edition3d/couper';
import { gruger as grugerLAbout, seGruge } from '../../../core/edition3d/gruger';
import { etirer } from '../../../core/edition3d/mouvoir';
import { percer as percerLesPieces } from '../../../core/edition3d/percer';
import { planDeFace, type PlanDeTravail } from '../../../core/edition3d/plan';
import { contourRogne, rogner, sommetsDe, type RefusDeContour } from '../../../core/edition3d/tracer';
import type { PieceVisee, Visee } from '../../../core/edition3d/visee';
import type { Apercu, Commande, Dialogue, Poste } from './conversation';
import { choisies, ecrire, nombre, piece, point, pointOuNombre, texte, type Choisie, type Designee, type Fin, type Nombre, type Point } from './demandes';
import { aboutProche, barreEtiree } from './mouvoir';
import { lireNombre, lireNombres } from './saisie';

/**
 * AJUSTER, RACCORDER, COUPER, JOINDRE, PERCER, GRUGER, changer de LONGUEUR.
 */

const barreDe = (m: StructuralModel, id: string | undefined): Member | undefined => m.members.find((x) => x.id === id);
const toleDe = (m: StructuralModel, id: string | undefined): Plate | undefined => m.plates.find((x) => x.id === id);

/** Une barre seulement : un jarret suit sa traverse, une tôle n'a pas d'about. */
export const uneBarre =
  (poste: Poste, nom: string) =>
  (id: string): string | null =>
    barreDe(poste.modele(), id) ? null : `${nom} : cliquez une barre.`;

const POURQUOI: Readonly<Record<RefusDAjuster | RefusDeContour, string>> = {
  parallele: 'la barre est parallèle à cette face, elle ne la rencontre pas.',
  biais: 'cette face est presque dans l’axe de la barre : on la refendrait au lieu de la couper.',
  court: 'il ne resterait rien de la barre.',
  gauches: 'les axes des deux barres passent à plus de 50 mm l’un de l’autre.',
  sommets: 'il ne resterait rien de la tôle.',
  aplati: 'il ne resterait rien de la tôle, ou la face est dans son plan.',
  croise: 'les bords du contour se croiseraient.',
};

/** La retouche, ou la raison de son refus. */
export function ou<T extends Retouche>(poste: Poste, nom: string, r: T | keyof typeof POURQUOI): T | null {
  if (typeof r !== 'string') return r;
  poste.dire(`${nom} : ${POURQUOI[r]}`);
  return null;
}

/** Où l'axe d'une barre perce une face, ou `null`. */
function percee(b: Member, f: Face): Vec3 | null {
  const { ax } = memberFrame(b);
  const k = dot(ax, f.normale);
  return Math.abs(k) < 0.02 ? null : add(b.start, scale(ax, dot(sub(f.point, b.start), f.normale) / k));
}

/* ---------------- Ajuster ---------------- */

export function* ajuster(poste: Poste): Commande {
  const l = yield* piece(poste, { invite: 'Ajuster — face où s’arrêter', options: [{ mot: 'P', libelle: 'un plan en travers de X, Y ou Z' }] });
  if (l.type === 'fin') return;
  let face: Face;
  let limite: string[] = [];
  if (l.type === 'option') {
    const q = yield* point(poste, { invite: 'Ajuster — point du plan où s’arrêter' });
    if (q.type !== 'point') return;
    const mot = yield* texte({ invite: 'Ajuster — plan en travers de quel axe : X, Y ou Z ?', defaut: 'X' });
    const k = (mot ?? 'X').toUpperCase();
    face = { point: q.p, normale: { x: k === 'X' ? 1 : 0, y: k === 'Y' ? 1 : 0, z: k === 'Z' ? 1 : 0 } };
    if (!['X', 'Y', 'Z'].includes(k)) return poste.dire('Ajuster : répondez X, Y ou Z.');
  } else {
    face = { point: l.sous.point, normale: l.sous.normale };
    limite = [l.sous.id];
  }
  for (;;) {
    const { equerre, jeu } = poste.reglages();
    const x: Designee | Choisie | Fin = yield* piece(
      poste,
      {
        invite: `Ajuster — barre, près du bout à amener contre la face, ou tôle, du côté à garder${equerre ? ', coupe d’équerre' : ''}${jeu !== 0 ? `, jeu de ${ecrire(jeu)} mm` : ''} [Entrée pour finir]`,
        options: [
          { mot: 'E', libelle: equerre ? 'coupe suivant la face' : 'coupe d’équerre' },
          { mot: 'J', libelle: 'jeu' },
        ],
        apercu: (v) => ({ surligne: limite, ...finSurLaFace(poste.modele(), v.sous, face) }),
      },
      (id) => (limite.includes(id) ? 'Ajuster : c’est la pièce qui sert de limite.' : barreDe(poste.modele(), id) || toleDe(poste.modele(), id) ? null : 'Ajuster : une barre ou une tôle.'),
    );
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      if (x.mot === 'E') poste.regler({ equerre: !equerre });
      else {
        const j = yield* nombre(poste, { invite: 'Ajuster — jeu laissé contre la face (mm)', defaut: jeu });
        if (j !== null) poste.regler({ jeu: j });
      }
      continue;
    }
    const { id, point: q } = x.sous;
    poste.executer('Ajuster 1 pièce', (p, m) => {
      const b = barreDe(m, id);
      return ou(poste, 'Ajuster', b ? ajusterLAbout(p, m, { piece: id, bout: aboutProche(b, q) }, face, { equerre, jeu }) : rogner(p, m, id, face, q));
    });
  }
}

/** La pièce sous le pointeur, telle qu'ajustée. */
function finSurLaFace(m: StructuralModel, sous: PieceVisee | null, face: Face): Apercu {
  const b = barreDe(m, sous?.id);
  if (b && sous) {
    const q = percee(b, face);
    const bout = aboutProche(b, sous.point);
    return q ? { barres: [barreEtiree(b, [bout], sub(q, boutVisible(b, bout)))] } : {};
  }
  const pl = toleDe(m, sous?.id);
  const contour = pl && sous && contourRogne(pl, face, sous.point);
  return contour ? { contours: [sommetsDe(pl, contour)] } : {};
}

/* ---------------- Raccorder ---------------- */

export function* raccorder(poste: Poste): Commande {
  const a = yield* aRaccorder(poste, null);
  const b = a && (yield* aRaccorder(poste, a.sous));
  if (!a || !b) return;
  poste.executer('Raccorder 2 barres', (p, m) => {
    const [b1, b2] = [barreDe(m, a.sous.id) as Member, barreDe(m, b.sous.id) as Member];
    return ou(
      poste,
      'Raccorder',
      raccorderLesAbouts(p, m, { piece: b1.id, bout: aboutProche(b1, a.sous.point) }, { piece: b2.id, bout: aboutProche(b2, b.sous.point) }, poste.reglages().raccord),
    );
  });
}

/** L'une des deux barres, prise près du bout à raccorder ; `premiere`, si elle est déjà choisie. */
function* aRaccorder(poste: Poste, premiere: PieceVisee | null): Dialogue<Designee | null> {
  for (;;) {
    const onglet = poste.reglages().raccord === 'onglet';
    const x = yield* piece(
      poste,
      {
        invite: `Raccorder ${onglet ? 'd’onglet' : 'd’équerre, la première passant'} — ${premiere ? 'seconde barre' : 'première barre'}, près du bout`,
        options: [{ mot: onglet ? 'E' : 'O', libelle: onglet ? 'd’équerre' : 'd’onglet' }],
        apercu: () => (premiere ? { surligne: [premiere.id] } : {}),
      },
      (id) => (id === premiere?.id ? 'Raccorder : cliquez une autre barre.' : uneBarre(poste, 'Raccorder')(id)),
    );
    if (x.type === 'piece') return x;
    if (x.type === 'fin') return null;
    poste.regler({ raccord: x.mot === 'O' ? 'onglet' : 'equerre' });
  }
}

/* ---------------- Couper, joindre ---------------- */

export const abscisse = (b: Member, q: Vec3): number => dot(sub(q, b.start), memberFrame(b).ax);

/** Contour d'un trait de scie en travers d'une barre, à l'abscisse `s`. */
export function traitDeScie(b: Member, s: number): Vec3[] {
  const f = memberFrame(b);
  const { h, b: l } = getProfile(b.profileId);
  const c = add(b.start, scale(f.ax, s));
  const [y, z] = [l / 2 + 25, h / 2 + 25];
  return [[-y, -z], [y, -z], [y, z], [-y, z]].map(([a, e]) => add(c, add(scale(f.ay, a as number), scale(f.az, e as number))));
}

export function* couper(poste: Poste): Commande {
  const refus = uneBarre(poste, 'Couper');
  const x = yield* point(poste, {
    invite: 'Couper — la barre, à l’endroit de la coupe',
    apercu: (v) => {
      const b = barreDe(poste.modele(), v.sous?.id);
      return b ? { contours: [traitDeScie(b, abscisse(b, v.p))] } : {};
    },
  });
  if (x.type !== 'point') return;
  const id = x.visee?.sous?.id ?? '';
  const non = refus(id);
  if (non) return poste.dire(non);
  const b = barreDe(poste.modele(), id) as Member;
  const bout = aboutProche(b, x.p);
  const s = abscisse(b, x.p);
  const depuisLeBout = (t: number): number => Math.abs(t - abscisse(b, boutVisible(b, bout)));
  const y: Point | Nombre | Choisie | Fin = yield* pointOuNombre(poste, {
    invite: `Couper — à ${ecrire(depuisLeBout(s))} mm du bout le plus proche. Entrée pour couper ici, distance exacte au bout, ou second point pour retirer un tronçon`,
    apercu: (v) => ({ contours: [traitDeScie(b, s), traitDeScie(b, abscisse(b, v.p))], surligne: [id] }),
  });
  const [de, a] =
    y.type === 'point' ? [s, abscisse(b, y.p)] : y.type === 'nombre' ? [0, 1].map(() => abscisse(b, boutVisible(b, bout)) - sortant(bout) * y.v) : [s, s];
  const r = poste.executer('Couper 1 barre', (p, m) => {
    const c = couperLaBarre(p, m, id, de as number, a as number);
    if (c === 'bout') poste.dire('Couper : trop près du bout, il ne resterait rien à visser ni à souder.');
    else if (c === 'jarret') poste.dire('Couper : un jarret est soudé sous la barre à cet endroit. Effacez-le d’abord, ou coupez plus loin.');
    return typeof c === 'string' ? null : c;
  });
  if (r) poste.choisir(r.crees);
}

export function* joindre(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Joindre', 'choisissez les barres à mettre bout à bout, puis Entrée');
  if (!ids) return;
  const r = poste.executer(`Joindre ${ids.length} barres`, (p, m) => {
    const barres = ids.filter((id) => barreDe(m, id));
    const c = joindreLesBarres(p, m, barres);
    if (c === 'nombre') poste.dire('Joindre : choisissez au moins deux barres.');
    else if (c === 'profil') poste.dire('Joindre : les barres doivent avoir le même profil, la même nuance et le même rôle.');
    else if (c === 'axe') poste.dire('Joindre : les barres ne sont pas dans le prolongement l’une de l’autre.');
    return typeof c === 'string' ? null : c;
  });
  if (r) poste.choisir(r.crees);
}

/* ---------------- Percer ---------------- */

/** Le point visé sur une face, amené à des cotes que l'on peut tracer. */
export function aTracer(m: StructuralModel, v: Visee): { readonly p: Vec3; readonly cotes: string } | null {
  const { sous } = v;
  if (!sous) return null;
  const libre = v.nature === 'face' || v.nature === 'libre' || v.nature === 'arete';
  const b = barreDe(m, sous.id);
  if (b) {
    const f = memberFrame(b);
    const bout = aboutProche(b, v.p);
    const origine = boutVisible(b, bout);
    const d = sub(v.p, origine);
    const surLAile = Math.abs(dot(sous.normale, f.az)) > Math.abs(dot(sous.normale, f.ay));
    const travers = surLAile ? f.ay : f.az;
    let [s, t] = [Math.abs(dot(d, f.ax)), dot(d, travers)];
    if (libre) [s, t] = [Math.round(s / 5) * 5, Math.abs(t) < 4 ? 0 : Math.round(t)];
    const dedans = scale(f.ax, -sortant(bout) * s);
    const epais = sub(d, add(scale(f.ax, dot(d, f.ax)), scale(travers, dot(d, travers))));
    return { p: add(origine, add(dedans, add(scale(travers, t), epais))), cotes: `${ecrire(s)} du bout, ${ecrire(Math.abs(t))} de l’axe` };
  }
  const pl = toleDe(m, sous.id);
  if (!pl) return null;
  const { u, v: w, n } = plateFrame(pl);
  const d = sub(v.p, pl.origin);
  let [y, z] = [dot(d, u), dot(d, w)];
  if (libre) [y, z] = [Math.round(y), Math.round(z)];
  const bord = (k: 'y' | 'z', x: number): number => Math.min(...pl.outline.map((q) => Math.abs(q[k] - x)));
  return { p: add(pl.origin, add(add(scale(u, y), scale(w, z)), scale(n, dot(d, n)))), cotes: `${ecrire(bord('y', y))} et ${ecrire(bord('z', z))} des bords` };
}

/** Le dernier trou percé : d'où se comptent les suivants, et le plan de sa face. */
interface Repere {
  readonly p: Vec3;
  readonly plan: PlanDeTravail;
  readonly normale: Vec3;
}

export function* percer(poste: Poste): Commande {
  const perces: Repere[] = [];
  for (;;) {
    const { percage: d, traversant } = poste.reglages();
    const avant = perces.at(-1);
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: `Percer Ø${ecrire(d)}${traversant ? ' à travers tout ce qui est serré' : ' dans la seule pièce visée'} — emplacement sur une face${avant ? ', ou décalage depuis le dernier trou' : ''} [Entrée pour finir]`,
      plan: avant ? avant.plan : 'face',
      ...(avant ? { base: avant.p } : {}),
      options: [
        { mot: 'D', libelle: 'diamètre' },
        { mot: 'S', libelle: traversant ? 'la seule pièce visée' : 'tout ce qui est serré' },
      ],
      apercu: (v) => {
        const q = aTracer(poste.modele(), v);
        return q && v.sous ? { cercles: [{ centre: q.p, axe: v.sous.normale, rayon: d / 2 }], texte: `Ø${ecrire(d)} · ${q.cotes}` } : {};
      },
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      if (x.mot === 'S') poste.regler({ traversant: !traversant });
      else {
        const v = yield* nombre(poste, { invite: 'Percer — diamètre du trou (mm)', defaut: d, mini: 4, maxi: 200 });
        if (v !== null) poste.regler({ percage: v });
      }
      continue;
    }
    // Tapé, le point se prend sur la face du dernier trou, ou sur celle que l'on vise.
    const sous: PieceVisee | null = x.visee?.sous ?? poste.visee()?.sous ?? null;
    const normale: Vec3 | undefined = x.visee ? sous?.normale : (avant?.normale ?? sous?.normale);
    if (!normale) {
      poste.dire('Percer : cliquez sur la face d’une pièce.');
      continue;
    }
    const q: Vec3 = x.visee ? (aTracer(poste.modele(), x.visee)?.p ?? x.p) : x.p;
    const seule = traversant || !x.visee?.sous ? undefined : new Set([x.visee.sous.id]);
    const r = poste.executer(`Percer Ø${ecrire(d)}`, (p, m) => {
      const t = percerLesPieces(p, m, q, normale, d, seule);
      if (!t) poste.dire('Percer : le foret ne rencontre ici aucune paroi à traverser d’équerre.');
      else {
        const n = new Set(t.trous.map((h) => h.piece)).size;
        poste.dire(`Ø${ecrire(d)} percé dans ${n === 1 ? 'une pièce : un boulon viendra quand un autre trou lui fera face' : `${n} pièces, ${ecrire(t.serrage)} mm serrés : un boulon s’y met`}.`);
      }
      return t && { ...t.retouche };
    });
    const b = barreDe(poste.modele(), sous?.id);
    if (r) perces.push({ p: q, normale, plan: planDeFace(q, normale, b && memberFrame(b).ax) });
  }
}

/* ---------------- Gruger ---------------- */

export const NOM_DU_COTE: Readonly<Record<NotchSide, string>> = { sup: 'semelle haute', inf: 'semelle basse', gauche: 'côté gauche', droite: 'côté droit' };

export function* gruger(poste: Poste): Commande {
  const x = yield* piece(poste, { invite: 'Gruger — la barre, près du bout, du côté de la semelle à retirer' }, (id) => {
    const b = barreDe(poste.modele(), id);
    return !b ? 'Gruger : cliquez une barre.' : seGruge(b) ? null : 'Gruger : seuls les profils en I et en U ont des semelles à retirer.';
  });
  if (x.type !== 'piece') return;
  const b = barreDe(poste.modele(), x.sous.id) as Member;
  const f = memberFrame(b);
  const bout: Bout = aboutProche(b, x.sous.point);
  const cote: NotchSide = dot(sub(x.sous.point, b.start), f.az) >= 0 ? 'sup' : 'inf';
  const pr = getProfile(b.profileId) as { readonly h: number; readonly tf?: number; readonly r?: number };
  // La semelle, son congé et un peu d'air : de quoi venir buter contre une âme.
  const defaut = `100,${Math.ceil(((pr.tf ?? 10) + (pr.r ?? 0)) / 5) * 5 + 5}`;
  for (;;) {
    const mot = yield* texte({ invite: `Gruger la ${NOM_DU_COTE[cote]} — longueur, profondeur (mm)`, defaut });
    if (mot === null) return;
    const [longueur, profondeur] = lireNombres(mot) ?? [];
    if (longueur === undefined || profondeur === undefined) {
      poste.dire('Gruger : deux nombres, « 100,30 ».');
      continue;
    }
    poste.executer('Gruger 1 about', (p, m) => {
      const r = grugerLAbout(p, m, b.id, { bout, longueur, profondeur, cote });
      if (!r) poste.dire(`Gruger : la profondeur doit rester sous la hauteur du profil (${ecrire(pr.h)} mm).`);
      return r;
    });
    return;
  }
}

/* ---------------- Longueur ---------------- */

export function* longueur(poste: Poste): Commande {
  const mot = yield* texte({ invite: 'Longueur — longueur totale (mm), ou différence avec « + » ou « - »' });
  if (!mot) return;
  const v = lireNombre(mot);
  if (v === null || v === 0) return poste.dire('Longueur : un nombre, « 6000 », « +150 » ou « -150 ».');
  const relatif = /^[+-]/.test(mot.trim());
  const pas = (b: Member, bout: Bout): Vec3 => {
    const l = distance(boutVisible(b, 'start'), boutVisible(b, 'end'));
    return scale(normalize(memberFrame(b).ax), sortant(bout) * (relatif ? v : v - l));
  };
  for (;;) {
    const x = yield* piece(
      poste,
      {
        invite: `Longueur ${relatif ? `${v > 0 ? '+' : ''}${ecrire(v)}` : ecrire(v)} mm — barre, près du bout à déplacer [Entrée pour finir]`,
        apercu: (q) => {
          const b = barreDe(poste.modele(), q.sous?.id);
          if (!b || !q.sous) return {};
          const bout = aboutProche(b, q.sous.point);
          return { barres: [barreEtiree(b, [bout], pas(b, bout))] };
        },
      },
      uneBarre(poste, 'Longueur'),
    );
    if (x.type !== 'piece') return;
    const { id, point: q } = x.sous;
    poste.executer('Changer la longueur d’une barre', (p, m) => {
      const b = barreDe(m, id) as Member;
      const bout = aboutProche(b, q);
      const l = distance(boutVisible(b, 'start'), boutVisible(b, 'end'));
      if ((relatif ? l + v : v) < 20) {
        poste.dire('Longueur : il ne resterait rien de la barre.');
        return null;
      }
      return etirer(p, m, { pieces: [], bouts: [{ piece: id, bout }] }, pas(b, bout));
    });
  }
}
