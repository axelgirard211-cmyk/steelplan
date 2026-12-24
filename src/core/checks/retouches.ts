import type { FrameAnalysisModel } from '../analysis/frameModel';
import { enOrdre, plansDePortique, poteauxDeFacade, type PlanDePortique } from '../analysis/plans';
import type { Assemblees } from '../analysis/retouches';
import type { Member } from '../geometry/member';
import type { StructuralModel } from '../build/types';
import type { ProjectParams } from '../model/project';
import { estAjoutee, tientAUneAjoutee } from '../model/retouches3d';
import { comptesDePalees, type Famille } from './palees';
import { fusionner, type CheckLine, type NonVerifie, type PortiqueHorsCalcul, type TauxDePiece } from './types';

/**
 * CE QUE LA MAIN CHANGE AU RAPPORT.
 *
 * Un portique retouché est calculé pour lui-même. Quand il ne peut plus l'être —
 * une traverse sortie de son plan, un poteau qui ne tient à rien —, ses pièces
 * sont NOMMÉES avec la raison : une pièce absente du rapport se lirait comme
 * vérifiée.
 */

export const SANS_ASSEMBLAGE =
  'Cette barre en touche une autre sans que rien ne les assemble dans le modèle — ni tôle, ni ' +
  'boulon, ni cordon. Le calcul les suppose solidaires : l’assemblage reste à dessiner.';

/** D'une pièce du portique calculé à celle qui tient sa place dans un portique semblable. */
export function homologues(calcule: PlanDePortique, plan: PlanDePortique): (memberId: string) => Member | undefined {
  const [de, vers] = [enOrdre(calcule), enOrdre(plan)];
  const table = new Map(de.map((m, i) => [m.id, vers[i]]));
  return (id) => table.get(id);
}

/** Le suivi de chaque pièce d'un modèle retouché : son résultat, ou ce qui l'en prive. */
export class SuiviDesPieces {
  private readonly raisons = new Map<string, { readonly m: Member; readonly raison: string; readonly tombe?: true }>();
  private readonly lignes = new Map<string, CheckLine>();
  private readonly aAssembler = new Set<string>();
  readonly horsCalcul: PortiqueHorsCalcul[] = [];

  constructor(
    private readonly isolees: readonly Member[],
    private readonly assemblees: Assemblees,
  ) {
    for (const m of isolees) this.exclure(m, HORS_PLAN);
  }

  private exclure(m: Member, raison: string): void {
    if (!this.raisons.has(m.id)) this.raisons.set(m.id, { m, raison });
  }

  /** Le résultat d'une pièce, à rapprocher de ceux des autres combinaisons. */
  noter(m: Member, ligne: CheckLine): void {
    const sienne = { ...ligne, mark: m.mark, memberId: m.id };
    const deja = this.lignes.get(m.id);
    this.lignes.set(m.id, deja ? fusionner(deja, sienne) : sienne);
  }

  /** Une pièce assemblée à ce portique a-t-elle quitté son plan ? Le calcul plan ne la verrait pas. */
  sortieDuPlan(plan: PlanDePortique): string | null {
    const sortie = this.isolees.find((m) => plan.barres.some((b) => this.assemblees.get(b.id)?.has(m.id)));
    return sortie
      ? `le portique ${plan.nom} n’est plus plan : ${sortie.mark} (${sortie.position}) en sort, et le calcul, plan, ne la voit pas`
      : null;
  }

  sansCalcul(plans: readonly PlanDePortique[], raison: string): void {
    this.horsCalcul.push({ raison, tombe: false });
    for (const x of plans) for (const m of x.barres) this.exclure(m, raison);
  }

  /** Ce morceau de portique ne tient sous aucune combinaison. */
  instable(fm: FrameAnalysisModel, semblables: readonly Semblable[]): void {
    for (const { plan, homologue } of semblables) {
      const pieces = [...new Set(fm.segments.map((s) => s.memberId))].flatMap((id) => homologue(id) ?? []);
      const raison = `tel qu’il est dessiné, le portique ${plan.nom} ne tient pas dans son plan`;
      this.horsCalcul.push({ raison: `${raison} (${[...new Set(pieces.map((m) => m.mark))].join(', ')})`, tombe: true });
      // ⚠ Cette raison l'emporte sur toute autre : c'est la seule qui soit un défaut de l'ouvrage.
      for (const m of pieces) this.raisons.set(m.id, { m, raison: `${raison} : rien n’y stabilise cette pièce`, tombe: true });
    }
  }

  solidaires(ids: ReadonlySet<string>): void {
    for (const id of ids) this.aAssembler.add(id);
  }

  /** Barres à assembler : elles se touchent, rien ne les tient. */
  get enSuspens(): ReadonlySet<string> {
    return this.aAssembler;
  }

  /** Repères restés sans vérification, ceux que rien d'autre n'a couverts. */
  nonVerifies(verifiees: ReadonlyMap<string, CheckLine>): NonVerifie[] {
    const out = new Map<string, NonVerifie>();
    for (const { m, raison } of this.raisons.values()) {
      if (!verifiees.has(m.mark) && !out.has(m.mark)) out.set(m.mark, { mark: m.mark, role: m.role, raison, retouche: true });
    }
    return [...out.values()];
  }

  parPiece(): Map<string, TauxDePiece> {
    const out = new Map<string, TauxDePiece>([...this.lignes].map(([id, ligne]) => [id, { ligne }]));
    for (const [id, { raison, tombe }] of this.raisons) if (!out.has(id)) out.set(id, { ligne: null, raison, ...(tombe ? { tombe } : {}) });
    return out;
  }
}

