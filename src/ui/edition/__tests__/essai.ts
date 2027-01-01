import { buildProject } from '../../../core/build/buildProject';
import type { StructuralModel } from '../../../core/build/types';
import type { Retouche } from '../../../core/edition3d/carnet';
import { motifsDeRefus } from '../../../core/edition3d/refus';
import { planDuBatiment } from '../../../core/edition3d/plan';
import { viseeLibre, type NatureDePoint, type Visee } from '../../../core/edition3d/visee';
import { EZ, v3, type Vec3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import type { ProjectParams } from '../../../core/model/project';
import { Session, type Depot, type VueDeSession } from '../session';

/** Un projet tenu en mémoire, avec son historique : ce qu'est le magasin de l'application, sans elle. */
export class DepotDEssai implements Depot {
  private readonly passes: { readonly p: ProjectParams; readonly libelle: string }[] = [];
  private readonly futurs: { readonly p: ProjectParams; readonly libelle: string }[] = [];
  private readonly modeles = new WeakMap<ProjectParams, StructuralModel>();

  constructor(private p: ProjectParams) {}

  projet(): ProjectParams {
    return this.p;
  }

  modele(): StructuralModel {
    return this.construire(this.p);
  }

  private construire(p: ProjectParams): StructuralModel {
    let m = this.modeles.get(p);
    if (!m) this.modeles.set(p, (m = buildProject(p)));
    return m;
  }

  private avec(r: Retouche): ProjectParams {
    const { freeMembers, retouches3d, ouvertures = this.p.ouvertures } = r;
    return { ...this.p, freeMembers, retouches3d, ouvertures };
  }

  refus(r: Retouche): string[] {
    const q = this.avec(r);
    const motifs = motifsDeRefus(q);
    if (motifs.length === 0) this.construire(q);
    return motifs;
  }

  ecrire(libelle: string, r: Retouche): void {
    this.passes.push({ p: this.p, libelle });
    this.futurs.length = 0;
    this.p = this.avec(r);
  }

  annuler(): string | null {
    const x = this.passes.pop();
    if (!x) return null;
    this.futurs.push({ p: this.p, libelle: x.libelle });
    this.p = x.p;
    return x.libelle;
  }

  retablir(): string | null {
    const x = this.futurs.pop();
    if (!x) return null;
    this.passes.push({ p: this.p, libelle: x.libelle });
    this.p = x.p;
    return x.libelle;
  }

  /** Les retouches faites, dans l'ordre. */
  faites(): string[] {
    return this.passes.map((x) => x.libelle);
  }
}

export class VueDEssai implements VueDeSession {
  readonly appels: string[] = [];
  isoler(ids: readonly string[]): void {
    this.appels.push(`isoler ${ids.join(',')}`);
  }
  masquer(ids: readonly string[]): void {
    this.appels.push(`masquer ${ids.join(',')}`);
  }
  toutAfficher(): void {
    this.appels.push('afficher');
  }
  cadrer(ids: readonly string[] | null): void {
    this.appels.push(`cadrer ${ids ? ids.join(',') : 'tout'}`);
  }
  accueillir(): void {
    // Rien n'est isolé, dans un essai.
  }
  planDeFace(par: Vec3 | null): ReturnType<VueDeSession['planDeFace']> {
    return planDuBatiment('horizontal', par ?? v3(0, 0, 0));
  }
}

export interface Essai {
  readonly s: Session;
  readonly depot: DepotDEssai;
  readonly vue: VueDEssai;
  readonly m: () => StructuralModel;
  /** Tape des lignes, l'une après l'autre ; « » est Entrée. */
  readonly tape: (...lignes: string[]) => void;
  /** Clique un point ; sur une pièce, si elle est donnée, par une face. */
  readonly clic: (p: Vec3, piece?: string, normale?: Vec3, nature?: NatureDePoint) => void;
  readonly journal: () => string;
}

export function essai(p: ProjectParams = DEFAULT_PROJECT): Essai {
  const depot = new DepotDEssai(p);
  const vue = new VueDEssai();
  const s = new Session(depot, vue);
  return {
    s,
    depot,
    vue,
    m: () => depot.modele(),
    tape: (...lignes) => lignes.forEach((l) => s.taper(l)),
    clic: (q, piece, normale = EZ, nature = 'sommet') => s.cliquer(visee(q, piece, normale, nature), 'ajouter'),
    journal: () => s.lire().journal.join('\n'),
  };
}

export const visee = (p: Vec3, piece?: string, normale: Vec3 = EZ, nature: NatureDePoint = 'sommet'): Visee =>
  piece === undefined ? viseeLibre(p) : { p, nature, sous: { id: piece, point: p, normale }, suivi: null };
