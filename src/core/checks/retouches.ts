import type { FrameAnalysisModel } from '../analysis/frameModel';
import { enOrdre, plansDePortique, poteauxDeFacade, type PlanDePortique } from '../analysis/plans';
import type { Assemblees } from '../analysis/retouches';
import type { Member } from '../geometry/member';
import { LIBELLE_TOLE, type PlateKind, type StructuralModel } from '../build/types';
import type { ProjectParams } from '../model/project';
import { tientAUneAjoutee } from '../model/retouches3d';
import type { BoutsLibres } from './appuis';
import { comptesDePalees, diagonalesSeules, type Famille } from './palees';
import { enumerer, fusionner, type BarreSansAppui, type CheckLine, type NonVerifie, type PortiqueHorsCalcul, type TauxDePiece } from './types';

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

export const ABOUTEE =
  'un de ses bouts n’est tenu que par une barre qui n’est pas un appui : le calcul ne couvre pas cette continuité';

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
  readonly sansAppui: BarreSansAppui[] = [];

  constructor(
    private readonly isolees: readonly Member[],
    private readonly assemblees: Assemblees,
  ) {
    for (const m of isolees) this.exclure(m, HORS_PLAN);
  }

  /** Pourquoi cette pièce n'a pas de taux ; la première raison donnée reste. */
  exclure(m: Member, raison: string): void {
    if (!this.raisons.has(m.id)) this.raisons.set(m.id, { m, raison });
  }

  /** Le calcul a-t-il déjà renoncé à cette pièce ? */
  ecartee(m: Member): boolean {
    return this.raisons.has(m.id);
  }

  /** Le résultat d'une pièce, à rapprocher de ceux des autres combinaisons. */
  noter(m: Member, ligne: CheckLine): void {
    const sienne = this.dite({ ...ligne, mark: m.mark, memberId: m.id }, [m]);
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

  /** Ces barres n'ont plus d'appui. ⚠ C'est un défaut de l'ouvrage, comme un portique qui tombe : cette raison l'emporte. */
  lacher(laches: readonly BoutsLibres[]): void {
    for (const { barre: m, bouts } of laches) {
      this.sansAppui.push({ id: m.id, mark: m.mark, bouts });
      this.raisons.set(m.id, { m, raison: bouts === 1 ? UN_BOUT_LIBRE : DEUX_BOUTS_LIBRES, tombe: true });
    }
  }

  solidaires(ids: Iterable<string>): void {
    for (const id of ids) this.aAssembler.add(id);
  }

  /** La ligne d'une de ces pièces, avec ce que le calcul leur a prêté : un assemblage qui n'est pas dessiné. */
  dite(ligne: CheckLine, pieces: readonly Member[]): CheckLine {
    if (ligne.avertissements.includes(SANS_ASSEMBLAGE) || !pieces.some((m) => this.aAssembler.has(m.id))) return ligne;
    return { ...ligne, avertissements: [...ligne.avertissements, SANS_ASSEMBLAGE] };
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
const UN_BOUT_LIBRE = 'un de ses bouts ne tient plus à rien : il lui faut un appui';
const DEUX_BOUTS_LIBRES = 'ses deux bouts ne tiennent à rien : il lui faut des appuis';

/* ------------------------------------------------------------------ */
/* En tête du rapport                                                  */
/* ------------------------------------------------------------------ */

export const DEPLACEE_D_UN_BLOC =
  'Charpente déplacée d’un bloc à la main : elle est calculée sur ses files, son sol, sa toiture et ses façades l’ayant suivie. ' +
  'Son orientation au vent et son altitude restent celles du site.';

const FAMILLES: Record<Famille, string> = { toiture: 'poutre au vent', 'long-pan': 'palée de long-pan', pignon: 'palée de pignon' };

/**
 * Ce que le lecteur du rapport doit savoir des retouches, avant les hypothèses ordinaires.
 *
 * @param tenu le modèle que le calcul a retenu : sans les barres qui n'ont plus d'appui
 */
export function retouchesAuRapport(p: ProjectParams, model: StructuralModel, tenu: StructuralModel, suivi: SuiviDesPieces): string[] {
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

  const parId = new Map([...model.members, ...model.haunches, ...model.plates].map((m) => [m.id, m]));
  const nommer = (ids: Iterable<string>): string => enumerer([...ids].map((id) => parId.get(id)?.mark ?? id));

  for (const { raison } of suivi.horsCalcul) h.push(`⚠ Hors du calcul : ${raison}. Ses pièces ne sont pas vérifiées, même si d’autres de même repère le sont.`);
  if (suivi.sansAppui.length > 0) {
    h.push(`⚠ Barres sans appui : ${enumerer(suivi.sansAppui.map((x) => x.mark))}. Un de leurs bouts, ou les deux, ne tient à rien : elles n’ont pas de taux, et le calcul des autres ne compte pas sur elles.`);
  }
  if (suivi.enSuspens.size > 0) {
    h.push(`⚠ Barres qui se touchent sans être assemblées : ${nommer(suivi.enSuspens)}. Le calcul les suppose solidaires ; leur assemblage reste à dessiner et à justifier.`);
  }

  const interieurs = plansDePortique(p, model).plans.flatMap(({ barres }) => {
    const facades = poteauxDeFacade(barres);
    return barres.filter((m) => m.role === 'poteau' && !facades.has(m.id)).map((m) => m.id);
  });
  if (interieurs.length > 0) h.push(`Poteaux placés entre les deux façades : ${nommer(interieurs)}. Ils portent leur part de toiture, sans vent ni bardage.`);

  // ⚠ Le calcul des assemblages lit le détail du projet, pas celui que la main a changé sur une pièce.
  const changees = [
    ...Object.keys(r.toles),
    ...Object.keys(r.trousDeTole),
    ...Object.keys(r.jarrets),
    // Un trou de plus, un boulon de moins, une semelle grugée : la barre se vérifie en section pleine.
    ...Object.keys(r.trousDeBarre),
    ...Object.entries(r.barres).flatMap(([id, x]) => (x.entailles?.length ? [id] : [])),
    ...[...model.welds.filter((w) => r.soudures[w.id]), ...model.effaces.cordons].map((w) => w.between[1]),
    // Sur une barre ajoutée, celles du générateur aussi : rien ne dit que le détail courant lui convienne.
    ...[...model.haunches, ...model.plates].filter((x) => tientAUneAjoutee(x.id)).map((x) => x.id),
  ].filter((id) => parId.has(id));
  if (changees.length > 0) {
    h.push(`⚠ Assemblages retouchés à la main : ${nommer(changees)}. La vérification des assemblages porte sur le détail courant du projet, non sur ces pièces : elles restent à justifier.`);
  }
  const otees = assemblagesAmputes(model);
  if (otees.length > 0) {
    h.push(`⚠ Assemblages dont la main a effacé une pièce : ${otees.join(', ')}. Leur vérification porte sur le détail courant du projet, où cette pièce est encore : ils restent à justifier.`);
  }

  for (const c of new Map([...comptesDePalees(p, tenu).values()].map((x) => [`${x.famille}${x.avant}${x.apres}`, x])).values()) {
    if (c.avant > 0 && c.apres === 0) h.push(`⚠ Plus aucune ${FAMILLES[c.famille]} d’un côté du bâtiment : rien n’y assure la stabilité.`);
    else if (c.apres < c.avant) h.push(`Il reste ${c.apres} ${FAMILLES[c.famille]} sur ${c.avant} : chacune reprend ${String(Math.round((100 * c.avant) / c.apres))} % de son effort d’origine.`);
  }
  const seules = diagonalesSeules(p, tenu);
  if (seules.length > 0) {
    h.push(`Diagonales que rien ne croise : ${enumerer(seules.map((m) => m.mark))}. Le vent les comprime quand il tourne : leur flambement est vérifié, sur toute leur longueur.`);
  }
  return h;
}

/** Ce que la vérification des assemblages compte, qu'elle soit encore là ou non. */
const COMPTEES: ReadonlySet<PlateKind> = new Set(['platine-pied', 'platine-about', 'raidisseur', 'plat-tete']);

/**
 * Les assemblages dont la main a effacé une pièce, nommés par la barre qui la portait : la pièce,
 * elle, n'a plus de repère. ⚠ Un poteau sans platine de pied gardait le pied vérifié du projet.
 */
function assemblagesAmputes(model: StructuralModel): string[] {
  const reperes = new Map(model.members.map((m) => [m.id, m.mark]));
  const parNature = new Map<string, string[]>();
  const noter = (nature: string, porteur: string | null): void => {
    const repere = reperes.get(porteur ?? '');
    if (repere) parNature.set(nature, [...(parNature.get(nature) ?? []), repere]);
  };
  for (const pl of model.effaces.toles) if (COMPTEES.has(pl.kind)) noter(LIBELLE_TOLE[pl.kind].toLowerCase(), pl.porteur);
  for (const j of model.effaces.jarrets) noter('jarret', j.porteur);
  return [...parNature].map(([nature, porteurs]) => `${nature} (${enumerer(porteurs)})`);
}
