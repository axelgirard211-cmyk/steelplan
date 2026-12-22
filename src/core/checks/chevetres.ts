import type { ActionIntensities } from '../analysis/loadCases';
import type { ChargePonctuelle } from '../analysis/poutre';
import { plateMassKg } from '../build/buildProject';
import { lissesCourantes, niveauDAppui, ouverturesValides, traveeDe } from '../build/secondaire/ouvertures';
import type { StructuralModel } from '../build/types';
import { getProfile } from '../catalog/index';
import { cutLengths, memberMassKg, type Member } from '../geometry/member';
import { decimal } from '../math/nombre';
import { buildingLength, ridgeHeight } from '../model/grid';
import { longueurFacade, type FaceOuverture } from '../model/ouvertures';
import type { ProjectParams } from '../model/project';

/**
 * CE QUE REÇOIVENT LES CHEVÊTRES D'OUVERTURE, et les lisses qui les tiennent.
 *
 * ⚠ Ces barres sortaient du rapport avec « sollicitations non déterminables ». Elles se
 * calculent pourtant à la main :
 *  - un MONTANT porte du sol à la lisse de tête, et reprend la moitié de l'ouverture et la
 *    moitié de ce qui le sépare du poteau voisin ;
 *  - un LINTEAU porte d'un montant à l'autre la moitié de la hauteur comprise entre le sol,
 *    ou la traverse basse, et la lisse de tête ; une TRAVERSE BASSE, la moitié de celle que
 *    bornent le linteau et la lisse du dessous ;
 *  - la LISSE DE TÊTE reçoit, en plus de son bardage, la réaction des montants.
 *
 * ⚠ Le vent sur la fermeture est compté DEUX FOIS : en entier sur les montants, puis en
 * entier sur le linteau. Un rideau ou une porte sectionnelle porte d'un jambage à l'autre,
 * un vantail coulissant du sol au linteau, et rien dans le projet ne dit lequel ce sera.
 *
 * ⚠ Une seconde ouverture dans la même travée n'allège pas le montant : ce qu'elle retire
 * d'un côté lui revient par les lisses qui passent au-dessus d'elle. On compte donc jusqu'au
 * poteau, jamais jusqu'au montant voisin.
 */
export interface ChargeDeChevetre {
  /** Portée sous le vent (mm). */
  readonly portee: number;
  /** Bande de façade dont la pièce reprend le vent (mm), et ce vent (kN/m²). */
  readonly bande: number;
  readonly vent: number;
  /** Plus grande distance entre deux maintiens latéraux (mm). */
  readonly maintien: number;
  /** Poids réparti d'une barre couchée, sans coefficient (N/mm). */
  readonly poidsEnTravers: number;
  /** Montant : il descend au sol, et y rend la moitié de son vent. */
  readonly debout: boolean;
  /** Poids au pied d'un montant, sans coefficient (N). */
  readonly poidsEnBout: number;
  /** Réactions de vent des montants tenus, sans coefficient (N). */
  readonly montants: readonly ChargePonctuelle[];
}

/** Menuiserie d'un châssis, vitrage compris : elle pose sur la traverse basse (kN/m²). */
const POIDS_DE_CHASSIS = 0.35;

/** Charges des barres de chevêtre et des lisses de tête, par identifiant de barre. */
export function chargesDesChevetres(p: ProjectParams, model: StructuralModel, q: ActionIntensities): Map<string, ChargeDeChevetre> {
  const out = new Map<string, ChargeDeChevetre>();
  const ouvertures = ouverturesValides(p);
  if (ouvertures.length === 0) return out;

  const pese = p.loads.loads.includeSelfWeight;
  const lineique = (m: Member): number => (pese ? (getProfile(m.profileId).G * 9.81) / 1000 : 0);
  const parId = new Map(model.members.map((m) => [m.id, m]));
  const lisses = model.members.filter((m) => m.role === 'lisse');
  /** Lisses boulonnées sur un plat, par identifiant de plat. */
  const surLePlat = new Map<string, Member>();
  for (const li of lisses) for (const h of li.holes) surLePlat.set(h.from, li);
  const tenus = new Map<Member, { face: FaceOuverture; montants: ChargePonctuelle[] }>();

  for (const o of ouvertures) {
    const [mg, md, lt, tb] = ['MG', 'MD', 'LT', 'TB'].map((x) => parId.get(`${o.id}-${x}`));
    if (!mg || !md || !lt) continue;
    const abscisse = (m: Member): number => (o.face.startsWith('long-pan') ? m.start.x : m.start.y);
    const [a, b] = traveeDe(p, o);
    const [sg, sd] = [abscisse(mg), abscisse(md)];
    const appui = niveauDAppui(p, o);
    const tete = o.allege + o.hauteur;
    const vent = ventSurOuverture(p, q, o.face, (a + sg) / 2, (sd + b) / 2);
    const chassis = pese && tb ? POIDS_DE_CHASSIS * o.hauteur : 0;

    const couche = (m: Member, bande: number, poidsPorte: number): void => {
      const portee = cutLengths(m).axis;
      out.set(m.id, { portee, bande, vent, maintien: portee, poidsEnTravers: lineique(m) + poidsPorte / 1000, debout: false, poidsEnBout: 0, montants: [] });
    };
    couche(lt, (appui - o.allege) / 2, (q.gBardage * (appui - tete)) / 2);
    if (tb) {
      const dessous = lisses.filter((x) => entre(o.face, p, x, sg, sd) && x.start.z < o.allege).reduce((z, x) => Math.max(z, x.start.z), 0);
      couche(tb, (tete - dessous) / 2, (q.gBardage * (o.allege - dessous)) / 2 + chassis);
    }

    for (const [m, voisin] of [
      [mg, sg - a],
      [md, b - sd],
    ] as const) {
      const bande = (voisin + sd - sg) / 2;
      const plats = model.plates.filter((x) => x.porteur === m.id);
      const kg = memberMassKg(m) + plats.reduce((t, x) => t + plateMassKg(x), 0) + (memberMassKg(lt) + (tb ? memberMassKg(tb) : 0)) / 2;
      const maintiens = plats.flatMap((x) => surLePlat.get(x.id)?.start.z ?? []);
      out.set(m.id, {
        portee: appui,
        bande,
        vent,
        maintien: plusGrandIntervalle([0, ...maintiens, appui]),
        poidsEnTravers: 0,
        debout: true,
        poidsEnBout: pese ? 9.81 * kg + (chassis * o.largeur) / 2000 : 0,
        montants: [],
      });
      // Sa tête, sur la lisse qui la tient : à mi-distance de ses boulons.
      const lisse = surLePlat.get(`${m.id}-ALT`);
      if (!lisse) continue;
      const trous = lisse.holes.filter((h) => h.from === `${m.id}-ALT`);
      const s = trous.reduce((t, h) => t + h.s, 0) / trous.length;
      const deja = tenus.get(lisse) ?? { face: o.face, montants: [] };
      deja.montants.push({ s, v: (vent * bande * appui) / 2000 });
      tenus.set(lisse, deja);
    }
  }

  for (const [li, { face, montants }] of tenus) {
    const portee = cutLengths(li).axis;
    // Seule sur sa façade, elle en reprend la moitié de la hauteur.
    const bande = lissesCourantes(p, face).length > 0 ? model.spacings.rails : p.grid.eaveHeight / 2;
    out.set(li.id, {
      portee,
      bande,
      vent: Math.max(q.wMur, q.wToit),
      // Un montant pose au sol : il retient la lisse de se déplacer vers le haut ou vers le bas.
      maintien: plusGrandIntervalle([0, ...montants.map((x) => x.s), portee]),
      poidsEnTravers: lineique(li) + (q.gBardage * bande) / 1000,
      debout: false,
      poidsEnBout: 0,
      montants,
    });
  }
  return out;
}

