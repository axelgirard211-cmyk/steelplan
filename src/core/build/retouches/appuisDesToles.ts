import { getProfile } from '../../catalog/index';
import type { Member } from '../../geometry/member';
import { dot, sub, type Vec3 } from '../../math/vec3';
import { buildingLength } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import type { AppuiDePan, PanneauEnveloppe } from '../enveloppe';

/**
 * CE QUI PORTE LES TÔLES une fois la main passée : les pannes et les lisses du modèle, là où elles sont.
 *
 * ⚠ Les vis se comptaient, et la portée se lisait, sur les rangs que le générateur avait posés.
 * Une panne effacée gardait les siennes à la commande, et le plan disait la tôle tenue tous les
 * 1,7 m là où il y en avait 3,4.
 */

/**
 * Écart admis entre le nu de la tôle et la semelle qui doit la recevoir (mm). Large : un profil
 * plus haut ou plus mince la cale, il ne cesse pas de la porter. Au-delà, la pièce n'est plus derrière elle.
 */
const PRES_DE_LA_TOLE = 100;

type Pan = Pick<PanneauEnveloppe, 'nature' | 'origine' | 'pose' | 'ondes' | 'normale' | 'largeur' | 'haut'>;

export function appuisDesToles(p: ProjectParams, pan: Pan, members: readonly Member[]): AppuiDePan[] {
  const role = pan.nature === 'couverture' ? 'panne' : 'lisse';
  const sommet = Math.max(...pan.haut.map(([, v]) => v));
  const dansLePan = (q: Vec3): { s: number; v: number; n: number } => {
    const d = sub(q, pan.origine);
    return { s: dot(d, pan.pose), v: dot(d, pan.ondes), n: dot(d, pan.normale) };
  };
  // La première et la dernière file, vues du pan : de là jusqu'à l'angle, la tôle recouvre le mur voisin.
  const premiere = -dot(pan.origine, pan.pose);
  const derniere = premiere + (Math.abs(pan.pose.x) > 0.5 ? buildingLength(p.grid) : p.grid.span);

  const pieces = members
    .filter((m) => m.role === role)
    .flatMap((m) => {
      const [a, b] = [dansLePan(m.start), dansLePan(m.end)];
      const nu = getProfile(m.profileId).h / 2;
      if (Math.max(Math.abs(a.n + nu), Math.abs(b.n + nu)) > PRES_DE_LA_TOLE) return [];
      const [s0, s1] = [Math.min(a.s, b.s), Math.max(a.s, b.s)];
      const v = (a.v + b.v) / 2;
      // ⚠ Au-delà de ses rives, le pan n'a pas de tôle à poser : la lisse descendue sous le sol sortait de la planche.
      if (v < -1 || v > sommet + 1 || s1 < 1 || s0 > pan.largeur - 1) return [];
      return [{ v, s0: s0 < premiere + 1 ? 0 : s0, s1: s1 > derniere - 1 ? pan.largeur : s1 }];
    })
    .filter((x) => x.s1 - x.s0 > 1)
    .sort((x, y) => x.s0 - y.s0);

  const out: { v: number; s0: number; s1: number }[] = [];
  for (const x of pieces) {
    const suite = out.find((y) => Math.abs(y.v - x.v) < 1 && Math.abs(y.s1 - x.s0) < 1);
    if (suite) suite.s1 = x.s1;
    else out.push(x);
  }
  return out.sort((x, y) => x.v - y.v || x.s0 - y.s0);
}
