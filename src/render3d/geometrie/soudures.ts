import { appuiEntre, boutDuCote, ordreDeSoudage, surLaCoupe, type Appui, type PieceSoudee } from '../../core/build/connections/appuis';
import { cordonsDAttache } from '../../core/build/connections/chevetres';
import { fenteDuPlat, traversDeFente } from '../../core/build/connections/contreventement';
import { aSaPlace, brinsAPlat, brinsDAttache } from '../../core/build/connections/soudures';
import type { Plate, StructuralModel } from '../../core/build/types';
import { getProfile } from '../../core/catalog/index';
import type { Profile } from '../../core/catalog/types';
import type { Bout } from '../../core/geometry/coupeDAbout';
import { memberFrame, type Member } from '../../core/geometry/member';
import type { Weld } from '../../core/geometry/weld';
import { add, cross, distance, dot, lerp, normalize, scale, sub, v3, type Vec3 } from '../../core/math/vec3';
import { PREFIXE } from '../../core/model/retouches3d';
import { boutDe, poseDeBarre, sectionDe } from './barre';
import { cordonDeContour, cordonDroit } from './cordon';
import { fenetre } from './fenetre';
import { mm, pente, type Forme, type Pose } from './forme';
import { lireJarret, type Jarret } from './jarret';
import type { Cote, Cycle } from './region';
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

  // Semelles et âme d'une même platine : un seul tour, dont la jambe varie. Un
  // cordon ajouté à la main se voit et se prend seul, même entre les deux mêmes pièces.
  const paires = new Map<string, Weld[]>();
  for (const w of model.welds) {
    if (w.throat <= 0) continue;
    const cle = ajoute(w) ? w.id : w.between.join(' ');
    const l = paires.get(cle);
    if (l) l.push(w);
    else paires.set(cle, [w]);
  }

  return [...paires.values()].flatMap((soudures): Cordon[] => {
    const w = soudures[0] as Weld;
    const [a, b] = w.between;
    const rendre = (formes: readonly Forme[], de: readonly Weld[] = soudures): Cordon[] =>
      formes.map((f) => ({ ...f, soudures: de.map((x) => x.id), entre: w.between }));

    // Le générateur pose le jarret sous sa traverse, puis sa racine sur la platine.
    const h = ajoute(w) ? undefined : (jarrets.get(b) ?? (toles.get(b)?.kind === 'platine-about' ? jarrets.get(a) : undefined));
    if (h) {
      const j = lireJarret(h);
      if (!j) return [];
      return rendre(toles.has(a) || toles.has(b) ? [racineDeJarret(j, cote(w))] : sousTraverse(j, h.profileId, w));
    }

    const [sur, pl, piece] = [barres.get(a), toles.get(b), barres.get(b)];
    if (sur && pl && !ajoute(w) && pl.kind !== 'libre' && aSaPlace(pl, sur)) {
      if (pl.kind === 'attache-lisse') return rendre(platRapporte(pl, sur, w));
      if (pl.kind === 'plat-tube') return soudures.flatMap((x) => rendre(levreDeFente(pl, sur, x), [x]));
      if (pl.kind === 'plat-tete') return soudures.flatMap((x) => rendre(sousLePlat(pl, sur, x), [x]));
      if (pl.kind === 'platine-about' || pl.kind === 'platine-pied') return rendre([tourDeSection(sur, boutDuCote(sur, pl.origin), soudures)]);
    }
    // Le plat qui ferme un poteau affleure sa coupe : l'échantignolle y prend comme sur le poteau.
    const hote = sur ?? barres.get(toles.get(a)?.porteur ?? '');
    const enCorniere = piece && hote && (piece.role === 'attache' || piece.role === 'equerre');
    const brins = ajoute(w) ? [] : enCorniere ? brinsDAttache(piece, hote) : pl && sur ? brinsAPlat(pl, sur) : [];
    if (brins.length > 0) return rendre(brins.flatMap((x) => couvrir([x], w)).flatMap((r) => trait(r.a, r.b, r.dehors, r.monte, cote(w))));

    const porteuse: PieceSoudee | undefined = sur ?? toles.get(a) ?? jarrets.get(a);
    const soudee: PieceSoudee | undefined = pl ?? piece;
    if (!porteuse || !soudee) return [];
    const appui = appuiEntre(...ordreDeSoudage(porteuse, soudee));
    return soudures.flatMap((x) => rendre(suivantLAppui(appui, x), [x]));
  });
}

const ajoute = (w: Weld): boolean => w.id.startsWith(PREFIXE.soudure);

