import type { ActionIntensities } from '../analysis/loadCases';
import { surDeuxAppuis, type ChargePonctuelle, type ChargesDePoutre } from '../analysis/poutre';
import { plateMassKg } from '../build/buildProject';
import { niveauDAppui, ouverturesValides, traveeDe } from '../build/secondaire/ouvertures';
import type { StructuralModel } from '../build/types';
import { getProfile } from '../catalog/index';
import { cutLengths, memberMassKg, type Member } from '../geometry/member';
import { decimal } from '../math/nombre';
import type { Vec3 } from '../math/vec3';
import { buildingLength, ridgeHeight } from '../model/grid';
import { longueurFacade, type FaceOuverture, type Ouverture } from '../model/ouvertures';
import type { ProjectParams } from '../model/project';
import { plusGrandIntervalle } from './lisses';

/**
 * CE QUE REÇOIVENT LES CHEVÊTRES D'OUVERTURE, et les lisses qui les tiennent.
 *
 * ⚠ Ces barres sortaient du rapport avec « sollicitations non déterminables ». Chacune est
 * pourtant une poutre sur deux appuis, et le vent s'y suit de proche en proche :
 *  - la tôle porte d'une lisse à l'autre, et chaque lisse prend de mi-hauteur à mi-hauteur ;
 *  - un MONTANT porte du sol à la lisse de tête, et reçoit les lisses coupées, le linteau, la
 *    traverse basse et la moitié de la fermeture, chacun à son niveau ;
 *  - la LISSE DE TÊTE reçoit, en plus de son bardage, la tête des montants. Elle peut finir
 *    sur le montant d'une ouverture voisine plus haute, qui reçoit alors son bout.
 *
 * ⚠ Le vent sur la fermeture est compté DEUX FOIS : en entier sur les montants, puis en
 * entier sur le linteau et la traverse basse. Un rideau ou une porte sectionnelle porte d'un
 * jambage à l'autre, un vantail coulissant du sol au linteau, et rien dans le projet ne dit
 * lequel ce sera.
 */
export interface ChargeDeChevetre {
  /** Portée sous le vent (mm). */
  readonly portee: number;
  /** Vent, sans coefficient. */
  readonly vent: ChargesDePoutre;
  /** Plus grande distance entre deux maintiens latéraux (mm). */
  readonly maintien: number;
  /** Poids réparti d'une barre couchée, sans coefficient (N/mm). */
  readonly poidsEnTravers: number;
  /** Montant : ce qu'il rend au sol, sans coefficient (N). */
  readonly pied: { readonly poids: number; readonly vent: number } | null;
}

/** Menuiserie d'un châssis, vitrage compris : elle pose sur la traverse basse (kN/m²). */
const POIDS_DE_CHASSIS = 0.35;

/**
 * Charges des barres de chevêtre et des lisses de tête, par identifiant de barre ; `bandes` est celui des lisses.
 *
 * `null` : la main a ôté un des deux montants de l'ouverture. Ce que reçoivent l'autre, le
 * linteau et la lisse qui tenait leurs têtes ne se lit plus sur ce qui reste. ⚠ La lisse
 * passait pour une lisse courante, déchargée des montants : elle en était d'autant mieux vérifiée.
 */
