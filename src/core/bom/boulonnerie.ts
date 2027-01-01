import { diametreNominal, epaisseurParoi, listerBoulons, type BoltPlacement } from '../build/bolts';
import { employes } from '../build/employes';
import type { StructuralModel } from '../build/types';
import { getProfile } from '../catalog/index';
import { RHO_ACIER } from '../math/tolerance';
import type { BasePlateParams, BoltClass, ClasseTige } from '../model/connections';
import type { ProjectParams } from '../model/project';

/**
 * LISTE DE BOULONNERIE.
 *
 * Un boulon se commande par sa désignation ET sa longueur : « M20×70 10.9 ». La
 * longueur ne se choisit pas, elle se déduit du SERRAGE — l'épaisseur totale des
 * pièces traversées — auquel on ajoute de quoi loger l'écrou et laisser dépasser
 * le filet.
 *
 * Le serrage est lu sur les pièces réellement percées : la provenance de chaque
 * trou nomme la pièce appariée, et l'épaisseur traversée s'en déduit. Aucune
 * valeur n'est saisie.
 */
export interface BoltLine {
  readonly designation: string;
  /** Boulon complet, tige d'ancrage, ou écrou seul (liernes filetées). */
  readonly piece: 'boulon' | 'ancrage' | 'ecrou';
  readonly diameter: number;
  /** Classe du boulon ou de la tige ; « 8 » pour un écrou seul (EN ISO 898-2). */
  readonly cls: BoltClass | ClasseTige | '8';
  /** Longueur de tige commandée (mm). */
  readonly length: number;
  /** Épaisseur totale des pièces assemblées (mm). */
  readonly grip: number;
  readonly count: number;
  readonly usage: string;
  readonly massUnit: number;
  readonly massTotal: number;
}

/** Série commerciale des longueurs de boulons de charpente (mm). */
const LONGUEURS = [30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 110, 120, 140, 160, 180, 200];

/**
 * Longueur commandée pour un serrage donné.
 *
 * Il faut le serrage, plus l'écrou et deux rondelles, plus un dépassement de
 * filet — soit environ 1,5 fois le diamètre — arrondi à la longueur commerciale
 * immédiatement supérieure. Un boulon trop court ne serre pas ; trop long, il
 * dépasse et gêne au montage.
 */
export function boltLength(grip: number, diameter: number): number {
  const necessaire = grip + 1.5 * diameter;
  return LONGUEURS.find((l) => l >= necessaire) ?? Math.ceil(necessaire / 10) * 10;
}

/**
 * Masse d'un boulon avec son écrou et ses rondelles (kg).
 *
 * Volume de la tige, plus un forfait de 1,9 × (section × diamètre) qui couvre la
 * tête, l'écrou et les rondelles. Recoupé sur un M20×60 8.8 : 0,24 kg contre
 * 0,25 kg au catalogue.
 */
export function boltMass(length: number, diameter: number): number {
  const section = (Math.PI * diameter * diameter) / 4;
  return (section * length + 1.9 * section * diameter) * RHO_ACIER;
}

/**
 * Masse d'un écrou hexagonal et de sa rondelle (kg) : 1,4 d³ en volume — écrou
 * de 1,5 d sur plats et 0,84 d de haut, rondelle de 2 d × 0,19 d. Recoupé sur
 * HM16 + rondelle : 0,045 kg contre 0,031 + 0,011 au catalogue.
 */
export function nutMass(diameter: number): number {
  return 1.4 * diameter ** 3 * RHO_ACIER;
}

