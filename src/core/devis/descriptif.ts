import { plansDePortique } from '../analysis/plans';
import { abreger, employes } from '../build/employes';
import type { GabaritLibre } from '../build/gabarit';
import type { StructuralModel } from '../build/types';
import { chargesEffectives } from '../climat/index';
import { LIBELLE_TERRAIN } from '../climat/vent';
import type { MemberRole } from '../geometry/member';
import { buildingLength, footprintArea, ridgeHeight } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { entier, liste, metres, nombre } from './ecriture';

/**
 * DESCRIPTIF — le bâtiment en quelques lignes, pour qui n'est pas du métier.
 *
 * ⚠ Les charges y figurent : un prix de charpente ne vaut que pour la neige et le
 * vent qui l'ont dimensionnée. Un client qui compare deux offres doit pouvoir
 * voir que l'une est plus légère parce qu'elle porte moins.
 */
export function descriptif(p: ProjectParams, libre: GabaritLibre, charpente: StructuralModel): [string, string][] {
  const g = p.grid;
  const pente = (v: number): string => `${nombre(v, Number.isInteger(v) ? 0 : 1)} ${g.slopeUnit === 'degres' ? 'degrés' : '%'}`;
  const pentes =
    g.roofType === 'monopente'
      ? `Un versant, pente ${pente(g.slope)}`
      : g.asymmetric
        ? `Deux versants, pentes ${pente(g.slope)} et ${pente(g.slopeRight)}`
        : `Deux versants, pente ${pente(g.slope)}`;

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
  const acier = ossature(p, charpente);
  return [
    ['Dimensions', `${metres(g.span)} × ${metres(buildingLength(g))} m entre axes, soit ${nombre(footprintArea(g), 0)} m² au sol`],
    ['Hauteurs', `${metres(g.eaveHeight)} m à l’égout, ${metres(ridgeHeight(g))} m au point haut`],
    // Poteaux ou toiture effacés à la main : rien à annoncer de ce côté-là.
    ...(passages.length > 0 ? [['Passage libre', passages.join(', ')] as [string, string]] : []),
    ['Toiture', pentes],
    ...(acier === '' ? [] : [['Ossature', acier] as [string, string]]),
    [
      'Charges',
      `Couverture ${nombre(c.permanent, 2)} kN/m², neige ${nombre(c.neige, 2)} kN/m², vent ${nombre(c.ventPression, 2)} kN/m² en pression et ${nombre(c.ventDepression, 2)} kN/m² en dépression.${site}`,
    ],
  ];
}

/** La charpente telle qu'elle est chiffrée : ses portiques, leur pas, et ce qu'elle emploie. Vide quand il n'en reste rien. */
function ossature(p: ProjectParams, charpente: StructuralModel): string {
  const { members } = charpente;
  const de = (nom: string, ...roles: MemberRole[]): string[] => {
    const l = employes(members, roles);
    return l.length > 0 ? [`${nom} ${liste(abreger(l))}`] : [];
  };
  // Une console de débord restée seule sur son poteau ne fait pas un portique.
  const x = plansDePortique(p, charpente).plans.flatMap((plan) => (plan.barres.some((b) => b.role === 'traverse' || b.role === 'membrure-sup') ? [plan.x] : []));
  const [n, treillis] = [x.length, members.some((m) => m.role === 'membrure-sup')];
  const [poteaux, traverses] = [de('poteaux', 'poteau'), de('traverses', 'traverse')];
  // « et » entre deux profils, une virgule entre deux énumérations.
  const barres = [...poteaux, ...traverses].join([...poteaux, ...traverses].some((t) => t.includes(' et ')) ? ', ' : ' et ');
  const portiques = `${entier(n)} ${treillis ? `ferme${n > 1 ? 's' : ''} treillis` : `portique${n > 1 ? 's' : ''}`}`;
  const pas = x.slice(1).map((v, i) => v - (x[i] as number));
  const [petit, grand] = [Math.min(...pas), Math.max(...pas)];

  const porteurs = [
    n === 0 ? barres : barres === '' ? portiques : `${portiques}${treillis ? ' sur ' : ', '}${barres}`,
    ...(n < 2 ? [] : [grand - petit < 1 ? `tous les ${metres(petit)} m` : `espacé${treillis ? 'e' : ''}s de ${metres(petit)} à ${metres(grand)} m`]),
    ...(poteaux.length > 0 ? [`pieds ${p.frame.baseFixity === 'encastre' ? 'encastrés' : 'articulés'}`] : []),
  ].filter((t) => t !== '');
  const secondaire = [
    ...de('pannes', 'panne'),
    ...de('lisses', 'lisse'),
    ...de('potelets de pignon', 'potelet'),
    ...(members.some((m) => m.role === 'contreventement') ? ['contreventements'] : []),
    ...de(members.every((m) => m.role === 'libre') ? 'pièces' : 'pièces complémentaires', 'libre'),
  ];
  const texte = [porteurs.join(', '), liste(secondaire)].filter((t) => t !== '').join(' ; ');
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}
