import { expect } from 'vitest';
import { distance, type Vec3 } from '../../../core/math/vec3';
import { essai, type Essai } from './essai';

/** CE QUE LES ESSAIS RELISENT d'un modèle, une fois la commande passée. */

export const barre = (e: Essai, id: string) => {
  const b = e.m().members.find((x) => x.id === id);
  if (!b) throw new Error(`barre ${id} absente`);
  return b;
};
export const tole = (e: Essai, id: string) => {
  const b = e.m().plates.find((x) => x.id === id);
  if (!b) throw new Error(`tôle ${id} absente`);
  return b;
};
export const auRepos = (e: Essai): void => {
  expect(e.s.lire().demande).toBeNull();
  expect(e.s.lire().commande).toBeNull();
};
export const proche = (a: Vec3, b: Vec3, tol = 0.01): void => expect(distance(a, b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`).toBeLessThan(tol);
export const ajoutees = (e: Essai) => e.m().members.filter((b) => b.id.startsWith('LIBRE-'));

/** Une barre à soi, loin du bâtiment : ce que l'on en fait se lit sans calcul. */
export function avecUneBarre(...points: string[]): Essai {
  const e = essai();
  e.tape('B', ...(points.length > 0 ? points : ['0,-5000,0', '@4000,0,0']), '');
  return e;
}