export function boltList(p: ProjectParams, model: StructuralModel): BoltLine[] {
  /** Regroupement par désignation exacte : diamètre, classe, longueur, usage. */
  const lignes = new Map<string, BoltLine & { n: number }>();
  const ajouter = (cle: string, l: Omit<BoltLine, 'count' | 'massTotal'>): void => {
    const existant = lignes.get(cle);
    if (existant) existant.n += 1;
    else lignes.set(cle, { ...l, count: 0, massTotal: 0, n: 1 });
  };

  /*
   * ⚠ Lue sur la liste UNIQUE des boulons du modèle — celle que dessine la vue
   * 3D. Cette nomenclature réécrivait les règles de comptage pour son compte, et
   * c'est sa copie, restée en arrière d'une correction, qui commandait des
   * M12×230 pour serrer dix millimètres.
   */
  for (const b of listerBoulons(model.members, model.plates)) {
    const l = boulonCommande(b, p);
    ajouter(`${l.piece}|${l.diameter}|${l.cls}|${l.length}|${l.usage}`, l);
  }

  /*
   * ⚠ Une lierne est un rond FILETÉ à ses deux bouts, bloqué de part et d'autre
   * de l'âme de chaque panne : quatre écrous et quatre rondelles par lierne. Ils
   * n'apparaissaient nulle part — le monteur recevait les ronds sans de quoi les
   * serrer. Ce ne sont pas des boulons : ils ne comptent pas dans les boulons posés.
   */
  const panne = employes(model.members, ['panne'])[0];
  const ame = panne === undefined ? 0 : epaisseurParoi(getProfile(panne), { through: 'y' });
  for (const m of model.members) {
    const rond = getProfile(m.profileId);
    if (m.role !== 'lierne' || rond.shape !== 'ROND') continue;
    // Le diamètre du rond posé : la main a pu en mettre un plus gros.
    const d = rond.h;
    for (let i = 0; i < 4; i++) {
      ajouter(`ecrou|${d}`, {
        designation: `Écrou HM${d} classe 8 + rondelle`,
        piece: 'ecrou',
        diameter: d,
        cls: '8',
        length: 0,
        grip: ame,
        usage: 'liernes — 2 écrous par about',
        massUnit: nutMass(d),
      });
    }
  }

  return [...lignes.values()]
    .map(({ n, ...l }) => ({ ...l, count: n, massTotal: l.massUnit * n }))
    .sort((a, b) => a.diameter - b.diameter || a.length - b.length);
}

/**
 * Ce qui se commande pour UN boulon posé : désignation, diamètre, classe,
 * longueur. La liste de boulonnerie et la maquette IFC le lisent toutes deux
 * ici — deux règles finiraient par nommer différemment le même boulon.
 */
export function boulonCommande(b: BoltPlacement, p: ProjectParams): Omit<BoltLine, 'count' | 'massTotal'> {
  if (b.kind === 'ancrage') {
    const cb = p.connections.columnBase;
    // ⚠ Lu sur le trou, comme en 3D et sur les détails : la main a pu en percer de plus gros.
    const d = diametreNominal(b);
    const length = longueurDAncrage(cb, b.grip, d);
    return {
      designation: `Tige d’ancrage M${d}×${length} ${classeDuBoulon(b, p)}`,
      piece: 'ancrage',
      diameter: d,
      cls: classeDuBoulon(b, p),
      length,
      grip: b.grip + cb.groutThickness,
      usage: 'pieds de poteaux',
      massUnit: boltMass(length, d),
    };
  }
  const diameter = diametreNominal(b);
  const cls = classeDuBoulon(b, p);
  const length = boltLength(b.grip, diameter);
  return {
    designation: `M${diameter}×${length} ${cls}`,
    piece: 'boulon',
    diameter,
    cls,
    length,
    grip: b.grip,
    usage: b.usage,
    massUnit: boltMass(length, diameter),
  };
}

/** Tige d'ancrage : son scellement, le calage, la platine, et deux diamètres pour l'écrou et ses filets. */
export function longueurDAncrage(cb: BasePlateParams, platine: number, d: number): number {
  return cb.anchorEmbedment + cb.groutThickness + platine + 2 * d;
}

/** Classe du boulon, lue sur l'assemblage qui l'a percé. */
export function classeDuBoulon(b: Pick<BoltPlacement, 'reglage'>, p: ProjectParams): BoltClass | ClasseTige {
  const c = p.connections;
  if (b.reglage === 'columnBase') return c.columnBase.anchorClass;
  return b.reglage === 'secondaryBolt' ? c.secondaryBolt.cls : c[b.reglage].bolt.cls;
}