/** Un portique semblable à celui que l'on calcule, et ses pièces homologues. */
export interface Semblable {
  readonly plan: PlanDePortique;
  readonly homologue: (memberId: string) => Member | undefined;
}

const HORS_PLAN = 'posée hors d’un plan de portique : rien ne dit ce qu’elle porte ni ce qui la tient';

/* ------------------------------------------------------------------ */
/* En tête du rapport                                                  */
/* ------------------------------------------------------------------ */

export const DEPLACEE_D_UN_BLOC =
  'Charpente déplacée d’un bloc à la main : elle est calculée sur ses files, son sol, sa toiture et ses façades l’ayant suivie. ' +
  'Son orientation au vent et son altitude restent celles du site.';

const FAMILLES: Record<Famille, string> = { toiture: 'poutre au vent', 'long-pan': 'palée de long-pan', pignon: 'palée de pignon' };

/** Ce que le lecteur du rapport doit savoir des retouches, avant les hypothèses ordinaires. */
export function retouchesAuRapport(p: ProjectParams, model: StructuralModel, suivi: SuiviDesPieces): string[] {
  const h: string[] = [];
  const r = p.retouches3d;
  const n = Object.keys(r.barres).length + Object.keys(r.jarrets).length + p.freeMembers.length;
  if (n > 0) {
    h.push(
      `Modèle retouché à la main : ${n} barre${n > 1 ? 's' : ''} ou jarret${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''}, effacé${n > 1 ? 's' : ''} ou modifié${n > 1 ? 's' : ''}. ` +
        'Chaque portique retouché est calculé pour lui-même, sur la toiture qui lui revient ; pannes, lisses et ' +
        'potelets, sur ce qui les sépare de leurs voisins. Un portique ajouté entre deux files ne les décharge pas.',
    );
  }

  const parId = new Map([...model.members, ...model.plates].map((m) => [m.id, m]));
  const nommer = (ids: Iterable<string>): string => {
    const reperes = [...new Set([...ids].map((id) => parId.get(id)?.mark ?? id))];
    return reperes.length > 12 ? `${reperes.slice(0, 12).join(', ')} et ${reperes.length - 12} autres` : reperes.join(', ');
  };

  for (const { raison } of suivi.horsCalcul) h.push(`⚠ Hors du calcul : ${raison}. Ses pièces ne sont pas vérifiées, même si d’autres de même repère le sont.`);
  if (suivi.enSuspens.size > 0) {
    h.push(`⚠ Barres qui se touchent sans être assemblées : ${nommer(suivi.enSuspens)}. Le calcul les suppose solidaires ; leur assemblage reste à dessiner et à justifier.`);
  }

  const interieurs = plansDePortique(p, model).plans.flatMap(({ barres }) => {
    const facades = poteauxDeFacade(barres);
    return barres.filter((m) => m.role === 'poteau' && !facades.has(m.id)).map((m) => m.id);
  });
  if (interieurs.length > 0) h.push(`Poteaux placés entre les deux façades : ${nommer(interieurs)}. Ils portent leur part de toiture, sans vent ni bardage.`);

  // ⚠ Le calcul des assemblages lit le détail du projet, pas celui que la main a changé sur une pièce.
  const toles = [
    ...Object.keys(r.toles),
    ...Object.keys(r.trousDeTole),
    ...[...Object.keys(r.soudures)].flatMap((id) => model.welds.find((w) => w.id === id)?.between[1] ?? []),
    // Sur une barre ajoutée, celles du générateur aussi : rien ne dit que le détail courant lui convienne.
    ...model.plates.filter((pl) => tientAUneAjoutee(pl.id)).map((pl) => pl.id),
  ].filter((id) => parId.has(id));
  if (toles.length > 0) {
    h.push(`⚠ Assemblages retouchés à la main : ${nommer(toles)}. La vérification des assemblages porte sur le détail courant du projet, non sur ces tôles : elles restent à justifier.`);
  }

  for (const c of new Map([...comptesDePalees(p, model).values()].map((x) => [`${x.famille}${x.avant}${x.apres}`, x])).values()) {
    if (c.avant > 0 && c.apres === 0) h.push(`⚠ Plus aucune ${FAMILLES[c.famille]} d’un côté du bâtiment : rien n’y assure la stabilité.`);
    else if (c.apres < c.avant) h.push(`Il reste ${c.apres} ${FAMILLES[c.famille]} sur ${c.avant} : chacune reprend ${String(Math.round((100 * c.avant) / c.apres))} % de son effort d’origine.`);
  }
  const seules = diagonalesSeules(p, model);
  if (seules.length > 0) {
    h.push(`⚠ Croix de contreventement à une seule diagonale : ${nommer(seules)}. Quand le vent tourne, elle travaille en compression, ce qui n’est pas vérifié.`);
  }
  return h;
}

/** Diagonales dont la main a effacé la croisée. */
function diagonalesSeules(p: ProjectParams, model: StructuralModel): string[] {
  const parPalee = (id: string): string => id.replace(/-[^-]+$/, '');
  const ouvertes = new Set(Object.entries(p.retouches3d.barres).flatMap(([id, x]) => (x.efface && /^CV[TPG]-/.test(id) ? [parPalee(id)] : [])));
  return model.members.filter((m) => m.role === 'contreventement' && !estAjoutee(m.id) && ouvertes.has(parPalee(m.id))).map((m) => m.id);
}
