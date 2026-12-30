import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { cordonsDeFermeture, platDeFermeture } from '../../geometry/raidisseur';
import { cordonsDePlatine, gorgeUsuelle, weld, type Weld, type WeldType } from '../../geometry/weld';
import { add, cross, distance, dot, EY, length, scale, sub, v3, type Vec3 } from '../../math/vec3';
import type { EndPlateParams } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { estAjoutee } from '../../model/retouches3d';
import { epaisseurParoi } from '../bolts';
import { contourJarret } from '../jarret';
import { axeDuPignon, dansLePignon, faceDuGousset, sousFaces } from '../sousFaces';
import type { Haunch, Plate } from '../types';
import { appuiEntre, boutDuCote, coiffe, dessusDeSection, estTole, surLaCoupe, type PieceSoudee, type RiveSoudee } from './appuis';
import { cordonsDAttache } from './chevetres';
import { engageDansSonTube, fenteDuPlat } from './contreventement';
import { boutDeLAileSur } from './contreventementFerme';
import { traverseDuPoteau } from './liaisons';
import { priseDeLAttache } from './porteurs';

/**
 * CORDONS DE SOUDURE : gorge, longueur et point d'amorce de chacun.
 *
 * Rien n'est saisi : le type et la gorge viennent des épaisseurs assemblées, la
 * longueur de la ligne de contact, le point d'amorce du milieu de cette ligne.
 *
 * ⚠ Le point d'amorce est là où la flèche du symbole se pose. Il valait le centre
 * de la tôle, faute de mieux : sur le détail du genou, la soudure de la semelle
 * désignait l'âme, et celle du gousset de palée le pied du poteau.
 */

/** Épaisseur de la paroi la plus mince d'un profil : c'est elle qui borne la gorge. */
export function paroiMini(profil: ReturnType<typeof getProfile>): number {
  return Math.min(epaisseurParoi(profil, { through: 'y' }), epaisseurParoi(profil, { through: 'z' }));
}

/**
 * Cordons des tôles sur leur porteur : une platine d'about ou de pied est
 * soudée SUR LE POURTOUR du profil qu'elle termine.
 *
 * ⚠ Un brin, de la longueur du pourtour — et non un « angle double » de cette
 * longueur. Le périmètre d'un profil en I compte déjà les deux faces de l'âme
 * et des semelles : le doubler annonçait 2 × 1467 mm sur un IPE 400, et le fil,
 * le temps de soudage et le chiffrage suivaient.
 *
 * ⚠ La gorge se borne sur la paroi la plus MINCE, prise par la fonction de la
 * boulonnerie. L'ancienne cascade retombait sur h/10 pour tout ce qui n'était
 * pas un I ou un U : 6 mm pour un tube de 4.
 */
