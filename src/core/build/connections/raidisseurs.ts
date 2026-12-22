import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { semellesDerrierePlatine } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { contourDuRaidisseur, profondeurDeRaidissage, raidisseurDuPoteau } from '../../geometry/raidisseur';
import { add, dot, scale, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { genou } from '../genou';
import type { Plate } from '../types';
import { axeDuPoteau, epaisseurDeTole, lelongDe, sousJarretAuBout, traverseDuPoteau, type JarretsParTraverse, type TraverseDuPoteau } from './liaisons';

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

export function raidisseursDePoteaux(p: ProjectParams, members: readonly Member[], jarrets: JarretsParTraverse, plates: Plate[]): void {
  const r = p.connections.raidisseurs;
  if (!r.haut && !r.bas) return;
  const traverses = members.filter((m) => m.role === 'traverse');

  for (const po of members.filter((m) => m.role === 'poteau')) {
    const profil = getProfile(po.profileId);
    const t = traverseDuPoteau(po, traverses);
    if (profil.shape !== 'I' || !t) continue;
    for (const n of niveaux(p, po, t, sousJarretAuBout(jarrets, t.traverse, po.end))) {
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
function niveaux(p: ProjectParams, po: Member, t: TraverseDuPoteau, sousJarret: number): Niveau[] {
  const { haut, bas, epaisseur } = p.connections.raidisseurs;
  const ep = p.connections.rafterToColumn;
  const tr = getProfile(t.traverse.profileId);
  const tf = tr.shape === 'I' || tr.shape === 'U' ? tr.tf : tr.h / 10;
  const c = axeDuPoteau(po);
  const g = genou(p, po.end, t.vers, po.profileId, t.traverse.profileId, sousJarret, {
    epaisseur: epaisseurDeTole(p, `${po.id}-PLA`, ep.thickness),
    axePoteau: c,
  });
  const cosA = Math.max(0.2, dot(t.vers, g.vers));
  // Tout se compte le long du poteau, depuis son point de travail.
  const surLePoteau = (k: number): Vec3 => add(po.end, scale(c, k));
  const out: Niveau[] = [];

  if (haut) {
    // Sous la coupe de tête, sans jamais approcher les boulons de la première rangée.
    const cle = (0.75 * ep.bolt.d) / Math.cos(Math.PI / 6) + 2;
    const retrait = Math.max(0, Math.min(RETRAIT_EN_TETE, ep.edgeDistance - cle - epaisseur));
    const profondeur = Math.max(tf / 2, epaisseur / 2 + retrait);
    out.push({
      cle: 'H',
      centre: surLePoteau((tr.h / 2 - profondeur) / cosA),
      sens: t.vers,
      position: `raidisseur en tête — ${po.position}`,
    });
  }
  if (bas) {
    const semelles = semellesDerrierePlatine(tr.h, tf, cosA, g.platine.hauteurUtile);
    const jarret = semelles[2];
    const dessus = lelongDe(g.platine.grille, po.end, c) + g.platine.hauteurUtile / 2;
    out.push(
      jarret
        ? {
            cle: 'B',
            centre: surLePoteau(dessus - (jarret[0] + jarret[1]) / 2),
            // D'une semelle à l'autre, d'équerre au poteau — toujours dans le même
            // sens, pour que les deux poteaux d'un portique aient les mêmes tôles.
            sens: memberFrame(po).az,
            position: `raidisseur au droit du jarret — ${po.position}`,
          }
        : {
            cle: 'B',
            centre: surLePoteau(-(tr.h - tf) / 2 / cosA),
            sens: t.vers,
            position: `raidisseur au droit de la semelle basse — ${po.position}`,
          },
    );
  }
  return out;
}

function poser(plates: Plate[], p: ProjectParams, po: Member, profil: IProfile, n: Niveau): void {
  const r = raidisseurDuPoteau(profil, p.connections.raidisseurs.epaisseur, po.grade);
  const f = memberFrame(po);
  // ⚠ Borné à 1 : un cosinus arrondi au-dessus donnait la racine d'un nombre négatif.
  const cos = Math.min(1, Math.max(0.2, Math.abs(dot(n.sens, f.az))));
  // Inclinée, la tôle est plus longue — moins ce que ses chants d'équerre laissent
  // aux semelles, verticales, dans son épaisseur. Au millimètre inférieur, comme on
  // la découpe : à faible pente, celle de tête et celle du jarret sont la même pièce.
  const longueur = Math.floor(profondeurDeRaidissage(profil) / cos - r.epaisseur * Math.sqrt(1 / (cos * cos) - 1) + 1e-6);
  const outline = contourDuRaidisseur(r, longueur);
  // Le côté « a » est celui des x positifs, quel que soit le sens du repère du poteau.
  const largeur = f.ay.x >= -1e-9 ? f.ay : scale(f.ay, -1);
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
      origin: add(n.centre, scale(largeur, sx * (profil.tw / 2 + r.largeur / 2))),
      u: scale(largeur, sx),
      // Même face visible des deux côtés : la tôle de gauche est celle de droite, tournée.
      v: scale(n.sens, sx),
      mark: '',
      position: n.position,
    });
  }
}
