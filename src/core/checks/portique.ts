import { barresContinues } from '../analysis/continuite';
import { internalForces, type Frame2dInput, type Frame2dResult, type Node2 } from '../analysis/frame2d';
import type { FrameAnalysisModel, Segment } from '../analysis/frameModel';
import type { Combination } from '../analysis/loadCases';
import type { PlanDePortique } from '../analysis/plans';
import type { SensibiliteSecondOrdre } from '../analysis/secondOrdre';
import type { StructuralModel } from '../build/types';
import type { SteelGradeId } from '../catalog/types';
import type { Member, MemberRole } from '../geometry/member';
import type { ProjectParams } from '../model/project';
import { kFlambementPlan } from './buckling';
import { longueurMaille, longueurMaintien, verifierElement } from './element';
import { cmDepuisDiagramme, type TronconMoment } from './interaction';
import type { EnveloppeReactions } from './reactions';
import { pire, type CheckLine } from './types';

/**
 * LES BARRES D'UN PORTIQUE, vérifiées sous une combinaison, et ce que ses pieds
 * rendent aux fondations.
 */

/** Une ligne de vérification par barre du portique, pour une combinaison. */
export function lignesDuPortique(
  p: ProjectParams,
  model: StructuralModel,
  fm: FrameAnalysisModel,
  input: Frame2dInput,
  res: Frame2dResult,
  comb: Combination,
  reperes: ReadonlyMap<string, string>,
  sens: SensibiliteSecondOrdre,
  maintiens: ((memberId: string) => number | null) | null = null,
): CheckLine[] {
  const out: CheckLine[] = [];
  for (const [memberId, continue_] of barresContinues(fm)) {
    const segs = continue_.entrees.map((x) => x.seg);
    const { longueur, maille } = continue_;
    let nEd = 0;
    let myEd = 0;
    let vEd = 0;
    const troncons: TronconMoment[] = [];
    // Efforts du seul tronçon : c'est lui que l'on vérifie, sur la longueur de la barre entière.
    for (const { seg, i } of continue_.entrees) {
      const f = res.endForces[i];
      const e = input.elements[i];
      if (seg.memberId !== memberId || !f || !e) continue;
      troncons.push({ M1: f.M1, V1: f.V1, q: e.qPerp, L: seg.L });
      const eff = internalForces(e, f, seg.L);
      if (Math.abs(eff.N) > Math.abs(nEd)) nEd = eff.N;
      if (Math.abs(eff.M) > Math.abs(myEd)) myEd = eff.M;
      if (Math.abs(eff.V) > Math.abs(vEd)) vEd = eff.V;
    }

    const premier = segs.find((x) => x.memberId === memberId) as Segment;
    const role = premier.role;
    const k = kFlambementPlan(p.frame.baseFixity, role, sens.classe);

    /*
     * ⚠ AMPLIFICATION du second ordre appliquée à TOUS les efforts, et non aux
     * seuls effets de déplacement latéral. L'EN 1993-1-1 § 5.2.2(6)B ne demande
     * d'amplifier que la part « déplaçable » ; l'appliquer à l'ensemble est plus
     * sévère, donc acceptable, et évite de séparer deux contributions que le
     * solveur ne distingue pas. Sur une ossature rigide le facteur vaut 1 et ne
     * change rien. Sous αcr = 3 il vaut 1 aussi, faute de validité : les efforts
     * restent au premier ordre et la ligne le dit (voir plus bas).
     */
    const a = sens.amplification;
    const lcrY = longueurMaille(role, longueur, maille, k);
    // Pannes et lisses maintiennent la barre à leur entraxe ; là où la main en a retiré, plus loin.
    const nue = maintiens?.(memberId) ?? null;
    const lLT = longueurMaintien(role, longueur, nue ?? model.spacings.purlins, nue ?? model.spacings.rails, maille);

    // Flèches : sous combinaisons de service uniquement.
    const fl =
      comb.kind === 'ELS' ? flecheDe(p, fm, res, continue_.bouts, segs, role, longueur) : null;

    /*
     * Cmy du tableau B.3, tiré du diagramme de moment de la barre entière : la
     * longueur de flambement dans le plan est celle de la barre (k = 1) pour
     * les poteaux et traverses d'une ossature rigide ou souple. Ailleurs, on
     * garde Cm = 1 :
     *  - barres de treillis : elles flambent sur la maille, pas sur la barre ;
     *  - ossature instable : mode à nœuds déplaçables, Cmy = 0,9 (note du
     *    tableau B.3) ;
     *  - barre en plusieurs tronçons : son diagramme n'est pas celui d'un seul ;
     *  - CmLT : il porterait sur le tronçon entre pannes, dont on ne lit pas le
     *    diagramme ; 1 est sa borne supérieure.
     */
    const cmy =
      continue_.barres.length === 1 && (role === 'poteau' || role === 'traverse' || role === 'console')
        ? sens.classe === 'instable'
          ? 0.9
          : cmDepuisDiagramme(troncons)
        : 1;

    const check = verifierElement(
      premier.profileId,
      premier.grade as SteelGradeId,
      role,
      {
        nEd: nEd * a,
        myEd: myEd * a,
        mzEd: 0,
        vEd: vEd * a,
        cm: { cmy, cmz: 1, cmLT: 1 },
      },
      { lcrY, lcrZ: lLT, lLT },
      fl ? (fl.valeur * a) / fl.limite : 0,
    );

    const { ratio, gouverne } = pire(check.ratios);
    const avertissements = [...check.avertissements];
    /*
     * ⚠ Ossature sous αcr = 3 dans cette combinaison : les taux qu'elle produit
     * ne sont pas une vérification. Le dire sur la ligne même, et pas seulement en tête de rapport : une pièce
     * se lit souvent seule, depuis la vue 3D ou le tableau.
     */
    if (sens.classe === 'instable') {
      avertissements.push(
        'Ossature sous αcr = 3 pour au moins une combinaison : efforts au premier ordre, sans ' +
          'amplification. L’analyse au second ordre exigée par l’EN 1993-1-1 n’est pas faite — ' +
          'cette ligne ne vaut pas vérification.',
      );
    }
    /*
     * ⚠ Diagnostic ciblé. Une ferme ne s'attache aux poteaux que par sa membrure
     * inférieure : elle ne leur apporte donc quasiment aucune raideur vis-à-vis
     * du déplacement d'ensemble, contrairement à une traverse à âme pleine
     * jarretée. Sur pieds articulés, le déplacement en tête explose. Le taux le
     * dit déjà, mais « flèche 15,12 » n'explique pas la cause : ici, elle est
     * connue, autant la nommer.
     */
    if (
      role === 'poteau' &&
      p.truss.enabled &&
      p.frame.baseFixity === 'articule' &&
      check.ratios.fleche > 1
    ) {
      avertissements.push(
        'Ferme sur poteaux à pieds ARTICULÉS : la ferme n’apporte presque aucune raideur au ' +
          'déplacement d’ensemble. Encastrer les pieds, ou contreventer le plan du portique.',
      );
    }
    out.push({
      mark: reperes.get(memberId) ?? memberId,
      memberId,
      role,
      profileId: premier.profileId,
      grade: premier.grade as SteelGradeId,
      cls: check.cls,
      combinaison: `${comb.id} — ${comb.label}`,
      nEd: (nEd * a) / 1000,
      myEd: (myEd * a) / 1e6,
      // Le portique est analysé dans son plan : pas de moment d'axe faible.
      mzEd: 0,
      vEd: (vEd * a) / 1000,
      ratios: check.ratios,
      elancement: check.elancement,
      ratio,
      gouverne,
      fleche: fl,
      avertissements,
      lcrY,
      lcrZ: lLT,
    });
  }
  return out;
}

