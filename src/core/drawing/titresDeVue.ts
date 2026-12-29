import { decimal } from '../math/nombre';
import { distanceA } from './geometrie2d';
import { aUneTaille, facteurDe, type Regle } from './regle';
import type { EntiteDessin, RetouchesDePlanche } from './retouches';

/**
 * CE QUE LE TITRE D'UNE VUE DIT DE SON ÉCHELLE — « ÉLÉVATION — 1:20 ».
 *
 * ⚠ Une planche se relit à la règle. Une vue agrandie d'un bloc avec son titre, ou collée sur
 * une planche à une autre échelle, n'est plus à celle qu'il annonce.
 */

const nombre = (v: number): string => decimal(v, 1).replace(/,0$/, '');

/** « 1:20 », « 1:13,3 », « 2:1 ». */
export const echelleEcrite = (k: number): string => (k >= 1 ? `1:${nombre(k)}` : `${nombre(1 / k)}:1`);

/** Seule, au bout d'un tiret, ou après « éch. ». ⚠ Ailleurs, « 1:10 » peut être une pente. */
const DITE = /(^|— |éch(?:elle|\.)?\s?)(\d+(?:,\d+)?:\d+(?:,\d+)?)(?= —|$)/i;

/** Ce que l'on a mené ou copié d'un seul geste : la règle d'où cela vient, et ce qu'était chacun. */
interface Menes {
  readonly regle: Regle;
  readonly modeles: ReadonlyMap<string, EntiteDessin>;
}

/**
 * Le titre que l'on a mené avec sa vue dit l'échelle qu'elle a désormais. `regle` : celle d'après
 * ce geste. ⚠ Une vue ne dit pas quel est son titre : c'est celui dont ses traits sont les plus
 * proches, parmi ceux qui sont à l'échelle qu'il annonce.
 */
export function redireLesEchelles(r: RetouchesDePlanche, regle: Regle, gestes: readonly Menes[]): RetouchesDePlanche {
  const parNom = new Map(r.ajouts.map((a) => [a.id, a.entite]));
  const redits = new Map<string, EntiteDessin>();
  for (const { regle: avant, modeles } of gestes) {
    // Le cartouche, lui, dit celle de la feuille.
    const titres = [...modeles].flatMap(([id, de]) => {
      const a = parNom.get(id);
      const dite = de.kind === 'texte' && a?.kind === 'texte' && a.layer !== 'cartouche' ? DITE.exec(a.texte)?.[2] : undefined;
      return dite !== undefined && de.kind === 'texte' && a?.kind === 'texte' ? [{ id, a, ou: de.at, dite }] : [];
    });
    if (titres.length === 0) continue;
    const traits = [...modeles].flatMap(([id, de]) => {
      const a = parNom.get(id);
      return aUneTaille(de) && aUneTaille(a) ? [{ de, a, dite: echelleEcrite(facteurDe(avant.vueDe(de))) }] : [];
    });
    for (const { id, a, ou, dite } of titres) {
      const siens = traits.filter((x) => x.dite === dite).map((x) => ({ a: x.a, d: distanceA(ou, x.de) }));
      if (siens.length === 0) continue;
      const sien = siens.reduce((x, y) => (y.d < x.d ? y : x)).a;
      const neuve = echelleEcrite(facteurDe(regle.vueDe(sien)));
      if (neuve !== dite) redits.set(id, { ...a, texte: a.texte.replace(DITE, (_, devant: string) => `${devant}${neuve}`) });
    }
  }
  return redits.size === 0 ? r : { ...r, ajouts: r.ajouts.map((a) => (redits.has(a.id) ? { ...a, entite: redits.get(a.id) as EntiteDessin } : a)) };
}
