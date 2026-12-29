import { decimal } from '../../math/nombre';
import { longueurFacade, refusOuverture, seChevauchent, type Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { gablePostStations } from './facades';
import {
  appuiDevant,
  appuisDeFacade,
  ecartDOuvertures,
  excesDeHauteur,
  margeDAppui,
  ouverturesValides,
  soustraire,
  tropProches,
} from './ouvertures';

/**
 * OUVERTURES ÉCARTÉES, et ce qui leur ferait une place.
 *
 * ⚠ Nommées, jamais tues. Une ouverture demandée qui n'apparaît nulle part — ni sur le plan, ni
 * dans un message — se découvre sur le chantier, quand le bardage est posé plein là où le
 * portail devait être.
 *
 * ⚠ « Décaler ou réduire l'ouverture » laissait chercher de combien, et vers où. Un portail au
 * milieu d'un pignon n'a d'ailleurs pas à bouger : c'est au potelet qui y tombe de le faire.
 * Chaque valeur annoncée ici a été essayée, les autres ouvertures gardant leur place.
 */
export function ouverturesRefusees(p: ProjectParams): { readonly ouverture: Ouverture; readonly raison: string }[] {
  if (!p.ouvertures.enabled) return [];
  const out: { ouverture: Ouverture; raison: string }[] = [];
  const gardees: Ouverture[] = [];
  for (const ouverture of p.ouvertures.items) {
    const raison = refus(p, ouverture, gardees);
    if (raison === null) gardees.push(ouverture);
    else out.push({ ouverture, raison });
  }
  return out;
}

function refus(p: ProjectParams, o: Ouverture, gardees: readonly Ouverture[]): string | null {
  const impossible = refusOuverture(o, p.grid);
  if (impossible !== null) return impossible;
  const appui = appuiDevant(p, o);
  if (appui) return `rencontre le ${appui.nom} à ${decimal(appui.s / 1000, 2)} m : ${remede(p, o)}`;
  const trop = excesDeHauteur(p, o);
  if (trop > 0) return `n’a pas la place de tenir ses montants en tête : réduire la hauteur de ${Math.ceil(trop / 10) * 10} mm`;
  const conflit = gardees.find((g) => seChevauchent(g, o));
  if (conflit) return `chevauche l’ouverture ${conflit.id} : ${remede(p, o)}`;
  const voisine = gardees.find((g) => tropProches(p, g, o));
  if (voisine) return `trop proche de l’ouverture ${voisine.id}, sans la place de leurs montants et des attaches de lisse : ${remede(p, o)}`;
  return null;
}

/** Ce qui ferait une place à l'ouverture : ailleurs sur sa façade, ou entre des potelets autrement répartis. */
function remede(p: ProjectParams, o: Ouverture): string {
  const position = positionLibre(p, o);
  const voies = [...(position === null ? [] : [`à la position ${position} mm`]), ...autresPotelets(p, o)];
  if (voies.length > 0) return `il y a la place ${voies.join(', ou ')}`;
  const maxi = largeurMaxi(p, o);
  if (o.largeur <= maxi) return 'décaler ou réduire l’ouverture';
  const appuis = appuisDeFacade(p, o.face);
  return `il passe au plus ${maxi} mm de large entre deux ${appuis.some((x) => x.nom === 'potelet') ? 'potelets' : 'poteaux'}`;
}

/** Le projet, une ouverture mise à une autre position. */
const deplacer = (p: ProjectParams, o: Ouverture, position: number): ProjectParams => ({
  ...p,
  ouvertures: { ...p.ouvertures, items: p.ouvertures.items.map((x) => (x === o ? { ...x, position } : x)) },
});

/** Rang des ouvertures que le bâtiment peut recevoir. */
const rangs = (p: ProjectParams): Set<number> => new Set(ouverturesValides(p).map((x) => p.ouvertures.items.indexOf(x)));

/** Le projet `q` reçoit-il l'ouverture refusée, sans en perdre une autre ? */
function lAccueille(q: ProjectParams, p: ProjectParams, o: Ouverture): boolean {
  const recues = rangs(q);
  return recues.has(p.ouvertures.items.indexOf(o)) && [...rangs(p)].every((i) => recues.has(i));
}

/** Tronçons de façade entre deux appuis, la place des montants et des attaches ôtée (mm). */
function entreAppuis(p: ProjectParams, o: Ouverture): [number, number][] {
  const m = margeDAppui(p);
  return soustraire(0, longueurFacade(p.grid, o.face), appuisDeFacade(p, o.face).map(({ s, demi }) => [s - demi - m, s + demi + m]));
}

/** Ce qui passe de plus large entre deux appuis de la façade, au centimètre inférieur (mm). */
function largeurMaxi(p: ProjectParams, o: Ouverture): number {
  return Math.max(0, ...entreAppuis(p, o).map(([a, b]) => Math.floor((Math.floor(b / 10) * 10 - Math.ceil(a / 10) * 10) / 10) * 10));
}

/** La position libre la plus proche de celle demandée (mm), ou `null`. */
function positionLibre(p: ProjectParams, o: Ouverture): number | null {
  const e = ecartDOuvertures(p);
  const voisines = ouverturesValides(p).filter((x) => x.face === o.face);
  const distance = (x: number): number => Math.abs(x - o.position);
  const places = entreAppuis(p, o)
    .flatMap(([a, b]) => soustraire(a, b, voisines.map((x) => [x.position - e, x.position + x.largeur + e])))
    // Au centimètre, vers l'intérieur : ce que l'on tape doit passer.
    .map(([a, b]) => [Math.ceil(a / 10) * 10, Math.floor((b - o.largeur) / 10) * 10] as const)
    .filter(([a, b]) => a <= b)
    .map(([a, b]) => Math.min(b, Math.max(a, o.position)))
    .sort((x, y) => distance(x) - distance(y) || x - y);
  return places.find((x) => lAccueille(deplacer(p, o, x), p, o)) ?? null;
}

/** Potelets ajoutés, au plus, pour dégager une ouverture : au-delà, elle n'est plus ce qui les commande. */
const POTELETS_DE_PLUS = 3;

/**
 * Les répartitions de potelets qui laisseraient l'ouverture où elle est : le moins de changement
 * possible en moins, puis en plus.
 *
 * ⚠ Les lisses portent d'un potelet à l'autre : en ôter allonge leur portée, et c'est aux
 * vérifications de dire si leur profil suit. Les ôter tous ne se propose que sur un pignon pas
 * plus large qu'une travée de long pan, où les mêmes lisses portent déjà autant.
 */
function autresPotelets(p: ProjectParams, o: Ouverture): string[] {
  const gp = p.secondary.gablePosts;
  if (!o.face.startsWith('pignon') || !gp.enabled) return [];
  const parEntraxe = gp.mode === 'entraxe';
  const n = gablePostStations(p).length;
  const entraxe = (k: number): number => Math.ceil(p.grid.span / (k + 1) / 10) * 10;
  const convient = (k: number): boolean => {
    const reglage = k === 0 ? { enabled: false } : parEntraxe ? { spacing: entraxe(k) } : { count: k };
    const q = { ...p, secondary: { ...p.secondary, gablePosts: { ...gp, ...reglage } } };
    return (k === 0 || gablePostStations(q).length === k) && lAccueille(q, p, o);
  };
  const premier = (de: number, a: number): number[] => {
    const pas = Math.sign(a - de) || 1;
    for (let k = de; pas > 0 ? k <= a : k >= a; k += pas) if (convient(k)) return [k];
    return [];
  };
  const nombres = [...(n > 1 ? premier(n - 1, 1) : []), ...premier(n + 1, n + POTELETS_DE_PLUS)];
  const autrement = parEntraxe
    ? `avec des potelets tous les ${nombres.map(entraxe).join(' ou ')} mm au lieu de ${gp.spacing}`
    : `avec ${nombres.join(' ou ')} potelet${Math.max(...nombres) > 1 ? 's' : ''} au lieu de ${n}`;
  const sans = p.grid.span <= p.grid.baySpacing && convient(0) ? ['sans potelet'] : [];
  return [...(nombres.length > 0 ? [autrement] : []), ...sans];
}
