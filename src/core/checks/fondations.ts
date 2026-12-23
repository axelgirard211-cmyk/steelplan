import { decimal } from '../math/nombre';
import { souleve, type EnveloppeAppui, type Reaction } from './reactions';

/**
 * CE QUE LA CHARPENTE REND AUX MASSIFS — le torseur que lit l'étude béton.
 *
 * ⚠ N, V et M d'une ligne viennent toujours de la MÊME combinaison. Le tableau
 * écrivait la compression maximale à côté de la poussée maximale, chacune d'un
 * cas différent, sous le nom du premier : « 81,1 — −49,2 — ELU-1 » quand
 * ELU-1 pousse de 33,9 dans l'autre sens.
 */

/** Action de la charpente SUR le massif (kN, kN·m). */
export interface Torseur {
  /** Vertical : positif, il comprime le massif ; négatif, il le soulève. */
  readonly n: number;
  /** Horizontal dans le plan du portique : positif, de la file A vers la file B. */
  readonly v: number;
  /** Moment : positif, il renverse le massif vers la file B. */
  readonly m: number;
}

/**
 * Le solveur rend l'action du massif sur la charpente ; le béton reçoit
 * l'action contraire. La compression se lit déjà positive ; la poussée change
 * de signe ; le moment, compté dans le sens trigonométrique, change deux fois.
 */
export function surLeMassif(r: Pick<Reaction, 'fz' | 'fy' | 'm'>): Torseur {
  return { n: r.fz, v: -r.fy, m: r.m };
}

export interface LigneEnveloppe extends Torseur {
  /** Ce que cette combinaison rend extrême : « N maxi », « Soulèvement », « V maxi », « M maxi ». */
  readonly extremes: readonly string[];
  /** Les mêmes, d'un trait : « N, V et M maxi », « Soulèvement et V maxi ». */
  readonly cas: string;
  readonly combinaison: string;
}

/** Appuis qui reçoivent les mêmes efforts : un seul massif à calculer. */
export interface GroupeDAppuis {
  readonly reperes: readonly string[];
  readonly actions: readonly (Torseur & { readonly action: string })[];
  readonly enveloppe: readonly LigneEnveloppe[];
}

/** Un moment en dessous n'est qu'un résidu de calcul (kN·m). */
export const MOMENT_NUL = 0.05;

function enveloppeDe(a: EnveloppeAppui): LigneEnveloppe[] {
  const extremes: [string, Reaction][] = [
    ['N maxi', a.compression],
    [souleve(a) ? 'Soulèvement' : 'N mini', a.soulevement],
    ['V maxi', a.horizontal],
    ...(Math.abs(a.moment.m) >= MOMENT_NUL ? [['M maxi', a.moment] as [string, Reaction]] : []),
  ];
  const parCombinaison = new Map<string, { extremes: string[]; r: Reaction }>();
  for (const [cas, r] of extremes) {
    const deja = parCombinaison.get(r.combinaison);
    if (deja) deja.extremes.push(cas);
    else parCombinaison.set(r.combinaison, { extremes: [cas], r });
  }
  return [...parCombinaison].map(([combinaison, { extremes: l, r }]) => ({ extremes: l, cas: enUnTrait(l), combinaison, ...surLeMassif(r) }));
}

/** « N maxi », « V maxi », « M maxi » : « N, V et M maxi ». Le mot ne s'écrit qu'une fois, à la fin. */
function enUnTrait(extremes: readonly string[]): string {
  const MAXI = ' maxi';
  const maxis = extremes.filter((c) => c.endsWith(MAXI));
  const mots = [...extremes.filter((c) => !c.endsWith(MAXI)), ...maxis.map((c) => c.slice(0, -MAXI.length))];
  const liste = mots.length > 1 ? `${mots.slice(0, -1).join(', ')} et ${mots.at(-1)}` : (mots[0] ?? '');
  return maxis.length > 0 ? liste + MAXI : liste;
}

/** Les appuis du bâtiment, réunis quand leurs efforts s'écrivent pareil. */
export function groupesDAppuis(appuis: readonly EnveloppeAppui[]): GroupeDAppuis[] {
  const groupes = new Map<string, GroupeDAppuis & { reperes: string[] }>();
  for (const a of appuis) {
    const actions = (a.elementaires ?? []).map((e) => ({ action: e.combinaison, ...surLeMassif(e) }));
    const enveloppe = enveloppeDe(a);
    const cle = JSON.stringify([
      actions.map((t) => [t.action, ecrit(t)]),
      enveloppe.map((l) => [l.cas, l.combinaison, ecrit(l)]),
    ]);
    const deja = groupes.get(cle);
    if (deja) deja.reperes.push(a.repere);
    else groupes.set(cle, { reperes: [a.repere], actions, enveloppe });
  }
  return [...groupes.values()];
}

const ecrit = (t: Torseur): string[] => [t.n, t.v, t.m].map((x) => decimal(x, 1));

/** « A2 à A5, B1 » : file par file, et ceux qui se suivent s'abrègent à partir de trois. */
export function listeDeReperes(reperes: readonly string[]): string {
  const suites: string[][] = [];
  const rang = (r: string): [string, number] => [r.replace(/\d+$/, ''), Number(/\d+$/.exec(r)?.[0] ?? 0)];
  const parFile = [...reperes].sort((a, b) => rang(a)[0].localeCompare(rang(b)[0]) || rang(a)[1] - rang(b)[1]);
  for (const r of parFile) {
    const suite = suites.at(-1);
    const precedent = suite?.at(-1);
    const [lettre, n] = rang(r);
    if (suite && precedent && rang(precedent)[0] === lettre && rang(precedent)[1] === n - 1) suite.push(r);
    else suites.push([r]);
  }
  return suites.map((s) => (s.length > 2 ? `${s[0]} à ${s.at(-1)}` : s.join(', '))).join(', ');
}
