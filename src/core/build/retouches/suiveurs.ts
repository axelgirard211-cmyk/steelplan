import { getProfile } from '../../catalog/index';
import { memberFrame, squareCut, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, distance, dot, length, normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { distanceAuSegment } from '../connections/geom';
import { surLaTete } from '../connections/porteurs';
import { hauteurDuDessus } from '../sensDesSections';
import { redresser, replacer, tourner, translater, transporter } from './barres';
import type { Remplacante } from './remplacantes';

/**
 * CE QUI SUIT une pièce retouchée, sans qu'on ait à le reprendre une par une :
 * l'échantignolle sous la panne que l'on déplace, l'équerre d'angle sous la
 * lisse, la lierne accrochée à la panne que l'on efface.
 *
 * Une cornière soudée ne quitte pas la pièce qui la porte : elle part avec elle,
 * et GLISSE le long d'elle pour rester sous la panne. Quand une seule des deux
 * pannes qu'elle porte s'en va, il en faut deux — celle qui reste, et une autre
 * sous la panne déplacée. Et elle s'allonge si la panne prise à la place y met ses
 * boulons à la suite, comme un U.
 */

/** Ce qu'une pièce est devenue : `null` si elle est effacée, absente si elle n'a pas changé. */
export type Devenir = ReadonlyMap<string, Member | null>;

/** Suiveur → ce qui le remplace : rien, lui-même déplacé, ou plusieurs pièces. */
export type Remplacements = Map<string, Member[]>;

interface Reglages {
  /** Épaisseur du plat qui ferme un poteau, sur lequel pose l'échantignolle de la sablière (mm). */
  readonly platEnTete: (po: Member) => number;
  /** Ce qu'il faut d'échantignolle aux boulons de cette panne (mm). */
  readonly longueurSous: (panne: Member) => number;
}

export function suivre(avant: readonly Member[], devenir: Devenir, remplacee: Remplacante, { platEnTete, longueurSous }: Reglages): Remplacements {
  const out: Remplacements = new Map();
  const de = (...roles: Member['role'][]): Member[] => avant.filter((m) => roles.includes(m.role));
  const touche = (l: readonly Member[]): boolean => l.some((m) => devenir.has(m.id));

  const pannes = de('panne');
  const poteaux = de('poteau');
  const rampants = de('traverse', 'console', 'membrure-sup');
  if (touche(pannes) || touche(rampants)) {
    glisser(out, devenir, remplacee, {
      cornieres: de('attache'),
      portees: pannes,
      porteurs: rampants,
      portee: (at) => getProfile(at.profileId).h + 40, // du dessous de la panne à l'axe de sa cornière
      // Son dessus : c'est là que se soude l'échantignolle.
      face: (m) => hauteurDuDessus(m.role, getProfile(m.profileId)),
      recours: (c) => poteaux.find((po) => surLaTete(po, platEnTete(po), c)) ?? null,
      longueurSous,
    });
  }
  if (touche(pannes)) liernes(out, avant, devenir, remplacee, pannes.filter((m) => devenir.has(m.id)));

  const lisses = de('lisse');
  if (touche(lisses) || touche(poteaux)) {
    glisser(out, devenir, remplacee, { cornieres: de('equerre'), portees: lisses, porteurs: poteaux, portee: () => 400, face: dansLaSemelle, recours: () => null, longueurSous: () => 0 });
  }
  return out;
}

/** Face du poteau où se soude l'équerre d'angle : l'intérieur de sa semelle. */
function dansLaSemelle(m: Member): number {
  const pr = getProfile(m.profileId);
  return pr.h / 2 - (pr.shape === 'I' || pr.shape === 'U' ? pr.tf : 10);
}

/** Les deux points par lesquels une pièce repose sur ses cornières : le dessous de ses abouts. */
function appuis(m: Member): [Vec3, Vec3] {
  const f = memberFrame(m);
  // Une panne pose sur sa face basse ; une lisse, contre l'équerre, n'en est qu'à quelques centimètres.
  const bas = m.role === 'panne' ? Math.min(...sectionOutline(getProfile(m.profileId), 1).outer.map((q) => q.z)) : 0;
  return [add(m.start, scale(f.az, bas)), add(m.end, scale(f.az, bas))];
}

interface Cornieres {
  readonly cornieres: readonly Member[];
  /** Pièces qu'elles reçoivent, par un about. */
  readonly portees: readonly Member[];
  /** Pièces sur lesquelles elles sont soudées. */
  readonly porteurs: readonly Member[];
  readonly portee: (c: Member) => number;
  /** Cote de la face soudée, selon la hauteur de section du porteur (mm). */
  readonly face: (porteur: Member) => number;
  /** Privée de la pièce la plus proche, celle à laquelle elle tient encore. */
  readonly recours: (c: Member) => Member | null;
  /** Longueur qu'il lui faut sous cette pièce (mm). */
  readonly longueurSous: (portee: Member) => number;
}

function glisser(out: Remplacements, devenir: Devenir, remplacee: Remplacante, { cornieres, portees, porteurs, portee, face, recours, longueurSous }: Cornieres): void {
  // Les bouts que reçoit chaque cornière. ⚠ La plus proche seulement : près de
  // l'égout, deux échantignolles peuvent être à vingt centimètres.
  const recus = new Map<Member, { piece: Member; bout: 0 | 1 }[]>();
  for (const piece of portees) {
    for (const [bout, q] of appuis(piece).entries()) {
      const c = plusProche(q, cornieres, portee);
      if (!c) continue;
      const l = recus.get(c) ?? [];
      l.push({ piece, bout: bout as 0 | 1 });
      recus.set(c, l);
    }
  }
  for (const c of cornieres) {
    const bouts = recus.get(c) ?? [];
    const milieu = scale(add(c.start, c.end), 0.5);
    const porteur = plusProche(milieu, porteurs, () => 1000);
    const devenu = porteur ? devenir.get(porteur.id) : undefined;
    const nouveau = porteur && devenu === null ? remplacee(porteur, milieu) : devenu;
    if (nouveau === undefined && !bouts.some((b) => devenir.has(b.piece.id))) continue;
    // Ce qu'elle reçoit encore : la pièce telle qu'elle était, et ce qu'elle est devenue.
    const recues = bouts.flatMap(({ piece, bout }) => {
      const devenue = devenir.get(piece.id);
      const apres = devenue === null ? remplacee(piece, piece[bout === 0 ? 'start' : 'end']) : devenue;
      return apres === null ? [] : [{ piece, bout, apres: apres ?? piece, longueur: longueurSous(apres ?? piece) }];
    });
    if (nouveau === null) {
      // La traverse s'en va, mais l'échantignolle de la sablière coiffe le poteau : elle y reste, où qu'il aille.
      const autre = recours(c);
      const devenue = autre && devenir.get(autre.id);
      const posee = autre && devenue ? emmener(c, autre, devenue, () => 0) : devenue === undefined ? c : null;
      const menee = posee && allonger(posee, Math.max(0, ...recues.map((r) => r.longueur)));
      if (menee !== c) out.set(c.id, menee ? [menee] : []);
      continue;
    }
    const menee = porteur && nouveau ? emmener(c, porteur, nouveau, face) : c;
    const [axe, axe0] = [nouveau ?? porteur, porteur].map((m) => (m ? memberFrame(m).ax : null)) as [Vec3 | null, Vec3 | null];
    // Une place par déplacement distinct, au demi-millimètre ; la plus proche d'abord.
    const places = new Map<number, { readonly delta: Vec3; readonly longueur: number }>();
    for (const { piece, bout, apres, longueur } of recues) {
      // Où la panne repose le long de la pièce porteuse, avant et après, depuis la cornière.
      const de = axe0 ? dot(sub(appuis(piece)[bout], c.start), axe0) : 0;
      const a = axe ? dot(sub(appuis(apres)[bout], menee.start), axe) : 0;
      const place = Math.round((a - de) * 2);
      places.set(place, { delta: axe ? scale(axe, a - de) : NUL, longueur: Math.max(places.get(place)?.longueur ?? 0, longueur) });
    }
    if (bouts.length === 0) places.set(0, { delta: NUL, longueur: 0 });
    const rangees = [...places].sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]));
    out.set(
      c.id,
      rangees.map(([, { delta, longueur }], i) => ({ ...allonger(translater(menee, delta), longueur), id: i === 0 ? c.id : `${c.id}~${i}` })),
    );
  }
}