/** Un cordon là où deux pièces se touchent, sur la longueur qu'on lui donne. */
function suivantLAppui({ tour, rives, bords }: Appui, w: Weld): Forme[] {
  const c = cote(w);
  if (tour) return [tourDeSection(tour.barre, tour.bout, [w])];
  if (rives.length > 0) return couvrir(rives, w, true).flatMap((r) => trait(r.a, r.b, r.dehors, r.monte, c));
  // Un raidisseur en a deux : un sur les semelles, un le long de l'âme.
  const siens = w.lieu === 'semelles' ? bords.filter((x) => x.sur === 'semelle') : w.lieu === 'ame' ? bords.filter((x) => x.sur === 'ame') : bords;
  return couvrir(siens, w).flatMap((x) => deuxCordons(x.a, x.b, x.lateral, x.demi, x.monte, c, w.type === 'angle' ? [1] : [1, -1]));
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

/** Deux cordons de part et d'autre d'une paroi d'épaisseur 2·`demi` ; un seul, si l'on n'en demande qu'un. */
function deuxCordons(p0: Vec3, p1: Vec3, lateral: Vec3, demi: number, monte: Vec3, c: number, cotes: readonly number[] = [1, -1]): Forme[] {
  return cotes.flatMap((signe) => {
    const decal = scale(lateral, signe * demi);
    return trait(add(p0, decal), add(p1, decal), scale(lateral, signe), monte, c);
  });
}

/**
 * La part de ces lignes que couvre la soudure, de part et d'autre de son point d'amorce :
 * dix centimètres demandés le long d'une tôle d'un mètre n'en montrent que dix.
 */
function couvrir<L extends { readonly a: Vec3; readonly b: Vec3 }>(lignes: readonly L[], w: Weld, ferme = false): L[] {
  const longueurs = lignes.map((l) => distance(l.a, l.b));
  let [centre, ecart, s] = [0, Infinity, 0];
  lignes.forEach((l, i) => {
    const long = longueurs[i] as number;
    const t = long < 1e-9 ? 0 : Math.max(0, Math.min(1, dot(sub(w.at, l.a), sub(l.b, l.a)) / long ** 2));
    const e = distance(lerp(l.a, l.b, t), w.at);
    if (e < ecart - 1e-6) [centre, ecart] = [s + t * long, e];
    s += long;
  });
  return fenetre(longueurs, centre, w.length, ferme).map(({ i, t0, t1 }) => {
    const l = lignes[i] as L;
    return { ...l, a: lerp(l.a, l.b, t0), b: lerp(l.a, l.b, t1) };
  });
}

/** Plat d'attache de chevêtre : à recouvrement sur la semelle du montant. */
function platRapporte(pl: Plate, montant: Member, w: Weld): Forme[] {
  const { x: n } = poseDeTole(pl);
  const vers = Math.sign(dot(n, { ...sub(montant.start, pl.origin), z: 0 })) || 1;
  return cordonsDAttache(pl, montant).aretes.flatMap((ar) => couvrir([ar], w).flatMap(({ a, b, dehors }) => trait(a, b, dehors, scale(n, -vers), cote(w))));
}

/** Plat d'about de tube : sur chaque lèvre de la fente, de l'about jusqu'au fond, des deux côtés du plat. */
function levreDeFente(pl: Plate, tube: Member, w: Weld): Forme[] {
  const { x: n } = poseDeTole(pl);
  const { about, longueur } = fenteDuPlat(tube, pl);
  const vers = scale(traversDeFente(tube, pl), w.id.endsWith('2') ? -1 : 1);
  const bout = surLaCoupe(tube, about === 'origine' ? 'start' : 'end');
  // Dans le plan du plat, même s'il n'est plus tout à fait dans l'axe du tube.
  const a = add(add(bout, scale(n, dot(sub(pl.origin, bout), n))), scale(vers, getProfile(tube.profileId).h / 2));
  const b = add(a, scale(memberFrame(tube).ax, about === 'origine' ? longueur : -longueur));
  return couvrir([{ a, b }], w).flatMap((l) => deuxCordons(l.a, l.b, n, pl.thickness / 2, vers, cote(w)));
}

/** Jarret sous la traverse : deux cordons le long de son âme. */
function sousTraverse(j: Jarret, profileId: string, w: Weld): Forme[] {
  const p = getProfile(profileId);
  if (p.shape !== 'I') return [];
  const { x, y, z, o } = j.pose;
  const point = (h: number): Vec3 => add(o, add(scale(x, j.fin.x + j.fin.pz * h), scale(z, h)));
  // De la racine jusqu'à la semelle du jarret, qui ferme l'angle à la pointe.
  return couvrir([{ a: point(j.hauteur), b: point(p.tf) }], w).flatMap(({ a, b }) => deuxCordons(a, b, y, p.tw / 2, scale(z, -1), cote(w)));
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

/**
 * Barre soudée par un about : le tour de sa section, semelles et âme à leur gorge. Plus
 * court que ce tour, un cordon ajouté à la main n'en couvre qu'une part.
 */
function tourDeSection(m: Member, about: Bout, soudures: readonly Weld[]): Forme {
  // La semelle est toujours plus épaisse que l'âme : sa gorge est la plus forte.
  const ranges = [...soudures].sort((x, y) => y.throat - x.throat);
  const tour = sectionDe(m.profileId, m.mirrored).exterieur;
  const seul = soudures.length === 1 ? (soudures[0] as Weld) : null;
  return surLaSection(m, about, seul ? partDe(tour, poseDeBarre(m), seul, true) : tour, cote(ranges[0] as Weld), cote(ranges[ranges.length - 1] as Weld));
}

/**
 * Plat qui ferme un poteau : par-dessous, de chaque côté de l'âme. ⚠ Il ne déborde pas du
 * profil : dehors, un cordon n'aurait rien où se poser. Le congé compte avec l'âme.
 */
function sousLePlat(pl: Plate, poteau: Member, w: Weld): Forme[] {
  const profil = getProfile(poteau.profileId);
  if (profil.shape !== 'I') return [];
  const sousSemelle = profil.h / 2 - profil.tf;
  const hauteurs = (k: Cote): [number, number] => [Math.abs(k.a.z), Math.abs(k.b.z)];
  const tour = sectionDe(poteau.profileId, poteau.mirrored).exterieur;
  // Compté depuis le dessus d'une semelle : d'un côté de l'âme, la ligne est d'un seul tenant.
  const depart = tour.findIndex((k) => Math.min(...hauteurs(k)) > sousSemelle + 0.5);
  const dedans = [...tour.slice(depart), ...tour.slice(0, depart)].filter(
    (k) => Math.max(...hauteurs(k)) < sousSemelle + 0.5 && Math.min(...hauteurs(k)) < sousSemelle - 0.5 === (w.lieu === 'ame'),
  );
  return (w.type === 'angle' ? [1] : [1, -1]).flatMap((k) => {
    const part = partDe(dedans.filter((x) => k * (x.a.y + x.b.y) > 0), poseDeBarre(poteau), w, false);
    return suites(part).map((ligne) => surLaSection(poteau, boutDuCote(poteau, pl.origin), ligne, cote(w), cote(w)));
  });
}

/** Une ligne coupée là où un côté ne reprend pas au bout du précédent. */
function suites(ligne: Cycle): Cycle[] {
  const out: Cote[][] = [];
  for (const k of ligne) {
    const avant = out[out.length - 1]?.at(-1);
    if (avant && Math.hypot(avant.b.y - k.a.y, avant.b.z - k.a.z) < 1e-6) out[out.length - 1]?.push(k);
    else out.push([k]);
  }
  return out;
}

/** Cordon contre la tôle d'un about, le long de tout ou partie de la section. */
function surLaSection(m: Member, about: Bout, part: Cycle, semelle: number, ame: number): Forme {
  const sens = about === 'start' ? -1 : 1;
  const pose: Pose = poseDeBarre(m);
  const bout = boutDe(pose, about === 'start' ? m.cutStart : m.cutEnd);
  const profil = getProfile(m.profileId);
  const jambe = (k: Cote): number => (surLAme(profil, k) ? ame : semelle);
  const entier = part.length === sectionDe(m.profileId, m.mirrored).exterieur.length;
  const cle = entier ? '' : `|${[part[0], part[part.length - 1]].map((k) => (k ? `${mm(k.a.y)},${mm(k.a.z)},${mm(k.b.y)},${mm(k.b.z)}` : '')).join('>')}`;
  return {
    cle: `cs|${m.profileId}|${m.mirrored ? 'm' : ''}|${sens}|${mm(bout.x)},${pente(bout.py)},${pente(bout.pz)}|${mm(semelle)}|${mm(ame)}${cle}`,
    tailler: () => cordonDeContour(part, bout, sens, jambe, entier),
    pose,
  };
}

/** Les côtés de la section, ou leurs bouts, que couvre un cordon de cette longueur autour de son point d'amorce. */
function partDe(cotes: Cycle, pose: Pose, w: Weld, ferme: boolean): Cycle {
  const d = sub(w.at, pose.o);
  const at = v3(0, dot(d, pose.y), dot(d, pose.z));
  const lignes = cotes.map((k) => ({ k, a: v3(0, k.a.y, k.a.z), b: v3(0, k.b.y, k.b.z) }));
  return couvrir(lignes, { ...w, at }, ferme).map(({ k, a, b }) => ({ ...k, a: { y: a.y, z: a.z }, b: { y: b.y, z: b.z } }));
}

function surLAme(p: Profile, k: Cote): boolean {
  if (p.shape !== 'I' && p.shape !== 'U') return false;
  return Math.max(Math.abs(k.a.z), Math.abs(k.b.z)) < p.h / 2 - p.tf - 0.5;
}