export function souduresDesToles(p: ProjectParams, plates: readonly Plate[], haunches: readonly Haunch[], parId: ReadonlyMap<string, Member>): Weld[] {
  const out: Weld[] = [];
  const traverses = [...parId.values()].filter((m) => m.role === 'traverse');
  for (const pl of plates) {
    const piece = pl.porteur ? parId.get(pl.porteur) : undefined;
    if (!piece) continue;
    const profil = getProfile(piece.profileId);
    if (pl.kind === 'libre' || !aSaPlace(pl, piece)) {
      out.push(soudureDUneToleLibre(pl, piece));
      continue;
    }
    if (pl.kind === 'gousset-cv' || pl.kind === 'plat-tube') {
      out.push(...souduresDeContreventement(pl, piece));
      continue;
    }
    if (pl.kind === 'gousset-tete') {
      out.push(soudureDeTete(pl, piece, haunches, plates));
      continue;
    }
    if (pl.kind === 'attache-lisse') {
      // Plat à recouvrement sur la semelle du montant : deux cordons d'angle.
      const c = cordonsDAttache(pl, piece);
      const arete = c.aretes[0];
      out.push(
        weld(
          `${pl.id}-SO`,
          'angle-double',
          gorgeUsuelle(paroiMini(profil), pl.thickness),
          c.longueur,
          [piece.id, pl.id],
          arete ? milieu(arete.a, arete.b) : pl.origin,
          `plat d’attache soudé sur ${profil.id}`,
        ),
      );
      continue;
    }
    if (pl.kind === 'raidisseur') {
      out.push(...souduresDeRaidisseur(pl, piece, traverses));
      continue;
    }
    if (pl.kind === 'plat-tete') {
      if (profil.shape === 'I') out.push(...souduresDeFermeture(pl, piece, profil));
      continue;
    }
    // Platine d'about d'une traverse ou d'une console en I : semelles et âme,
    // chacune à sa gorge — la règle même du calcul (voir `cordonsDePlatine`).
    // Celle d'une tête de poteau, sous une ferme, ne porte qu'un appui.
    const about = pl.kind === 'platine-about' && piece.role !== 'poteau' && (profil.shape === 'I' || profil.shape === 'U');
    if (about) {
      const c = cordonsDePlatine(pl.thickness, profil.tf, profil.tw, pl.id.endsWith('-PLC') ? 'angle' : reglageDeLaPlatine(p, pl).soudureSemelles);
      const nature = c.semelle.type === 'bout-a-bout' ? 'à pleine pénétration' : 'cordons d’angle';
      const [basse, haute] = [-1, 1].map((k) => surLAbout(piece, pl, (k * (profil.h - profil.tf)) / 2)).sort((a, b) => a.z - b.z) as [Vec3, Vec3];
      for (const [suffixe, quoi, at] of [
        ['SS', 'semelle supérieure', haute],
        ['SI', 'semelle inférieure', basse],
      ] as const) {
        out.push(weld(`${pl.id}-${suffixe}`, c.semelle.type, c.semelle.gorge, profil.b, [piece.id, pl.id], at, `${quoi} de ${profil.id} sur sa platine — ${nature}`, { lieu: 'semelle' }));
      }
      const hAme = Math.max(0, profil.h - 2 * profil.tf - 2 * (profil.r ?? 0));
      out.push(weld(`${pl.id}-SA`, c.ame.type, c.ame.gorge, hAme, [piece.id, pl.id], surLAbout(piece, pl, 0), `âme de ${profil.id} sur sa platine`, { lieu: 'ame' }));
      continue;
    }
    out.push(
      weld(
        `${pl.id}-SO`,
        'angle',
        gorgeUsuelle(paroiMini(profil), pl.thickness),
        profil.perimeter,
        [piece.id, pl.id],
        surLAbout(piece, pl, profil.h / 2),
        `${pl.kind === 'platine-pied' ? 'platine de pied' : 'platine d’about'} soudée sur ${profil.id}`,
        { pourtour: true },
      ),
    );
  }
  return out;
}

/**
 * La tôle est-elle, sur sa barre, là où sa nature la suppose ? ⚠ Recopiée à la main au
 * milieu d'une traverse, une platine d'about recevait encore les trois cordons de
 * l'about, cinq mètres plus loin.
 */
export function aSaPlace(pl: Plate, piece: Member): boolean {
  if (pl.kind === 'attache-lisse') return cordonsDAttache(pl, piece).longueur > 1;
  if (pl.kind === 'plat-tube') return engageDansSonTube(piece, pl);
  return !estAjoutee(pl.id) || !COIFFENT.has(pl.kind) || coiffe(piece, pl) !== null;
}

/** Les tôles qui se soudent sur la coupe d'une barre. */
const COIFFENT: ReadonlySet<Plate['kind']> = new Set(['platine-about', 'platine-pied', 'plat-tete']);

/** Le réglage d'une platine d'about : faîtage, joint de traverse, ou genou. */
function reglageDeLaPlatine(p: ProjectParams, pl: Plate): EndPlateParams {
  if (pl.id.endsWith('-PLF')) return p.connections.ridge;
  return pl.id.endsWith('-PLR') ? p.connections.splice : p.connections.rafterToColumn;
}

const milieu = (a: Vec3, b: Vec3): Vec3 => scale(add(a, b), 0.5);

