import type { ActionIntensities } from '../analysis/loadCases';
import { maillesDePignon, tetesDePalee } from '../build/buildBracing';
import { traveesDePalee } from '../build/palees';
import type { StructuralModel } from '../build/types';
import { casDeVent, ventSurPortique } from '../climat/zonesVent';
import type { Member } from '../geometry/member';
import { buildingLength, ridgeHeight, ridgeY, roofZ } from '../model/grid';
import { noeudsDePoutreAuVent } from '../model/poutreAuVent';
import type { ProjectParams } from '../model/project';
import { estAjoutee } from '../model/retouches3d';
import { cotesDeVersant } from '../model/versants';
import { decimal } from '../math/nombre';
import { approche } from './approche';
import type { ReactionPalee } from './types';

/**
 * LES PALÉES : combien il y en a de chaque côté, ce que chaque diagonale prend du vent, et ce
 * qu'une palée en rend à ses deux pieds.
 *
 * ⚠ CHEMINEMENT SIMPLIFIÉ, à connaître avant d'utiliser le résultat. Le vent qui frappe un PIGNON
 * se partage entre le sol, où les potelets le mènent droit aux fondations, et la toiture, où la
 * poutre au vent le conduit aux palées des deux long pans : moitié-moitié, puis à parts égales
 * entre les palées. Le vent de TRAVERS se partage de même entre le pied et la tête des poteaux ;
 * au pignon, la croix le tient. Un calcul complet tiendrait compte de la raideur de chaque palée.
 */

export type Famille = 'toiture' | 'long-pan' | 'pignon';

/** Où est cette diagonale, et de quelle palée : lu sur sa place, que la main ou le générateur l'ait posée. */
export function palee(p: ProjectParams, m: Pick<Member, 'start' | 'end'>): { readonly famille: Famille; readonly cote: string; readonly palee: string } {
  const y = (m.start.y + m.end.y) / 2;
  const x = (m.start.x + m.end.x) / 2;
  const monopente = p.grid.roofType === 'monopente';
  const cote = String(Number(y > (monopente ? p.grid.span / 2 : ridgeY(p.grid))));
  const travee = String(Math.floor(x / p.grid.baySpacing + 1e-6));
  if (Math.abs(m.end.x - m.start.x) < 0.05 * Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z)) {
    return { famille: 'pignon', cote: String(Math.round(x / 1000)), palee: `${Math.round(y / 1000)}` };
  }
  const sousLeToit = [m.start, m.end].every((q) => Math.abs(q.z - roofZ(p.grid, q.y)) < 0.15 * p.grid.eaveHeight);
  // ⚠ Un seul versant, une seule poutre au vent : à mi-portée, ses deux diagonales se partageaient entre deux côtés.
  return sousLeToit ? { famille: 'toiture', cote: monopente ? '0' : cote, palee: travee } : { famille: 'long-pan', cote, palee: travee };
}

const PREFIXES: Record<string, Famille> = { CVT: 'toiture', CVP: 'long-pan', CVG: 'pignon' };

/** Les palées du générateur, « CVP-4-1 » : la travée, puis le côté. */
function paleeGeneree(id: string): { famille: Famille; cote: string; palee: string } | null {
  const [prefixe, a, b] = id.split('-');
  const famille = PREFIXES[prefixe ?? ''];
  if (!famille || a === undefined || b === undefined) return null;
  return famille === 'pignon' ? { famille, cote: a, palee: b } : { famille, cote: b, palee: a };
}

export interface Palees {
  readonly famille: Famille;
  readonly avant: number;
  readonly apres: number;
}

/** Diagonales du générateur que la main a effacées, ou qui ne tiennent plus à rien : le modèle du calcul ne les a plus. */
function diagonalesAbsentes(p: ProjectParams, model: StructuralModel): string[] {
  const effacees = Object.entries(p.retouches3d.barres).flatMap(([id, r]) => (r.efface ? [id] : []));
  const la = new Set(model.members.map((m) => m.id));
  const lachees = [...model.origines.values()].filter((m) => m.role === 'contreventement' && !la.has(m.id)).map((m) => m.id);
  return [...effacees, ...lachees].filter((id) => paleeGeneree(id) !== null);
}