/** Au moins cette longueur, autant de chaque côté. */
function allonger(c: Member, longueur: number): Member {
  const manque = longueur - distance(c.start, c.end);
  if (manque < 0.5) return c;
  const u = scale(normalize(sub(c.end, c.start)), manque / 2);
  return replacer(c, { start: sub(c.start, u), end: add(c.end, u) });
}

const NUL: Vec3 = v3(0, 0, 0);

function plusProche(q: Vec3, l: readonly Member[], portee: (m: Member) => number): Member | null {
  let mieux: Member | null = null;
  let dMin = Infinity;
  for (const m of l) {
    const d = distanceAuSegment(q, m);
    if (d < dMin && d < portee(m)) [mieux, dMin] = [m, d];
  }
  return mieux;
}

/** La cornière, emmenée d'un bloc avec la pièce sur laquelle elle est soudée. */
function emmener(c: Member, avant: Member, apres: Member, face: (m: Member) => number): Member {
  const [fa, fb] = [memberFrame(avant), memberFrame(apres)];
  const deplace = (q: Vec3): Vec3 => {
    const cote = dot(sub(q, avant.start), fa.az) >= 0 ? 1 : -1;
    return add(transporter(avant, apres, q), scale(fb.az, cote * (face(apres) - face(avant))));
  };
  // ⚠ D'un bloc : les deux bouts partent du même about de la pièce porteuse, le plus proche du milieu.
  const milieu = scale(add(c.start, c.end), 0.5);
  const pas = sub(deplace(milieu), milieu);
  const autour = (q: Vec3): Vec3 => add(add(milieu, pas), tourner(avant, apres, sub(q, milieu)));
  // Retournée en miroir, la pièce porteuse retourne aussi ce qui est soudé dessus.
  return replacer(c, { start: autour(c.start), end: autour(c.end), up: tourner(avant, apres, c.up), mirrored: avant.mirrored === apres.mirrored ? c.mirrored : !c.mirrored });
}

