import { getProfile } from '../../catalog/index';
import { fibreAbscissa, memberFrame, type Member, type MemberFrame } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, cross, dot, length, scale, sub, type Vec3 } from '../../math/vec3';
import { boutDeLAileDressee } from '../secondaire/pannes';
import { hauteurDuDessus, sensDeLaSection } from '../sensDesSections';
import type { Plate } from '../types';

/** Jour, ou recouvrement de dessin, qu'un cordon sait encore franchir (mm). */
const PORTEE = 20;
/** Deux pièces à cela près aussi près l'une que l'autre (mm). */
const AUSSI_PRES = 0.1;

/**
 * Échantignolle → la pièce qui la porte : la traverse, la console ou la
 * membrure dont le MÉTAL est sous son aile dressée — ou la tête de poteau, pour
 * la panne sablière posée à son aplomb.
 *
 * ⚠ C'est l'AILE DRESSÉE qu'on soude, et c'est donc sous elle qu'on cherche. Au
 * centre de la cornière, cinq centimètres plus bas sur le versant, on trouvait la
 * console là où l'aile tombe sur le poteau, et rien du tout au faîtage d'un toit à
 * 20 % : l'échantignolle partait en pièce volante, sans un cordon.
 *
 * ⚠ « Sous elle » se juge entre les COUPES de la pièce, pas sur son épure. La
 * traverse commence au point de travail, à l'axe du poteau, mais son métal ne
 * commence qu'au nu de la platine : l'échantignolle de la sablière, à l'aplomb
 * du poteau, aurait été soudée sur une traverse qui n'existe pas à cet endroit.
 */
export function porteursDesAttaches(members: readonly Member[], plates: readonly Plate[]): Map<string, string> {
  const out = new Map<string, string>();
  const porteurs = members
    .filter((m) => m.role === 'traverse' || m.role === 'console' || m.role === 'membrure-sup')
    .map((m) => dessusDe(m, plates));
  const plats = new Map(plates.filter((pl) => pl.kind === 'plat-tete').map((pl) => [pl.porteur, pl.thickness]));
  const poteaux = members.filter((m) => m.role === 'poteau').map((m) => ({ m, plat: plats.get(m.id) ?? 0 }));

  for (const at of members.filter((m) => m.role === 'attache')) {
    const pied = piedDeLAttache(at);
    // Ses bouts dépassent du porteur, son milieu non : une membrure et sa jumelle sont de part et d'autre.
    const demi = length(sub(at.end, at.start)) / 2;
    const proches = porteurs
      .map((po) => ({ m: po.m, d: ecartAuDessus(po, pied, demi) }))
      .filter((x) => x.d < PORTEE);
    // ⚠ Les deux cornières d'une membrure sont à la même distance : la première, et non celle
    // que désigne la poussière du calcul, qui change dès qu'on tourne la ferme.
    const dMin = Math.min(...proches.map((x) => x.d));
    const meilleur = (proches.find((x) => x.d < dMin + AUSSI_PRES) ?? poteaux.find((po) => coiffe(po.m, po.plat, pied)))?.m;
    if (meilleur) out.set(at.id, meilleur.id);
  }
  return out;
}

/** Milieu du bout de l'aile dressée : là où passe le cordon de l'échantignolle. */
export function piedDeLAttache(at: Member): Vec3 {
  const f = memberFrame(at);
  const [a, b] = boutDeLAileDressee(getProfile(at.profileId));
  return add(scale(add(at.start, at.end), 0.5), add(scale(f.ay, (a.y + b.y) / 2), scale(f.az, (a.z + b.z) / 2)));
}

/**
 * Longueur du pied d'une échantignolle qui pose sur son porteur (mm) : celle de son cordon.
 *
 * ⚠ Sur un IPE 200, le plan demandait 120 mm de cordon là où la semelle n'en a que 100. Sur les
 * deux cornières d'un arbalétrier, chacune n'en reçoit que sa moitié, au bord du gousset.
 */
export function porteeDeLAttache(at: Member, hote: Member): number {
  const profil = getProfile(hote.profileId);
  const contour = sectionOutline(profil, 1).outer;
  const sens = sensDeLaSection(hote.role, profil);
  const haut = hauteurDuDessus(hote.role, profil);
  // Un tube rond ne se touche que sur une génératrice : l'échantignolle s'y ajuste, sur son diamètre.
  const face = profil.shape === 'CHS' ? contour : contour.filter((q) => sens * q.z > haut - 0.5);
  const ys = face.map((q) => q.y);
  const y = dot(sub(piedDeLAttache(at), hote.start), memberFrame(hote).ay);
  const demi = length(sub(at.end, at.start)) / 2;
  return Math.max(0, Math.min(y + demi, Math.max(...ys)) - Math.max(y - demi, Math.min(...ys)));
}

/** La face haute d'une pièce porteuse : où elle est, et d'où à où il y a du métal. */
interface Dessus {
  readonly m: Member;
  readonly f: MemberFrame;
  /** Son niveau sur l'axe z de la section. */
  readonly haut: number;
  readonly large: number;
  readonly s0: number;
  readonly s1: number;
}

/**
 * ⚠ Entre les coupes, sur la fibre HAUTE et non sur l'axe : une traverse en pente
 * coupée d'aplomb au faîtage s'arrête plus loin en haut qu'à l'axe. Sa platine
 * d'about, soudée sur elle et affleurante, porte comme elle.
 */
function dessusDe(m: Member, plates: readonly Plate[]): Dessus {
  const f = memberFrame(m);
  const profil = getProfile(m.profileId);
  const contour = sectionOutline(profil, 1).outer;
  const haut = sensDeLaSection(m.role, profil) * hauteurDuDessus(m.role, profil);
  const bouts = [m.cutStart, m.cutEnd].map((c) => fibreAbscissa(f, m.start, c, { y: 0, z: haut }));
  const platine = Math.max(
    0,
    ...plates
      .filter((pl) => pl.porteur === m.id && pl.kind === 'platine-about')
      .map((pl) => pl.thickness / Math.max(0.2, Math.abs(dot(cross(pl.u, pl.v), f.ax)))),
  );
  return {
    m,
    f,
    haut,
    large: Math.max(...contour.map((x) => Math.abs(x.y))),
    s0: Math.min(...bouts) - platine - 1,
    s1: Math.max(...bouts) + platine + 1,
  };
}

/** Écart de `q` à la face haute d'un porteur (mm) ; l'infini s'il n'est pas à l'aplomb de son métal. */
function ecartAuDessus({ m, f, haut, large, s0, s1 }: Dessus, q: Vec3, demiLongueur: number): number {
  const d = sub(q, m.start);
  const s = dot(d, f.ax);
  if (s < s0 || s > s1 || Math.abs(dot(d, f.ay)) > large + demiLongueur) return Infinity;
  return Math.abs(dot(d, f.az) - haut);
}

/** `q` pose-t-il sur la tête du poteau, à l'aplomb de sa section : sur sa coupe, ou sur le plat qui la ferme ? */
function coiffe(po: Member, plat: number, q: Vec3): boolean {
  const pr = getProfile(po.profileId);
  return (
    Math.abs(q.x - po.end.x) < pr.b &&
    Math.abs(q.y - po.end.y) < pr.h / 2 + 1 &&
    Math.abs(dot(sub(q, po.cutEnd.point), po.cutEnd.normal) - plat) < PORTEE
  );
}
