import { findProfile, getProfile } from '../../catalog/index';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, distance, dot, length, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { PREFIXE, type RetoucheDeJarret } from '../../model/retouches3d';
import type { SuiviDUnNoeud } from '../buildBracing';
import { jarretsParTraverse } from '../connections/liaisons';
import type { Constat, Haunch } from '../types';
import { retoucherBarre, transporter } from './barres';
import { fermerLesNoeuds } from './noeuds';
import { suivre, type Devenir } from './suiveurs';

/**
 * L'OSSATURE RETOUCHÉE À LA MAIN, avant ses assemblages.
 *
 * Les platines, les goussets, les trous et les cordons se déduisent des pièces :
 * on change donc les pièces D'ABORD, et les assemblages se posent sur elles comme
 * sur celles du générateur. Une traverse relevée a ses platines, un poteau d'un
 * autre profil a les trous de ses lisses — rien n'est à reprendre à côté.
 */
export interface OssatureRetouchee {
  /** Barres du générateur, retouchées, dans leur ordre. */
  readonly ossature: Member[];
  /** Barres ajoutées à la main. */
  readonly libres: Member[];
  readonly jarrets: Haunch[];
  readonly suivre: SuiviDUnNoeud;
  readonly constats: Constat[];
}

export function retoucherOssature(
  p: ProjectParams,
  avant: { readonly ossature: readonly Member[]; readonly jarrets: readonly Haunch[]; readonly libres: readonly Member[] },
): OssatureRetouchee {
  const { barres } = p.retouches3d;
  const constats: Constat[] = [];
  const devenir = new Map<string, Member | null>();
  const appliquer = (m: Member): Member | null => {
    const r = barres[m.id];
    if (!r) return m;
    if (r.efface) return null;
    const x = retoucherBarre(p, m, r);
    if (!x) constats.push({ piece: m.id, nature: 'impossible', message: `La retouche réduirait cette barre à rien (${m.position}) : elle est ignorée.` });
    return x ?? m;
  };

  for (const m of avant.ossature) if (barres[m.id]) devenir.set(m.id, appliquer(m));
  const suiveurs = suivre(avant.ossature, devenir);
  const ossature = avant.ossature.flatMap((m): Member[] => {
    // Une pièce qui en suit une autre part de là où celle-ci l'a menée.
    const menes = suiveurs.get(m.id);
    if (menes) return menes.flatMap((x) => appliquer(x) ?? []);
    const x = devenir.get(m.id);
    return x === undefined ? [m] : x === null ? [] : [x];
  });
  for (const m of avant.ossature) if (suiveurs.has(m.id)) devenir.set(m.id, ossature.find((x) => x.id === m.id) ?? null);

  const libres = avant.libres.flatMap((m) => appliquer(m) ?? []);
  const jarrets = [
    ...jarretsDesTraverses(p, avant, devenir, constats),
    ...p.retouches3d.jarretsLibres
      .filter((j) => findProfile(j.profil))
      .map((j): Haunch => ({
        id: `${PREFIXE.jarret}${j.id}`,
        profileId: j.profil,
        grade: j.nuance,
        root: j.racine,
        tip: j.pointe,
        down: j.bas,
        rootDepth: j.hauteur,
        porteur: null,
        mark: '',
        position: j.libelle || 'jarret ajouté',
      })),
  ];

  const ajoutees = new Set(libres.map((m) => m.id));
  const epaissies = new Set(Object.entries(p.retouches3d.toles).filter(([, r]) => r.epaisseur !== undefined).map(([id]) => id));
  const fermee = fermerLesNoeuds(
    p,
    { members: [...ossature, ...libres], haunches: jarrets },
    (id) => devenir.has(id) || ajoutees.has(id) || epaissies.has(id),
    { members: avant.ossature, haunches: avant.jarrets },
  );
  return {
    ossature: fermee.members.slice(0, ossature.length),
    libres: fermee.members.slice(ossature.length),
    jarrets: fermee.haunches,
    suivre: suiviDesNoeuds(avant.ossature, new Map(fermee.members.map((m) => [m.id, m])), devenir),
    constats: [...constats, ...fermee.constats],
  };
}

/* ------------------------------------------------------------------ */
/* Jarrets                                                             */
/* ------------------------------------------------------------------ */

/** Moins que cela sous la traverse, il ne reste rien à découper (mm). */
const JARRET_MINI = 10;

/**
 * Les jarrets du générateur, chacun sous sa traverse où qu'elle soit passée.
 *
 * Changer le profil de la traverse change celui du jarret, taillé dedans, et
 * garde la hauteur TOTALE du genou : c'est ce que ferait le réglage du projet.
 */
