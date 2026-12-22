import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { semellesDerrierePlatine } from '../../geometry/holes';
import type { Member } from '../../geometry/member';
import { contourDuRaidisseur, profondeurDeRaidissage, raidisseurDuPoteau } from '../../geometry/raidisseur';
import { normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { genou } from '../genou';
import type { Plate } from '../types';
import { surLAxe } from './geom';

/**
 * RAIDISSEURS DU POTEAU AU GENOU : une paire de tôles soudées de part et d'autre
 * de l'âme, dans le prolongement des semelles de la traverse et de son jarret.
 *
 * ⚠ SteelPlan ne savait pas les poser. Son calcul le disait en une ligne —
 * « raidisseurs éventuels » — et le plan du poteau partait sans eux, alors que
 * l'âme nue d'un IPE 400 s'écrase sous le jarret d'un portique de 20 m. Le
 * charpentier les ajoutait à la main, hors nomenclature et hors devis.
 *
 * Chacun PROLONGE la semelle qui lui pousse dessus :
 *  - en tête, et en pied d'un genou sans jarret, il suit la pente de la traverse.
 *    Posé à l'horizontale, il sortait de la tête du poteau côté extérieur, coupée
 *    dans le plan du toit, et butait dans les boulons de la console de débord ;
 *  - sous un jarret, dont la semelle n'a pas d'inclinaison utile à prolonger, il
 *    est horizontal.
 */

/** Retrait visé sous la coupe de tête, pour loger le cordon du dessus (mm). */
const RETRAIT_EN_TETE = 8;

export function raidisseursDePoteaux(p: ProjectParams, members: readonly Member[], plates: Plate[]): void {
  const r = p.connections.raidisseurs;
  if (!r.haut && !r.bas) return;

  for (const po of members.filter((m) => m.role === 'poteau')) {
    const profil = getProfile(po.profileId);
    const traverse = members.find((m) => m.role === 'traverse' && surLAxe(po.end, m, 2));
    if (profil.shape !== 'I' || !traverse) continue;
    for (const n of niveaux(p, po, traverse)) {
      poser(plates, p, po, profil, n);
    }
  }
}

interface Niveau {
  readonly cle: 'H' | 'B';
  /** Où le plan moyen du raidisseur coupe l'axe du poteau. */
  readonly centre: Vec3;
  /** Direction de la tôle, d'une semelle du poteau à l'autre (unitaire). */
  readonly sens: Vec3;
  readonly position: string;
}

/** Les niveaux demandés : là où arrivent les semelles tendue et comprimée. */
function niveaux(p: ProjectParams, po: Member, traverse: Member): Niveau[] {
  const { haut, bas, epaisseur } = p.connections.raidisseurs;
  const ep = p.connections.rafterToColumn;
  const tr = getProfile(traverse.profileId);
  const tf = tr.shape === 'I' || tr.shape === 'U' ? tr.tf : tr.h / 10;
  const autreBout = Math.hypot(traverse.start.y - po.end.y, traverse.start.z - po.end.z) < 2 ? traverse.end : traverse.start;
  const d = normalize(sub(autreBout, po.end));
  const cosA = Math.max(0.2, Math.hypot(d.x, d.y));
  const g = genou(p, po.end, d, po.profileId, traverse.profileId, p.frame.haunch.enabled);
  const out: Niveau[] = [];

  if (haut) {
    // Sous la coupe de tête, sans jamais approcher les boulons de la première rangée.
    const cle = (0.75 * ep.bolt.d) / Math.cos(Math.PI / 6) + 2;
    const retrait = Math.max(0, Math.min(RETRAIT_EN_TETE, ep.edgeDistance - cle - epaisseur));
    const profondeur = Math.max(tf / 2, epaisseur / 2 + retrait);
    out.push({
      cle: 'H',
      centre: v3(po.end.x, po.end.y, po.end.z + (tr.h / 2 - profondeur) / cosA),
      sens: d,
      position: `raidisseur en tête — ${po.position}`,
    });
  }
  if (bas) {
    const semelles = semellesDerrierePlatine(tr.h, tf, cosA, g.platine.hauteurUtile);
    const jarret = semelles[2];
    const zHaut = g.platine.zGrille + g.platine.hauteurUtile / 2;
    out.push(
      jarret
        ? {
            cle: 'B',
            centre: v3(po.end.x, po.end.y, zHaut - (jarret[0] + jarret[1]) / 2),
            sens: v3(0, 1, 0),
            position: `raidisseur au droit du jarret — ${po.position}`,
          }
        : {
            cle: 'B',
            centre: v3(po.end.x, po.end.y, po.end.z - (tr.h - tf) / 2 / cosA),
            sens: d,
            position: `raidisseur au droit de la semelle basse — ${po.position}`,
          },
    );
  }
  return out;
}

function poser(plates: Plate[], p: ProjectParams, po: Member, profil: IProfile, n: Niveau): void {
  const r = raidisseurDuPoteau(profil, p.connections.raidisseurs.epaisseur, po.grade);
  const cos = Math.max(0.2, Math.abs(n.sens.y));
  // Inclinée, la tôle est plus longue — moins ce que ses chants d'équerre laissent
  // aux semelles, verticales, dans son épaisseur. Au millimètre inférieur, comme on
  // la découpe : à faible pente, celle de tête et celle du jarret sont la même pièce.
  const longueur = Math.floor(profondeurDeRaidissage(profil) / cos - r.epaisseur * Math.sqrt(1 / (cos * cos) - 1) + 1e-6);
  const outline = contourDuRaidisseur(r, longueur);
  for (const [cote, sx] of [
    ['a', 1],
    ['b', -1],
  ] as const) {
    plates.push({
      id: `${po.id}-RD${n.cle}${cote}`,
      kind: 'raidisseur',
      grade: po.grade,
      thickness: r.epaisseur,
      outline,
      holes: [],
      pairedWith: null,
      porteur: po.id,
      origin: v3(n.centre.x + sx * (profil.tw / 2 + r.largeur / 2), n.centre.y, n.centre.z),
      u: v3(sx, 0, 0),
      // Même face visible des deux côtés : la tôle de gauche est celle de droite, tournée.
      v: scale(n.sens, sx),
      mark: '',
      position: n.position,
    });
  }
}
