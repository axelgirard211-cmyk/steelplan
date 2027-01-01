import type { ProjectParams } from '../../../model/project';
import { SANS_RETOUCHE_3D, type Retouches3d } from '../../../model/retouches3d';
import { TEMPLATES } from '../../../model/templates';
import { buildProject } from '../../buildProject';
import type { StructuralModel } from '../../types';

/** Un projet du générateur, avec ces retouches à la main. */
export const avecRetouches = (p: ProjectParams, r: Partial<Retouches3d>): ProjectParams => ({ ...p, retouches3d: { ...SANS_RETOUCHE_3D, ...r } });

export const retoucher = (p: ProjectParams, r: Partial<Retouches3d>): StructuralModel => buildProject(avecRetouches(p, r));

/** Les gabarits, et les familles de géométrie qu'aucun ne montre. */
export function projetsDEpreuve(): readonly (readonly [string, ProjectParams])[] {
  const gabarits = TEMPLATES.map((t) => [t.id, t.build()] as const);
  const variantes = gabarits.flatMap(([id, p]) => [
    [`${id}, monopente`, { ...p, grid: { ...p.grid, roofType: 'monopente' as const } }] as const,
    ...(p.frame.enabled
      ? ([
          [`${id}, éclissé`, { ...p, connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true } } }],
          [`${id}, jarret de faîtage`, { ...p, frame: { ...p.frame, ridgeHaunch: { ...p.frame.ridgeHaunch, enabled: true } } }],
          [`${id}, pignon distinct`, { ...p, frame: { ...p.frame, distinctGableFrame: true, gableRafterProfile: 'IPE 240' } }],
        ] as const)
      : []),
  ]);
  return [...gabarits, ...variantes];
}

/** Écarts entre deux objets, nombre à nombre, au-delà de `tol`. */
export function ecarts(a: unknown, b: unknown, chemin = '', tol = 1e-6): string[] {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) > tol ? [`${chemin} : ${a} → ${b}`] : [];
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const [oa, ob] = [a, b] as [Record<string, unknown>, Record<string, unknown>];
    return [...new Set([...Object.keys(oa), ...Object.keys(ob)])].flatMap((k) => ecarts(oa[k], ob[k], `${chemin}.${k}`, tol));
  }
  return a === b ? [] : [`${chemin} : ${JSON.stringify(a)?.slice(0, 60)} → ${JSON.stringify(b)?.slice(0, 60)}`];
}

export const parId = <T extends { readonly id: string }>(l: readonly T[]): Readonly<Record<string, T>> => Object.fromEntries(l.map((x) => [x.id, x]));

/** La pièce de ce nom ; le test échoue si elle n'y est pas. */
export function piece<T extends { readonly id: string }>(l: readonly T[], id: string): T {
  const x = l.find((y) => y.id === id);
  if (!x) throw new Error(`pièce ${id} absente du modèle`);
  return x;
}
