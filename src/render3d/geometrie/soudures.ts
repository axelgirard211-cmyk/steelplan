import { cordonsDAttache } from '../../core/build/connections/chevetres';
import { fenteDuPlat } from '../../core/build/connections/contreventement';
import type { Plate, StructuralModel } from '../../core/build/types';
import { getProfile } from '../../core/catalog/index';
import type { Profile } from '../../core/catalog/types';
import type { Member } from '../../core/geometry/member';
import { bordsSoudes } from '../../core/geometry/raidisseur';
import type { Pt2 } from '../../core/geometry/section';
import type { Weld } from '../../core/geometry/weld';
import { add, cross, distance, dot, normalize, scale, sub, type Vec3 } from '../../core/math/vec3';
import { boutDe, poseDeBarre, sectionDe } from './barre';
import { cordonDeContour, cordonDroit } from './cordon';
import { mm, pente, type Forme, type Pose } from './forme';
import { lireJarret, type Jarret } from './jarret';
import type { Cote } from './region';
import { poseDeTole } from './tole';

/**
 * CORDONS DU MODÈLE — chaque soudure, à la place où l'atelier la dépose.
 *
 * ⚠ Un assemblage se lit à ses boulons OU à ses soudures. Le modèle porte cent
 * mètres de cordon : sans eux, une platine paraît simplement posée contre l'about
 * de la poutre, et rien ne dit ce qui l'y tient.
 *
 * La géométrie n'est pas inventée : chaque cordon est reconstruit depuis les
 * pièces qu'il assemble, à la gorge que porte la nomenclature de soudure.
 */
export interface Cordon extends Forme {
  /** Soudures du modèle que ce cordon montre. */
  readonly soudures: readonly string[];
  /** Pièces assemblées : le cordon disparaît quand elles sont toutes masquées. */
  readonly entre: readonly [string, string];
}

/** Rapport entre le côté du triangle du cordon et sa gorge : côté = a·√2. */
const COTE_SUR_GORGE = Math.SQRT2;

/**
 * Côté du bourrelet visible (mm). ⚠ Une soudure de pleine pénétration est DANS
 * l'épaisseur du métal, pas dessus : sa gorge vaut celle de la semelle, et la
 * dessiner en cordon d'angle poserait un bourrelet de vingt millimètres.
 */
const cote = (w: Weld): number =>
  w.type === 'bout-a-bout' ? Math.min(6, 0.4 * w.throat) : w.throat * COTE_SUR_GORGE;

export function cordonsDe(model: Pick<StructuralModel, 'members' | 'plates' | 'haunches' | 'welds'>): Cordon[] {
  const barres = new Map(model.members.map((m) => [m.id, m]));
  const toles = new Map(model.plates.map((pl) => [pl.id, pl]));
  const jarrets = new Map(model.haunches.map((h) => [h.id, h]));

  // Semelles et âme d'une même platine : un seul tour, dont la jambe varie.
  const paires = new Map<string, Weld[]>();
  for (const w of model.welds) {
    if (w.throat <= 0) continue;
    const cle = w.between.join(' ');
    const l = paires.get(cle);
    if (l) l.push(w);
    else paires.set(cle, [w]);
  }

  return [...paires.values()].flatMap((soudures): Cordon[] => {
    const w = soudures[0] as Weld;
    const [a, b] = w.between;
    const barre = barres.get(a) ?? barres.get(b);
    const tole = toles.get(a) ?? toles.get(b);
    const h = jarrets.get(a) ?? jarrets.get(b);
    const rendre = (formes: readonly Forme[], de: readonly Weld[] = soudures): Cordon[] =>
      formes.map((f) => ({ ...f, soudures: de.map((x) => x.id), entre: w.between }));

    if (h) {
      const j = lireJarret(h);
      if (!j) return [];
      return rendre(tole ? [racineDeJarret(j, cote(w))] : sousTraverse(j, h.profileId, cote(w)));
    }
    const bord = [toles.get(b), toles.get(a)].find((x) => x?.kind === 'gousset-cv' || x?.kind === 'gousset-tete');
    if (bord) return rendre(bordDeGousset(bord, cote(w)));
    if (barre && tole?.kind === 'attache-lisse') return rendre(platRapporte(tole, barre, cote(w)));
    if (tole?.kind === 'raidisseur') return rendre(bordsDeRaidisseur(tole, soudures));
    if (barre && tole?.kind === 'plat-tube') {
      return soudures.flatMap((x) => rendre([...levreDeFente(tole, barre, x)], [x]));
    }
    if (barre && tole) return rendre([tourDeSection(barre, tole, soudures)]);
    const [piece, porteur] = [barres.get(b), barres.get(a)];
    return piece && porteur ? rendre(piedDEquerre(piece, cote(w))) : [];
  });
}

