import { plateMassKg } from '../build/buildProject';
import { buildEnveloppe, facadesBardees } from '../build/enveloppe';
import { haunchMassKg } from '../build/jarret';
import { telsQueGeneres } from '../build/retouches/origines';
import { entraxePotelets } from '../build/secondaire/facades';
import type { PlateKind, StructuralModel } from '../build/types';
import { cutLengths, memberMassKg, midPoint, type Member, type MemberRole } from '../geometry/member';
import { length, sub, type Vec3 } from '../math/vec3';
import { systemeEnveloppe } from '../model/enveloppe';
import { buildingLength } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { aLaMain } from '../model/retouches3d';
import { plansDePortique, poteauxDeFacade, type Facade, type PlanDePortique } from './plans';

/**
 * LE POIDS DE CE QUE LES PORTIQUES PORTENT, lu dans le modèle.
 *
 * ⚠ Seules les pannes et les liernes y étaient. Lisses, bardage, palées,
 * platines et jarrets n'arrivaient sur aucun poteau : il manquait 27 % du poids
 * mort du projet par défaut à la descente de charges — des semelles trop
 * légères sous la neige, et des tiges tirées plus que de raison au vent.
 *
 * Rien n'est saisi : les pièces existent, leur masse est connue. La demander
 * ferait ressaisir une donnée que le logiciel possède. Chaque masse est
 * ramenée à la surface sur laquelle le calcul l'applique, de sorte que la somme
 * des réactions rende exactement le poids du bâtiment.
 */
export interface PoidsMort {
  /** Pannes, liernes, échantignolles, poutre au vent et tôles de faîtage (kN/m² de rampant, débords compris). */
  readonly toiture: number;
  /** Lisses, bardage, palées, platines et jarrets des files A et B (kN/m² de façade). */
  readonly longPans: readonly [number, number];
  /** Lisses, bardage et contreventements de pignon (kN/m² de pignon). */
  readonly pignons: number;
  /** Bardage seul, tel que les lisses le tiennent (kN/m² de façade). */
  readonly bardage: number;
}

/** Une pièce à moins d'un mètre d'une paroi en fait partie. */
const PRES = 1_000;

/**
 * Barres dont le calcul applique déjà le poids propre — un chevêtre descend par ses
 * montants —, et barres libres, sans rôle connu.
 */
const A_PART: ReadonlySet<MemberRole> = new Set<MemberRole>([
  'poteau',
  'traverse',
  'console',
  'membrure-sup',
  'membrure-inf',
  'montant',
  'diagonale',
  'potelet',
  'chevetre',
  'libre',
]);
const EN_TOITURE: ReadonlySet<MemberRole> = new Set<MemberRole>(['panne', 'lierne', 'attache']);
/** Barres du portique qui reçoivent la toiture. */
const RAMPANTS: ReadonlySet<MemberRole> = new Set<MemberRole>(['traverse', 'console', 'membrure-sup']);
/** Tôles de la toiture ou du genou : au pignon, elles restent à la traverse et non aux potelets. */
const TOLES_DU_PORTIQUE: ReadonlySet<PlateKind> = new Set<PlateKind>(['platine-about', 'gousset', 'eclisse']);

type Zone = 'toiture' | 'gauche' | 'droite' | 'pignons';