/** Cordon d'une tôle posée à la main sur une barre. */
export function soudureDUneToleLibre(pl: Plate, piece: Member): Weld {
  const profil = getProfile(piece.profileId);
  const c = cordonEntre(piece, pl);
  return weld(`${pl.id}-SO`, c.type, gorgeUsuelle(paroiMini(profil), pl.thickness), c.longueur, [piece.id, pl.id], c.at, `tôle soudée ${c.pose} ${profil.id}`, { pourtour: c.pourtour });
}

export interface CordonDAppui {
  readonly type: WeldType;
  readonly longueur: number;
  readonly at: Vec3;
  readonly pourtour: boolean;
  readonly pose: 'en bout de' | 'à plat sur' | 'sur';
}

/**
 * Le cordon que demandent deux pièces là où elles se touchent : autour du profil pour un
 * about, sur le pourtour de ce qui est à plat, et de chaque côté d'une tôle debout.
 */
export function cordonEntre(porteuse: PieceSoudee, soudee: PieceSoudee): CordonDAppui {
  const { tour, rives, bords } = appuiEntre(porteuse, soudee);
  if (tour) {
    const { barre, bout } = tour;
    const at = surLaCoupe(barre, bout, dessusDeSection(barre.profileId));
    return { type: 'angle', longueur: getProfile(barre.profileId).perimeter, at, pourtour: true, pose: 'en bout de' };
  }
  const plat = rives.length > 0;
  const lignes = plat ? rives : bords;
  // Entre deux rives égales, la première : à la poussière près, la plus longue changeait de côté quand le bâtiment tournait.
  const maxi = Math.max(0, ...lignes.map((l) => distance(l.a, l.b)));
  const long = lignes.find((l) => distance(l.a, l.b) > maxi - 1e-3);
  return {
    type: plat ? 'angle' : 'angle-double',
    longueur: lignes.reduce((t, l) => t + distance(l.a, l.b), 0),
    at: long ? milieu(long.a, long.b) : estTole(soudee) ? soudee.origin : v3(0, 0, 0),
    pourtour: plat,
    pose: plat ? 'à plat sur' : 'sur',
  };
}

/** Point de l'about de `m` contre sa platine, à la hauteur `z` de sa section. */
const surLAbout = (m: Member, pl: Plate, z: number): Vec3 => surLaCoupe(m, boutDuCote(m, pl.origin), { y: 0, z });

/**
 * Cordons d'un raidisseur : deux angles sur chaque semelle, deux le long de
 * l'âme, interrompus aux coins abattus.
 *
 * ⚠ La gorge sur semelle est celle que compte la vérification du genou : c'est là
 * que la tôle reçoit la poussée du jarret. L'âme, plus mince, a la sienne.
 *
 * Recoupé à la main, il peut ne plus tenir qu'à l'âme, ou qu'à une semelle : il n'est
 * soudé que là où il touche.
 */
function souduresDeRaidisseur(pl: Plate, porteur: Member, traverses: readonly Member[]): Weld[] {
  const profil = getProfile(porteur.profileId);
  const { bords } = appuiEntre(porteur, pl);
  const surLesSemelles = bords.filter((b) => b.sur === 'semelle');
  const surLAme = bords.filter((b) => b.sur === 'ame');
  if (profil.shape !== 'I' || surLesSemelles.length + surLAme.length === 0) return [soudureDUneToleLibre(pl, porteur)];

  // Le symbole pointe côté traverse, là où le jarret pousse.
  const vers = (porteur.role === 'poteau' ? traverseDuPoteau(porteur, traverses)?.vers : undefined) ?? memberFrame(porteur).az;
  const cordon = (cle: string, sur: typeof bords, paroi: number, lieu: 'semelles' | 'ame', libelle: string): Weld[] => {
    const [premier, ...autres] = sur.map((b) => milieu(b.a, b.b));
    if (!premier) return [];
    const at = autres.reduce((x, q) => (dot(sub(q, x), vers) > 1e-6 ? q : x), premier);
    const longueur = sur.reduce((t, b) => t + distance(b.a, b.b), 0);
    return [weld(`${pl.id}-${cle}`, 'angle-double', gorgeUsuelle(pl.thickness, paroi), longueur, [porteur.id, pl.id], at, `raidisseur soudé sur ${libelle} de ${profil.id}`, { lieu })];
  };
  // D'une semelle à l'autre, la tôle s'en va dans des sens opposés.
  const deux = surLesSemelles.some((b) => dot(b.monte, (surLesSemelles[0] as (typeof bords)[number]).monte) < 0);
  return [
    ...cordon('SS', surLesSemelles, profil.tf, 'semelles', deux ? 'les deux semelles' : 'une semelle'),
    ...cordon('SA', surLAme, profil.tw, 'ame', 'l’âme'),
  ];
}