export function chargesDesChevetres(p: ProjectParams, model: StructuralModel, q: ActionIntensities, bandes: ReadonlyMap<string, number>): Map<string, ChargeDeChevetre | null> {
  const out = new Map<string, ChargeDeChevetre | null>();
  // De la plus basse à la plus haute : une lisse de tête s'appuie sur un montant voisin plus
  // haut qu'elle, jamais l'inverse.
  const ouvertures = ouverturesValides(p)
    .map((o) => ({ o, appui: niveauDAppui(p, o) }))
    .sort((x, y) => x.appui - y.appui);
  if (ouvertures.length === 0) return out;

  const pese = p.loads.loads.includeSelfWeight;
  const lineique = (m: Member): number => (pese ? (getProfile(m.profileId).G * 9.81) / 1000 : 0);
  const parId = new Map(model.members.map((m) => [m.id, m]));
  const lisses = model.members.filter((m) => m.role === 'lisse');
  /** Lisses de tête : la réaction des montants qu'elles tiennent. */
  const tetes = new Map<Member, ChargePonctuelle[]>();
  const lisseDeTete = (montant: Member): Member | undefined => lisses.find((li) => li.holes.some((h) => h.from === `${montant.id}-ALT`));
  const indeterminees = new Set<string>();

  for (const { o, appui } of ouvertures) {
    const [mg, md, lt, tb] = ['MG', 'MD', 'LT', 'TB'].map((x) => parId.get(`${o.id}-${x}`));
    if (!mg || !md) {
      const reste = mg ?? md;
      for (const m of [reste, lt, tb, reste && lisseDeTete(reste)]) if (m) indeterminees.add(m.id);
      continue;
    }
    const le = (v: Vec3): number => (o.face.startsWith('long-pan') ? v.x : v.y);
    const [a, b] = traveeDe(p, o);
    const [sg, sd] = [le(mg.start), le(md.start)];
    const tete = o.allege + o.hauteur;
    /** Vent sur l'ouverture et ses abords (N/mm²). */
    const w = ventSurOuverture(p, q, o.face, (a + sg) / 2, (sd + b) / 2) / 1000;
    /** Montants et porteurs de la façade : ce sur quoi une lisse coupée s'appuie. */
    const porteurs = [a, b, ...ouvertures.filter((x) => x.o.face === o.face).flatMap((x) => axesDesMontants(x.o, parId, le))];
    const arrivantSur = (m: Member): Member[] => {
      const plats = new Set(model.plates.filter((x) => x.porteur === m.id && x.id !== `${m.id}-ALT`).map((x) => x.id));
      return lisses.filter((li) => li.holes.some((h) => plats.has(h.from)));
    };

    // Entre les montants : lisses sous l'allège et au-dessus du linteau.
    const dedans = arrivantSur(mg).filter((li) => le(li.end) > sg + 1 && le(li.start) > sg);
    const dessous = Math.max(0, ...dedans.map((li) => li.start.z).filter((z) => z < o.allege));
    const dessus = Math.min(appui, ...dedans.map((li) => li.start.z).filter((z) => z > tete));

    const chassis = pese && tb ? (POIDS_DE_CHASSIS * o.hauteur) / 1000 : 0;
    /** Linteau ou traverse basse : la moitié de la fermeture, et la moitié du bardage voisin, haut de `voisin`. */
    const couche = (m: Member, voisin: number, porte: number): void => {
      const portee = cutLengths(m).axis;
      const vent = { reparties: [{ de: 0, a: portee, q: (w * (o.hauteur + voisin)) / 2 }], ponctuelles: [] };
      out.set(m.id, { portee, vent, maintien: portee, poidsEnTravers: lineique(m) + (q.gBardage * voisin) / 2000 + porte, pied: null });
    };
    // Le linteau effacé, ce qu'il prenait au vent va toujours aux montants : la façade n'a pas changé.
    if (lt) couche(lt, dessus - tete, 0);
    if (tb) couche(tb, o.allege - dessous, chassis);

    const demi = (sd - sg) / 2;
    const niveauxDedans = [0, ...dedans.map((li) => li.start.z), o.allege, tete, appui];
    for (const m of [mg, md]) {
      const s = le(m.start);
      const arrivees = arrivantSur(m);
      const dehors = arrivees.filter((li) => !dedans.includes(li));
      const niveauxDehors = [0, ...dehors.map((li) => li.start.z), appui];
      const ponctuelles: ChargePonctuelle[] = [
        ...dehors.map((li) => {
          const bout = Math.abs(le(li.start) - s) > Math.abs(le(li.end) - s) ? li.start : li.end;
          const autre = plusProche(porteurs, le(bout));
          const v = w * hauteurReprise(li.start.z, niveauxDehors) * (Math.abs(autre - s) / 2) + reactionAuBout(li, tetes.get(li) ?? [], bout === li.start);
          return { s: li.start.z, v };
        }),
        ...dedans.map((li) => ({ s: li.start.z, v: w * hauteurReprise(li.start.z, niveauxDedans) * demi })),
        { s: lt?.start.z ?? tete, v: (w * (dessus - tete) * demi) / 2 },
        ...(tb ? [{ s: tb.start.z, v: (w * (o.allege - dessous) * demi) / 2 }] : []),
      ];
      const vent = { reparties: [{ de: o.allege, a: tete, q: w * demi }], ponctuelles };
      const { appuis } = surDeuxAppuis(appui, vent, 1);
      const kg =
        memberMassKg(m) +
        model.plates.filter((x) => x.porteur === m.id).reduce((t, x) => t + plateMassKg(x), 0) +
        ((lt ? memberMassKg(lt) : 0) + (tb ? memberMassKg(tb) : 0)) / 2;
      out.set(m.id, {
        portee: appui,
        vent,
        maintien: plusGrandIntervalle([0, ...arrivees.map((li) => li.start.z), appui]),
        poidsEnTravers: 0,
        pied: { poids: pese ? 9.81 * kg + (chassis * o.largeur) / 2 : 0, vent: appuis[0] },
      });

      // Sa tête, sur la lisse qui la tient : à mi-distance de ses boulons.
      const lisse = lisseDeTete(m);
      if (!lisse) continue;
      const trous = lisse.holes.filter((h) => h.from === `${m.id}-ALT`);
      const tenus = tetes.get(lisse) ?? [];
      tenus.push({ s: trous.reduce((t, h) => t + h.s, 0) / trous.length, v: appuis[1] });
      tetes.set(lisse, tenus);
    }
  }

  for (const [li, montants] of tetes) {
    const portee = cutLengths(li).axis;
    const bande = bandes.get(li.id) ?? 0;
    out.set(li.id, {
      portee,
      vent: { reparties: [{ de: 0, a: portee, q: (Math.max(q.wMur, q.wToit) * bande) / 1000 }], ponctuelles: montants },
      // Un montant pose au sol : il retient la lisse de se déplacer vers le haut ou vers le bas.
      maintien: plusGrandIntervalle([0, ...montants.map((x) => x.s), portee]),
      poidsEnTravers: lineique(li) + (q.gBardage * bande) / 1000,
      pied: null,
    });
  }
  for (const id of indeterminees) out.set(id, null);
  return out;
}

function axesDesMontants(o: Ouverture, parId: ReadonlyMap<string, Member>, le: (v: Vec3) => number): number[] {
  return ['MG', 'MD'].flatMap((x) => {
    const m = parId.get(`${o.id}-${x}`);
    return m ? [le(m.start)] : [];
  });
}

const plusProche = (l: readonly number[], s: number): number => l.reduce((x, y) => (Math.abs(y - s) < Math.abs(x - s) ? y : x));

/** Hauteur de façade que reprend une lisse : de mi-distance en mi-distance de ses voisins (mm). */
function hauteurReprise(z: number, niveaux: readonly number[]): number {
  return (Math.min(...niveaux.filter((n) => n > z)) - Math.max(...niveaux.filter((n) => n < z))) / 2;
}

/** Part des charges ponctuelles d'une lisse qui descend à l'un de ses bouts (N). */
function reactionAuBout(li: Member, charges: readonly ChargePonctuelle[], autreBoutAuDepart: boolean): number {
  const L = cutLengths(li).axis;
  return charges.reduce((t, c) => t + (c.v * (autreBoutAuDepart ? c.s : L - c.s)) / L, 0);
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
