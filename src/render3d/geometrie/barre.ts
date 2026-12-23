import { getProfile } from '../../core/catalog/index';
import type { Plate } from '../../core/build/types';
import type { Hole } from '../../core/geometry/holes';
import { memberFrame, type CutPlane, type Fente, type Member } from '../../core/geometry/member';
import type { Notch } from '../../core/geometry/notches';
import { sectionOutline } from '../../core/geometry/section';
import { cross, dot, normalize, sub, type Vec3 } from '../../core/math/vec3';
import { mm, pente, type Forme, type Pose } from './forme';
import { taillerPrisme, type Bout, type Retrait, type Trou } from './prisme';
import { cycleDe, nuancer, ouvrir, type Cote, type Region } from './region';
import { Tailleur } from './solide';
import { boucherTrous } from './trouNoir';

/**
 * BARRE — le profil exact, coupé, percé, grugé et fendu comme il le sera à
 * l'atelier.
 *
 * Le solide n'est pas une approximation : chaque fibre est arrêtée sur son plan
 * de coupe, chaque trou est un vide. Ce qu'on voit à l'écran est la pièce.
 */

/** Facettes par quart de congé. */
const SEG = 5;

/**
 * Repère DIRECT d'une barre : x suivant l'axe, z la hauteur de section.
 *
 * ⚠ `memberFrame` retourne la largeur d'une pièce en miroir, ce qui rend son
 * repère indirect. Ici c'est la section qu'on retourne : un repère indirect
 * inverserait les faces du solide posé.
 */
export function poseDeBarre(m: Member): Pose {
  const { ax, az } = memberFrame(m);
  return { x: ax, y: cross(az, ax), z: az, o: m.start };
}

/** Plan de coupe, vu du repère de la barre. */
export function boutDe(p: Pose, c: CutPlane): Bout {
  const d = dot(c.normal, p.x);
  return {
    x: dot(sub(c.point, p.o), c.normal) / d,
    py: -dot(p.y, c.normal) / d,
    pz: -dot(p.z, c.normal) / d,
  };
}

const sections = new Map<string, Region>();

/** Section d'un profil, ouverture au ciel comprise. Calculée une fois. */
export function sectionDe(profileId: string, miroir: boolean): Region {
  const cle = `${profileId}|${miroir ? 1 : 0}`;
  let r = sections.get(cle);
  if (!r) {
    const { outer, holes } = sectionOutline(getProfile(profileId), SEG);
    const sens = (c: typeof outer): typeof outer => (miroir ? c.map((q) => ({ y: -q.y, z: q.z })).reverse() : c);
    r = ouvrir({ exterieur: cycleDe(sens(outer)), vides: holes.map((h) => cycleDe(sens(h))) });
    sections.set(cle, r);
  }
  return r;
}

/** Fente d'about et direction du plat qui s'y engage. */
export interface FenteOrientee extends Fente {
  /** Normale du plat, dans l'espace. */
  readonly normale: Vec3;
}

/**
 * Fentes de chaque tube, orientées par le plat qui les occupe : le modèle dit
 * leur longueur et leur largeur, le plat dit dans quel plan scier.
 */
export function fentesDesTubes(
  members: readonly Member[],
  plates: readonly Plate[],
): ReadonlyMap<string, readonly FenteOrientee[]> {
  const out = new Map<string, FenteOrientee[]>();
  const tubes = new Map(members.filter((m) => m.fentes?.length).map((m) => [m.id, m]));
  for (const pl of plates) {
    const tube = pl.kind === 'plat-tube' && pl.porteur ? tubes.get(pl.porteur) : undefined;
    if (!tube?.fentes) continue;
    // Le plat est à l'about dont il est le plus près.
    const { ax } = memberFrame(tube);
    const milieu = dot(sub(tube.end, tube.start), ax) / 2;
    const about = dot(sub(pl.origin, tube.start), ax) < milieu ? 'origine' : 'extremite';
    const f = tube.fentes.find((x) => x.about === about);
    if (!f) continue;
    const l = out.get(tube.id) ?? [];
    l.push({ ...f, normale: normalize(cross(pl.u, pl.v)) });
    out.set(tube.id, l);
  }
  return out;
}