/* ------------------------------------------------------------------ */
/* Traits droits                                                       */
/* ------------------------------------------------------------------ */

/**
 * Cordon au pied du segment p0 → p1 : `dehors` court sur la pièce porteuse,
 * `monte` s'en éloigne le long de la paroi.
 */
function trait(p0: Vec3, p1: Vec3, dehors: Vec3, monte: Vec3, c: number): Forme[] {
  const l = distance(p0, p1);
  if (l < 1) return [];
  const x = scale(sub(p1, p0), 1 / l);
  // La paroi n'est pas toujours d'équerre sur le trait : on n'en garde que ce
  // qui l'est, sans quoi le cordon se coucherait.
  const z0 = normalize(sub(monte, scale(x, dot(monte, x))));
  // Les deux jambes sont égales : les échanger garde le repère direct.
  const [y, z] = dot(cross(x, dehors), z0) > 0 ? [dehors, z0] : [z0, dehors];
  return [{ cle: `c|${mm(l)}|${mm(c)}`, tailler: () => cordonDroit(l, c), pose: { x, y, z, o: p0 } }];
}

/** Deux cordons de part et d'autre d'une paroi d'épaisseur 2·`demi`. */
function deuxCordons(p0: Vec3, p1: Vec3, lateral: Vec3, demi: number, monte: Vec3, c: number): Forme[] {
  return [1, -1].flatMap((signe) => {
    const decal = scale(lateral, signe * demi);
    return trait(add(p0, decal), add(p1, decal), scale(lateral, signe), monte, c);
  });
}

/** Gousset soudé par un BORD — sur une âme, sous une semelle ou sous une platine. */
function bordDeGousset(pl: Plate, c: number): Forme[] {
  const { x: n, y: u, z: w } = poseDeTole(pl);
  const ys = pl.outline.filter((q) => Math.abs(q.z) < 0.5).map((q) => q.y);
  if (ys.length === 0) return [];
  const p0 = add(pl.origin, scale(u, Math.min(...ys)));
  const p1 = add(pl.origin, scale(u, Math.max(...ys)));
  return deuxCordons(p0, p1, n, pl.thickness / 2, w, c);
}

/** Raidisseur de poteau : trois bords soudés, des deux côtés de la tôle. */
function bordsDeRaidisseur(pl: Plate, soudures: readonly Weld[]): Forme[] {
  const { x: n, y: u, z: v } = poseDeTole(pl);
  const le = (q: Pt2): Vec3 => add(pl.origin, add(scale(u, q.y), scale(v, q.z)));
  return bordsSoudes(pl.outline).flatMap((b) => {
    const w = soudures.find((x) => x.id.endsWith(b.sur === 'semelle' ? '-SS' : '-SA')) ?? (soudures[0] as Weld);
    // Vers l'intérieur de la tôle, d'équerre sur le bord soudé.
    const dedans = b.sur === 'semelle' ? scale(v, b.a.z < 0 ? 1 : -1) : u;
    return deuxCordons(le(b.a), le(b.b), n, pl.thickness / 2, dedans, cote(w));
  });
}

/** Plat d'attache de chevêtre : à recouvrement sur la semelle du montant. */
function platRapporte(pl: Plate, montant: Member, c: number): Forme[] {
  const { x: n } = poseDeTole(pl);
  const vers = Math.sign(dot(n, { ...sub(montant.start, pl.origin), z: 0 })) || 1;
  return cordonsDAttache(pl, montant).aretes.flatMap((ar) => trait(ar.a, ar.b, ar.dehors, scale(n, -vers), c));
}

