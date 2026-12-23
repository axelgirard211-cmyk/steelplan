import { getProfile } from '../catalog/index';
import type { Member } from '../geometry/member';
import { add } from '../math/vec3';
import { bracedBays } from '../model/bracing';
import { buildingLength } from '../model/grid';
import type { FaceOuverture, Ouverture } from '../model/ouvertures';
import type { ProjectParams } from '../model/project';
import { buildBracing } from './buildBracing';
import { ouverturesValides } from './secondaire/ouvertures';

/**
 * PALÉES ET OUVERTURES — une croix de stabilité ne ferme pas un passage.
 *
 * ⚠ Les palées se posaient d'office dans la première et la dernière travée, là où l'on
 * perce volontiers un portail : le modèle, les plans et la commande portaient une croix
 * en travers du passage, et rien ne le disait.
 */

/** Jour gardé entre une diagonale et le vide d'une ouverture (mm). */
const JOUR = 50;
/** Une diagonale est dans le plan d'une façade quand elle en est à moins que cela (mm). */
const DANS_LE_PLAN = 300;

const enLongPan = (f: FaceOuverture): boolean => f.startsWith('long-pan');
/** Par une porte ou un portail on passe ; devant une croix, un châssis n'est qu'une vitre. */
const estUnPassage = (o: Ouverture): boolean => o.type !== 'chassis';

/** La diagonale passe-t-elle devant le vide de l'ouverture, vues toutes deux de face ? */
function passeDevant(p: ProjectParams, o: Ouverture, m: Member): boolean {
  const [long, travers] = enLongPan(o.face) ? (['x', 'y'] as const) : (['y', 'x'] as const);
  const plan = { 'long-pan-gauche': 0, 'long-pan-droit': p.grid.span, 'pignon-ouest': 0, 'pignon-est': buildingLength(p.grid) }[o.face];
  if ([m.start, m.end].some((q) => Math.abs(q[travers] - plan) > DANS_LE_PLAN)) return false;
  const r = getProfile(m.profileId).h / 2 + JOUR;
  // La part du segment qui reste entre les bords du vide, élargi du tube et de son jour.
  let [de, a] = [0, 1];
  for (const [u0, u1, mini, maxi] of [
    [m.start[long], m.end[long], o.position - r, o.position + o.largeur + r],
    [m.start.z, m.end.z, o.allege - r, o.allege + o.hauteur + r],
  ] as const) {
    const d = u1 - u0;
    if (Math.abs(d) < 1e-6) {
      if (u0 <= mini || u0 >= maxi) return false;
      continue;
    }
    const bords = [(mini - u0) / d, (maxi - u0) / d];
    de = Math.max(de, Math.min(...bords));
    a = Math.min(a, Math.max(...bords));
  }
  return a - de > 1e-6;
}

/** La diagonale telle que la main l'a laissée : effacée, ou déplacée de devant le passage. */
function commeRetouchee(p: ProjectParams, m: Member): Member[] {
  const r = p.retouches3d.barres[m.id];
  if (!r) return [m];
  return r.efface ? [] : [{ ...m, start: r.debut ? add(m.start, r.debut) : m.start, end: r.fin ? add(m.end, r.fin) : m.end }];
}

const traveeDe = (p: ProjectParams, m: Member): number => Math.floor((m.start.x + m.end.x) / 2 / p.grid.baySpacing);

/** Le projet, ses palées de long-pan dans les travées données. */
const avecTravees = (p: ProjectParams, bays: readonly number[]): ProjectParams => ({
  ...p,
  bracing: { ...p.bracing, wall: { ...p.bracing.wall, bays } },
});

/** Travées où une palée ne passe devant aucune de ces ouvertures, d'un côté ni de l'autre du bâtiment. */
function traveesLibres(p: ProjectParams, ouvertures: readonly Ouverture[]): number[] {
  const toutes = Array.from({ length: p.grid.nBays }, (_, t) => t);
  const percees = ouvertures.filter((o) => enLongPan(o.face));
  if (percees.length === 0) return toutes;
  const seules = avecTravees(p, toutes);
  const diagonales = buildBracing({
    ...seules,
    bracing: { ...seules.bracing, roof: { ...p.bracing.roof, enabled: false }, gable: { ...p.bracing.gable, enabled: false } },
  }).members;
  const barrees = new Set(diagonales.filter((m) => percees.some((o) => passeDevant(p, o, m))).map((m) => traveeDe(p, m)));
  return toutes.filter((t) => !barrees.has(t));
}

/**
 * Travées des palées de long-pan : celles qu'on a choisies ; sinon, à chaque bout du
 * bâtiment, la première qu'aucune ouverture ne gêne.
 *
 * Un châssis se cède avant un passage, et un passage avant rien : si aucune travée n'est
 * libre, les palées restent aux deux bouts, et le contrôle du modèle le dit.
 */
export function traveesDePalee(p: ProjectParams): number[] {
  const rive = bracedBays(p.bracing.wall, p.grid.nBays);
  if (p.bracing.wall.bays.length > 0 || rive.length === 0) return rive;
  const percees = ouverturesValides(p).filter((o) => enLongPan(o.face));
  if (percees.length === 0) return rive;
  const auxDeuxBouts = (libres: readonly number[]): number[] => [...new Set([libres[0] as number, libres[libres.length - 1] as number])];
  const sansRien = traveesLibres(p, percees);
  if (sansRien.length >= rive.length) return auxDeuxBouts(sansRien);
  const sansPassage = traveesLibres(p, percees.filter(estUnPassage));
  return sansPassage.length > 0 ? auxDeuxBouts(sansPassage) : rive;
}

/** Le projet tel qu'il se construit : ses palées automatiques, à leur travée. Le même objet si rien ne bouge. */
export function avecPaleesPosees(p: ProjectParams): ProjectParams {
  const rive = bracedBays(p.bracing.wall, p.grid.nBays);
  const travees = traveesDePalee(p);
  return travees.length === rive.length && travees.every((t, i) => t === rive[i]) ? p : avecTravees(p, travees);
}

/** Portes et portails devant lesquels une diagonale passe quand même, et ce qu'on peut y faire. */
export function passagesBarres(p: ProjectParams): { readonly ouverture: Ouverture; readonly raison: string }[] {
  const passages = ouverturesValides(p).filter(estUnPassage);
  if (passages.length === 0) return [];
  const diagonales = buildBracing(avecPaleesPosees(p)).members.flatMap((m) => commeRetouchee(p, m));
  return passages.flatMap((o) => {
    const m = diagonales.find((d) => passeDevant(p, o, d));
    if (!m) return [];
    if (!enLongPan(o.face)) {
      return [{ ouverture: o, raison: 'le contreventement de pignon passe devant. Il tient les mailles de rive : placer l’ouverture entre deux potelets du milieu.' }];
    }
    const t = traveeDe(p, m);
    const proche = traveesLibres(p, passages).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
    return [
      {
        ouverture: o,
        raison:
          `la palée de stabilité de la travée ${t + 1} passe devant. ` +
          (proche === undefined
            ? 'Et aucune travée n’est libre des deux côtés : décaler une ouverture, ou tenir ce long pan par un portique, à justifier.'
            : `Dans Contreventements, la poser travée ${proche + 1}, ou décaler l’ouverture.`),
      },
    ];
  });
}
