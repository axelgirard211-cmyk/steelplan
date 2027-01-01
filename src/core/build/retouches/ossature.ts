import { getProfile } from '../../catalog/index';
import { BOUTS } from '../../geometry/coupeDAbout';
import { donneUnJarret } from '../../geometry/jarret';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, distance, dot, length, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import { attacheDePanne } from '../../model/attacheDePanne';
import type { ProjectParams } from '../../model/project';
import { PREFIXE, type JarretLibre, type RetoucheDeJarret } from '../../model/retouches3d';
import { teteFermee } from '../../model/teteDePoteau';
import { enPlace, type SuiviDUnNoeud } from '../buildBracing';
import { surLAxe } from '../connections/geom';
import { epaisseurDuPlatDeTete, jarretsParTraverse } from '../connections/liaisons';
import type { Constat, Haunch } from '../types';
import { retoucherBarre, tourner, transporter } from './barres';
import { changeesDansLeBloc, temoinDuBloc, type Temoin } from './deUnBloc';
import { cleDAbout, fermerLesNoeuds, type OssatureFermee } from './noeuds';
import { remplacantes, type Remplacante } from './remplacantes';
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
  /** Ceux du générateur que la main a effacés, avec la traverse qui les portait. */
  readonly jarretsEffaces: Haunch[];
  readonly suivre: SuiviDUnNoeud;
  readonly constats: Constat[];
  /** Barres retouchées, ou reprises par un nœud qui l'a été, telles qu'elles étaient avant la main. */
  readonly origines: Map<string, Member>;
  /** Barres que la main a changées dans le bâtiment, elle-même ou par une autre : leurs trous ne sont plus où le générateur les aurait percés. */
  readonly changees: ReadonlySet<string>;
  /** Le bâtiment entier, mené ailleurs à la main ; `null` sur ses files. */
  readonly bloc: Temoin | null;
  readonly clos: OssatureFermee['clos'];
}