/** Plat d'about de tube : sur chaque lèvre de la fente, des deux côtés du plat. */
function levreDeFente(pl: Plate, tube: Member, w: Weld): Forme[] {
  const { x: n, y: u, z: v } = poseDeTole(pl);
  const fond = Math.max(...pl.outline.map((q) => q.y));
  const engage = fenteDuPlat(tube, pl).longueur;
  const signe = w.id.endsWith('2') ? -1 : 1;
  const levre = scale(v, signe * (getProfile(tube.profileId).h / 2));
  const le = (y: number): Vec3 => add(add(pl.origin, scale(u, y)), levre);
  return deuxCordons(le(fond - engage), le(fond), n, pl.thickness / 2, scale(v, signe), cote(w));
}

/** Échantignolle ou équerre sur son porteur : l'aile dressée, soudée par son chant. */
function piedDEquerre(piece: Member, c: number): Forme[] {
  const profil = getProfile(piece.profileId);
  if (profil.shape !== 'L') return [];
  const pose = poseDeBarre(piece);
  // L'aile dressée est à y = −cy (dos) … −cy + t, son chant en z = a − cz.
  const y = (-profil.cy + profil.t / 2) * (piece.mirrored ? -1 : 1);
  const pied = add(piece.start, add(scale(pose.y, y), scale(pose.z, profil.a - profil.cz)));
  const bout = add(pied, sub(piece.end, piece.start));
  return deuxCordons(pied, bout, pose.y, profil.t / 2, scale(pose.z, -1), c);
}

/** Jarret sous la traverse : deux cordons le long de son âme. */
function sousTraverse(j: Jarret, profileId: string, c: number): Forme[] {
  const p = getProfile(profileId);
  if (p.shape !== 'I') return [];
  const { x, y, z, o } = j.pose;
  const point = (h: number): Vec3 => add(o, add(scale(x, j.fin.x + j.fin.pz * h), scale(z, h)));
  // De la racine jusqu'à la semelle du jarret, qui ferme l'angle à la pointe.
  return deuxCordons(point(j.hauteur), point(p.tf), y, p.tw / 2, scale(z, -1), c);
}

/* ------------------------------------------------------------------ */
/* Tours de section                                                    */
/* ------------------------------------------------------------------ */

/** Racine du jarret contre sa platine : la section en T, sauf son sommet. */
function racineDeJarret(j: Jarret, c: number): Forme {
  const cotes = j.section.exterieur;
  // Le dessus du T n'est pas à souder : c'est là que le tour s'ouvre.
  const dessus = cotes.findIndex((k) => k.a.z > j.hauteur - 1e-6 && k.b.z > j.hauteur - 1e-6);
  const tour = [...cotes.slice(dessus + 1), ...cotes.slice(0, dessus)];
  return {
    cle: `cj|${j.cle}|${mm(c)}`,
    tailler: () => cordonDeContour(tour, j.debut, -1, () => c, false),
    pose: j.pose,
  };
}

/** Barre sur sa platine : le tour complet, semelles et âme à leur gorge. */
function tourDeSection(m: Member, pl: Plate, soudures: readonly Weld[]): Forme {
  // De quel about la tôle est-elle solidaire ? Celui dont elle est le plus près.
  const sens = distance(pl.origin, m.start) <= distance(pl.origin, m.end) ? -1 : 1;
  const pose: Pose = poseDeBarre(m);
  const bout = boutDe(pose, sens < 0 ? m.cutStart : m.cutEnd);
  // La semelle est toujours plus épaisse que l'âme : sa gorge est la plus forte.
  const ranges = [...soudures].sort((x, y) => y.throat - x.throat);
  const semelle = cote(ranges[0] as Weld);
  const ame = cote(ranges[ranges.length - 1] as Weld);
  const profil = getProfile(m.profileId);
  const jambe = (k: Cote): number => (surLAme(profil, k) ? ame : semelle);
  return {
    cle: `cs|${m.profileId}|${m.mirrored ? 'm' : ''}|${sens}|${mm(bout.x)},${pente(bout.py)},${pente(bout.pz)}|${mm(semelle)}|${mm(ame)}`,
    tailler: () => cordonDeContour(sectionDe(m.profileId, m.mirrored).exterieur, bout, sens, jambe, true),
    pose,
  };
}

function surLAme(p: Profile, k: Cote): boolean {
  if (p.shape !== 'I' && p.shape !== 'U') return false;
  return Math.max(Math.abs(k.a.z), Math.abs(k.b.z)) < p.h / 2 - p.tf - 0.5;
}