/**
 * Cordons du plat qui ferme un poteau : par-dessous seulement, de chaque côté de l'âme. Dessus,
 * rien : il affleure la traverse et la panne s'y pose.
 */
function souduresDeFermeture(pl: Plate, poteau: Member, profil: IProfile): Weld[] {
  const l = cordonsDeFermeture(profil);
  const pieces = [poteau.id, pl.id] as const;
  const dessous = (cle: string, lieu: 'semelles' | 'ame', gorge: number, longueur: number, z: number, quoi: string): Weld =>
    weld(`${pl.id}-${cle}`, 'angle-double', gorge, longueur, pieces, surLAbout(poteau, pl, z), `plat de fermeture soudé par-dessous ${quoi} de ${profil.id}`, { lieu });
  return [
    dessous('SS', 'semelles', platDeFermeture(profil, pl.thickness, pl.grade).gorge, l.semelles, profil.h / 2 - profil.tf, 'aux deux semelles'),
    dessous('SA', 'ame', gorgeUsuelle(pl.thickness, profil.tw), l.ame, profil.h / 4, 'à l’âme'),
  ];
}

/**
 * Cordons des attaches de contreventement.
 *
 * Le gousset est soudé par un angle double le long de son bord posé sur l'âme
 * ou la semelle ; à plat sous une aile de cornière, par le bout de l'aile et par
 * le fond, deux cordons de même longueur. Le plat est soudé sur les DEUX lèvres de
 * la fente, sur ses deux faces : quatre cordons de la longueur engagée — deux
 * angles doubles.
 */
function souduresDeContreventement(pl: Plate, piece: Member): Weld[] {
  const profil = getProfile(piece.profileId);
  if (pl.kind === 'gousset-cv') {
    // Gousset parallèle aux semelles : il est soudé sur l'âme ; parallèle à l'âme,
    // sur une semelle. On le lit sur la géométrie, pas sur un libellé.
    const f = memberFrame(piece);
    const normale = cross(pl.u, pl.v);
    const surAme = Math.abs(dot(normale, f.az)) > 0.9;
    const paroi = epaisseurParoi(profil, { through: surAme ? 'y' : 'z' });
    const [brin] = brinsAPlat(pl, piece);
    const c = brin ? { type: 'angle-double' as const, longueur: distance(brin.a, brin.b), at: milieu(brin.a, brin.b) } : cordonEntre(piece, pl);
    const ou = brin ? 'à plat sous l’aile de' : 'sur';
    return [weld(`${pl.id}-SO`, c.type, gorgeUsuelle(paroi, pl.thickness), c.longueur, [piece.id, pl.id], c.at, `gousset de contreventement soudé ${ou} ${profil.id}`)];
  }
  const fente = fenteDuPlat(piece, pl);
  const f = memberFrame(piece);
  const axe = { y: 0, z: 0 };
  const auDebut = fente.about === 'origine';
  const s = fibreAbscissa(f, piece.start, auDebut ? piece.cutStart : piece.cutEnd, axe) + ((auDebut ? 1 : -1) * fente.longueur) / 2;
  const at = sectionPointAt(f, piece.start, s, axe);
  return [1, 2].map((k) =>
    weld(
      `${pl.id}-SO${k}`,
      'angle-double',
      gorgeUsuelle(paroiMini(profil), pl.thickness),
      fente.longueur,
      [piece.id, pl.id],
      at,
      `plat soudé dans la fente de ${profil.id} — lèvre ${k}`,
      { lieu: 'levre' },
    ),
  );
}

