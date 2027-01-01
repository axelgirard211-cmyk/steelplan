import { getProfile } from '../catalog/index';
import type { SteelGradeId } from '../catalog/types';
import { sortant, type Bout } from '../geometry/coupeDAbout';
import { memberFrame, type Member } from '../geometry/member';
import { contourDuRaidisseur, profondeurDeRaidissage, raidisseurDuPoteau } from '../geometry/raidisseur';
import { add, dot, scale, sub, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { buildProject } from '../build/buildProject';
import { longueurAxe, plateFrame, rectangle } from '../build/connections/geom';
import type { Plate, StructuralModel } from '../build/types';
import { boutVisible } from './barres';
import { Carnet } from './carnet';
import { etirer } from './mouvoir';
import type { Creation } from './recopie';
import { ancrer } from './toles';

/**
 * TÔLES D'ASSEMBLAGE posées d'un geste : ce que l'on tracerait autrement point par
 * point, aux dimensions du profil que l'on a sous la main.
 */

/** Une paire de raidisseurs en travers d'une barre en I, à l'abscisse `s` ; `null` si elle ne s'y prête pas. */
export function raidir(p: ProjectParams, b: Member, s: number, epaisseur: number, nuance: SteelGradeId): Creation | null {
  const profil = getProfile(b.profileId);
  const l = longueurAxe(b);
  if (profil.shape !== 'I' || s < epaisseur / 2 || s > l - epaisseur / 2) return null;
  const f = memberFrame(b);
  const r = raidisseurDuPoteau(profil, epaisseur, nuance);
  const contour = contourDuRaidisseur(r, Math.floor(profondeurDeRaidissage(profil)));
  const c = new Carnet(p);
  const crees = [1, -1].map((cote) =>
    c.toles.ajouter({
      nature: 'raidisseur',
      nuance,
      epaisseur,
      contour,
      trous: [],
      porteur: b.id,
      // Même face visible des deux côtés : la tôle de gauche est celle de droite, tournée.
      ...ancrer(b, add(add(b.start, scale(f.ax, s)), scale(f.ay, cote * (profil.tw / 2 + r.largeur / 2))), scale(f.ay, cote), scale(f.az, cote)),
      libelle: 'raidisseur',
    }),
  );
  return { ...c.rendre(), crees, doubles: 0 };
}

export interface PlatineEnBout {
  readonly epaisseur: number;
  readonly nuance: SteelGradeId;
  readonly largeur: number;
  readonly hauteur: number;
}

/** Dimensions d'usage d'une platine : le profil, et de quoi souder et boulonner autour. */
export function platineUsuelle(b: Member): Pick<PlatineEnBout, 'largeur' | 'hauteur'> {
  const pr = getProfile(b.profileId);
  const arrondi = (v: number): number => Math.ceil(v / 10) * 10;
  return { largeur: arrondi(pr.b + 20), hauteur: arrondi(pr.h + 30) };
}

/**
 * Une platine en bout de barre. La barre se raccourcit de son épaisseur : la face
 * libre de la platine tient la place de l'about, et rien d'autre ne bouge.
 */
export function coiffer(p: ProjectParams, m: StructuralModel, id: string, bout: Bout, t: PlatineEnBout): Creation | null {
  const avant = m.members.find((x) => x.id === id);
  // ⚠ Deux platines au même bout se tiendraient dans le même métal : c'est celle qui y est que l'on change.
  if (!avant || m.plates.some((pl) => pl.porteur === id && ferme(pl, avant, bout))) return null;
  const { ax } = memberFrame(avant);
  const recul = scale(ax, -sortant(bout) * t.epaisseur);
  const q = { ...p, ...etirer(p, m, { pieces: [], bouts: [{ piece: id, bout }] }, recul) };
  const b = buildProject(q).members.find((x) => x.id === id);
  if (!b) return null;
  const f = memberFrame(b);
  // Contre l'about tel qu'il est : tiré, il a pu revenir à son nœud.
  const la = boutVisible(b, bout);
  if (Math.abs(dot(sub(la, add(boutVisible(avant, bout), recul)), ax)) > 0.5) return null;
  const c = new Carnet(q);
  const u: Vec3 = f.ay;
  const tole = c.toles.ajouter({
    nature: 'libre',
    nuance: t.nuance,
    epaisseur: t.epaisseur,
    contour: rectangle(t.largeur, t.hauteur),
    trous: [],
    porteur: id,
    ...ancrer(b, add(la, scale(ax, (sortant(bout) * t.epaisseur) / 2)), u, f.az),
    libelle: 'platine',
  });
  return { ...c.rendre(), crees: [tole], doubles: 0 };
}

/** Cette tôle est-elle plaquée en travers de ce bout de la barre ? */
function ferme(pl: Plate, b: Member, bout: Bout): boolean {
  const { n } = plateFrame(pl);
  return Math.abs(dot(n, memberFrame(b).ax)) > 0.5 && Math.abs(dot(sub(pl.origin, boutVisible(b, bout)), n)) < pl.thickness / 2 + 2;
}