export function poidsMort(p: ProjectParams, model: StructuralModel): PoidsMort {
  const g = p.grid;
  const L = buildingLength(g);
  const kg: Record<Zone, number> = { toiture: 0, gauche: 0, droite: 0, pignons: 0 };
  // Les angles reviennent aux long pans : leur poteau est celui du portique.
  const zone = (c: Vec3): Zone => {
    if (c.y < PRES) return 'gauche';
    if (c.y > g.span - PRES) return 'droite';
    return c.x < PRES || c.x > L - PRES ? 'pignons' : 'toiture';
  };
  const zoneDuPortique = (c: Vec3): Zone => (zone(c) === 'pignons' ? 'toiture' : zone(c));

  for (const m of model.members) {
    if (A_PART.has(m.role)) continue;
    kg[EN_TOITURE.has(m.role) ? 'toiture' : zone(midPoint(m))] += memberMassKg(m);
  }
  const chevetres = new Set(model.members.filter((m) => m.role === 'chevetre').map((m) => m.id));
  for (const pl of model.plates) {
    if (chevetres.has(pl.porteur ?? '')) continue;
    kg[(TOLES_DU_PORTIQUE.has(pl.kind) ? zoneDuPortique : zone)(pl.origin)] += plateMassKg(pl);
  }
  for (const h of model.haunches) kg[zoneDuPortique(h.root)] += haunchMassKg(h);

  // La couverture est dans la charge permanente saisie ; le bardage n'est saisi nulle part.
  const bardage = systemeEnveloppe(p.enveloppe.bardage.systeme).masse;
  for (const pan of buildEnveloppe(p)) {
    if (pan.nature !== 'bardage') continue;
    kg[pan.id === 'long-pan-gauche' ? 'gauche' : pan.id === 'long-pan-droit' ? 'droite' : 'pignons'] += pan.surfaceNette * bardage;
  }

  const kNm2 = (masse: number, aireMm2: number): number => (aireMm2 > 0 ? (masse * 9.81) / 1000 / (aireMm2 / 1e6) : 0);
  const aires = airesPortees(p, model);
  return {
    toiture: kNm2(kg.toiture, aires.toiture),
    longPans: [kNm2(kg.gauche, aires.longPans[0]), kNm2(kg.droite, aires.longPans[1])],
    pignons: kNm2(kg.pignons, aires.pignons),
    bardage: facadesBardees(p).length > 0 ? (bardage * 9.81) / 1000 : 0,
  };
}

/** Surfaces sur lesquelles le calcul applique ces poids (mm²). */
interface Aires {
  readonly toiture: number;
  readonly longPans: readonly [number, number];
  readonly pignons: number;
}

function airesPortees(p: ProjectParams, model: StructuralModel): Aires {
  const L = buildingLength(p.grid);
  // Les deux cornières d'une membrure jumelée occupent la même place : une seule compte.
  const jumelles = p.truss.enabled && p.truss.doubleAngles ? 2 : 1;
  const long = (l: readonly Member[]): number => l.reduce((t, m) => t + length(sub(m.end, m.start)), 0);
  const rampants = (l: readonly Member[]): number => long(l.filter((m) => RAMPANTS.has(m.role))) / jumelles;

  const hauteur: [number, number] = [0, 0];
  for (const m of telsQueGeneres(model, 'poteau')) hauteur[m.start.y < p.grid.span / 2 ? 0 : 1] = long([m]);
  // Deux pignons : chacun porte la moitié des potelets, entre ses deux poteaux d'angle.
  const potelets = telsQueGeneres(model, 'potelet').reduce((t, m) => t + cutLengths(m).axis, 0);
  const pignons = entraxePotelets(p) * (potelets + hauteur[0] + hauteur[1]);
  if (!aLaMain(p)) return { toiture: L * (rampants(model.members) / (p.grid.nBays + 1)), longPans: [L * hauteur[0], L * hauteur[1]], pignons };

  /*
   * ⚠ Passée la main, les portiques ne se ressemblent plus : un poteau coupé en
   * deux comptait pour une façade de demi-hauteur, et le bardage pesait double sur
   * tous les autres. On additionne ce que chacun porte vraiment.
   */
  const plans = plansDePortique(p, model).plans.filter((x) => !x.enPlus);
  const aire = (longueur: (x: PlanDePortique) => number): number => plans.reduce((t, x) => t + x.largeur * longueur(x), 0);
  const facade = (cote: Facade): number =>
    aire((x) => {
      const facades = poteauxDeFacade(x.barres);
      return long(x.barres.filter((m) => facades.get(m.id) === cote));
    });
  return { toiture: aire((x) => rampants(x.barres)), longPans: [facade('gauche'), facade('droite')], pignons };
}
