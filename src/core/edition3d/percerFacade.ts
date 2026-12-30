import { repereFacade } from '../build/secondaire/ouvertures';
import type { StructuralModel } from '../build/types';
import { chevetreALaHauteurDe } from '../checks/postes';
import { enMm } from '../math/nombre';
import { add, dot, sub, type Vec3 } from '../math/vec3';
import { FACES_OUVERTURE, LIBELLE_TYPE, longueurFacade, numeroDOuverture, type FaceOuverture, type Ouverture, type OuvertureParams } from '../model/ouvertures';
import type { ProjectParams } from '../model/project';
import { blocDeplace } from './bloc';
import type { Retouche } from './carnet';
import { avecOuvertures, cadreDe, raisonDuRefus } from './ouvertures';
import { dansPlan, planDuBatiment, planMene, type PlanDeTravail } from './plan';
import { Refus } from './refus';

/**
 * TRACER UNE OUVERTURE sur une façade, d'un coin à l'autre.
 *
 * ⚠ Ce n'est pas un rectangle de barres : ce que l'on trace est le vide, et c'est l'ouverture du
 * projet que l'on ajoute. Le générateur pose autour son cadre, coupe les lisses et le bardage.
 */

/** Ce que l'on montre à moins que cela d'une façade la désigne : une lisse, un poteau de rive, le sol à son pied (mm). */
const DEVANT = 1500;
/** Un coin tracé à moins que cela du sol y descend : on passe, ce n'est pas une fenêtre (mm). */
const AU_SOL = 150;
/** À partir de cette largeur, on n'y passe plus à pied (mm). */
const PORTAIL = 2000;

export interface Facade {
  readonly face: FaceOuverture;
  /** Son nu, à l'axe des lisses, là où est le bâtiment ; ses coordonnées partent du sol, au coin d'où se comptent les positions. */
  readonly plan: PlanDeTravail;
}

function facades(p: ProjectParams, m: StructuralModel): readonly Facade[] {
  const t = blocDeplace(p, m)?.mouvement;
  return FACES_OUVERTURE.map((face) => {
    const plan = planDuBatiment(face.startsWith('long-pan') ? 'longpan' : 'portique', repereFacade(p, face).point(0, 0));
    return { face, plan: t ? planMene(plan, t) : plan };
  });
}

/** La façade la plus proche de ce point, s'il est devant l'une d'elles ; `vue` : de celles que l'on regarde de face. */
export function facadePres(p: ProjectParams, m: StructuralModel, q: Vec3, vue?: PlanDeTravail): Facade | null {
  let mieux: Facade | null = null;
  let ecart = DEVANT;
  for (const f of facades(p, m)) {
    if (vue && Math.abs(dot(vue.n, f.plan.n)) < 0.999) continue;
    const d = sub(q, f.plan.o);
    const s = dot(d, f.plan.u);
    const e = Math.abs(dot(d, f.plan.n));
    if (e > ecart || (!vue && (s < -DEVANT || s > longueurFacade(p.grid, f.face) + DEVANT))) continue;
    [mieux, ecart] = [f, e];
  }
  return mieux;
}

const auDixieme = (v: number): number => Math.round(v * 10) / 10 + 0;

/** Ce qu'encadrent ces deux coins : une porte ou un portail s'ils descendent au sol, un châssis sinon. */
export function ouvertureEntre(p: ProjectParams, f: Facade, a: Vec3, b: Vec3): Ouverture {
  const lu = (k: Vec3): readonly [number, number] => {
    const l = [a, b].map((q) => dot(sub(q, f.plan.o), k));
    return [Math.min(...l), Math.max(...l)];
  };
  const [[gauche, droite], [bas, haut]] = [lu(f.plan.u), lu(f.plan.v)];
  const [position, allege] = [auDixieme(gauche), bas <= AU_SOL ? 0 : auDixieme(bas)];
  const largeur = auDixieme(droite - position);
  return {
    id: numeroDOuverture(p.ouvertures.items),
    face: f.face,
    type: allege > 0 ? 'chassis' : largeur >= PORTAIL ? 'portail' : 'porte',
    position,
    largeur,
    hauteur: auDixieme(haut - allege),
    allege,
  };
}

/** Son contour, sur sa façade. */
export function contourDe(f: Facade, o: Ouverture): readonly Vec3[] {
  const coin = (s: number, z: number): Vec3 => add(f.plan.o, dansPlan(f.plan, s, z));
  const [g, d, bas, haut] = [o.position, o.position + o.largeur, o.allege, o.allege + o.hauteur];
  return [coin(g, bas), coin(d, bas), coin(d, haut), coin(g, haut)];
}

/**
 * Les ouvertures du projet, celle-ci en plus.
 *
 * ⚠ À la première, le cadre prend la hauteur des lisses du projet : il est dans leur plan. Lisses
 * changées avant qu'il y ait une porte, le projet la refusait sans que l'on ait rien choisi d'elle.
 */
function avec(p: ProjectParams, o: Ouverture): OuvertureParams {
  const { enabled, items, profile } = p.ouvertures;
  const { rails } = p.secondary;
  const premiere = !enabled || items.length === 0;
  return { ...p.ouvertures, enabled: true, items: [...items, o], profile: premiere && rails.enabled ? chevetreALaHauteurDe(p, rails.profile) : profile };
}

/** Pourquoi le bâtiment n'en voudrait pas ; `null` s'il la reçoit. */
function refus(p: ProjectParams, o: Ouverture): string | null {
  const ouvertures = avec(p, o);
  return raisonDuRefus({ ...p, ouvertures: { ...ouvertures, items: p.ouvertures.items } }, ouvertures.items)?.raison ?? null;
}

export function percerLaFacade(p: ProjectParams, m: StructuralModel, o: Ouverture): Retouche & { readonly crees: readonly string[] } {
  const raison = refus(p, o);
  if (raison) throw new Refus(`Ouverture ${o.id} : ${raison}.`);
  return { ...avecOuvertures(p, m, avec(p, o)), crees: cadreDe(o) };
}

/** Ce que l'on lit pendant qu'on la trace, et ce qui l'empêcherait d'être posée. */
export function direLeTrace(p: ProjectParams, o: Ouverture): string {
  const raison = o.largeur > 0 && o.hauteur > 0 ? refus(p, o) : null;
  return `${LIBELLE_TYPE[o.type]} ${enMm(o.largeur)} × ${enMm(o.hauteur)} mm, position ${enMm(o.position)} mm${raison ? ` : ${raison.split(' : ')[0] as string}` : ''}`;
}
