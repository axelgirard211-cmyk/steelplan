import type { Regle } from '../../../core/drawing/regle';
import { pt, type Pt } from '../../../core/drawing/scene';
import { direction } from '../../../core/drawing/viseur2d';
import type { Saisie } from '../../dao/saisie';

/**
 * Point désigné par une saisie (`dao/saisie.ts`), ou `null` si elle n'en désigne pas.
 *
 * Les valeurs sont en millimètres RÉELS, ramenées au papier par l'échelle de la vue où est
 * `lieu` : au 1:10, taper 200 trace les 20 mm de papier qui sont les 200 mm de la platine.
 * ⚠ Sans point de départ, ou avec « # », `x,y` se lit au contraire sur la feuille, en
 * millimètres papier depuis son coin bas gauche : c'est là que se mesure une mise en page.
 */
export function pointSaisi(s: Saisie, base: Pt | null, pointeur: Pt | null, regle: Regle, lieu?: Pt): Pt | null {
  const de = (b: Pt, x: number, y: number): Pt => regle.mener(b, pt(x, y), lieu);
  if (s.type === 'coordonnees') {
    const [x, y] = s.v as [number, number];
    if (s.v.length !== 2) return null;
    if (base && s.prefixe !== '#') return de(base, x, y);
    // « @ » sans point de départ n'a pas de sens : refusé plutôt que lu en absolu.
    return s.prefixe === '@' ? null : pt(x, y);
  }
  if (!base) return null;
  if (s.type === 'polaire') {
    const a = (s.angle * Math.PI) / 180;
    return de(base, s.d * Math.cos(a), s.d * Math.sin(a));
  }
  if (s.type === 'axe') return s.axe === 'z' ? null : s.axe === 'x' ? de(base, s.d, 0) : de(base, 0, s.d);
  if (s.type === 'nombre') {
    const u = pointeur && direction(base, pointeur);
    // ⚠ Une vue interrompue n'avance pas partout du même pas : la direction, elle, est celle que montre la main.
    return u && regle.aller(base, u, s.v, lieu);
  }
  return null;
}
