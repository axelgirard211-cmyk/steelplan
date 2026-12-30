import type { Hole } from '../../geometry/holes';
import type { Member } from '../../geometry/member';
import type { ProjectParams } from '../../model/project';
import { A_LA_MAIN, estAjoutee, grugeage, placeDansLaTole } from '../../model/retouches3d';
import { longueurAxe } from '../connections/geom';
import { mordSurLaBarre, mordSurLaTole, perceLaBarre, perceLaTole } from '../connections/matiere';
import type { Constat, Plate, PlateHole } from '../types';

/**
 * LES TROUS QUI N'ONT PLUS DE MÉTAL À PERCER : la main a raccourci la barre, l'a prise plus
 * fine, ou a glissé la platine à côté de sa semelle.
 *
 * ⚠ Laissés dans le modèle, ils partaient au plan de débit et à la machine, parfois à des
 * mètres de la pièce, et sa vue sortait de la feuille.
 *
 * Ceux du générateur s'en vont sans rien dire, car leur vis-à-vis se signale. Ceux que la main
 * a percés se disent ; ils reviennent si la pièce reprend sa taille. Un trou qui entame un
 * bord reste, et se dit aussi, quand la main y est pour quelque chose : sur une cornière trop
 * petite, le générateur lui-même en perce au bord, et ses réglages le disent.
 *
 * `holes` est repris en place, comme par les retouches de tôles. `changees` : les barres que la
 * main a changées dans leur bâtiment, elle-même ou par une autre.
 */
export function retirerLesTrousPerdus(
  p: ProjectParams,
  members: readonly Member[],
  plates: readonly Plate[],
  holes: Map<string, Hole[]>,
  changees: ReadonlySet<string>,
): { readonly plates: Plate[]; readonly constats: Constat[] } {
  const r = p.retouches3d;
  const constats: Constat[] = [];
  const porteurs = new Map(plates.map((pl) => [pl.id, pl.porteur]));
  // ⚠ L'échantignolle qui suit la traverse déplacée laisse ses boulons sous la panne, restée où elle
  // était. Celle que deux pannes écartées ont dédoublée (« AT-g8-5~1 ») ne doit d'être là qu'à la main.
  const touchee = (id: string): boolean => estAjoutee(id) || changees.has(id) || id.includes('~') || id in r.toles || changees.has(porteurs.get(id) ?? '');

  /** Garde les trous qui percent, et dit ceux de la main qui n'y sont plus ou qui entament un bord. */
  const trier = <H>(x: Member | Plate, trous: readonly H[], t: { readonly perce: (h: H) => boolean; readonly mord: (h: H) => boolean; readonly deLaMain: (h: H) => boolean; readonly suivi: (h: H) => boolean }): H[] => {
    const gardes = trous.filter(t.perce);
    const perdus = trous.length === gardes.length ? 0 : trous.filter((h) => t.deLaMain(h) && !t.perce(h)).length;
    // ⚠ Un seul suffit pour les compter tous : le trou d'à côté, percé pour la même lierne, n'en dit pas l'origine.
    const entames = gardes.some((h) => (t.suivi(h) || t.deLaMain(h)) && t.mord(h)) ? gardes.filter(t.mord).length : 0;
    if (perdus > 0)
      constats.push({
        piece: x.id,
        nature: 'hors-du-metal',
        message: perdus > 1 ? `${perdus} trous percés à la main tombent hors du métal (${x.position}) : ils ne sont pas percés.` : `Un trou percé à la main tombe hors du métal (${x.position}) : il n’est pas percé.`,
      });
    if (entames > 0)
      constats.push({
        piece: x.id,
        nature: 'au-bord',
        message: entames > 1 ? `${entames} trous entament un bord de la pièce (${x.position}) : écartez-les, ou réduisez-les.` : `Un trou entame un bord de la pièce (${x.position}) : écartez-le, ou réduisez-le.`,
      });
    return gardes;
  };

  for (const m of members) {
    const l = holes.get(m.id);
    if (!l || l.length === 0) continue;
    const entailles = r.barres[m.id]?.entailles;
    const grugee = entailles ? { ...m, notches: [...m.notches, ...entailles.map((e) => grugeage(e, longueurAxe(m)))] } : m;
    const ici = touchee(m.id) || entailles !== undefined;
    holes.set(m.id, trier(m, l, { perce: (h) => perceLaBarre(grugee, h), mord: (h) => mordSurLaBarre(grugee, h), deLaMain: (h) => h.from === A_LA_MAIN, suivi: (h) => ici || touchee(h.from) }));
  }
  const out = plates.map((pl) => {
    if (pl.holes.length === 0) return pl;
    const ajoutes = new Set((r.trousDeTole[pl.id]?.ajoutes ?? []).map(placeDansLaTole));
    const [ici, ajoutee] = [touchee(pl.id), estAjoutee(pl.id)];
    const gardes = trier<PlateHole>(pl, pl.holes, { perce: (h) => perceLaTole(pl.outline, h), mord: (h) => mordSurLaTole(pl.outline, h), deLaMain: (h) => ajoutee || ajoutes.has(placeDansLaTole(h)), suivi: () => ici });
    return gardes.length === pl.holes.length ? pl : { ...pl, holes: gardes };
  });
  return { plates: out, constats };
}