/**
 * Cordon du gousset de tête de potelet : angle double sur son bord haut, déposé sur ce qui le
 * coiffe — la semelle de la traverse, celle de son jarret, ou sa platine de faîtage.
 */
function soudureDeTete(pl: Plate, traverse: Member, haunches: readonly Haunch[], plates: readonly Plate[]): Weld {
  const profil = getProfile(traverse.profileId);
  const axe = axeDuPignon(traverse) ?? EY;
  const sous = faceDuGousset(sousFaces([traverse], haunches, plates, axe), dansLePignon(pl.origin, axe).y, pl.thickness);
  const nom = { traverse: profil.id, jarret: 'le jarret', faitage: 'la platine de faîtage' }[sous?.quoi ?? 'traverse'];
  const c = cordonEntre([...haunches, ...plates].find((x) => x.id === sous?.piece) ?? traverse, pl);
  return weld(
    `${pl.id}-SO`,
    c.type,
    gorgeUsuelle(sous?.paroi ?? epaisseurParoi(profil, { through: 'z' }), pl.thickness),
    c.longueur,
    [sous?.piece ?? traverse.id, pl.id],
    c.at,
    `gousset de tête soudé sous ${nom}`,
  );
}

/**
 * Cordons d'un jarret : deux cordons d'angle le long de la traverse, et ceux de
 * sa section — semelle et âme — sur la platine contre laquelle il s'appuie.
 *
 * ⚠ Les jarrets n'avaient AUCUN cordon : près de cinquante mètres de soudure
 * absents de la gamme, de la nomenclature et du chiffrage de ce hangar. Ils ont
 * ensuite eu un pourtour unique à la gorge de l'âme : a6 sous la semelle la plus
 * comprimée du portique, quand celle de la traverse, en face, recevait un a9. La
 * règle est la même pour les deux (`cordonsDePlatine`), et c'est elle que
 * vérifie le genou.
 */
export function souduresDesJarrets(
  p: ProjectParams,
  haunches: readonly Haunch[],
  porteurs: ReadonlyMap<string, string>,
  parId: ReadonlyMap<string, Member>,
  plates: readonly Plate[],
): Weld[] {
  const out: Weld[] = [];
  for (const h of haunches) {
    const t = parId.get(porteurs.get(h.id) ?? '');
    if (!t) continue;
    const profilJ = getProfile(h.profileId);
    const profilT = getProfile(t.profileId);
    const c = contourJarret(h);
    out.push(
      weld(
        `${h.id}-SO`,
        'angle-double',
        gorgeUsuelle(paroiMini(profilJ), paroiMini(profilT)),
        length(sub(c.pointe, c.haut)),
        [t.id, h.id],
        milieu(c.haut, c.pointe),
        `jarret soudé sous ${profilT.id}`,
      ),
    );
    // La platine la plus proche de la racine, sur la même traverse.
    const platine = plates
      .filter((pl) => pl.porteur === t.id && pl.kind === 'platine-about')
      .map((pl) => ({ pl, d: length(sub(pl.origin, h.root)) }))
      .sort((a, b) => a.d - b.d)[0];
    if (profilJ.shape === 'I' && platine && platine.d < length(sub(c.bas, h.root)) + 2 * platine.pl.thickness + 50) {
      const cordons = cordonsDePlatine(platine.pl.thickness, profilJ.tf, profilJ.tw, reglageDeLaPlatine(p, platine.pl).soudureSemelles);
      const nature = cordons.semelle.type === 'bout-a-bout' ? 'à pleine pénétration' : 'cordons d’angle';
      const pieces = [h.id, platine.pl.id] as const;
      const ame = Math.max(0, length(sub(c.bas, c.haut)) - profilJ.tf);
      out.push(
        weld(`${h.id}-SPS`, cordons.semelle.type, cordons.semelle.gorge, profilJ.b, pieces, c.bas, `semelle du jarret sur la platine d’about — ${nature}`, { lieu: 'semelle' }),
        weld(`${h.id}-SPA`, cordons.ame.type, cordons.ame.gorge, ame, pieces, milieu(c.haut, c.bas), 'âme du jarret sur la platine d’about', { lieu: 'ame' }),
      );
    }
  }
  return out;
}