function plusGrandIntervalle(abscisses: readonly number[]): number {
  const l = [...abscisses].sort((x, y) => x - y);
  return Math.max(...l.slice(1).map((x, i) => x - (l[i] as number)));
}

/** La lisse est-elle sur cette façade, entre les deux montants ? */
function entre(face: FaceOuverture, p: ProjectParams, m: Member, sg: number, sd: number): boolean {
  const longPan = face.startsWith('long-pan');
  const [s0, s1] = longPan ? [m.start.x, m.end.x] : [m.start.y, m.end.y];
  if (Math.min(s0, s1) < sg || Math.max(s0, s1) > sd) return false;
  // Le plus proche des deux plans de façade parallèles.
  const premier = longPan ? m.start.y < p.grid.span / 2 : m.start.x < buildingLength(p.grid) / 2;
  return premier === (face === 'long-pan-gauche' || face === 'pignon-ouest');
}

/* ------------------------------------------------------------------ */

/**
 * Largeur de la zone A au bout d'une façade, là où le vent qui la longe arrache le plus :
 * e/5, avec e = min(b ; 2h) et b la dimension du bâtiment en travers de ce vent
 * (EN 1991-1-4 § 7.2.2, figure 7.5).
 */
export function zoneDAngle(p: ProjectParams, face: FaceOuverture): number {
  const travers = face.startsWith('long-pan') ? p.grid.span : buildingLength(p.grid);
  return Math.min(travers, 2 * ridgeHeight(p.grid)) / 5;
}

/**
 * Vent sur une ouverture dont les montants reprennent la façade de s0 à s1 (kN/m²) : près
 * d'un angle, la succion locale que reçoivent les lisses ; ailleurs, la pression de façade,
 * qui dépasse toujours la succion de la zone B (0,8 + 0,2 contre 0,7 + 0,3 au moins).
 */
function ventSurOuverture(p: ProjectParams, q: ActionIntensities, face: FaceOuverture, s0: number, s1: number): number {
  const angle = zoneDAngle(p, face);
  return s0 < angle || s1 > longueurFacade(p.grid, face) - angle ? Math.max(q.wMur, q.wToit) : q.wMur;
}

/** Ce que le calcul des ouvertures suppose, pour le rapport. */
export function hypothesesDesOuvertures(p: ProjectParams, q: ActionIntensities): string[] {
  const faces = [...new Set(ouverturesValides(p).map((o) => o.face))];
  if (faces.length === 0) return [];
  const [courant, angle] = [q.wMur, Math.max(q.wMur, q.wToit)].map((w) => decimal(w, 2));
  const largeurs = [...new Set(faces.map((f) => decimal(zoneDAngle(p, f) / 1000, 2)))].join(' ou ');
  return [
    'Ouvertures : montants articulés au sol et sur la lisse de tête, linteaux et traverses basses articulés sur les ' +
      'montants, torsion des profils ouverts négligée. Le vent sur la fermeture est compté en entier sur les montants, ' +
      'puis en entier sur le linteau, selon qu’elle porte d’un côté à l’autre ou de bas en haut. ' +
      `Vent retenu : ${courant} kN/m²${angle === courant ? '' : `, ${angle} kN/m² à moins de ${largeurs} m d’un angle`}. ` +
      `Un châssis pèse ${decimal(POIDS_DE_CHASSIS, 2)} kN/m² sur sa traverse basse. Le poids des portes n’est pas compté : ` +
      'un portail suspendu au linteau est à lui ajouter.',
  ];
}