/** Combien de palées, de chaque côté du bâtiment, avant et après la main. */
export function comptesDePalees(p: ProjectParams, model: StructuralModel): Map<string, Palees> {
  const diagonales = model.members.filter((m) => m.role === 'contreventement');
  const generees = diagonales.filter((m) => !estAjoutee(m.id));
  const avant = new Map<string, Set<string>>();
  const apres = new Map<string, Set<string>>();
  const noter = (dans: Map<string, Set<string>>, cle: string, x: string): void => void dans.set(cle, (dans.get(cle) ?? new Set()).add(x));

  // Le générateur et la main ne nomment pas les côtés pareil : on les lit tous deux sur la place.
  const parPalee = new Map(generees.map((m) => [m.id.replace(/-[^-]+$/, ''), palee(p, m)]));
  for (const id of [...generees.map((m) => m.id), ...diagonalesAbsentes(p, model)]) {
    const g = paleeGeneree(id);
    if (!g) continue;
    const q = parPalee.get(id.replace(/-[^-]+$/, ''));
    noter(avant, `${g.famille}|${q?.cote ?? coteGenere(p, g)}`, g.palee);
  }
  for (const m of diagonales) {
    const q = palee(p, m);
    noter(apres, `${q.famille}|${q.cote}`, paleeGeneree(m.id)?.palee ?? q.palee);
  }
  /*
   * ⚠ Une poutre au vent en panneaux est une chaîne : il en manque un, et elle ne conduit plus rien.
   * Elle se comptait entière tant qu'il en restait une diagonale.
   */
  for (const [k, palees] of apres) {
    const [famille, cote] = k.split('|') as [Famille, string];
    if (famille !== 'toiture') continue;
    const noeuds = noeudsDePoutreAuVent(p, cote === '1' ? 'droite' : 'gauche');
    if (noeuds.length <= 2) continue;
    const garnis = new Set<string>();
    for (const m of diagonales) {
      const q = palee(p, m);
      if (q.famille !== famille || q.cote !== cote) continue;
      garnis.add(`${paleeGeneree(m.id)?.palee ?? q.palee}|${panneauDe(noeuds, m)}`);
    }
    for (const x of avant.get(k) ?? []) if (noeuds.slice(1).some((_, i) => !garnis.has(`${x}|${i}`))) palees.delete(x);
  }
  return new Map(
    [...new Set([...avant.keys(), ...apres.keys()])].map((k) => [
      k,
      { famille: k.split('|')[0] as Famille, avant: avant.get(k)?.size ?? 0, apres: apres.get(k)?.size ?? 0 },
    ]),
  );
}

/** Le panneau de poutre au vent où se tient cette diagonale : lu sur sa place. */
function panneauDe(noeuds: readonly number[], m: Member): number {
  const y = (m.start.y + m.end.y) / 2;
  return noeuds.slice(1).findIndex((b, i) => (y - (noeuds[i] as number)) * (y - b) <= 0);
}

/** Côté d'une palée entièrement effacée, dont il ne reste que le nom. */
const coteGenere = (p: ProjectParams, g: { famille: Famille; cote: string }): string =>
  g.famille === 'pignon' ? String(g.cote === '0' ? 0 : Math.round(buildingLength(p.grid) / 1000)) : g.cote;

/** ⚠ Moins de palées pour le même vent : chacune en prend davantage. */
export function partsDesDiagonales(p: ProjectParams, model: StructuralModel): [string, number][] {
  const comptes = comptesDePalees(p, model);
  return model.members.flatMap((m): [string, number][] => {
    if (m.role !== 'contreventement') return [];
    const q = palee(p, m);
    const c = comptes.get(`${q.famille}|${q.cote}`);
    const part = c && c.apres > 0 ? Math.max(1, c.avant) / c.apres : 1;
    return part === 1 ? [] : [[m.id, part]];
  });
}

/** Le réglage du projet qui dessine cette famille. */
const JEU: Readonly<Record<Famille, 'roof' | 'wall' | 'gable'>> = { toiture: 'roof', 'long-pan': 'wall', pignon: 'gable' };

/**
 * Cette diagonale est-elle aussi comprimée ?
 *
 * ⚠ Dans une croix, le brin que le vent comprime flambe et l'autre prend tout : la vérifier
 * tendue suffit. Une diagonale seule, ou un brin de K, n'a pas de second : le vent contraire la
 * comprime, et elle sortait au taux d'une croix.
 */
export const comprimeeAussi = (p: ProjectParams, m: Member): boolean =>
  m.role === 'contreventement' && p.bracing[JEU[palee(p, m).famille]].shape !== 'croix';

/**
 * Les diagonales d'une famille en croix que rien ne croise : la main a effacé l'autre brin, l'a
 * mené ailleurs, ou n'en a dessiné qu'un.
 *
 * ⚠ Lu sur leur place, non sur leur nom : le brin effacé puis redessiné refait une croix.
 */
