import type { DrawEntity, Pt } from '../../core/drawing/scene';
import { viser, type Suivi } from '../../core/drawing/viseur2d';
import type { Demande, Visee2d } from './commandes/index';
import type { Planche } from './planche';

/** Où est la main, et ce qu'elle tient. */
export interface Main {
  readonly p: Pt;
  /** Un pixel de l'écran, en millimètres papier. */
  readonly k: number;
  /** Au doigt, on vise moins juste. */
  readonly doigt: boolean;
  readonly maj: boolean;
  /** Direction tenue, quoi que montre la main. */
  readonly verrou: Suivi | null;
}

/** Portée du pointeur (px) : on se prend à un point de plus loin que l'on ne désigne un trait. */
const PX_POINT = 10;
const PX_OBJET = 6;
const PX_DOIGT = 16;

/** Ce que désigne la main sur la planche, selon ce que la commande attend. */
export function viseeDe(planche: Planche, d: Demande | null, main: Main, { ortho, accrochage }: { readonly ortho: boolean; readonly accrochage: boolean }): Visee2d {
  const { p, k, doigt, maj, verrou } = main;
  const vu = { brut: p, sous: planche.sous(p, k * (doigt ? PX_DOIGT : PX_OBJET)), maj };
  // Au repos, ou quand on désigne un objet, le point lui-même n'importe pas.
  if (d?.attend !== 'point') return { p, nature: 'libre', suivi: null, ...vu };
  const portee = k * (doigt ? PX_DOIGT : PX_POINT);
  const autour: readonly DrawEntity[] = d.accroche === 'rien' ? [] : [...planche.pres(p, portee), ...(d.ebauche ?? [])];
  return {
    ...viser(p, d.accroche === 'cotes' ? autour.filter((t) => t.layer === 'cotation') : autour, {
      base: d.base ?? null,
      accrochage: accrochage && d.accroche !== 'rien',
      ortho: ortho || (maj && !verrou),
      verrou,
      axes: d.axes ?? [],
      portee,
    }),
    ...vu,
  };
}
