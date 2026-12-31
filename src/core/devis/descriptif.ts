import type { GabaritLibre } from '../build/gabarit';
import { chargesEffectives } from '../climat/index';
import { LIBELLE_TERRAIN } from '../climat/vent';
import { portiquesDuBatiment } from '../model/frame';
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
  const { courant, pignon } = portiquesDuBatiment(p);
  const porteurs = p.truss.enabled
    ? `${entier(n)} fermes treillis sur poteaux ${courant.poteau}${pignon ? ` (${pignon.poteau} aux deux pignons)` : ''}`
    : `${entier(n)} portiques, poteaux ${courant.poteau} et traverses ${courant.traverse}${pignon ? ` (${pignon.poteau} et ${pignon.traverse} aux deux pignons)` : ''}`;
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
  return [
    ['Dimensions', `${metres(g.span)} × ${metres(buildingLength(g))} m entre axes, soit ${nombre(footprintArea(g), 0)} m² au sol`],
    ['Hauteurs', `${metres(g.eaveHeight)} m à l’égout, ${metres(ridgeHeight(g))} m au point haut`],
    ['Passage libre', `${passe(libre.largeur)} m entre poteaux, ${passe(libre.hauteur)} m sous ${libre.sous} depuis le pied des poteaux`],
    ['Toiture', pentes],
    ['Ossature', `${porteurs}, tous les ${metres(g.baySpacing)} m, pieds ${pied}${secondaire.length > 0 ? ` ; ${liste(secondaire)}` : ''}`],
    [
      'Charges',
      `Couverture ${nombre(c.permanent, 2)} kN/m², neige ${nombre(c.neige, 2)} kN/m², vent ${nombre(c.ventPression, 2)} kN/m² en pression et ${nombre(c.ventDepression, 2)} kN/m² en dépression.${site}`,
    ],
  ];
}