/** Liernes : leurs bouts suivent la panne qu'ils traversent, et tombent avec elle. */
function liernes(out: Remplacements, avant: readonly Member[], devenir: Devenir, remplacee: Remplacante, touchees: readonly Member[]): void {
  const pannes = avant.filter((m) => m.role === 'panne');
  for (const ln of avant.filter((m) => m.role === 'lierne')) {
    if (!touchees.some((pa) => traverse(ln.start, pa) || traverse(ln.end, pa))) continue;
    let { up } = ln;
    const bouts = [ln.start, ln.end].map((q, i) => {
      const pa = pannes.filter((m) => traverse(q, m)).sort((a, b) => distanceAuSegment(q, a) - distanceAuSegment(q, b))[0];
      const devenue = pa ? devenir.get(pa.id) : undefined;
      const apres = pa && devenue === null ? remplacee(pa, q) : devenue;
      // Orientée par la panne d'où elle part, qu'elles soient deux à avoir bougé ou une seule.
      if (pa && apres && i === 0) up = tourner(pa, apres, ln.up);
      return apres === null ? null : pa && apres ? transporter(pa, apres, q) : q;
    });
    const [start, end] = bouts;
    if (!start || !end || distance(start, end) < 1) {
      out.set(ln.id, []);
      continue;
    }
    const axe = normalize(sub(end, start));
    out.set(ln.id, [{ ...ln, start, end, up: redresser(up, axe), cutStart: squareCut(start, axe, -1), cutEnd: squareCut(end, axe, 1) }]);
  }
}

/** Ce point est-il au passage d'une lierne dans cette panne ? */
function traverse(q: Vec3, pa: Member): boolean {
  const s = dot(sub(q, pa.start), normalize(sub(pa.end, pa.start)));
  return s >= 0 && s <= length(sub(pa.end, pa.start)) && distanceAuSegment(q, pa) < getProfile(pa.profileId).h / 2 + 80;
}
