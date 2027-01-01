import { decimal } from '../../math/nombre';
import { compareReperes } from '../../build/marks';
import type { Plate, StructuralModel } from '../../build/types';
import { getGrade, getProfile } from '../../catalog/index';
import type { Pt2 } from '../../geometry/section';
import type { Member } from '../../geometry/member';
import { longueurDeposee } from '../../geometry/weld';
import { add, cross, dot, scale, sub, type Vec3 } from '../../math/vec3';
import type { BoltSpec } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { designationBoulon, fbRd, fvRd } from '../boulons';
import { GAMMA_M2 } from '../coefficients';
import { resistanceParMm } from '../soudures';
import { assembler, verif, type AssemblageCheck, type VerifAssemblage } from './types';

/**
 * ATTACHE DE DIAGONALE — plat soudé dans le tube fendu, deux boulons sur un
 * gousset soudé sur la pièce porteuse (EN 1993-1-8).
 *
 * ⚠ Les diagonales étaient vérifiées en barre — traction, élancement — sans que
 * rien ne dise si leurs abouts tenaient : deux M16 et un plat de 10 transmettent
 * l'effort du vent de pignon, et ce sont eux qui cèdent les premiers.
 *
 * Toute la géométrie est RELUE dans le modèle — pinces, épaisseurs, cordons —,
 * là où le générateur d'assemblages l'a posée et d'où partent les plans.
 */

/** Traction maximale d'une diagonale, sur toutes les combinaisons ELU (kN). */
export interface TractionDiagonale {
  readonly mark: string;
  readonly n: number;
  readonly combinaison: string;
}

const NON_COUVERT = [
  'cisaillement de bloc du plat et du gousset',
  'flambement du gousset comprimé (largeur de Whitmore)',
  'traînage de cisaillement de la section du tube à la fente',
  'excentrement du recouvrement simple plat / gousset',
  'flexion locale de l’âme ou de l’aile qui porte le gousset',
];

/**
 * ⚠ Une même diagonale se boulonne ici sur le gousset d'un poteau, là sur celui
 * d'un potelet plus mince ou d'un arbalétrier : le repère dit que la pièce est la
 * même, pas que son attache l'est. On passe donc par TOUTES les diagonales du
 * repère, et chaque point vérifié est retenu au pire de leurs attaches. Seule la
 * première rencontrée était regardée.
 */
export function verifierAttachesDeContreventement(
  p: ProjectParams,
  model: StructuralModel,
  tractions: readonly TractionDiagonale[],
): AssemblageCheck[] {
  const bolt = p.connections.gusset.bolt;
  const out: AssemblageCheck[] = [];

  for (const t of tractions) {
    const N = Math.abs(t.n) * 1000;
    const tubes = model.members.filter((m) => m.role === 'contreventement' && m.mark === t.mark);
    const pires = new Map<string, VerifAssemblage>();
    const appuis = new Set<string>();
    const lieux = new Set(tubes.map((m) => m.position.split(/ — |,/)[0] as string));
    let boulons = 0;
    for (const tube of tubes) {
      for (const plat of model.plates.filter((pl) => pl.kind === 'plat-tube' && pl.porteur === tube.id)) {
        const attache = verifierUneAttache(model, bolt, tube, plat, N);
        if (!attache) continue;
        boulons = plat.holes.length;
        appuis.add(attache.appui);
        for (const v of attache.verifs) {
          const pire = pires.get(v.nom);
          if (!pire || v.ratio > pire.ratio) pires.set(v.nom, v);
        }
      }
    }
    if (pires.size === 0) continue;
    out.push(
      assembler({
        id: `cv-${t.mark}`,
        libelle: `Attache de diagonale ${t.mark} — ${debutCommun([...lieux])}, sur ${[...appuis].sort().join(' et ')}`,
        boulon: `${boulons} × ${designationBoulon(bolt)}`,
        sollicitations: `N = ${decimal(N / 1000, 1)} kN (traction de la diagonale)`,
        combinaison: t.combinaison,
        verifs: [...pires.values()],
        nonCouvert: NON_COUVERT,
      }),
    );
  }
  return out;
}