/**
 * Flèche d'une barre, mesurée SUR SA CORDE et non en valeur absolue.
 *
 * ⚠ Distinction essentielle : la traverse d'un portique descend en bloc parce que
 * ses appuis se déplacent, et cette translation d'ensemble n'est pas une flèche.
 * Ce que la limite L/200 vise, c'est la déformation RELATIVE à la ligne joignant
 * les deux abouts déformés. La confondre avec le déplacement absolu ferait échouer
 * des traverses parfaitement correctes.
 */
function flecheDe(
  p: ProjectParams,
  fm: FrameAnalysisModel,
  res: Frame2dResult,
  abouts: readonly [number, number],
  segs: readonly Segment[],
  role: MemberRole,
  longueur: number,
): { valeur: number; limite: number } | null {
  const lim = p.loads.deflection;

  if (role === 'poteau') {
    // Déplacement horizontal en tête, rapporté à la hauteur.
    const haut = (fm.nodes[abouts[0]] as Node2).z > (fm.nodes[abouts[1]] as Node2).z
      ? abouts[0]
      : abouts[1];
    const bas = haut === abouts[0] ? abouts[1] : abouts[0];
    const dy = Math.abs((res.d[3 * haut] ?? 0) - (res.d[3 * bas] ?? 0));
    const hauteur = Math.abs((fm.nodes[haut] as Node2).z - (fm.nodes[bas] as Node2).z);
    if (hauteur <= 0 || lim.columnDrift <= 0) return null;
    return { valeur: dy, limite: hauteur / lim.columnDrift };
  }

  const denominateur = role === 'traverse' || role === 'membrure-sup' ? lim.rafter : 0;
  if (denominateur <= 0 || segs.length < 2) return null;

  // Chaîne ordonnée des nœuds de la barre.
  const chaine = [segs[0]?.a as number, ...segs.map((s) => s.b)];
  const pos = (i: number): [number, number] => [
    (fm.nodes[i] as Node2).y + (res.d[3 * i] ?? 0),
    (fm.nodes[i] as Node2).z + (res.d[3 * i + 1] ?? 0),
  ];
  const [y0, z0] = pos(chaine[0] as number);
  const [y1, z1] = pos(chaine[chaine.length - 1] as number);
  const lc = Math.hypot(y1 - y0, z1 - z0);
  if (lc <= 0) return null;

  let max = 0;
  for (const i of chaine.slice(1, -1)) {
    const [y, z] = pos(i);
    // Distance du point à la corde : produit vectoriel divisé par la longueur.
    const d = Math.abs((y1 - y0) * (z - z0) - (z1 - z0) * (y - y0)) / lc;
    if (d > max) max = d;
  }
  return { valeur: max, limite: longueur / denominateur };
}