export function diagonalesSeules(p: ProjectParams, model: StructuralModel): Member[] {
  const enCroix = model.members
    .filter((m) => m.role === 'contreventement' && !comprimeeAussi(p, m))
    .map((m) => ({ m, famille: palee(p, m).famille }));
  return enCroix.filter((a) => !enCroix.some((b) => b.famille === a.famille && seCroisent(a.famille, a.m, b.m))).map(({ m }) => m);
}

/** Deux brins d'une même croix : ils se coupent en chemin, et penchent chacun d'un côté. Le vent en tend toujours un. */
function seCroisent(famille: Famille, a: Member, b: Member): boolean {
  const pente = ({ start, end }: Member): number =>
    famille === 'toiture' ? (end.x - start.x) * (end.y - start.y) : (famille === 'pignon' ? end.y - start.y : end.x - start.x) * (end.z - start.z);
  if (pente(a) * pente(b) >= 0) return false;
  const { s, t, ecart } = approche(a, b);
  return ecart < ENTRE_DEUX_BRINS && [s, t].every((x) => x > EN_CHEMIN && x < 1 - EN_CHEMIN);
}

/** Les brins d'une croix passent l'un devant l'autre : pas plus loin que cela (mm). */
const ENTRE_DEUX_BRINS = 400;
/** Deux diagonales qui se rejoignent à un nœud ne se croisent pas : part de leur longueur. */
const EN_CHEMIN = 0.1;

/** Ce plancher ne sert qu'à ne pas diviser par zéro : une diagonale d'aplomb ne retient rien. */
const COSINUS_MINIMAL = 0.05;

/** Effort d'une diagonale du projet sous le vent, tendue ou comprimée, sans coefficient (N). */
export function effortDeDiagonale(p: ProjectParams, q: ActionIntensities, m: Member): number {
  const [dx, dy, dz] = [m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z].map(Math.abs) as [number, number, number];
  // Elle ne retient que ce qui suit son axe : plus elle est dressée, plus elle en prend.
  const pignon = palee(p, m).famille === 'pignon';
  const cos = (pignon ? dy : dx) / Math.max(1, Math.hypot(dx, dy, dz));
  return (pignon ? ventParCroixDePignon(p, q) : ventParPalee(p, q)) / Math.max(COSINUS_MINIMAL, cos);
}

/** Vent de pignon qui remonte à la toiture et descend par UNE palée d'un long-pan, sans coefficient (N). */
function ventParPalee(p: ProjectParams, q: ActionIntensities): number {
  // Aire du pignon : rectangle sous l'égout + triangle jusqu'au faîtage.
  const airePignon =
    (p.grid.span * p.grid.eaveHeight +
      (p.grid.span * (ridgeHeight(p.grid) - p.grid.eaveHeight)) / 2) /
    1e6; // m²
  const force = q.wMur * airePignon * 1000; // N
  const nPalees = Math.max(1, traveesDePalee(p).length);
  return force / 2 / (2 * nPalees);
}

/**
 * Vent de TRAVERS que retient UNE maille contreventée d'un pignon, sans coefficient (N).
 *
 * Le portique de pignon reprend une demi-travée. La moitié basse des long pans descend droit aux
 * pieds des poteaux ; la moitié haute et ce que la toiture pousse de côté arrivent en tête, et la
 * croix est supposée les tenir SEULE — le portique, qui l'aide, a sa propre vérification.
 *
 * ⚠ Elle recevait le vent qui frappe le pignon, celui des palées, divisé par 0,2 : le plancher
 * de son cosinus, puisqu'elle ne court pas le long du bâtiment. Onze fois l'effort réel.
 */
function ventParCroixDePignon(p: ProjectParams, q: ActionIntensities): number {
  const g = p.grid;
  const faite = ridgeHeight(g);
  const montee = faite - g.eaveHeight;
  const droit = g.roofType === 'monopente' ? faite : g.eaveHeight;
  /** Poussée en tête vers les y croissants (kN/m² × mm), chaque paroi pressée vers l'intérieur. */
  const poussee = (murs: readonly [number, number], versants: readonly [number, number]): number =>
    (murs[0] * g.eaveHeight - murs[1] * droit) / 2 + (versants[0] - versants[1]) * montee;
  const versants = (toit: (ya: number, yb: number) => number): [number, number] =>
    g.roofType === 'monopente' ? [toit(0, g.span), 0] : [toit(0, ridgeY(g)), toit(ridgeY(g), g.span)];

  const demiTravee = g.baySpacing / 2;
  const poussees =
    q.qp > 0
      ? casDeVent(g.roofType)
          .filter((c) => c.incidence === 'travers')
          .map((c) => {
            const v = ventSurPortique(g, c, 0, demiTravee);
            return q.qp * poussee([v.murGauche, v.murDroit], versants(v.toit));
          })
      : // Vent saisi : la pression sur la façade frappée, la succion sur toute la toiture.
        ([[q.wMur, 0], [0, q.wMur]] as const).map((murs) => poussee(murs, versants(() => -q.wToit)));
  return (Math.max(...poussees.map(Math.abs)) * demiTravee) / 1000 / maillesDePignon(p).length;
}

