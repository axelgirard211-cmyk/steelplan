import { boulonsDe } from '../../core/edition3d/ensemble';
import { lexique } from '../../core/edition3d/lexique';
import { planDuBatiment, type PlanDeTravail } from '../../core/edition3d/plan';
import { v3, type Vec3 } from '../../core/math/vec3';
import type { StructuralModel } from '../../core/build/types';
import type { ColorMode } from '../../render3d/colorMaps';
import { useProjectStore } from '../../state/store';
import { depotDuProjet } from './depot';
import { Session, type VueDeSession } from './session';

/**
 * SÉANCE — la session d'édition du projet ouvert, et ce que sa vue montre.
 *
 * ⚠ Elle vit hors de l'écran. On quitte l'édition pour lire un taux de travail, on
 * y revient : la sélection, le journal, les réglages d'outil et les pièces masquées
 * sont comme on les avait laissés.
 */
export interface EtatDAffichage {
  readonly masques: ReadonlySet<string>;
  readonly isole: ReadonlySet<string> | null;
  readonly couleurs: ColorMode;
}

/** Ce que l'écran sait faire quand il est ouvert. */
export interface Ecran {
  cadrer(ids: readonly string[] | null): void;
  planDeFace(par: Vec3 | null): PlanDeTravail;
  /** Montre ces points : le bout ou le trou dont on lit la cote. */
  signaler(points: readonly Vec3[]): void;
}

const AUCUN: ReadonlySet<string> = new Set();

class VueDuProjet implements VueDeSession {
  private ecran: Ecran | null = null;
  private etat: EtatDAffichage = { masques: AUCUN, isole: null, couleurs: 'realiste' };
  /** Ce qu'il faudra cadrer quand l'écran s'ouvrira : on y vient depuis une autre page, pour une pièce. */
  private aCadrer: readonly string[] | null = null;
  private readonly oreilles = new Set<() => void>();

  readonly lire = (): EtatDAffichage => this.etat;

  readonly ecouter = (f: () => void): (() => void) => {
    this.oreilles.add(f);
    return () => this.oreilles.delete(f);
  };

  private changer(x: Partial<EtatDAffichage>): void {
    this.etat = { ...this.etat, ...x };
    for (const f of this.oreilles) f();
  }

  /** L'écran s'ouvre, ou se ferme. */
  brancher(ecran: Ecran | null): void {
    this.ecran = ecran;
  }

  /** L'écran montre un modèle : ce qui attendait d'être cadré peut l'être. */
  pret(): void {
    const ids = this.aCadrer;
    this.aCadrer = null;
    if (ids) this.ecran?.cadrer(ids);
  }

  colorer(couleurs: ColorMode): void {
    this.changer({ couleurs });
  }

  /** Un boulon se montre par ce qu'il serre, un cordon par ce qu'il soude. */
  private pieces(ids: readonly string[]): string[] {
    const m = depotDuProjet.modele();
    return ids.flatMap((id) => boulonsDe(m).get(id)?.pieces ?? lexique(m).cordons.get(id)?.between ?? [id]);
  }

  isoler(ids: readonly string[]): void {
    this.changer({ masques: AUCUN, isole: new Set(this.pieces(ids)) });
  }

  masquer(ids: readonly string[]): void {
    this.changer({ masques: new Set([...this.etat.masques, ...this.pieces(ids)]) });
  }

  toutAfficher(): void {
    if (this.etat.isole || this.etat.masques.size > 0) this.changer({ masques: AUCUN, isole: null });
  }

  cadrer(ids: readonly string[] | null): void {
    if (this.ecran) this.ecran.cadrer(ids);
    else this.aCadrer = ids;
  }

  signaler(points: readonly Vec3[]): void {
    this.ecran?.signaler(points);
  }

  planDeFace(par: Vec3 | null): PlanDeTravail {
    return this.ecran?.planDeFace(par) ?? planDuBatiment('horizontal', par ?? v3(0, 0, 0));
  }

  accueillir(avant: StructuralModel, apres: StructuralModel): void {
    const { isole } = this.etat;
    if (!isole) return;
    const connues = new Set(toutes(avant));
    const neuves = toutes(apres).filter((id) => !connues.has(id));
    if (neuves.length > 0) this.changer({ isole: new Set([...isole, ...neuves]) });
  }
}

const toutes = (m: StructuralModel): string[] => [...m.members, ...m.haunches, ...m.plates].map((x) => x.id);

export const vueDuProjet = new VueDuProjet();

/** La session du projet ouvert. */
export const seance = new Session(depotDuProjet, vueDuProjet);

// Un autre projet s'ouvre : sélection, journal et pièces masquées étaient à l'ancien.
useProjectStore.subscribe((s, avant) => {
  if (s.chargement === avant.chargement) return;
  vueDuProjet.toutAfficher();
  seance.vider();
});
