import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { semellesDerrierePlatine } from '../../geometry/holes';
import type { Member } from '../../geometry/member';
import { contourDuRaidisseur, profondeurDeRaidissage, raidisseurDuPoteau } from '../../geometry/raidisseur';
import { EX, normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { teteFermee } from '../../model/teteDePoteau';
import { genou, type Genou, type PlatDeTete } from '../genou';
import type { Plate } from '../types';
import { rectangle, surLAxe } from './geom';

/**
 * CE QUI RAIDIT LE POTEAU AU GENOU, dans le prolongement des semelles de la traverse et de
 * son jarret : un plat qui le ferme en tête, une paire de tôles de part et d'autre de l'âme
 * en pied de genou.
 *
 * ⚠ SteelPlan ne savait pas les poser. Son calcul le disait en une ligne —
 * « raidisseurs éventuels » — et le plan du poteau partait sans eux, alors que
 * l'âme nue d'un IPE 400 s'écrase sous le jarret d'un portique de 20 m. Le
 * charpentier les ajoutait à la main, hors nomenclature et hors devis.
 *
 * ⚠ En tête, c'étaient deux autres raidisseurs, soudés huit millimètres sous une coupe
 * laissée ouverte. La première panne s'y pose : son échantignolle n'avait sous elle que la
 * tranche de l'âme. Le plat est dans le plan du toit, il la porte tout entière.
 *
 * Les raidisseurs du bas PROLONGENT la semelle qui leur pousse dessus : horizontaux sous un
 * jarret, dont la semelle n'a pas d'inclinaison utile à prolonger, ils suivent la pente de la
 * traverse quand il n'y en a pas.
 */
export function raidisseursDePoteaux(p: ProjectParams, members: readonly Member[], plates: Plate[]): void {
  const { bas } = p.connections.raidisseurs;
  if (!bas && !teteFermee(p)) return;

  for (const po of members.filter((m) => m.role === 'poteau')) {
    const profil = getProfile(po.profileId);
    const traverse = members.find((m) => m.role === 'traverse' && surLAxe(po.end, m, 2));
    if (profil.shape !== 'I' || !traverse) continue;
    const autreBout = Math.hypot(traverse.start.y - po.end.y, traverse.start.z - po.end.z) < 2 ? traverse.end : traverse.start;
    const d = normalize(sub(autreBout, po.end));
    const g = genou(p, po.end, d, po.profileId, traverse.profileId, p.frame.haunch.enabled);
    if (g.platDeTete) fermer(plates, p, po, profil, g.platDeTete);
    if (bas) poser(plates, p, po, profil, niveauBas(po, traverse, d, g));
  }
}

/** Le plat de tête, sur toute la section du poteau. */
function fermer(plates: Plate[], p: ProjectParams, po: Member, profil: IProfile, plat: PlatDeTete): void {
  plates.push({
    id: `${po.id}-PF`,
    kind: 'plat-tete',
    grade: po.grade,
    thickness: p.connections.raidisseurs.epaisseur,
    outline: rectangle(profil.b, plat.longueur),
    holes: [],
    pairedWith: null,
    porteur: po.id,
    origin: plat.centre,
    u: EX,
    v: plat.sens,
    mark: '',
    position: `plat de fermeture en tête — ${po.position}`,
  });
}

interface Niveau {
  /** Où le plan moyen du raidisseur coupe l'axe du poteau. */
  readonly centre: Vec3;
  /** Direction de la tôle, d'une semelle du poteau à l'autre (unitaire). */
  readonly sens: Vec3;
  readonly position: string;
}

/** Là où arrive la semelle basse : celle du jarret, ou de la traverse qui n'en a pas. */
function niveauBas(po: Member, traverse: Member, d: Vec3, g: Genou): Niveau {
  const tr = getProfile(traverse.profileId);
  const tf = tr.shape === 'I' || tr.shape === 'U' ? tr.tf : tr.h / 10;
  const cosA = Math.max(0.2, Math.hypot(d.x, d.y));
  const jarret = semellesDerrierePlatine(tr.h, tf, cosA, g.platine.hauteurUtile)[2];
  const zHaut = g.platine.zGrille + g.platine.hauteurUtile / 2;
  return jarret
    ? {
        centre: v3(po.end.x, po.end.y, zHaut - (jarret[0] + jarret[1]) / 2),
        sens: v3(0, 1, 0),
        position: `raidisseur au droit du jarret — ${po.position}`,
      }
    : {
        centre: v3(po.end.x, po.end.y, po.end.z - (tr.h - tf) / 2 / cosA),
        sens: d,
        position: `raidisseur au droit de la semelle basse — ${po.position}`,
      };
}

function poser(plates: Plate[], p: ProjectParams, po: Member, profil: IProfile, n: Niveau): void {
  const r = raidisseurDuPoteau(profil, p.connections.raidisseurs.epaisseur, po.grade);
  const cos = Math.max(0.2, Math.abs(n.sens.y));
  // Inclinée, la tôle est plus longue — moins ce que ses chants d'équerre laissent
  // aux semelles, verticales, dans son épaisseur. Au millimètre inférieur, comme on
  // la découpe.
  const longueur = Math.floor(profondeurDeRaidissage(profil) / cos - r.epaisseur * Math.sqrt(1 / (cos * cos) - 1) + 1e-6);
  const outline = contourDuRaidisseur(r, longueur);
  for (const [cote, sx] of [
    ['a', 1],
    ['b', -1],
  ] as const) {
    plates.push({
      id: `${po.id}-RDB${cote}`,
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
