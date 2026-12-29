import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, dot, scale, sub, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { getTemplate } from '../../model/templates';
import { validateProject } from '../../model/validate';
import { buildProject } from '../buildProject';
import type { Plate, StructuralModel } from '../types';

/*
 * L'AILE DRESSÉE D'UNE ÉCHANTIGNOLLE POSE SUR DU MÉTAL.
 *
 * ⚠ C'est elle, et elle seule, qu'on soude. Le modèle jugeait l'appui au CENTRE de la
 * cornière, cinq centimètres plus bas sur le versant que cette aile : en tête d'une ferme à
 * une pente, l'arbalétrier s'arrêtait avant elle, et toute la file partait en pièces volantes,
 * sans un cordon. Au faîtage, l'aile tombe déjà sur l'autre versant, qui redescend : cinq
 * millimètres de jour à 10 %, et plus aucun porteur à partir de 20 %. Et sur un poteau, coupé en
 * tête, il n'y avait que la tranche de l'âme : un plat le ferme (voir `teteDePoteau.test.ts`).
 */

const FERME = getTemplate('ferme-treillis')!.build();

const toit = (p: ProjectParams, roofType: 'bipente' | 'monopente', slope: number, slopeRight = slope): ProjectParams => ({
  ...p,
  grid: { ...p.grid, roofType, slope, slopeRight, asymmetric: slope !== slopeRight },
});
const pannes = (p: ProjectParams, x: Partial<ProjectParams['secondary']['purlins']>): ProjectParams => ({
  ...p,
  secondary: { ...p.secondary, purlins: { ...p.secondary.purlins, ...x } },
});

const PENTES = [5, 10, 20, 30, 60, 100];
const OSSATURES = [
  ['portique', DEFAULT_PROJECT],
  ['ferme', FERME],
] as const;

const CAS: [string, ProjectParams][] = OSSATURES.flatMap(([nom, base]) => [
  ...(['bipente', 'monopente'] as const).flatMap((roofType) => PENTES.map((s): [string, ProjectParams] => [`${nom} ${roofType} à ${s} %`, toit(base, roofType, s)])),
  [`${nom} à versants inégaux`, toit(base, 'bipente', 8, 35)],
  [`${nom} sans panne de rive`, pannes(base, { eavePurlin: false })],
  [`${nom} à une pente, pannes en Z`, pannes(toit(base, 'monopente', 15), { profile: 'Z 200x2.5' })],
  [`${nom} à deux pentes, pannes en Z`, pannes(toit(base, 'bipente', 25), { profile: 'Z 200x2.5' })],
  [`${nom} à deux pentes, pannes en C`, pannes(toit(base, 'bipente', 25), { profile: 'C 200x2.5' })],
]);

/** Les deux arêtes du bout de l'aile dressée, à mi-longueur de la cornière. */
function piedDeLAile(at: Member): readonly [Vec3, Vec3] {
  const f = memberFrame(at);
  const contour = sectionOutline(getProfile(at.profileId), 1).outer;
  // Son repère est retourné : l'aile dressée va vers la traverse, z de section vers le bas.
  const bout = Math.max(...contour.map((q) => q.z));
  const ys = contour.filter((q) => q.z > bout - 0.5).map((q) => q.y);
  const milieu = scale(add(at.start, at.end), 0.5);
  const coin = (y: number): Vec3 => add(milieu, add(scale(f.ay, y), scale(f.az, bout)));
  return [coin(Math.min(...ys)), coin(Math.max(...ys))];
}

/** Le plat qui ferme un poteau en tête. */
const platDe = (m: StructuralModel, poteau: string): Plate | undefined => m.plates.find((pl) => pl.kind === 'plat-tete' && pl.porteur === poteau);

/** Jour entre un point et la face haute de ce qui porte (mm) ; `null` au-delà de son métal. */
function jour(q: Vec3, porteur: Member, platines: number, m: StructuralModel): number | null {
  if (porteur.role === 'poteau') {
    const pl = platDe(m, porteur.id);
    if (!pl) return null;
    const dq = sub(q, pl.origin);
    const surLePlat = Math.abs(dot(dq, pl.v)) <= Math.max(...pl.outline.map((x) => x.z));
    return surLePlat ? dot(dq, porteur.cutEnd.normal) - pl.thickness / 2 : null;
  }
  const profil = getProfile(porteur.profileId);
  const f = memberFrame(porteur);
  const d = sub(q, porteur.start);
  // La cornière d'un arbalétrier a son talon en haut : l'axe z de sa section regarde le sol.
  const sens = Math.sign(f.az.z);
  const haut = Math.max(...sectionOutline(profil, 1).outer.map((x) => sens * x.z));
  const abouts = [porteur.cutStart, porteur.cutEnd].map((c) => fibreAbscissa(f, porteur.start, c, { y: 0, z: sens * haut }));
  const s = dot(d, f.ax);
  // Sa platine d'about est soudée sur lui et affleure son dessus : elle porte comme lui.
  return s >= Math.min(...abouts) - platines && s <= Math.max(...abouts) + platines ? sens * dot(d, f.az) - haut : null;
}

const attaches = (m: StructuralModel): Member[] => m.members.filter((x) => x.role === 'attache');

describe('échantignolles', () => {
  it('les projets d’essai sont tous admis', () => {
    for (const [nom, p] of CAS) expect(validateProject(p).filter((i) => i.level === 'erreur'), nom).toEqual([]);
  });

  it.each(CAS)('posent leur aile dressée sur le métal qui les porte : %s', (_, p) => {
    const m = buildProject(p);
    const parId = new Map(m.members.map((x) => [x.id, x]));
    const platines = p.frame.enabled ? Math.max(p.connections.rafterToColumn.thickness, p.connections.ridge.thickness) + 0.5 : 0.5;
    expect(attaches(m).length).toBeGreaterThan(20);

    const fautes: string[] = [];
    for (const at of attaches(m)) {
      const porteur = parId.get(at.porteur ?? '');
      if (!porteur) {
        fautes.push(`${at.id} : sans porteur`);
        continue;
      }
      const jours = piedDeLAile(at).map((q) => jour(q, porteur, platines, m));
      if (jours.some((j) => j === null)) fautes.push(`${at.id} : hors du métal de ${porteur.id}`);
      // L'arête la plus proche touche ; l'autre suit la pente qui redescend, sur l'épaisseur de l'aile.
      else if (Math.abs(Math.min(...(jours as number[]))) > 0.5) fautes.push(`${at.id} : ${Math.min(...(jours as number[])).toFixed(1)} mm de jour sur ${porteur.id}`);
      const soudee = platDe(m, porteur.id)?.id ?? porteur.id;
      if (!m.welds.some((w) => w.between[0] === soudee && w.between[1] === at.id)) fautes.push(`${at.id} : sans cordon`);
    }
    expect(fautes).toEqual([]);
  });
});