/**
 * Ce que chaque palée de long-pan rend à ses deux pieds.
 *
 * La diagonale tendue tire son pied le long du long-pan et le soulève ; l'autre
 * poteau est comprimé d'autant. Le couple se lit sur la palée entière : effort
 * en tête × hauteur = N × travée, quelle que soit la forme de la croix.
 *
 * @param retouche le modèle, quand la main a pu effacer ou ajouter une palée.
 */
export function reactionsDePalees(p: ProjectParams, q: ActionIntensities, retouche: StructuralModel | null = null): ReactionPalee[] {
  const h = ventParPalee(p, q) / 1000;
  if (h <= 0) return [];
  const tetes = tetesDePalee(p);
  const generees = traveesDePalee(p);
  const posees = (['A', 'B'] as const).map((file, k) => {
    const travees = retouche ? traveesPalees(p, retouche, k) : generees;
    // Moins de palées pour le même vent : chacune en prend davantage.
    return { file, travees, h: travees.length > 0 ? (h * Math.max(1, generees.length)) / travees.length : 0, z: tetes[k] as number };
  });
  const toutes = [...new Set(posees.flatMap((x) => x.travees))].sort((a, b) => a - b);
  return toutes.flatMap((t) =>
    posees
      .filter((x) => x.travees.includes(t))
      .map((x) => ({ pieds: [`${x.file}${t + 1}`, `${x.file}${t + 2}`] as const, h: x.h, n: (x.h * x.z) / p.grid.baySpacing })),
  );
}

/** Travées réellement contreventées d'un long-pan. */
function traveesPalees(p: ProjectParams, model: StructuralModel, cote: number): number[] {
  const l = model.members.filter((m) => m.role === 'contreventement').map((m) => palee(p, m));
  return [...new Set(l.filter((x) => x.famille === 'long-pan' && x.cote === String(cote)).map((x) => Number(x.palee)))].sort((a, b) => a - b);
}

/** Ce que le rapport doit dire de ces efforts. */
export function hypothesesDesPalees(p: ProjectParams, q: ActionIntensities): string[] {
  const { roof, wall, gable } = p.bracing;
  const poses = [roof, wall, gable].filter((x) => x.enabled);
  if (poses.length === 0) return [];
  return [
    'Contreventements : la moitié du vent de pignon passe par la toiture et se partage à parts égales entre les palées des deux long pans.' +
      (gable.enabled
        ? ' Au pignon, les croix sont supposées tenir seules, à parts égales, le vent de travers de leur demi-travée : la moitié haute des ' +
          'long pans et la toiture. Ni l’aide du portique de pignon, ni ce que la toiture contreventée leur amènerait du portique voisin ne sont comptés.'
        : '') +
      (poses.some((x) => x.shape !== 'croix')
        ? ' Une diagonale seule ou un brin de K est vérifié tendu et comprimé, au flambement sur toute sa longueur : le vent souffle dans les deux sens.'
        : ''),
    ...montantsDePoutreAuVent(p, q),
  ];
}

/** Coefficient du vent quand il domine, à l'état limite ultime (EN 1990). */
const GAMMA_VENT = 1.5;

/**
 * ⚠ Une poutre au vent en panneaux comprime les pannes de ses nœuds, d'une traverse à l'autre. Leur
 * taux ne compte que la flexion : le rapport donne l'effort à y ajouter. En K, les brins vont d'une
 * traverse à l'autre sans elles.
 */
function montantsDePoutreAuVent(p: ProjectParams, q: ActionIntensities): string[] {
  const enPanneaux = cotesDeVersant(p).some((c) => noeudsDePoutreAuVent(p, c).length > 2);
  const n = (GAMMA_VENT * ventParPalee(p, q)) / 1000;
  if (!p.bracing.roof.enabled || p.bracing.roof.shape === 'k' || !enPanneaux || n <= 0) return [];
  return [
    `Poutre au vent en panneaux : chaque diagonale est vérifiée sous l’effort du panneau d’égout, le plus chargé. Les pannes qui font montant à ses nœuds, dans les travées contreventées, ` +
      `sont comprimées de ${decimal(n, 1)} kN au plus sous le vent de pignon (pondéré à ${decimal(GAMMA_VENT, 1)}). Leur taux ne compte que la flexion : cette compression reste à justifier.`,
  ];
}
