import { getProfile } from '../catalog/index';
import { contourJarret, longueurSemelleJarret } from '../geometry/jarret';
import { cross, length, sub } from '../math/vec3';
import { RHO_ACIER } from '../math/tolerance';
import type { Haunch } from './types';

export { contourJarret, longueurSemelleJarret } from '../geometry/jarret';

/** Aire du triangle d'âme (mm²). */
function aireAme(h: Haunch): number {
  const c = contourJarret(h);
  return length(cross(sub(c.bas, c.haut), sub(c.pointe, c.haut))) / 2;
}

/**
 * Masse d'un jarret : triangle d'âme + semelle suivant l'hypoténuse. La semelle
 * supérieure du tronçon découpé n'existe pas — c'est celle de la traverse qui
 * la remplace.
 */
export function haunchMassKg(h: Haunch): number {
  const profil = getProfile(h.profileId);
  if (profil.shape !== 'I') return 0;
  const semelle = longueurSemelleJarret(h);
  const ame = Math.max(0, aireAme(h) - profil.tf * semelle) * profil.tw;
  return (ame + semelle * profil.b * profil.tf) * RHO_ACIER;
}

/** Surface à peindre d'un jarret (m²) : les deux faces d'âme + la semelle. */
export function haunchPaintM2(h: Haunch): number {
  const profil = getProfile(h.profileId);
  if (profil.shape !== 'I') return 0;
  const semelle = longueurSemelleJarret(h);
  return (2 * aireAme(h) + semelle * (2 * profil.b + 2 * profil.tf)) / 1e6;
}
