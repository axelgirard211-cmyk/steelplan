import { getProfile } from '../../catalog/index';
import { grilleDePlatine, semellesDerrierePlatine } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { add, distance, dot, scale } from '../../math/vec3';
import { holeDiameter } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import type { Plate } from '../types';
import { rectangle } from './geom';
import { aboutScie } from './liaisons';

/**
 * JOINTS DE TRAVERSES — deux platines d'about soudées aux abouts des deux tronçons, boulonnées
 * l'une sur l'autre. C'est le détail du faîtage, d'équerre : aucune des deux barres n'est percée.
 *
 * ⚠ Deux éclisses boulonnées sur l'âme tenaient lieu de joint. Rien ne traversait les semelles,
 * qui portent l'essentiel du moment : la continuité qu'elles annonçaient n'existait pas.
 */

/** Dimensions de la platine d'un joint : elle affleure le dessus de la traverse et déborde dessous. */
export function dimensionsPlatineDeRaccord(p: ProjectParams, profilTraverse: string): { largeur: number; hauteur: number } {
  const { b, h } = getProfile(profilTraverse);
  const { overhang } = p.connections.splice;
  return { largeur: b + 2 * overhang, hauteur: Math.ceil(h + overhang) };
}

/** Semelles derrière la platine, en distances depuis le dessus : le calcul du joint lit les mêmes. */
export function semellesDuRaccord(profilTraverse: string): [number, number][] {
  const tr = getProfile(profilTraverse);
  return tr.shape === 'I' ? semellesDerrierePlatine(tr.h, tr.tf, 1, tr.h) : [];
}

/** Deux tronçons poursuivent la même direction, à un demi-degré près. */
const DROIT_DEVANT = 0.99996;

/**
 * Les tronçons qui se suivent bout à bout : le second repart d'où le premier s'arrête.
 *
 * ⚠ Lus sur les pièces, et non sur leurs noms : une traverse recopiée n'a pas celui que le
 * générateur lui aurait donné, et perdait son joint. Les deux traverses d'un toit presque plat
 * se suivent elles aussi, au demi-degré près — mais l'une monte et l'autre descend.
 */
export function tronconsQuiSeSuivent(p: ProjectParams, members: readonly Member[]): readonly (readonly [Member, Member])[] {
  if (!p.connections.splice.enabled) return [];
  const traverses = members.filter((m) => m.role === 'traverse');
  const monte = (m: Member): number => Math.sign(m.end.z - m.start.z);
  return traverses.flatMap((a) => {
    if (aboutScie(p, a.id, 'end')) return [];
    const b = traverses.find(
      (m) => m !== a && distance(a.end, m.start) < 1 && dot(memberFrame(a).ax, memberFrame(m).ax) > DROIT_DEVANT && monte(a) === monte(m) && !aboutScie(p, m.id, 'start'),
    );
    return b ? [[a, b] as const] : [];
  });
}

export function raccordsDeTraverses(p: ProjectParams, members: readonly Member[], plates: Plate[]): void {
  const sp = p.connections.splice;
  for (const [a, b] of tronconsQuiSeSuivent(p, members)) {
    const h = getProfile(a.profileId).h;
    const { largeur, hauteur } = dimensionsPlatineDeRaccord(p, a.profileId);
    // La grille se compte depuis le dessus, dans la hauteur de la traverse ; la tôle descend plus bas.
    const decalage = (hauteur - h) / 2;
    const holes = grilleDePlatine({ ...sp, hauteurUtile: h, semelles: semellesDuRaccord(a.profileId) }).map((q) => ({
      at: { y: q.y, z: q.z + decalage },
      d: holeDiameter(sp.bolt),
    }));

    for (const [m, autre, vers] of [
      [a, b, -1],
      [b, a, 1],
    ] as const) {
      const f = memberFrame(m);
      plates.push({
        id: `${m.id}-PLR`,
        kind: 'platine-about',
        grade: m.grade,
        thickness: sp.thickness,
        outline: rectangle(largeur, hauteur),
        holes,
        pairedWith: `${autre.id}-PLR`,
        porteur: m.id,
        // À une demi-épaisseur du joint, sur le tronçon qui la porte.
        origin: add(a.end, add(scale(f.ax, (vers * sp.thickness) / 2), scale(f.az, h / 2 - hauteur / 2))),
        u: f.ay,
        v: f.az,
        mark: '',
        position: `platine de joint — ${m.position}`,
      });
    }
  }
}
