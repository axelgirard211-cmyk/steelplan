import type { IProfile } from '../catalog/types';
import { platDeFermeture } from '../geometry/raidisseur';
import { rayonDeRondelle } from './connections';
import type { ProjectParams } from './project';

/**
 * TÊTE D'UN POTEAU DE PORTIQUE : ouverte, ou fermée par un plat soudé sur sa coupe.
 *
 * ⚠ Un poteau coupé en tête est un I vu par le bout. L'échantignolle de la première panne, posée
 * à son aplomb, n'y rencontrait que la tranche de l'âme : dix millimètres sur les cent vingt du
 * cordon que demandait le plan. Le plat lui donne une assise, et raidit l'âme au niveau de la
 * semelle haute de la traverse : il remplace les deux raidisseurs qui se soudaient juste dessous.
 */

/** Une panne se pose-t-elle sur un poteau ? La sablière, ou la dernière panne d'un toit à une pente. */
export function panneEnTete(p: ProjectParams): boolean {
  const { purlins } = p.secondary;
  return purlins.enabled && p.connections.purlinCleat.enabled && (purlins.eavePurlin || (p.grid.roofType === 'monopente' && purlins.ridgePurlin));
}

/** Sans panne qui s'y pose, le plat est au choix : c'est le réglage `raidisseurs.haut`. */
export function teteFermee(p: ProjectParams): boolean {
  return p.frame.enabled && !p.truss.enabled && (p.connections.raidisseurs.haut || panneEnTete(p));
}

/**
 * Profondeur mini de la première rangée de boulons, sous le haut d'une platine boulonnée en
 * tête de poteau (mm) ; 0 quand la tête est ouverte.
 *
 * ⚠ Ces boulons se serrent DANS le poteau, sous le plat. À 45 mm du haut, dès 20 % de pente, la
 * rondelle montait sur son cordon et la clé butait dessous : le toit y est plus bas qu'au nu de la
 * platine, et le plat descend encore de son épaisseur.
 *
 * `montee` : pente du toit (tangente) en allant du poteau vers la barre que porte la platine ;
 * négative quand le toit descend vers elle. Les épaisseurs sont celles du projet, sauf si la
 * main en a donné d'autres à ces deux tôles.
 */
export function premiereRangeeSousLePlat(
  p: ProjectParams,
  po: IProfile,
  montee: number,
  aLaMain: { readonly epaisseur?: number; readonly epaisseurDuPlat?: number } = {},
): number {
  if (!teteFermee(p)) return 0;
  const { bolt } = p.connections.rafterToColumn;
  const { epaisseur, gorge } = platDeFermeture(po, aLaMain.epaisseurDuPlat ?? p.connections.raidisseurs.epaisseur, p.frame.grade);
  /** Dessous du plat, à cette distance du nu de la platine. */
  const dessous = (recul: number): number => montee * recul + epaisseur * Math.hypot(1, montee);
  const nu = (aLaMain.epaisseur ?? p.connections.rafterToColumn.thickness) + po.tf;
  const rondelle = dessous(nu) + Math.SQRT2 * gorge + rayonDeRondelle(bolt);
  // Rondelle et écrou : la clé travaille jusque-là.
  const cle = dessous(nu + bolt.d) + (0.75 * bolt.d) / Math.cos(Math.PI / 6) + 2;
  return Math.ceil(Math.max(rondelle, cle));
}
