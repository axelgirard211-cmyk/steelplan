import type { GabaritLibre } from '../build/gabarit';
import { chargesEffectives } from '../climat/index';
import { LIBELLE_TERRAIN } from '../climat/vent';
import { buildingLength, footprintArea, frameStations, ridgeHeight } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { entier, liste, metres, nombre } from './ecriture';

/**
 * DESCRIPTIF — le bâtiment en quelques lignes, pour qui n'est pas du métier.
 *
 * ⚠ Les charges y figurent : un prix de charpente ne vaut que pour la neige et le
 * vent qui l'ont dimensionnée. Un client qui compare deux offres doit pouvoir
 * voir que l'une est plus légère parce qu'elle porte moins.
 */
export function descriptif(p: ProjectParams, libre: GabaritLibre): [string, string][] {
  const g = p.grid;
  const s = p.secondary;
  const pente = (v: number): string => `${nombre(v, Number.isInteger(v) ? 0 : 1)} ${g.slopeUnit === 'degres' ? 'degrés' : '%'}`;
  const pentes =
    g.roofType === 'monopente'
      ? `Un versant, pente ${pente(g.slope)}`
      : g.asymmetric
        ? `Deux versants, pentes ${pente(g.slope)} et ${pente(g.slopeRight)}`
        : `Deux versants, pente ${pente(g.slope)}`;

  const n = frameStations(g).length;
  const pied = p.frame.baseFixity === 'encastre' ? 'encastrés' : 'articulés';
  const porteurs = p.truss.enabled
    ? `${entier(n)} fermes treillis sur poteaux ${p.frame.columnProfile}`
    : `${entier(n)} portiques, poteaux ${p.frame.columnProfile} et traverses ${p.frame.rafterProfile}`;
  const secondaire = [
    s.purlins.enabled ? `pannes ${s.purlins.profile}` : '',
    s.rails.enabled ? `lisses ${s.rails.profile}` : '',
    s.gablePosts.enabled ? `potelets de pignon ${s.gablePosts.profile}` : '',
    p.bracing.roof.enabled || p.bracing.wall.enabled ? 'contreventements' : '',
  ].filter((x) => x !== '');

  // Au centimètre inférieur : on n'annonce pas un passage que le bâtiment n'a pas.
  const passe = (mm: number): string => metres(Math.floor(mm / 10) * 10);

  const c = chargesEffectives(p);
  const site =
    p.site.mode === 'eurocode'
      ? ` Site : région de neige ${p.site.zoneNeige}, région de vent ${p.site.zoneVent}, terrain ${p.site.terrain} (${LIBELLE_TERRAIN[p.site.terrain].toLowerCase()}), altitude ${entier(p.site.altitude)} m.`
      : '';
  const passages = [
    ...(libre.largeur > 0 ? [`${passe(libre.largeur)} m entre poteaux`] : []),
    ...(libre.hauteur > 0 ? [`${passe(libre.hauteur)} m sous ${libre.sous} depuis le pied des poteaux`] : []),
  ];
  return [
    ['Dimensions', `${metres(g.span)} × ${metres(buildingLength(g))} m entre axes, soit ${nombre(footprintArea(g), 0)} m² au sol`],
    ['Hauteurs', `${metres(g.eaveHeight)} m à l’égout, ${metres(ridgeHeight(g))} m au point haut`],
    // Poteaux ou toiture effacés à la main : rien à annoncer de ce côté-là.
    ...(passages.length > 0 ? [['Passage libre', passages.join(', ')] as [string, string]] : []),
    ['Toiture', pentes],
    ['Ossature', `${porteurs}, tous les ${metres(g.baySpacing)} m, pieds ${pied}${secondaire.length > 0 ? ` ; ${liste(secondaire)}` : ''}`],
    [
      'Charges',
      `Couverture ${nombre(c.permanent, 2)} kN/m², neige ${nombre(c.neige, 2)} kN/m², vent ${nombre(c.ventPression, 2)} kN/m² en pression et ${nombre(c.ventDepression, 2)} kN/m² en dépression.${site}`,
    ],
  ];
}
