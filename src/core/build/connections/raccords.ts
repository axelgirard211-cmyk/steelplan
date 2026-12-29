import { getProfile } from '../../catalog/index';
import { grilleDePlatine, semellesDerrierePlatine } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { add, distance, dot, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import type { Plate } from '../types';
import { platineEnRegard, type AboutEnRegard, type AssemblageEnRegard } from './enRegard';
import { aboutScie, seSuivent } from './liaisons';

/**
 * JOINTS DE TRAVERSES — deux platines d'about soudées aux abouts des deux tronçons, boulonnées
 * l'une sur l'autre. C'est le détail du faîtage, d'équerre : aucune des deux barres n'est percée.
 *
 * ⚠ Deux éclisses boulonnées sur l'âme tenaient lieu de joint. Rien ne traversait les semelles,
 * qui portent l'essentiel du moment : la continuité qu'elles annonçaient n'existait pas.
 */

/** Semelles derrière la platine, en distances depuis le dessus : le calcul du joint lit les mêmes. */
export function semellesDuRaccord(profilTraverse: string): [number, number][] {
  const tr = getProfile(profilTraverse);
  return tr.shape === 'I' ? semellesDerrierePlatine(tr.h, tr.tf, 1, tr.h) : [];
}

/** Écart admis entre les dessus, les plans et les abouts de deux tronçons boulonnés (mm). */
const AU_JOINT = 2;

/**
 * Les tronçons boulonnés bout à bout : le second repart d'où le premier s'arrête, leurs dessus
 * affleurant — deux profils différents s'alignent sous la même toiture, pas sur leur axe.
 *
 * ⚠ Lus sur les pièces, et non sur leurs noms : une traverse recopiée n'a pas celui que le
 * générateur lui aurait donné, et perdait son joint.
 */
export function tronconsQuiSeSuivent(p: ProjectParams, members: readonly Member[]): readonly (readonly [AboutEnRegard, AboutEnRegard])[] {
  if (!p.connections.splice.enabled) return [];
  const traverses = members.filter((m) => m.role === 'traverse');
  return traverses.flatMap((a) => {
    if (aboutScie(p, a.id, 'end')) return [];
    const n = normalize(a.cutEnd.normal);
    const b = traverses.find(
      (m) =>
        m !== a &&
        distance(a.end, m.start) <= AU_JOINT + Math.abs(getProfile(a.profileId).h - getProfile(m.profileId).h) &&
        seSuivent(a, m) &&
        !aboutScie(p, m.id, 'start') &&
        Math.abs(dot(sub(m.start, a.end), n)) <= AU_JOINT &&
        distance(dessusAuJoint({ traverse: a, bout: 'end' }, a.end, n), dessusAuJoint({ traverse: m, bout: 'start' }, a.end, n)) <= AU_JOINT,
    );
    return b ? [[{ traverse: a, bout: 'end' }, { traverse: b, bout: 'start' }] as const] : [];
  });
}

/** Où le dessus d'une traverse perce le plan du joint, passant par `o` et de normale `n`. */
function dessusAuJoint({ traverse, bout }: AboutEnRegard, o: Vec3, n: Vec3): Vec3 {
  const { ax, az } = memberFrame(traverse);
  const q = add(traverse[bout], scale(az, ((az.z >= 0 ? 1 : -1) * getProfile(traverse.profileId).h) / 2));
  return add(q, scale(ax, dot(sub(o, q), n) / dot(ax, n)));
}

export function raccordsDeTraverses(p: ProjectParams, members: readonly Member[], plates: Plate[]): void {
  const sp = p.connections.splice;
  const joint: AssemblageEnRegard = {
    suffixe: '-PLR',
    nom: 'platine de joint',
    reglages: sp,
    grille: (profil) => grilleDePlatine({ ...sp, hauteurUtile: getProfile(profil).h, semelles: semellesDuRaccord(profil) }),
  };
  // Le joint se place où aucun jarret ne va : rien à couvrir sous la traverse.
  for (const [a, b] of tronconsQuiSeSuivent(p, members)) plates.push(...[platineEnRegard(p, joint, a, b, new Map()), platineEnRegard(p, joint, b, a, new Map())].map(teteEnHaut));
}

/**
 * À quel autre tronçon chaque tronçon est boulonné, lu sur les platines que le bâtiment porte.
 *
 * ⚠ Et non sur leurs noms : une traverse recopiée à la main s'assemble comme les autres.
 */
export function tronconsBoulonnes(plates: readonly Plate[]): ReadonlyMap<string, string> {
  const porteurs = new Map(plates.map((pl) => [pl.id, pl.porteur]));
  return new Map(
    plates.flatMap((pl): [string, string][] => {
      const suite = pl.id.endsWith('-PLR') && pl.pairedWith !== null ? porteurs.get(pl.pairedWith) : null;
      return pl.porteur && suite ? [[pl.porteur, suite]] : [];
    }),
  );
}

/** La même tôle, sa tête en haut : les deux platines d'un joint se tracent alors sur le même gabarit. */
const teteEnHaut = (pl: Plate): Plate => (pl.v.z >= 0 ? pl : { ...pl, v: scale(pl.v, -1), holes: pl.holes.map((h) => ({ ...h, at: { y: h.at.y, z: -h.at.z } })) });
