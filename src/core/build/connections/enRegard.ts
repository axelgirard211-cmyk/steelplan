import { getProfile } from '../../catalog/index';
import { memberFrame, type Member } from '../../geometry/member';
import type { Pt2 } from '../../geometry/section';
import { auDessus, enDessous } from '../../math/arrondis';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import { holeDiameter, type BoltSpec } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import type { Plate } from '../types';
import { rectangle } from './geom';
import { epaisseurDeTole, jarretAuBout, type JarretsParTraverse } from './liaisons';

/**
 * DEUX TRAVERSES BOUT À BOUT : une platine soudée sur la coupe de chacune, les deux
 * boulonnées l'une contre l'autre. Aucune des traverses n'est percée.
 *
 * Le faîtage et le joint d'une traverse en deux tronçons sont ce même assemblage. Seuls
 * changent leurs réglages, leur pente et leur nom.
 */
export interface AssemblageEnRegard {
  /** Fin de l'identifiant de ses platines, après celui de la traverse. */
  readonly suffixe: '-PLF' | '-PLR';
  readonly nom: string;
  readonly reglages: { readonly thickness: number; readonly overhang: number; readonly bolt: BoltSpec };
  /** Boulons d'une platine derrière ce profil, ce jarret compris, comptés depuis le milieu de leur hauteur. */
  readonly grille: (profil: string, sousJarret: number) => Pt2[];
}

/** L'about par lequel une traverse arrive au joint. */
export interface AboutEnRegard {
  readonly traverse: Member;
  readonly bout: 'start' | 'end';
}

/** Ce que la platine couvre d'une traverse, compté depuis le point de travail (mm). */
interface Bande {
  readonly dessus: number;
  readonly dessous: number;
  readonly profil: string;
  readonly sousJarret: number;
}

/** La platine soudée sur `ici`, qui se boulonne contre celle d'`enFace`. */
export function platineEnRegard(p: ProjectParams, a: AssemblageEnRegard, ici: AboutEnRegard, enFace: AboutEnRegard, jarrets: JarretsParTraverse): Plate {
  const { traverse: tr } = ici;
  const ep = a.reglages;
  const id = `${tr.id}${a.suffixe}`;

  // ⚠ La platine est soudée sur la FACE DE COUPE, pas perpendiculairement à
  // l'axe : au faîtage la coupe est verticale, la platine l'est donc aussi.
  // C'est le plan de coupe qui donne son orientation, jamais l'axe de la barre.
  const epaisseur = epaisseurDeTole(p, id, ep.thickness);
  const n = normaleDe(ici);
  const u = memberFrame(tr).ay;
  const v = normalize(cross(u, n));
  const sens = v.z >= 0 ? 1 : -1;
  const vHaut = scale(v, sens);
  // Plan moyen de la platine : entre la face de coupe et le plan du joint.
  const o = add(tr[ici.bout], scale(n, -epaisseur / 2));

  /*
   * ⚠ La platine AFFLEURE le dessus de la traverse et ne déborde que vers le
   * bas, comme au genou. Centrée sur l'axe, celle d'un faîtage à jarret
   * dépassait de cent millimètres au-dessus de la semelle : dans les pannes
   * faîtières, et sous la couverture.
   */
  const bande = (x: AboutEnRegard): Bande => {
    const t = x.traverse;
    const pr = getProfile(t.profileId);
    const f = memberFrame(t);
    const haut = f.az.z >= 0 ? f.az : scale(f.az, -1);
    // ⚠ Au nu de SA coupe, là où la platine est soudée : au plan du faîtage, la
    // pente aurait déjà fait monter la traverse d'un ou deux millimètres.
    const nt = normaleDe(x);
    const nu = add(t[x.bout], scale(nt, -epaisseurDeTole(p, `${t.id}${a.suffixe}`, ep.thickness)));
    const auNu = (k: number): number => {
      const q = add(t.start, scale(haut, (k * pr.h) / 2));
      return dot(sub(add(q, scale(f.ax, dot(sub(nu, q), nt) / dot(f.ax, nt))), o), vHaut);
    };
    // Le long de la tôle, où sa racine descend. ⚠ Un jarret posé à la main peut ne pas la suivre.
    const jarret = jarretAuBout(jarrets, t, t[x.bout]);
    const sousJarret = jarret ? Math.max(0, jarret.rootDepth) / Math.max(0.2, -dot(normalize(jarret.down), vHaut)) : 0;
    return { dessus: auNu(1), dessous: sousJarret + ep.overhang - auNu(-1), profil: t.profileId, sousJarret };
  };
  const [bIci, bFace] = [bande(ici), bande(enFace)];
  /*
   * Boulonnées l'une contre l'autre, les deux platines ont la même hauteur et les
   * mêmes trous : ceux du versant le plus raide, ou de la plus haute des deux
   * traverses quand la main en a changé une.
   */
  const grande = bIci.dessus + bIci.dessous >= bFace.dessus + bFace.dessous ? bIci : bFace;
  const pareilles = bIci.profil === bFace.profil && Math.abs(bIci.sousJarret - bFace.sousJarret) < 0.5;
  const cotes = pareilles ? [bIci, bFace] : [grande];
  const dessus = enDessous(Math.min(...cotes.map((b) => b.dessus)));
  const hauteur = dessus + auDessus(Math.max(...cotes.map((b) => b.dessous)));
  // La grille se compte depuis le bord haut de la tôle, dans son repère (u, v).
  const decalage = sens * ((hauteur - getProfile(grande.profil).h - grande.sousJarret) / 2);
  const largeur = Math.max(getProfile(bIci.profil).b, getProfile(bFace.profil).b) + 2 * ep.overhang;

  return {
    id,
    kind: 'platine-about',
    grade: tr.grade,
    thickness: epaisseur,
    outline: rectangle(largeur, hauteur),
    // ⚠ Le repère (u, v) de la tôle peut être retourné : la grille se compte vers le haut.
    holes: a.grille(grande.profil, grande.sousJarret).map((q) => ({ at: { y: q.y, z: sens * q.z + decalage }, d: holeDiameter(ep.bolt) })),
    // Les deux platines se font face : on les apparie, pour que la boulonnerie ne soit
    // pas comptée deux fois.
    pairedWith: `${enFace.traverse.id}${a.suffixe}`,
    porteur: tr.id,
    origin: add(o, scale(vHaut, dessus - hauteur / 2)),
    u,
    v,
    mark: '',
    position: `${a.nom} — ${tr.position}`,
  };
}

/** Normale de la coupe de cet about, vers le joint. */
const normaleDe = ({ traverse, bout }: AboutEnRegard): Vec3 => normalize((bout === 'end' ? traverse.cutEnd : traverse.cutStart).normal);
