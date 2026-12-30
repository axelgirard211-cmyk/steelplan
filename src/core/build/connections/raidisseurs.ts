import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { semellesDerrierePlatine } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { contourDuRaidisseur, profondeurDeRaidissage, raidisseurDuPoteau } from '../../geometry/raidisseur';
import { add, dot, scale, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { teteFermee } from '../../model/teteDePoteau';
import { genou, type Genou, type PlatDeTete } from '../genou';
import type { Plate } from '../types';
import { rectangle } from './geom';
import { axeDuPoteau, lelongDe, reglagesDuGenou, sousJarretAuBout, traverseDuPoteau, type JarretsParTraverse, type TraverseDuPoteau } from './liaisons';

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
export function raidisseursDePoteaux(p: ProjectParams, members: readonly Member[], jarrets: JarretsParTraverse, plates: Plate[]): void {
  const { bas } = p.connections.raidisseurs;
  if (!bas && !teteFermee(p)) return;
  const traverses = members.filter((m) => m.role === 'traverse');

  for (const po of members.filter((m) => m.role === 'poteau')) {
    const profil = getProfile(po.profileId);
    const t = traverseDuPoteau(po, traverses);
    if (profil.shape !== 'I' || !t) continue;
    const g = genou(p, po.end, t.vers, po.profileId, t.traverse.profileId, sousJarretAuBout(jarrets, t.traverse, po.end), reglagesDuGenou(p, po));
    if (g.platDeTete) fermer(plates, po, profil, g.platDeTete);
    if (bas) poser(plates, p, po, profil, niveauBas(po, t, g));
  }
}

/** Le plat de tête, sur toute la section du poteau. */
function fermer(plates: Plate[], po: Member, profil: IProfile, plat: PlatDeTete): void {
  plates.push({
    id: `${po.id}-PF`,
    kind: 'plat-tete',
    grade: po.grade,
    thickness: plat.epaisseur,
    outline: rectangle(profil.b, plat.longueur),
    holes: [],
    pairedWith: null,
    porteur: po.id,
    origin: plat.centre,
    u: enTraversDuPoteau(po),
    // Lui aussi toujours dans le même sens, d'un poteau du portique à l'autre.
    v: dot(plat.sens, memberFrame(po).az) >= 0 ? plat.sens : scale(plat.sens, -1),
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
function niveauBas(po: Member, t: TraverseDuPoteau, g: Genou): Niveau {
  const tr = getProfile(t.traverse.profileId);
  const tf = tr.shape === 'I' || tr.shape === 'U' ? tr.tf : tr.h / 10;
  const cosA = Math.max(0.2, dot(t.vers, g.vers));
  const c = axeDuPoteau(po);
  // Tout se compte le long du poteau, depuis son point de travail.
  const surLePoteau = (k: number): Vec3 => add(po.end, scale(c, k));
  const jarret = semellesDerrierePlatine(tr.h, tf, cosA, g.platine.hauteurUtile)[2];
  const dessus = lelongDe(g.platine.grille, po.end, c) + g.platine.hauteurUtile / 2;
  return jarret
    ? {
        centre: surLePoteau(dessus - (jarret[0] + jarret[1]) / 2),
        // D'une semelle à l'autre, d'équerre au poteau — toujours dans le même
        // sens, pour que les deux poteaux d'un portique aient les mêmes tôles.
        sens: memberFrame(po).az,
        position: `raidisseur au droit du jarret — ${po.position}`,
      }
    : {
        centre: surLePoteau(-(tr.h - tf) / 2 / cosA),
        sens: t.vers,
        position: `raidisseur au droit de la semelle basse — ${po.position}`,
      };
}

function poser(plates: Plate[], p: ProjectParams, po: Member, profil: IProfile, n: Niveau): void {
  const r = raidisseurDuPoteau(profil, p.connections.raidisseurs.epaisseur, po.grade);
  const f = memberFrame(po);
  // ⚠ Borné à 1 : un cosinus arrondi au-dessus donnait la racine d'un nombre négatif.
  const cos = Math.min(1, Math.max(0.2, Math.abs(dot(n.sens, f.az))));
  // Inclinée, la tôle est plus longue — moins ce que ses chants d'équerre laissent
  // aux semelles, verticales, dans son épaisseur. Au millimètre inférieur, comme on
  // la découpe.
  const longueur = Math.floor(profondeurDeRaidissage(profil) / cos - r.epaisseur * Math.sqrt(1 / (cos * cos) - 1) + 1e-6);
  const outline = contourDuRaidisseur(r, longueur);
  const largeur = enTraversDuPoteau(po);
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
      origin: add(n.centre, scale(largeur, sx * (profil.tw / 2 + r.largeur / 2))),
      u: scale(largeur, sx),
      // Même face visible des deux côtés : la tôle de gauche est celle de droite, tournée.
      v: scale(n.sens, sx),
      mark: '',
      position: n.position,
    });
  }
}

/** En travers du portique, du côté des x positifs, quel que soit le sens du repère du poteau. */
function enTraversDuPoteau(po: Member): Vec3 {
  const { ay } = memberFrame(po);
  return ay.x >= -1e-9 ? ay : scale(ay, -1);
}