/* ------------------------------------------------------------------ */
/* Pieds                                                               */
/* ------------------------------------------------------------------ */

/**
 * Relève les réactions d'un portique analysé sur tous ceux qu'il représente.
 *
 * Le repère d'appui suit la convention des plans : une LETTRE pour la position
 * dans le portique — A le pied de gauche, B celui de droite — et un NUMÉRO pour
 * la file. « B3 » se lit sans légende sur un plan d'implantation.
 */
export function releverReactions(
  env: EnveloppeReactions,
  p: ProjectParams,
  fm: FrameAnalysisModel,
  res: Frame2dResult,
  comb: Combination,
  represente: readonly { readonly plan: PlanDePortique; readonly homologue: (memberId: string) => Member | undefined }[],
): void {
  // Les appuis triés de gauche à droite : c'est cet ordre qui donne les lettres.
  const appuis = [...fm.supports.keys()]
    .map((i) => ({ i, n: fm.nodes[i] }))
    .filter((a): a is { i: number; n: Node2 } => a.n !== undefined)
    .sort((a, b) => a.n.y - b.n.y);
  const lettres = nommerLesPieds(p, appuis.map((a) => a.n.y));

  for (const { plan, homologue } of represente) {
    for (const [k, a] of appuis.entries()) {
      const r = res.reactions.get(a.i);
      if (!r) continue;
      const s = fm.segments.find((x) => x.role === 'poteau' && (x.a === a.i || x.b === a.i));
      const poteau = s && homologue(s.memberId);
      env.ajouter(`${lettres[k]}${plan.nom}`, a.n, poteau?.start.x ?? plan.x, r, `${comb.id} — ${comb.label}`, poteau);
    }
  }
}

/**
 * A et B sont les deux files de façade, où que la main ait mené leurs poteaux ; un
 * poteau ajouté entre les deux prend la lettre suivante, sans décaler les autres.
 */
export function nommerLesPieds(p: ProjectParams, ys: readonly number[]): string[] {
  const proche = (de: number): number => {
    const l = ys.map((y, k) => ({ k, d: Math.abs(y - de) })).sort((a, b) => a.d - b.d)[0];
    return l && l.d < p.grid.span / 4 ? l.k : -1;
  };
  const [a, b] = [proche(0), proche(p.grid.span)];
  if (ys.length === 0 || a === b) return ys.map((_, k) => String.fromCharCode(65 + k));
  let suivante = 67;
  return ys.map((_, k) => (k === a ? 'A' : k === b ? 'B' : String.fromCharCode(suivante++)));
}
