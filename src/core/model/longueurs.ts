import { enMetres } from '../math/nombre';
import { PLAFONDS } from './plafonds';
import type { ProjectParams } from './project';

/**
 * LONGUEURS TAPÉES EN MÈTRES.
 *
 * ⚠ Tout se saisit en millimètres, et le métier parle en mètres. Un « 20 » tapé
 * pour une portée de 20 m répondait que « le jarret (1500 mm) ne tient pas sur la
 * traverse, longue de -232 mm » ; un entraxe de portiques de 6, rien du tout.
 */

/** Une longueur saisie, et les bornes entre lesquelles elle a un sens (mm). */
type Longueur = readonly [path: string, nom: string, v: number, mini: number, maxi: number];

/**
 * Ce qu'il faut dire d'une longueur plus courte que `mini`, ou `null` si elle ne l'est
 * pas. Lue en mètres elle retombe entre les bornes : c'est ce qu'on a voulu taper.
 * Zéro et les valeurs négatives ont leur propre message.
 */
export function tropCourte(nom: string, v: number, mini: number, maxi: number): string | null {
  if (!(v > 0 && v < mini)) return null;
  const vaut = `${nom} vaut ${String(v).replace('.', ',')} mm`;
  const voulue = Math.round(v * 1000);
  return voulue >= mini && voulue <= maxi
    ? `${vaut} : les longueurs se saisissent en millimètres, écrire ${voulue} pour ${enMetres(voulue)}`
    : `${vaut} : au moins ${mini} mm sont attendus`;
}

/** Les longueurs du projet trop courtes pour avoir été voulues, chacune à son champ. */
export function longueursTropCourtes(p: ProjectParams): { path: string; message: string }[] {
  const { grid: g, frame: f, secondary: s, atelier: at } = p;
  const si = (employee: boolean, ...l: Longueur): Longueur[] => (employee ? [l] : []);
  const saisies: Longueur[] = [
    ['grid.baySpacing', 'L’entraxe des portiques', g.baySpacing, 1000, PLAFONDS.entraxe],
    ['grid.span', 'La portée', g.span, 1000, PLAFONDS.portee],
    ['grid.eaveHeight', 'La hauteur à l’égout', g.eaveHeight, 1000, PLAFONDS.hauteur],
    ...si(f.enabled && f.haunch.enabled, 'frame.haunch.length', 'La longueur du jarret de genou', f.haunch.length, 100, 10_000),
    ...si(
      f.enabled && f.ridgeHaunch.enabled && g.roofType !== 'monopente',
      'frame.ridgeHaunch.length',
      'La longueur du jarret de faîtage',
      f.ridgeHaunch.length,
      100,
      10_000,
    ),
    ...si(s.purlins.enabled && s.purlins.mode === 'entraxe', 'secondary.purlins.spacing', 'L’entraxe des pannes', s.purlins.spacing, 200, 5000),
    ...si(s.rails.enabled && s.rails.mode === 'entraxe', 'secondary.rails.spacing', 'L’entraxe des lisses', s.rails.spacing, 200, 5000),
    // Quelques millimètres de soubassement ne se construisent pas ; zéro, si : les lisses partent du sol.
    ...si(s.rails.enabled, 'secondary.rails.sillHeight', 'L’arase du soubassement', s.rails.sillHeight, 10, 10_000),
    ...si(
      s.gablePosts.enabled && s.gablePosts.mode === 'entraxe',
      'secondary.gablePosts.spacing',
      'L’entraxe des potelets',
      s.gablePosts.spacing,
      500,
      PLAFONDS.entraxe,
    ),
    ['atelier.barreLaminee', 'La longueur des barres laminées', at.barreLaminee, 1000, 30_000],
    ['atelier.barreTube', 'La longueur des barres de tubes', at.barreTube, 1000, 30_000],
    ['atelier.toleLongueur', 'La longueur des tôles du commerce', at.toleLongueur, 500, 30_000],
    ['atelier.toleLargeur', 'La largeur des tôles du commerce', at.toleLargeur, 500, 5000],
  ];
  return saisies.flatMap(([path, nom, v, mini, maxi]) => {
    const message = tropCourte(nom, v, mini, maxi);
    return message ? [{ path, message: `${message}.` }] : [];
  });
}
