import { getProfile } from '../../catalog/index';
import { grilleDePlatine, semellesDerrierePlatine } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { add, scale } from '../../math/vec3';
import { holeDiameter } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import type { Plate } from '../types';
import { tronconSuivant } from '../raccord';
import { rectangle } from './geom';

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

export function raccordsDeTraverses(p: ProjectParams, members: readonly Member[], plates: Plate[]): void {
  const sp = p.connections.splice;
  const traverses = new Map(members.filter((m) => m.role === 'traverse').map((m) => [m.id, m]));
  for (const a of traverses.values()) {
    const b = traverses.get(tronconSuivant(a.id) ?? '');
    if (!b) continue;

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
