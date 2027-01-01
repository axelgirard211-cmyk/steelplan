import { getProfile } from '../catalog/index';
import { coupeAuxAngles, coupePossible, sortant, type Bout, type CoupeDAbout } from '../geometry/coupeDAbout';
import { fibreAbscissa, memberFrame, type Member, type MemberFrame } from '../geometry/member';
import { sectionOutline } from '../geometry/section';
import { add, cross, dot, length, normalize, scale, sub, v3, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { longueurAxe } from '../build/connections/geom';
import type { StructuralModel } from '../build/types';
import { boutVisible, corriger, ecrireBarre, mener, placeDe, type Attendu } from './barres';
import { Carnet, type Retouche } from './carnet';
import { TRONCON_MINI } from './couper';
import { translation } from './mouvement';
import type { AboutDesigne } from './mouvoir';

/**
 * AJUSTER, PROLONGER, RACCORDER : finir une barre sur une face, ou deux barres
 * l'une sur l'autre.
 *
 * Ajuster et prolonger sont la même commande : l'about va jusqu'à la face, qu'il
 * faille le raccourcir ou l'allonger, et la barre y est coupée suivant elle.
 */

/** Une face plane où finir : un point, et la direction qui en sort. */
export interface Face {
  readonly point: Vec3;
  readonly normale: Vec3;
}

export type RefusDAjuster =
  /** L'axe de la barre ne rencontre pas la face. */
  | 'parallele'
  /** La face est presque dans l'axe : on n'y scierait pas, on y refendrait. */
  | 'biais'
  /** Il ne resterait rien de la barre. */
  | 'court'
  /** Les axes des deux barres passent trop loin l'un de l'autre. */
  | 'gauches';

export interface OptionsDAjuster {
  /** Coupe d'équerre, au plus long que la face permette, au lieu de suivre la face. */
  readonly equerre?: boolean;
  /** Jeu laissé entre la barre et la face (mm). */
  readonly jeu?: number;
}

export function ajuster(p: ProjectParams, m: StructuralModel, d: AboutDesigne, face: Face, o: OptionsDAjuster = {}): Retouche | RefusDAjuster {
  return finir(p, m, [{ ...d, face, ...o }]);
}

/** Coupe un about de biais, sur place : de tant de degrés vu de face, de tant vu de dessus, comme on règle la scie. */
export function biaiser(p: ProjectParams, m: StructuralModel, d: AboutDesigne, hauteur: number, largeur: number): Retouche | RefusDAjuster {
  const b = m.members.find((x) => x.id === d.piece);
  if (!b) return 'parallele';
  if (Math.max(Math.abs(hauteur), Math.abs(largeur)) >= 80) return 'biais';
  const { ax, ay, az } = memberFrame(b);
  const { x, y, z } = coupeAuxAngles(d.bout, 0, hauteur, largeur).normale;
  return ajuster(p, m, d, { point: boutVisible(b, d.bout), normale: add(scale(ax, x), add(scale(ay, y), scale(az, z))) });
}

interface Fin extends AboutDesigne, OptionsDAjuster {
  readonly face: Face;
}

function finir(p: ProjectParams, m: StructuralModel, fins: readonly Fin[]): Retouche | RefusDAjuster {
  const c = new Carnet(p);
  const attendus: Attendu[] = [];
  for (const { piece, bout, face, equerre, jeu = 0 } of fins) {
    const b = m.members.find((x) => x.id === piece);
    if (!b) return 'parallele';
    const f = memberFrame(b);
    const n = normalize(face.normale);
    const k = dot(n, f.ax) * sortant(bout);
    if (Math.abs(k) < 0.02) return 'parallele';
    if (!equerre && Math.abs(k) <= 0.17) return 'biais';
    // Vers l'extérieur de la barre, quel que soit le côté de la face que l'on a désigné.
    const dehors = scale(n, Math.sign(k));
    const plan = { point: add(face.point, scale(dehors, -jeu)), normal: dehors };
    const s = equerre ? auPlusLong(b, f, plan, bout) : fibreAbscissa(f, b.start, plan, { y: 0, z: 0 });
    const autre = dot(sub(boutVisible(b, bout === 'start' ? 'end' : 'start'), b.start), f.ax);
    // ⚠ Une barre dépasse parfois son point de travail : ramenée en deçà, elle se retournerait.
    const noeud = bout === 'start' ? longueurAxe(b) : 0;
    if (Math.min((s - autre) * sortant(bout), (s - noeud) * sortant(bout)) < TRONCON_MINI) return 'court';

    const q = add(b.start, scale(f.ax, s));
    const coupe: CoupeDAbout = equerre
      ? { retrait: 0, normale: v3(sortant(bout), 0, 0) }
      : { retrait: 0, normale: v3(dot(dehors, f.ax), dot(dehors, f.ay), dot(dehors, f.az)) };
    if (!coupePossible(coupe, bout)) return 'biais';
    const pas = dot(sub(q, boutVisible(b, bout)), f.ax);
    if (b.role === 'contreventement') {
      // Une diagonale tient à ses nœuds, et son tube se coupe d'équerre devant le gousset.
      ecrireBarre(c, p, m, piece, mener(placeDe(b), translation(scale(f.ax, pas)), new Set([bout])), new Set([bout]));
      continue;
    }
    /*
     * Près de son nœud, la barre y reste et c'est sa COUPE qui bouge : la platine
     * soudée à son bout la suit. Plus loin, c'est l'about qui s'en va.
     */
    const l = longueurAxe(b);
    const auBout = bout === 'start' ? s : l - s;
    if (auNoeud(b, bout) && Math.abs(auBout) < 1.25 * getProfile(b.profileId).h) {
      c.completer('barres', piece, cleDeCoupe(bout, { ...coupe, retrait: auBout }));
    } else {
      const vers = { ...placeDe(b), [bout]: q };
      ecrireBarre(c, p, m, piece, vers, new Set([bout]));
      c.completer('barres', piece, cleDeCoupe(bout, coupe));
    }
    attendus.push({ id: piece, bout, q, coupe, dansLAxe: true });
  }
  return corriger(p, c, attendus);
}

const cleDeCoupe = (bout: Bout, c: CoupeDAbout | undefined): { coupeDebut?: CoupeDAbout | undefined; coupeFin?: CoupeDAbout | undefined } =>
  bout === 'start' ? { coupeDebut: c } : { coupeFin: c };

/** Abouts qu'un nœud reprend : la tête d'un poteau, les deux bouts d'une traverse. */
const auNoeud = (b: Member, bout: Bout): boolean =>
  b.role === 'traverse' || (b.role === 'console' ? bout === 'start' : (b.role === 'poteau' || b.role === 'potelet') && bout === 'end');

/** Abscisse d'une coupe d'équerre qui touche la face sans la traverser, par la fibre qui la rencontre la première. */
function auPlusLong(b: Member, f: MemberFrame, plan: { readonly point: Vec3; readonly normal: Vec3 }, bout: Bout): number {
  const s = sectionOutline(getProfile(b.profileId), 1).outer.map((q) => fibreAbscissa(f, b.start, plan, q));
  return bout === 'end' ? Math.min(...s) : Math.max(...s);
}

/* ------------------------------------------------------------------ */
/* Raccorder                                                           */
/* ------------------------------------------------------------------ */

/** D'onglet, chacune coupée dans la bissectrice ; ou l'une passant, l'autre venant buter contre elle. */
export type Raccord = 'onglet' | 'equerre';

/** Au-delà, deux axes ne se rencontrent pas (mm). */
const GAUCHES = 50;

export function raccorder(p: ProjectParams, m: StructuralModel, da: AboutDesigne, db: AboutDesigne, raccord: Raccord): Retouche | RefusDAjuster {
  const [a, b] = [da, db].map((d) => m.members.find((x) => x.id === d.piece));
  if (!a || !b) return 'parallele';
  const [fa, fb] = [memberFrame(a), memberFrame(b)];
  const n = cross(fa.ax, fb.ax);
  const l2 = dot(n, n);
  if (l2 < 0.03) return 'parallele'; // moins de 10° : elles se prolongent, elles ne se raccordent pas
  const d = sub(b.start, a.start);
  if (Math.abs(dot(d, n)) / Math.sqrt(l2) > GAUCHES) return 'gauches';
  const wa = add(a.start, scale(fa.ax, dot(cross(d, fb.ax), n) / l2));
  const wb = add(b.start, scale(fb.ax, dot(cross(d, fa.ax), n) / l2));
  const w = scale(add(wa, wb), 0.5);
  // Du nœud vers chaque barre.
  const [va, vb] = [scale(fa.ax, -sortant(da.bout)), scale(fb.ax, -sortant(db.bout))];
  // Demi-hauteurs de chacune dans leur plan commun, du côté de l'autre et à l'opposé.
  const plan = normalize(n);
  const vers = (v: Vec3, autre: Vec3): Vec3 => normalize(sub(autre, scale(v, dot(autre, v))));
  const [ua, ub] = [vers(va, vb), vers(vb, va)];
  const [ia, oa, ib, ob] = [demi(a, ua), demi(a, scale(ua, -1)), demi(b, ub), demi(b, scale(ub, -1))];
  if (raccord === 'equerre') {
    // `a` passe jusqu'au dos de `b` ; `b` vient buter contre `a`.
    return finir(p, m, [
      { ...da, face: { point: add(wa, scale(ub, -ob)), normale: ub } },
      { ...db, face: { point: add(wb, scale(ua, ia)), normale: ua } },
    ]);
  }
  /*
   * L'onglet passe par le coin intérieur et le coin extérieur des deux profils :
   * de hauteurs égales, c'est la bissectrice ; sinon, il s'en écarte juste assez
   * pour que les deux coupes aient la même longueur.
   */
  const interieur = coin(w, va, scale(ua, ia), vb, scale(ub, ib));
  const exterieur = coin(w, va, scale(ua, -oa), vb, scale(ub, -ob));
  const trait = interieur && exterieur ? sub(interieur, exterieur) : null;
  const normale = trait && length(trait) > 1 ? normalize(cross(plan, trait)) : normalize(sub(va, vb));
  const face = { point: interieur && exterieur ? scale(add(interieur, exterieur), 0.5) : w, normale };
  return finir(p, m, [{ ...da, face }, { ...db, face }]);
}

/** Jusqu'où la section d'une barre s'étend dans une direction, depuis son axe (mm). */
export function demi(b: Member, dir: Vec3): number {
  const f = memberFrame(b);
  const [y, z] = [dot(f.ay, dir), dot(f.az, dir)];
  return Math.max(...sectionOutline(getProfile(b.profileId), 4).outer.map((q) => q.y * y + q.z * z));
}

/** Où se croisent les deux rives `w + da + t·va` et `w + db + t·vb`. */
function coin(w: Vec3, va: Vec3, da: Vec3, vb: Vec3, db: Vec3): Vec3 | null {
  const n = cross(va, vb);
  const l2 = dot(n, n);
  if (l2 < 1e-9) return null;
  const t = dot(cross(sub(db, da), vb), n) / l2;
  return add(add(w, da), scale(va, t));
}
