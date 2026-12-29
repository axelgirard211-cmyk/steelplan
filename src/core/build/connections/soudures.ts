import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { bordsSoudes, cordonsDeFermeture, platDeFermeture } from '../../geometry/raidisseur';
import type { Pt2 } from '../../geometry/section';
import { cordonsDePlatine, gorgeUsuelle, weld, type Weld } from '../../geometry/weld';
import { add, cross, dot, length, scale, sub, type Vec3 } from '../../math/vec3';
import type { EndPlateParams } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { epaisseurParoi } from '../bolts';
import { contourJarret } from '../jarret';
import { faceDuGousset, sousFaces } from '../sousFaces';
import type { Haunch, Plate } from '../types';
import { cordonsDAttache } from './chevetres';
import { fenteDuPlat, longueurSoudeeDuGousset } from './contreventement';
import { boutDeLAileSur } from './contreventementFerme';
import { piedDeLAttache, porteeDeLAttache } from './porteurs';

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
function paroiMini(profil: ReturnType<typeof getProfile>): number {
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
  for (const pl of plates) {
    const piece = pl.porteur ? parId.get(pl.porteur) : undefined;
    if (!piece) continue;
    const profil = getProfile(piece.profileId);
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
      out.push(...souduresDeRaidisseur(p, pl, piece));
      continue;
    }
    if (pl.kind === 'plat-tete') {
      if (profil.shape === 'I') out.push(...souduresDeFermeture(pl, piece, profil));
      continue;
    }
    // Platine d'about d'une traverse ou d'une console en I : semelles et âme,
    // chacune à sa gorge — la règle même du calcul (voir `cordonsDePlatine`).
    const about = pl.kind === 'platine-about' && /-PL[AFCR]$/.test(pl.id) && (profil.shape === 'I' || profil.shape === 'U');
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

/** Le réglage d'une platine d'about : faîtage, joint de traverse, ou genou. */
function reglageDeLaPlatine(p: ProjectParams, pl: Plate): EndPlateParams {
  if (pl.id.endsWith('-PLF')) return p.connections.ridge;
  return pl.id.endsWith('-PLR') ? p.connections.splice : p.connections.rafterToColumn;
}

const milieu = (a: Vec3, b: Vec3): Vec3 => scale(add(a, b), 0.5);

/** Point d'une tôle donné dans son repère local. */
const pointDeLaTole = (pl: Plate, q: Pt2): Vec3 => add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z)));

/** Milieu du bord soudé d'un gousset : celui qu'il pose sur la pièce porteuse (z = 0). */
function milieuDuBordSoude(pl: Plate): Vec3 {
  const ys = pl.outline.filter((q) => Math.abs(q.z) < 0.5).map((q) => q.y);
  return ys.length > 0 ? pointDeLaTole(pl, { y: (Math.min(...ys) + Math.max(...ys)) / 2, z: 0 }) : pl.origin;
}

/** Point de l'about de `m` contre sa platine, à la hauteur `z` de sa section. */
function surLAbout(m: Member, pl: Plate, z: number): Vec3 {
  const f = memberFrame(m);
  const auDebut = length(sub(m.start, pl.origin)) < length(sub(m.end, pl.origin));
  const q = { y: 0, z };
  return sectionPointAt(f, m.start, fibreAbscissa(f, m.start, auDebut ? m.cutStart : m.cutEnd, q), q);
}

/**
 * Cordons d'un raidisseur : deux angles sur chaque semelle, deux le long de
 * l'âme, interrompus aux coins abattus.
 *
 * ⚠ La gorge sur semelle est celle que compte la vérification du genou : c'est là
 * que la tôle reçoit la poussée du jarret. L'âme, plus mince, a la sienne.
 */
function souduresDeRaidisseur(p: ProjectParams, pl: Plate, poteau: Member): Weld[] {
  const profil = getProfile(poteau.profileId);
  if (profil.shape !== 'I') return [];
  const pieces = [poteau.id, pl.id] as const;
  const cordon = (cle: string, sur: 'semelle' | 'ame', paroi: number, libelle: string): Weld => {
    const bords = bordsSoudes(pl.outline).filter((b) => b.sur === sur);
    const longueur = bords.reduce((t, b) => t + Math.hypot(b.b.y - b.a.y, b.b.z - b.a.z), 0);
    // Le symbole pointe côté travée, là où le jarret pousse.
    const milieux = bords.map((b) => milieu(pointDeLaTole(pl, b.a), pointDeLaTole(pl, b.b)));
    const versTravee = poteau.start.y < p.grid.span / 2 ? 1 : -1;
    const at = milieux.reduce((x, q) => (versTravee * (q.y - x.y) > 0 ? q : x));
    return weld(`${pl.id}-${cle}`, 'angle-double', gorgeUsuelle(pl.thickness, paroi), longueur, pieces, at, libelle, {
      lieu: sur === 'ame' ? 'ame' : 'semelles',
    });
  };
  return [
    cordon('SS', 'semelle', profil.tf, `raidisseur soudé sur les deux semelles de ${profil.id}`),
    cordon('SA', 'ame', profil.tw, `raidisseur soudé sur l’âme de ${profil.id}`),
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
    return [
      weld(
        `${pl.id}-SO`,
        'angle-double',
        gorgeUsuelle(paroi, pl.thickness),
        longueurSoudeeDuGousset(pl),
        [piece.id, pl.id],
        milieuDuBordSoude(pl),
        `gousset de contreventement soudé ${boutDeLAileSur(pl, piece) === null ? 'sur' : 'à plat sous l’aile de'} ${profil.id}`,
      ),
    ];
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
  const sous = faceDuGousset(sousFaces([traverse], haunches, plates), pl.origin.y, pl.thickness);
  const nom = { traverse: profil.id, jarret: 'le jarret', faitage: 'la platine de faîtage' }[sous?.quoi ?? 'traverse'];
  return weld(
    `${pl.id}-SO`,
    'angle-double',
    gorgeUsuelle(sous?.paroi ?? epaisseurParoi(profil, { through: 'z' }), pl.thickness),
    longueurSoudeeDuGousset(pl),
    [sous?.piece ?? traverse.id, pl.id],
    milieuDuBordSoude(pl),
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

/** L'aile dressée de l'échantignolle est soudée sur le dessus du porteur, ou sur le plat qui ferme la tête du poteau. */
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
    const gorge = gorgeUsuelle(paroiMini(getProfile(at.profileId)), paroiMini(profil));
    if (at.role === 'equerre') {
      const l = length(sub(at.end, at.start));
      out.push(weld(`${at.id}-SO`, 'angle-double', gorge, l, [hote.id, at.id], scale(add(at.start, at.end), 0.5), `équerre de lisse soudée dans ${profil.id}`));
      continue;
    }
    const plat = plats.get(hote.id);
    out.push(
      weld(
        `${at.id}-SO`,
        'angle-double',
        gorge,
        porteeDeLAttache(at, hote),
        [plat ?? hote.id, at.id],
        piedDeLAttache(at),
        `échantignolle soudée sur ${plat ? 'le plat de fermeture du poteau' : profil.shape === 'L' ? 'l’aile couchée' : 'la semelle supérieure'}`,
      ),
    );
  }
  return out;
}