/** Forme et placement d'une barre. */
export function formeDeBarre(m: Member, fentes: readonly FenteOrientee[] = []): Forme {
  const pose = poseDeBarre(m);
  const debut = boutDe(pose, m.cutStart);
  const fin = boutDe(pose, m.cutEnd);
  const traits = fentes.map((f) => ({ ...f, ny: dot(f.normale, pose.y), nz: dot(f.normale, pose.z) }));
  const cle = [
    'b',
    m.profileId,
    m.mirrored ? 'm' : '',
    ...[debut, fin].map((b) => `${mm(b.x)},${pente(b.py)},${pente(b.pz)}`),
    m.holes.map((h) => `${mm(h.s)},${mm(h.at.y)},${mm(h.at.z)},${h.d}${h.through}`).join(' '),
    m.notches.map((n) => `${mm(n.s0)},${mm(n.s1)},${mm(n.depth)}${n.side}`).join(' '),
    traits.map((f) => `${f.about}${mm(f.longueur)},${mm(f.largeur)},${pente(f.ny)},${pente(f.nz)}`).join(' '),
  ].join('|');

  const tailler = (): ReturnType<Tailleur['solide']> => {
    const t = new Tailleur();
    const miroir = m.mirrored ? -1 : 1;
    const trous = m.holes.map((h) => trouDe(h, miroir));
    const region = nuancer(sectionDe(m.profileId, m.mirrored), (c) => emprises(c, trous));
    const retraits = [
      ...m.notches.map((n) => entaille(n, region, miroir)),
      ...traits.map((f) => trait(f, debut, fin)),
    ];
    boucherTrous(t, region, taillerPrisme(t, region, debut, fin, { retraits, trous }));
    return t.solide();
  };
  return { cle, tailler, pose };
}

const trouDe = (h: Hole, miroir: 1 | -1): Trou => ({
  s: h.s,
  at: { y: h.at.y * miroir, z: h.at.z },
  d: h.d,
  selon: h.through,
});

/** Parts d'un côté qu'occupent les trous qui le traversent. */
function emprises(c: Cote, trous: readonly Trou[]): [number, number][] {
  const l = Math.hypot(c.b.y - c.a.y, c.b.z - c.a.z);
  return trous.flatMap((h): [number, number][] => {
    const [f, fa, fb] = h.selon === 'z' ? [h.at.y, c.a.y, c.b.y] : [h.at.z, c.a.z, c.b.z];
    if (Math.abs(fb - fa) < l / 2) return []; // le trou longe ce côté, il ne le perce pas
    const t = (f - fa) / (fb - fa);
    const e = (h.d / 2 + 2) / Math.abs(fb - fa);
    return [[t - e, t + e]];
  });
}

/** Direction, dans la section, de la fibre qu'entame un grugeage. */
const FIBRE = {
  sup: { y: 0, z: 1 },
  inf: { y: 0, z: -1 },
  droite: { y: 1, z: 0 },
  gauche: { y: -1, z: 0 },
} as const;

/** Grugeage : une fibre extrême emportée sur une profondeur. */
function entaille(n: Notch, r: Region, miroir: 1 | -1): Retrait {
  const u = { y: FIBRE[n.side].y * miroir, z: FIBRE[n.side].z };
  const bord = Math.max(...r.exterieur.map((c) => u.y * c.a.y + u.z * c.a.z));
  return { de: n.s0, a: n.s1, dans: [{ n: u, d: bord - n.depth }] };
}

/** Fente : une bande centrée sur l'axe, ouverte à l'about. */
function trait(f: FenteOrientee & { ny: number; nz: number }, debut: Bout, fin: Bout): Retrait {
  const l = Math.hypot(f.ny, f.nz) || 1;
  const n = { y: f.ny / l, z: f.nz / l };
  const d = -f.largeur / 2;
  return {
    de: f.about === 'origine' ? -Infinity : fin.x - f.longueur,
    a: f.about === 'origine' ? debut.x + f.longueur : Infinity,
    dans: [
      { n, d },
      { n: { y: -n.y, z: -n.z }, d },
    ],
  };
}