/**
 * Les diagonales dont un about n'a pas d'attache dans le modèle : le générateur n'en a pas trouvé
 * la place, ou la main l'a effacée. ⚠ Leur assemblage manquait simplement à la liste, et leur taux
 * de barre se lisait sans réserve.
 */
export function diagonalesSansAttache(model: StructuralModel, tractions: readonly TractionDiagonale[]): string[] {
  const plats = new Map<string | null, number>();
  for (const pl of model.plates) if (pl.kind === 'plat-tube') plats.set(pl.porteur, (plats.get(pl.porteur) ?? 0) + 1);
  const effaces = new Set(model.effaces.toles.filter((pl) => pl.kind === 'plat-tube').map((pl) => pl.porteur));
  const libres = model.members.filter((m) => m.role === 'contreventement' && (plats.get(m.id) ?? 0) < 2);
  return ([false, true] as const).flatMap((parLaMain) => {
    const seules = new Set(libres.filter((m) => effaces.has(m.id) === parLaMain).map((m) => m.mark));
    if (seules.size === 0) return [];
    const efforts = tractions.filter((t) => seules.has(t.mark)).map((t) => Math.abs(t.n));
    const raison = parLaMain ? 'l’attache d’un de leurs abouts a été effacée à la main' : 'leurs abouts n’ont pas trouvé d’attache sur les pièces qu’ils rejoignent';
    return [
      `Diagonales ${[...seules].sort(compareReperes).join(', ')} vérifiées en barre, alors que ${raison} : plats, goussets et boulons ` +
        `restent à prévoir au bureau d’études, pour ${decimal(Math.max(0, ...efforts), 1)} kN au plus par diagonale.`,
    ];
  });
}

/** « contreventement de pignon » pour une diagonale posée au pignon ouest et au pignon est. */
function debutCommun(textes: readonly string[]): string {
  const [premier, ...autres] = textes.map((t) => t.split(' '));
  if (!premier) return '';
  const n = premier.findIndex((mot, i) => autres.some((a) => a[i] !== mot));
  return premier.slice(0, n < 0 ? undefined : n).join(' ');
}