/**
 * Les deux brins qui tiennent une cornière d'attache : de part et d'autre du chant de l'aile
 * dressée, là où une échantignolle pose sur son porteur ; au bout de l'aile couchée et le long
 * de la rive de semelle qu'elle déborde, pour une équerre de lisse.
 *
 * ⚠ L'équerre se soude À PLAT : prise pour une échantignolle, ses cordons couraient au bout
 * de l'aile où se boulonne la lisse, à quatre-vingts millimètres de la semelle.
 *
 * Aucun quand la main l'a écartée de son poteau, ou en a fait un autre profil.
 */
export function brinsDAttache(piece: Member, hote: Member): readonly RiveSoudee[] {
  const profil = getProfile(piece.profileId);
  const f = memberFrame(piece);
  if (piece.role === 'attache' && profil.shape === 'L') {
    // L'aile dressée est à y = −cy (dos) … −cy + t, son chant en z = a − cz.
    const [de, a] = priseDeLAttache(piece, hote);
    if (a - de < 1) return [];
    return [0, profil.t].map((e, i): RiveSoudee => {
      const q = { y: e - profil.cy, z: profil.a - profil.cz };
      return { a: sectionPointAt(f, piece.start, de, q), b: sectionPointAt(f, piece.start, a, q), dehors: scale(f.ay, i === 0 ? -1 : 1), monte: scale(f.az, -1) };
    });
  }
  return rivesLeLong(hote, piece, f.ax);
}

/**
 * Ceux d'un gousset soudé à plat sous l'aile couchée d'une cornière : au bout de l'aile, et au fond,
 * sous elle. Aucun s'il est soudé par son bord. ⚠ Pas en travers : la torche n'entre pas entre
 * l'aile et le gousset des barres de treillis.
 */
export const brinsAPlat = (pl: Plate, appui: Member): readonly RiveSoudee[] =>
  pl.kind === 'gousset-cv' && boutDeLAileSur(pl, appui) !== null ? rivesLeLong(appui, pl, memberFrame(appui).ax) : [];

const rivesLeLong = (hote: Member, piece: PieceSoudee, axe: Vec3): readonly RiveSoudee[] =>
  appuiEntre(hote, piece).rives.filter((r) => Math.abs(dot(sub(r.b, r.a), axe)) > 0.99 * distance(r.a, r.b));

/**
 * Une échantignolle est soudée sur le dessus de son porteur, ou sur le plat qui ferme la tête du
 * poteau ; une équerre de lisse, dans la semelle du sien.
 */
export function souduresDesAttaches(
  members: readonly Member[],
  porteurs: ReadonlyMap<string, string>,
  parId: ReadonlyMap<string, Member>,
  plates: readonly Plate[],
): Weld[] {
  const plats = new Map(plates.filter((pl) => pl.kind === 'plat-tete').map((pl) => [pl.porteur, pl.id]));
  const out: Weld[] = [];
  for (const at of members.filter((m) => m.role === 'attache' || m.role === 'equerre')) {
    const hote = parId.get(porteurs.get(at.id) ?? '');
    if (!hote) continue;
    const profil = getProfile(hote.profileId);
    const equerre = at.role === 'equerre';
    const plat = equerre ? undefined : plats.get(hote.id);
    const [brin] = brinsDAttache(at, hote);
    out.push(
      weld(
        `${at.id}-SO`,
        'angle-double',
        gorgeUsuelle(paroiMini(getProfile(at.profileId)), paroiMini(profil)),
        brin && !equerre ? distance(brin.a, brin.b) : distance(at.start, at.end),
        [plat ?? hote.id, at.id],
        brin ? milieu(brin.a, brin.b) : cordonEntre(hote, at).at,
        equerre
          ? `équerre de lisse soudée dans ${profil.id}`
          : `échantignolle soudée sur ${plat ? 'le plat de fermeture du poteau' : profil.shape === 'L' ? 'l’aile couchée' : 'la semelle supérieure'}`,
      ),
    );
  }
  return out;
}
