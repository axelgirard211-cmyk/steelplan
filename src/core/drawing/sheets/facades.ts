import { getProfile } from '../../catalog/index';
import type { StructuralModel } from '../../build/types';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { v3, type Vec3 } from '../../math/vec3';
import { buildingLength, frameStations, ridgeHeight } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import type { FaceOuverture } from '../../model/ouvertures';
import { cadrerSurFeuille, type Marges } from '../cadrage';
import { renvoiDeDetail } from '../coupeRepere';
import { dessinerCadre } from '../layout';
import { dessinerOuvertures } from '../ouvertures';
import { etiqueterPieces } from '../reperage';
import { DrawScene, pt, unionBbox, type Bbox, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { coinsDeSection, embrasser, emprise, silhouette, tracer } from '../silhouette';
import {
  appliquer,
  project,
  VUE_LONG_PAN,
  VUE_LONG_PAN_ARRIERE,
  VUE_PIGNON_OUEST,
  VUE_TRANSVERSALE,
  type Transform2D,
  type ViewDir,
} from '../view';
import type { EnsembleOptions, RenvoiDetail } from './ensemble';
import { HAUTEUR_TRAME, LARGEUR_NIVEAUX, niveauxACote, solSous, trameSousLaVue, type Repere } from './habillage';
import { contoursDesJarrets, tracerJarrets } from './reperageVues';

/**
 * LES QUATRE FAÇADES.
 *
 * ⚠ Le dossier n'en portait qu'UNE : l'élévation du long pan avant. Les trois
 * autres faces n'existaient nulle part — et la « coupe de pignon » n'en tenait
 * pas lieu, parce qu'une coupe et une façade ne montrent pas la même chose. Une
 * coupe tranche le bâtiment et montre ce qu'il y a DEDANS ; une façade se
 * regarde de l'extérieur et montre ce qu'on VOIT : le bardage, ses lisses, ses
 * potelets, ses contreventements. C'est le document que lit le bardeur, et celui
 * sur lequel on repère une ouverture.
 *
 * Chaque façade est vue DE L'EXTÉRIEUR, ce qui impose de retourner le repère
 * pour deux d'entre elles. Dessiner les quatre avec la même direction de regard
 * en donnerait deux en miroir : les files se liraient de droite à gauche, et le
 * bardeur poserait son calepinage à l'envers.
 */

export type Face = 'avant' | 'arriere' | 'ouest' | 'est';

/**
 * Correspondance entre la face du dossier et celle des ouvertures.
 *
 * ⚠ Deux vocabulaires cohabitent, et c'est délibéré : le dossier parle
 * d'« avant » et d'« arrière », qui se lisent sur une planche ; le modèle parle
 * de « long pan gauche » et « droit », qui se rapportent aux axes. La table les
 * relie en un seul endroit, plutôt que de laisser chaque appelant deviner
 * lequel des deux long pans est l'avant.
 */
export const FACE_OUVERTURE: Readonly<Record<Face, FaceOuverture>> = {
  avant: 'long-pan-gauche',
  arriere: 'long-pan-droit',
  ouest: 'pignon-ouest',
  est: 'pignon-est',
};

const LIBELLES: Readonly<Record<Face, string>> = {
  avant: 'Façade long pan avant',
  arriere: 'Façade long pan arrière',
  ouest: 'Façade pignon ouest',
  est: 'Façade pignon est',
};

const VUES: Readonly<Record<Face, ViewDir>> = {
  avant: VUE_LONG_PAN,
  arriere: VUE_LONG_PAN_ARRIERE,
  ouest: VUE_PIGNON_OUEST,
  est: VUE_TRANSVERSALE,
};

/** Niveaux à gauche, repères des pièces tout autour, files et cotes dessous (mm papier). */
const MARGES: Marges = { gauche: LARGEUR_NIVEAUX + 3, droite: 28, haut: 20, bas: HAUTEUR_TRAME };

export function sheetFacade(
  model: StructuralModel,
  p: ProjectParams,
  face: Face,
  opts: EnsembleOptions,
  renvois: readonly RenvoiDetail[] = [],
): Sheet {
  const g = p.grid;
  const L = buildingLength(g);
  const longPan = face === 'avant' || face === 'arriere';
  const v = VUES[face];
  const titre = LIBELLES[face];

  /*
   * ⚠ Ce qu'on garde, c'est la MOITIÉ du bâtiment située de ce côté. Tout garder
   * superposerait les deux façades opposées et rendrait le dessin illisible ;
   * ne garder que le plan de la façade ferait disparaître la toiture, qui fait
   * pourtant partie de ce qu'on voit.
   */
  const visibles = model.members.filter((m) => duCote(m, face, g.span, L));
  const pignon = longPan ? null : face === 'ouest' ? 0 : L;
  /*
   * Les pièces qui ABOUTISSENT sur la façade — pannes et lisses vues en bout sur
   * un pignon — se voient par leur section, mais SANS hachures : on ne les coupe
   * pas, on les regarde. Hachurer ferait de cette façade une coupe.
   */
  const enBout = pignon === null ? [] : model.members.flatMap((m) => boutSur(m, pignon));
  const jarrets = pignon === null ? [] : contoursDesJarrets(model, pignon, v);
  const bati = embrasser(emprise(visibles, v), [...enBout.flatMap(({ m, ou }) => coinsDeSection(m, v, ou)), ...jarrets.flat()]);
  const cercles = renvois.map((r) => ({ c: project(r.point, v), r: r.rayon }));
  const objet = cercles.reduce((e, { c, r }) => unionBbox(e, { min: pt(c.x - r, c.y - r), max: pt(c.x + r, c.y + r) }), bati);
  const { format, echelle, t, fenetre } = cadrerSurFeuille(objet, renvois.length > 0 ? { ...MARGES, bas: HAUTEUR_TRAME + 6 } : MARGES, opts.format);
  const s = new DrawScene();
  dessinerCadre(s, format, { meta: opts.meta, titre, echelle, page: opts.page, total: opts.total });
  const dessin: Bbox = { min: appliquer(t, bati.min), max: appliquer(t, bati.max) };

  for (const m of visibles) {
    // Le poteau et le potelet portent la façade : ils ressortent. Le reste est
    // du remplissage, tracé fin pour ne pas concurrencer la trame.
    const fort = m.role === 'poteau' || m.role === 'potelet';
    tracer(s, t, silhouette(m, v), fort ? 'contour' : 'contour-fin');
  }
  tracerJarrets(s, t, jarrets, false);
  for (const { m, ou } of enBout) sectionVue(s, t, m, v, ou);

  const P = (x: number, y: number, z: number): Pt => appliquer(t, project(v3(x, y, z), v));
  const ySol = P(0, 0, 0).y;
  solSous(s, dessin, ySol);

  /*
   * ⚠ Les ouvertures se tracent APRÈS l'ossature, pour que leur rectangle reste
   * lisible par-dessus les lisses qui l'entourent. C'est la façade qui situe une
   * ouverture : le chevêtre seul se lirait comme un renfort de bardage, pas
   * comme un portail de quatre mètres.
   */
  dessinerOuvertures(s, t, v, p, FACE_OUVERTURE[face]);

  // Renvois de détail avant les cotes et le repérage : les unes passent dessous,
  // les étiquettes les contournent.
  const centreVue = P(L / 2, g.span / 2, g.eaveHeight / 2);
  const bulles = renvois.map((r) => {
    const c = appliquer(t, project(r.point, v));
    return renvoiDeDetail(s, c, r.rayon * t.facteur, r.lettre, { x: c.x - centreVue.x, y: c.y - centreVue.y });
  });

  /*
   * La trame dans le sens de la façade, les niveaux à côté. Sur un long pan c'est
   * la chaîne des travées, sur un pignon celle des potelets : les repères que le
   * bardeur emploie pour caler son calepinage.
   */
  const files: Repere[] = longPan
    ? frameStations(g).map((x, i) => ({ x: P(x, 0, 0).x, v: x, file: `${i + 1}` }))
    : [
        { x: P(0, 0, 0).x, v: 0, file: 'A' },
        ...visibles.filter((m) => m.role === 'potelet').map((m) => ({ x: P(0, m.start.y, 0).x, v: m.start.y })),
        { x: P(0, g.span, 0).x, v: g.span, file: 'B' },
      ];
  trameSousLaVue(s, files, Math.min(ySol, ...bulles.map((b) => b.y0 + 5), ...cercles.map(({ c, r }) => appliquer(t, pt(c.x, c.y - r)).y + 6)));
  // À une pente, le long pan haut monte d'un trait jusqu'à son égout : celui d'en face ne s'y voit pas.
  const egout = g.roofType === 'monopente' && face === 'arriere' ? [] : [g.eaveHeight];
  const niveaux = [0, ...egout, ridgeHeight(g)].filter((z, i, l) => i === 0 || z - (l[i - 1] as number) > 1);
  niveauxACote(s, niveaux.map((z) => ({ y: P(0, 0, z).y, altitude: z })), dessin.min.x, -1);

  /*
   * ⚠ REPÉRAGE EN DERNIER, et ce n'est pas un détail d'ordonnancement : les
   * étiquettes doivent éviter la cotation et les bulles de file déjà tracées.
   * Les poser avant reviendrait à les placer en aveugle, puis à écrire les cotes
   * par-dessus — c'est-à-dire à rendre les deux illisibles.
   */
  etiqueterPieces(s, t, v, visibles, {
    fenetre,
    occupe: [{ x0: fenetre.min.x - 40, y0: fenetre.min.y - 40, x1: fenetre.max.x + 40, y1: ySol }, ...bulles],
  });

  return { id: `facade-${face}`, kind: 'elevation', titre, format, echelle, scene: s };
}

/* ------------------------------------------------------------------ */

/** La pièce est-elle du côté de cette façade ? */
function duCote(m: Member, face: Face, span: number, longueur: number): boolean {
  switch (face) {
    case 'avant':
      return m.start.y < span / 2 && m.end.y < span / 2;
    case 'arriere':
      return m.start.y > span / 2 && m.end.y > span / 2;
    case 'ouest':
      return m.start.x < longueur / 2 && m.end.x < longueur / 2;
    default:
      return m.start.x > longueur / 2 && m.end.x > longueur / 2;
  }
}

/** Une pièce qui s'arrête dans le plan d'un pignon, et le bout qu'on y voit. */
function boutSur(m: Member, plan: number): { m: Member; ou: Vec3 }[] {
  const a = Math.abs(m.start.x - plan) < 1;
  const b = Math.abs(m.end.x - plan) < 1;
  // Une seule extrémité dans le plan : la pièce s'y arrête et se voit en bout.
  return a === b ? [] : [{ m, ou: a ? m.start : m.end }];
}

/**
 * Section d'une pièce vue en bout, contour seul.
 *
 * ⚠ Sans hachures, contrairement à `sectionCoupee`. La hachure signifie « matière
 * tranchée par le plan de coupe » ; sur une façade, rien n'est tranché.
 */
function sectionVue(s: DrawScene, t: Transform2D, m: Member, v: ViewDir, centre: Vec3): void {
  const profil = getProfile(m.profileId);
  const contour = sectionOutline(profil, 6);
  const f = memberFrame(m);

  const versVue = (q: { y: number; z: number }): Pt => {
    const global = {
      x: centre.x + f.ay.x * q.y + f.az.x * q.z,
      y: centre.y + f.ay.y * q.y + f.az.y * q.z,
      z: centre.z + f.ay.z * q.y + f.az.z * q.z,
    };
    return appliquer(t, project(global, v));
  };
  s.polyligne(contour.outer.map(versVue), true, 'contour-fin');
}
