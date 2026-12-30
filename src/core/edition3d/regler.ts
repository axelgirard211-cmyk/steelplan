import { sortant, type Bout } from '../geometry/coupeDAbout';
import { memberFrame, type Member } from '../geometry/member';
import { distance, scale, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { longueurAxe } from '../build/connections/geom';
import type { Plate, StructuralModel } from '../build/types';
import { angleDuProfil, boutVisible } from './barres';
import { blocDeplace } from './bloc';
import type { Retouche } from './carnet';
import { TRONCON_MINI } from './couper';
import { lexique } from './lexique';
import { rotation } from './mouvement';
import { deplacer, etirer } from './mouvoir';
import { redessiner, type RefusDeContour } from './tracer';

/**
 * RÉGLER UNE PIÈCE PAR SES COTES, comme on les lit sur sa fiche : une longueur, une
 * coordonnée, un angle, une largeur. La pièce y va par les mêmes chemins que si la
 * main l'y avait menée dans la vue.
 */

/** Longueur d'une barre, d'une coupe à l'autre, sur son axe. */
export const longueurVisible = (b: Member): number => distance(boutVisible(b, 'start'), boutVisible(b, 'end'));

/**
 * Met des barres à cette longueur en déplaçant cet about ; `null` s'il n'en resterait rien.
 * ⚠ Un poteau dépasse son point de travail : plus court que ce dépassement, il se retournerait.
 */
export function mettreALongueur(p: ProjectParams, m: StructuralModel, ids: readonly string[], l: number, bout: Bout): Retouche | null {
  const court = (b: Member | undefined): boolean => b !== undefined && longueurAxe(b) + l - longueurVisible(b) < TRONCON_MINI;
  if (l < TRONCON_MINI || ids.some((id) => court(lexique(m).barres.get(id)))) return null;
  return uneAUne(p, m, ids, (q, b) => {
    const ecart = l - longueurVisible(b);
    return Math.abs(ecart) < 1e-3 ? null : etirer(q, m, { pieces: [], bouts: [{ piece: b.id, bout }] }, scale(memberFrame(b).ax, sortant(bout) * ecart));
  });
}

/** Mène un about à cette coordonnée. */
export function placerLAbout(p: ProjectParams, m: StructuralModel, id: string, bout: Bout, axe: keyof Vec3, v: number): Retouche {
  return uneAUne(p, m, [id], (q, b) => {
    const pas = { x: 0, y: 0, z: 0, [axe]: v - boutVisible(b, bout)[axe] };
    return etirer(q, m, { pieces: [], bouts: [{ piece: id, bout }] }, pas);
  });
}

/** Tourne des barres sur elles-mêmes, jusqu'à cet angle depuis leur pose naturelle. */
export function orienter(p: ProjectParams, m: StructuralModel, ids: readonly string[], degres: number): Retouche {
  const mene = blocDeplace(p, m)?.mouvement ?? null;
  return uneAUne(p, m, ids, (q, b) => {
    const reste = degres - angleDuProfil(b, mene);
    return Math.abs(reste) < 1e-6 ? null : deplacer(q, m, [b.id], rotation(b.start, memberFrame(b).ax, reste));
  });
}

/** Chaque barre a son pas : elles bougent l'une après l'autre, depuis le même modèle. */
function uneAUne(p: ProjectParams, m: StructuralModel, ids: readonly string[], f: (q: ProjectParams, b: Member) => Retouche | null): Retouche {
  let q = p;
  for (const id of ids) {
    const b = lexique(m).barres.get(id);
    const r = b ? f(q, b) : null;
    if (r) q = { ...q, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
  }
  return { freeMembers: q.freeMembers, retouches3d: q.retouches3d };
}

/* ---------------- Tôles ---------------- */

const etendue = (pl: Plate, k: 'y' | 'z'): { readonly mini: number; readonly maxi: number } => {
  const l = pl.outline.map((q) => q[k]);
  return { mini: Math.min(...l), maxi: Math.max(...l) };
};

/** Encombrement d'une tôle dans son plan (mm). */
export function dimensionsDe(pl: Plate): { readonly largeur: number; readonly hauteur: number } {
  const [y, z] = [etendue(pl, 'y'), etendue(pl, 'z')];
  return { largeur: y.maxi - y.mini, hauteur: z.maxi - z.mini };
}

/**
 * Met une tôle à ces dimensions, de part et d'autre de son milieu. Ses trous restent
 * où ils sont : c'est la rive qui bouge, pas l'assemblage.
 */
export function redimensionner(p: ProjectParams, m: StructuralModel, id: string, d: { readonly largeur?: number; readonly hauteur?: number }): Retouche | RefusDeContour {
  const pl = lexique(m).toles.get(id);
  if (!pl) return 'sommets';
  const echelle = (k: 'y' | 'z', voulu: number | undefined): ((v: number) => number) => {
    const { mini, maxi } = etendue(pl, k);
    if (voulu === undefined || maxi - mini < 1e-6) return (v) => v;
    const milieu = (mini + maxi) / 2;
    return (v) => milieu + ((v - milieu) * voulu) / (maxi - mini);
  };
  const [y, z] = [echelle('y', d.largeur), echelle('z', d.hauteur)];
  return redessiner(p, m, id, pl.outline.map((q) => ({ y: y(q.y), z: z(q.z) })));
}
