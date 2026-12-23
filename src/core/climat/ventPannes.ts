import { rad2deg } from '../math/tolerance';
import type { GridParams } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { panneFaitiere, versantsDePannes, type CoteDeVersant } from '../model/versants';
import { coefficientsToiture, CPI_NEGATIF, CPI_POSITIF } from './vent';
import { casDeVent, egoutHautAuVent, ventSurPortique, type CasVent, type VentSurPortique } from './zonesVent';

/**
 * VENT SUR LES PANNES : la plus aspirée et la plus pressée de chaque versant.
 *
 * Toutes les pannes d'un versant ont le même profil : la plus chargée répond pour toutes.
 * Les bandes qui longent l'égout (G) et le faîtage (J) courent sur toute la portée d'une
 * panne ; on les lui donne sur tout son entraxe, ce qui est du côté sûr, une panne de bord
 * n'en portant que la moitié.
 *
 * ⚠ Seule G était lue, et sur le versant gauche. C'est la plus forte tant que la toiture est
 * peu pentue et le bâtiment bas. Au-delà :
 *  - dès 12,5°, la bande J du versant abrité est plus aspirée que G ;
 *  - au-delà de 25°, F, G et H s'annulent sous vent de travers, et c'est le vent de PIGNON qui
 *    arrache la première travée ;
 *  - dans un bâtiment haut, l'angle F atteint la deuxième panne, qui porte son entraxe entier.
 * Ces deux derniers cas se lisent bande par bande, sur ce que porte réellement chaque panne.
 *
 * La faîtière n'est d'aucun versant : `ventDeLaFaitiere` la donne à part.
 */
export interface VentDesPannes {
  readonly cote: CoteDeVersant;
  /** Coefficient net cpe − cpi de la plus aspirée, ramené à la bande du versant (négatif : vers le ciel). */
  readonly succion: number;
  /** Ce qui l'aspire, pour le rapport : « succion … ». */
  readonly zone: string;
  /** Coefficient net de la plus pressée (positif : vers l'intérieur). */
  readonly pression: number;
}

/** Première travée depuis un pignon : la plus exposée des deux vents. */
const premiereTravee = (g: GridParams): { readonly cas: CasVent; readonly vent: VentSurPortique }[] =>
  casDeVent(g.roofType).map((cas) => ({ cas, vent: ventSurPortique(g, cas, 0, g.baySpacing) }));

export function ventDesPannes(p: ProjectParams): VentDesPannes[] {
  const g = p.grid;
  const premiere = premiereTravee(g).map(({ cas, vent }) => ({
    zone: cas.incidence === 'pignon' ? 'moyenne de la première travée sous vent de pignon' : 'moyenne de la première travée, angle F compris',
    vent,
  }));

  return versantsDePannes(p).map((v) => {
    const pente = Math.abs(rad2deg(v.alpha));
    const t = coefficientsToiture(pente);
    const parBande = premiere.flatMap(({ zone, vent }) => v.pannes.map((l) => ({ zone, net: (vent.toit(l.de, l.a) * l.largeur) / v.bande })));
    const candidats = [
      { zone: 'de la bande de rive G', net: t.G[0] - CPI_POSITIF },
      g.roofType === 'monopente'
        ? { zone: 'de la bande de rive G, vent sur l’égout haut', net: egoutHautAuVent(pente).G - CPI_POSITIF }
        : { zone: 'de la bande J, le long du faîtage', net: t.J[0] - CPI_POSITIF },
      ...parBande,
    ];
    const pire = candidats.reduce((a, b) => (b.net < a.net - 1e-9 ? b : a));
    const pression = Math.max(t.G[1] - CPI_NEGATIF, t.H[1] - CPI_NEGATIF, ...parBande.map((b) => b.net));
    return { cote: v.cote, succion: pire.net, zone: pire.zone, pression };
  });
}

/**
 * Coefficients nets que la FAÎTIÈRE reçoit de chaque côté, cas par cas, dans la première travée.
 *
 * ⚠ Elle est dans la bande H du versant frappé et dans la bande J de l'autre, dont les valeurs
 * diffèrent jusqu'au signe : les moyenner perdrait la poussée qui la couche.
 */
export function ventDeLaFaitiere(p: ProjectParams): { readonly cas: CasVent; readonly gauche: number; readonly droite: number }[] {
  const f = panneFaitiere(p);
  if (!f) return [];
  const [g, d] = f.versants;
  return premiereTravee(p.grid).map(({ cas, vent }) => ({ cas, gauche: vent.toit(g.de, g.a), droite: vent.toit(d.de, d.a) }));
}