export function retoucherOssature(
  p: ProjectParams,
  avant: { readonly ossature: readonly Member[]; readonly jarrets: readonly Haunch[]; readonly libres: readonly Member[] },
): OssatureRetouchee {
  const { barres } = p.retouches3d;
  const constats: Constat[] = [];
  const devenir = new Map<string, Member | null>();
  const origines = new Map<string, Member>();
  const appliquer = (m: Member): Member | null => {
    const r = barres[m.id];
    if (!r) return m;
    origines.set(m.id, m);
    if (r.efface) return null;
    const x = retoucherBarre(p, m, r);
    if (!x) constats.push({ piece: m.id, nature: 'impossible', message: `La retouche réduirait cette barre à rien (${m.position}) : elle est ignorée.` });
    return x ?? m;
  };

  for (const m of avant.ossature) if (barres[m.id]) devenir.set(m.id, appliquer(m));
  const libres = avant.libres.flatMap((m) => appliquer(m) ?? []);
  const bloc = temoinDuBloc(avant.ossature, new Map(avant.ossature.flatMap((m) => (devenir.get(m.id) === null ? [] : [[m.id, devenir.get(m.id) ?? m]]))));
  const remplacee = remplacantes([...libres, ...[...devenir.values()].filter((m) => m !== null)], bloc);
  const { purlinCleat, secondaryBolt } = p.connections;
  const suiveurs = suivre(avant.ossature, devenir, remplacee, {
    platEnTete: (po) => (teteFermee(p) ? epaisseurDuPlatDeTete(p, po) : 0),
    longueurSous: (pa) => attacheDePanne(getProfile(pa.profileId), getProfile(purlinCleat.profile), secondaryBolt).longueur,
  });
  const ossature = avant.ossature.flatMap((m): Member[] => {
    // Une pièce qui en suit une autre part de là où celle-ci l'a menée.
    const menes = suiveurs.get(m.id);
    if (menes) return menes.flatMap((x) => appliquer(x) ?? []);
    const x = devenir.get(m.id);
    return x === undefined ? [m] : x === null ? [] : [x];
  });
  for (const m of avant.ossature) if (suiveurs.has(m.id)) devenir.set(m.id, ossature.find((x) => x.id === m.id) ?? null);

  const traverseDe = new Map([...jarretsParTraverse(avant.jarrets, avant.ossature)].flatMap(([t, l]) => l.map((h) => [h.id, t] as const)));
  const jarretsEffaces = avant.jarrets.filter((h) => p.retouches3d.jarrets[h.id]?.efface).map((h) => ({ ...h, porteur: traverseDe.get(h.id) ?? null }));
  const jarrets = [
    ...jarretsDesTraverses(p, avant, traverseDe, devenir, remplacee, constats),
    ...p.retouches3d.jarretsLibres
      .filter((j) => donneUnJarret(j.profil))
      .map((j) => jarretAjoute(j, [...ossature, ...libres])),
  ];

  const ajoutees = new Set(libres.map((m) => m.id));
  const epaissies = new Set(Object.entries(p.retouches3d.toles).filter(([, r]) => r.epaisseur !== undefined).map(([id]) => id));
  const fermee = fermerLesNoeuds(
    p,
    { members: [...ossature, ...libres], haunches: jarrets },
    (id) => devenir.has(id) || ajoutees.has(id) || epaissies.has(id),
    { members: avant.ossature, haunches: avant.jarrets },
  );
  for (const m of avant.ossature) if (!origines.has(m.id) && BOUTS.some((x) => fermee.clos.has(cleDAbout(m.id, x)))) origines.set(m.id, m);
  const apres = new Map(fermee.members.map((m) => [m.id, m]));
  const connues = new Set(avant.ossature.map((m) => m.id));
  // Les diagonales, posées plus tard, ne changent que par leur propre fiche.
  const changees = new Set([...changeesDansLeBloc(avant.ossature, apres, bloc), ...Object.keys(barres).filter((id) => !connues.has(id))]);
  return {
    ossature: fermee.members.slice(0, ossature.length),
    libres: fermee.members.slice(ossature.length),
    jarrets: fermee.haunches,
    jarretsEffaces,
    suivre: suiviDesNoeuds(avant.ossature, apres, devenir, remplacee, bloc, changees),
    constats: [...constats, ...fermee.constats],
    origines,
    changees,
    bloc,
    clos: fermee.clos,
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
 * garde la hauteur TOTALE du genou : c'est ce que ferait le réglage du projet. Devenue
 * tube ou cornière, elle n'a plus rien à y tailler : il reste dans son profil, sous elle.
 */
function jarretsDesTraverses(p: ProjectParams, avant: Avant, traverseDe: ReadonlyMap<string, string>, devenir: Devenir, remplacee: Remplacante, constats: Constat[]): Haunch[] {
  const parId = new Map(avant.ossature.map((m) => [m.id, m]));
  return avant.jarrets.flatMap((h): Haunch[] => {
    const r = p.retouches3d.jarrets[h.id];
    if (r?.efface) return [];
    const tr = parId.get(traverseDe.get(h.id) ?? '');
    const devenue = tr ? devenir.get(tr.id) : undefined;
    const apres = tr && devenue === null && remplacee(tr, h.tip) ? remplacee(tr, h.root) : devenue;
    if (apres === null) return [];
    let j = h;
    if (tr && apres) {
      const [h0, h1] = [getProfile(tr.profileId).h, getProfile(apres.profileId).h];
      j = {
        ...h,
        ...(donneUnJarret(apres.profileId) ? { profileId: apres.profileId } : { sousAxe: h1 / 2 }),
        grade: h.grade === tr.grade ? apres.grade : h.grade,
        root: transporter(tr, apres, h.root),
        tip: transporter(tr, apres, h.tip),
        rootDepth: h.rootDepth + h0 - h1,
      };
      // ⚠ Seulement si la main l'a rehaussée : le jarret que le générateur fait aussi plat, il le pose, et le bâtiment déplacé le garde.
      if (h1 > h0 && j.rootDepth < JARRET_MINI && r?.hauteur === undefined) {
        constats.push({ piece: h.id, nature: 'impossible', message: `La traverse, plus haute, dépasse maintenant son jarret (${h.position}) : il n’est plus posé.` });
        return [];
      }
    }
    return [r ? retoucherJarret(j, r) : j];
  });
}

/** Un jarret ajouté pend sous la semelle de SA traverse, taillé ou non dans le même profil. */
function jarretAjoute(j: JarretLibre, members: readonly Member[]): Haunch {
  const traverses = members.filter((m) => m.role === 'traverse' && surLAxe(j.racine, m, 2));
  // À cheval sur le joint de sa traverse, il pend sous le tronçon où est sa racine.
  const sous = traverses.find((m) => surLAxe(j.pointe, m, 2)) ?? traverses[0];
  return {
    id: `${PREFIXE.jarret}${j.id}`,
    profileId: j.profil,
    grade: j.nuance,
    root: j.racine,
    tip: j.pointe,
    down: j.bas,
    rootDepth: j.hauteur,
    ...(sous && sous.profileId !== j.profil ? { sousAxe: getProfile(sous.profileId).h / 2 } : {}),
    porteur: null,
    mark: '',
    position: j.libelle || 'jarret ajouté',
  };
}

type Avant = { readonly ossature: readonly Member[]; readonly jarrets: readonly Haunch[] };

function retoucherJarret(h: Haunch, r: RetoucheDeJarret): Haunch {
  const vers = normalize(sub(h.tip, h.root));
  const profil = r.profil !== undefined && donneUnJarret(r.profil) ? r.profil : h.profileId;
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
 *
 * ⚠ Le poteau effacé, il n'y a plus rien pour l'emmener : il reste où le générateur le met — mais
 * dans un bâtiment déplacé de douze mètres, ses diagonales s'en allaient douze mètres plus loin.
 */
function suiviDesNoeuds(avant: readonly Member[], apres: ReadonlyMap<string, Member>, devenir: Devenir, remplacee: Remplacante, bloc: Temoin | null, changees: ReadonlySet<string>): SuiviDUnNoeud {
  const bougees = avant.filter((m) => APPUIS.includes(m.role) && apres.get(m.id) !== m);
  if (bougees.length === 0) return enPlace;
  const appuis = avant.filter((m) => APPUIS.includes(m.role)).map((m) => ({ m, demi: demiHauteur(m) }));
  const sansElle = (q: Vec3, appui: 'en-place' | 'efface'): ReturnType<SuiviDUnNoeud> =>
    bloc ? { point: transporter(bloc[0], bloc[1], q), appui, direction: (d) => tourner(bloc[0], bloc[1], d) } : { point: q, appui, direction: (d) => d };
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
      // Une traverse de pignon alignée par le dessus a son axe au-dessus du nœud de sa maille.
      if (hors > (m.role === 'membrure-sup' ? 60 : Math.max(110, demi + 60))) continue;
      /*
       * À un faîtage ou à un genou, plusieurs pièces passent par le nœud. Celle de
       * la diagonale est celle dont l'axe y passe au plus juste, et dont le métal
       * part du même côté qu'elle.
       */
      const cote = dot(normalize(sub(milieu(m), q)), normalize(vers));
      const n = -Math.round(hors) * 10 + cote;
      if (n > score) [mieux, score] = [m, n];
    }
    const appui = mieux;
    if (!appui) return sansElle(q, 'en-place');
    const effacee = devenir.get(appui.id) === null;
    const devenue = effacee ? remplacee(appui, q) : apres.get(appui.id);
    if (!devenue) return sansElle(q, 'efface');
    // ⚠ Partie avec tout le bâtiment, elle est toujours à sa place : le nœud s'attache comme avant, ni mieux ni moins bien.
    const etat = effacee || changees.has(appui.id) ? 'mene' : 'en-place';
    return devenue === appui ? { ...enPlace(q, vers), appui: etat } : { point: transporter(appui, devenue, q), appui: etat, direction: (d) => tourner(appui, devenue, d) };
  };
}

const milieu = (m: Member): Vec3 => scale(add(m.start, m.end), 0.5);
const demiHauteur = (m: Member): number => Math.max(...sectionOutline(getProfile(m.profileId), 1).outer.map((q) => Math.abs(q.z)));