/** Un about de diagonale : son plat, le gousset qui lui fait face et la pièce qui porte ce gousset. */
function verifierUneAttache(
  model: StructuralModel,
  bolt: BoltSpec,
  tube: Member,
  plat: Plate,
  N: number,
): { appui: string; verifs: VerifAssemblage[] } | null {
  const trous = plat.holes.map((h) => point(plat, h.at));
  // Le gousset du plat : celui dont un trou est COAXIAL à un trou du plat —
  // les deux tôles sont accolées, leurs plans moyens à une épaisseur l'un de l'autre.
  const n = cross(plat.u, plat.v);
  const coaxial = (a: Vec3, b: Vec3): boolean => {
    const d = sub(a, b);
    const e = sub(d, scale(n, dot(d, n)));
    return Math.hypot(e.x, e.y, e.z) < 1;
  };
  const gousset = model.plates.find(
    (pl) => pl.kind === 'gousset-cv' && pl.holes.some((h) => trous.some((q) => coaxial(point(pl, h.at), q))),
  );
  if (!gousset) return null;
  const appui = model.members.find((m) => m.id === gousset.porteur);
  if (!appui) return null;
  const nB = plat.holes.length;
  const verifs: VerifAssemblage[] = [];

  verifs.push(verif('cisaillement des boulons', N / nB / 1000, fvRd(bolt) / 1000, 'kN'));

  // Plat tiré vers le tube : il se déchire vers son bout libre.
  const ys = plat.holes.map((h) => h.at.y).sort((a, b) => a - b);
  const bout = Math.min(...plat.outline.map((q) => q.y));
  const largeur = Math.max(...plat.outline.map((q) => q.z)) - Math.min(...plat.outline.map((q) => q.z));
  const pincesPlat = { e1: (ys[0] as number) - bout, p1: nB > 1 ? (ys[1] as number) - (ys[0] as number) : 0, e2: largeur / 2 };
  verifs.push(verif('pression diamétrale sur le plat', N / nB / 1000, fbRd(bolt, plat.thickness, plat.grade, pincesPlat) / 1000, 'kN'));

  // Gousset tiré vers le tube : pince mesurée sur son contour, au-delà du dernier boulon.
  const dir = { y: dot(plat.u, gousset.u), z: dot(plat.u, gousset.v) };
  const pincesGousset = {
    e1: Math.min(...gousset.holes.map((h) => rayon(gousset.outline, h.at, dir))),
    p1: pincesPlat.p1,
    e2: Math.min(...gousset.holes.map((h) => bord(gousset.outline, h.at))),
  };
  verifs.push(verif('pression diamétrale sur le gousset', N / nB / 1000, fbRd(bolt, gousset.thickness, gousset.grade, pincesGousset) / 1000, 'kN'));

  // Cordons : ceux que porte le modèle, avec leur gorge et leur longueur.
  const cordons = (id: string, nuance: Plate['grade']): number =>
    model.welds
      .filter((w) => w.between[1] === id)
      .reduce((s, w) => s + longueurDeposee(w) * resistanceParMm(w.throat, nuance), 0);
  verifs.push(verif('cordons du plat dans la fente', N / 1000, cordons(plat.id, plat.grade) / 1000, 'kN'));
  verifs.push(verif('cordons du gousset sur la pièce porteuse', N / 1000, cordons(gousset.id, gousset.grade) / 1000, 'kN'));

  // Section nette du tube, amputée des deux lèvres de la fente (EN 1993-1-1, 6.2.3).
  const prTube = getProfile(tube.profileId);
  if (prTube.shape === 'CHS' || prTube.shape === 'BOX' || prTube.shape === 'RECT') {
    const net = prTube.A - 2 * (plat.thickness + 2) * prTube.t;
    const nuRd = (0.9 * net * getGrade(tube.grade).fu) / GAMMA_M2;
    verifs.push(verif('section nette du tube à la fente', N / 1000, nuRd / 1000, 'kN'));
  }
  return { appui: getProfile(appui.profileId).id, verifs };
}

/* ------------------------------------------------------------------ */

export function point(pl: Plate, q: Pt2): Vec3 {
  return add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z)));
}

/** Distance d'un point au contour, le long d'une direction (rayon lancé dans la tôle). */
function rayon(contour: readonly Pt2[], o: Pt2, d: Pt2): number {
  let mini = Infinity;
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i] as Pt2;
    const b = contour[(i + 1) % contour.length] as Pt2;
    const ex = b.y - a.y;
    const ez = b.z - a.z;
    const det = d.y * -ez - d.z * -ex;
    if (Math.abs(det) < 1e-12) continue;
    const wy = a.y - o.y;
    const wz = a.z - o.z;
    const t = (wy * -ez - wz * -ex) / det;
    const u = (d.y * wz - d.z * wy) / det;
    if (t > 0 && u >= 0 && u <= 1) mini = Math.min(mini, t);
  }
  return mini;
}

/** Plus courte distance d'un point au contour : la pince transversale la plus faible. */
export function bord(contour: readonly Pt2[], o: Pt2): number {
  let mini = Infinity;
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i] as Pt2;
    const b = contour[(i + 1) % contour.length] as Pt2;
    const ey = b.y - a.y;
    const ez = b.z - a.z;
    const l2 = ey * ey + ez * ez;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((o.y - a.y) * ey + (o.z - a.z) * ez) / l2)) : 0;
    mini = Math.min(mini, Math.hypot(o.y - (a.y + t * ey), o.z - (a.z + t * ez)));
  }
  return mini;
}