function jarretsDesTraverses(p: ProjectParams, avant: Avant, devenir: Devenir, constats: Constat[]): Haunch[] {
  const sous = jarretsParTraverse(avant.jarrets, avant.ossature);
  const traverseDe = new Map([...sous].flatMap(([t, l]) => l.map((h) => [h.id, t] as const)));
  const parId = new Map(avant.ossature.map((m) => [m.id, m]));
  return avant.jarrets.flatMap((h): Haunch[] => {
    const r = p.retouches3d.jarrets[h.id];
    if (r?.efface) return [];
    const tr = parId.get(traverseDe.get(h.id) ?? '');
    const apres = tr ? devenir.get(tr.id) : undefined;
    if (apres === null) return [];
    let j = h;
    if (tr && apres) {
      const [h0, h1] = [getProfile(tr.profileId).h, getProfile(apres.profileId).h];
      j = {
        ...h,
        profileId: apres.profileId,
        grade: h.grade === tr.grade ? apres.grade : h.grade,
        root: transporter(tr, apres, h.root),
        tip: transporter(tr, apres, h.tip),
        rootDepth: h.rootDepth + h0 - h1,
      };
      if (j.rootDepth < JARRET_MINI && r?.hauteur === undefined) {
        constats.push({ piece: h.id, nature: 'impossible', message: `La traverse, plus haute, dépasse maintenant son jarret (${h.position}) : il n’est plus posé.` });
        return [];
      }
    }
    return [r ? retoucherJarret(j, r) : j];
  });
}

type Avant = { readonly ossature: readonly Member[]; readonly jarrets: readonly Haunch[] };

function retoucherJarret(h: Haunch, r: RetoucheDeJarret): Haunch {
  const vers = normalize(sub(h.tip, h.root));
  const profil = r.profil !== undefined && findProfile(r.profil) ? r.profil : h.profileId;
  return {
    ...h,
    profileId: profil,
    grade: r.nuance ?? h.grade,
    rootDepth: r.hauteur ?? h.rootDepth,
    tip: r.longueur === undefined ? h.tip : add(h.root, scale(vers, r.longueur)),
    // Taillé dans un autre profil, il reste sous la semelle de SA traverse.
    ...(profil === h.profileId ? {} : { sousAxe: h.sousAxe ?? getProfile(h.profileId).h / 2 }),
  };
}

/* ------------------------------------------------------------------ */
/* Nœuds de contreventement                                            */
/* ------------------------------------------------------------------ */

const APPUIS: readonly Member['role'][] = ['poteau', 'traverse', 'potelet', 'membrure-sup'];

/**
 * Un nœud de contreventement reste sur la pièce où le générateur l'avait mis :
 * avancer un poteau emmène le pied de ses diagonales.
 */
function suiviDesNoeuds(avant: readonly Member[], apres: ReadonlyMap<string, Member>, devenir: Devenir): SuiviDUnNoeud {
  const bougees = avant.filter((m) => APPUIS.includes(m.role) && apres.get(m.id) !== m);
  if (bougees.length === 0) return (q) => q;
  const appuis = avant.filter((m) => APPUIS.includes(m.role)).map((m) => ({ m, demi: demiHauteur(m) }));
  return (q, vers) => {
    let mieux: Member | null = null;
    let score = -Infinity;
    for (const { m, demi } of appuis) {
      const f = memberFrame(m);
      const d = sub(q, m.start);
      const s = dot(d, f.ax);
      const l = distance(m.start, m.end);
      if (s < -demi - 60 || s > l + demi + 60) continue;
      const hors = length(sub(d, scale(f.ax, s)));
      if (hors > (m.role === 'membrure-sup' ? 60 : 110)) continue;
      /*
       * À un faîtage ou à un genou, plusieurs pièces passent par le nœud. Celle de
       * la diagonale est celle dont l'axe y passe au plus juste, et dont le métal
       * part du même côté qu'elle.
       */
      const cote = dot(normalize(sub(milieu(m), q)), normalize(vers));
      const n = -Math.round(hors) * 10 + cote;
      if (n > score) [mieux, score] = [m, n];
    }
    if (!mieux) return q;
    const devenue = devenir.get(mieux.id) === null ? undefined : apres.get(mieux.id);
    if (!devenue) return null;
    return devenue === mieux ? q : transporter(mieux, devenue, q);
  };
}

const milieu = (m: Member): Vec3 => scale(add(m.start, m.end), 0.5);
const demiHauteur = (m: Member): number => Math.max(...sectionOutline(getProfile(m.profileId), 1).outer.map((q) => Math.abs(q.z)));
