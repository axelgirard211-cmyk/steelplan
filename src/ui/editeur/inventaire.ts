import { transformer, translation } from '../../core/drawing/geometrie2d';
import { poigneesDe } from '../../core/drawing/operations2d';
import { texteDe } from '../../core/drawing/proprietes2d';
import type { EntiteDessin } from '../../core/drawing/retouches';
import { natureDe } from './nommer';
import type { Planche } from './planche';

/**
 * CE QUE LA MAIN A FAIT SUR UNE PLANCHE — ce qu'elle y a tracé, changé, effacé ; et ce
 * que le modèle, en changeant, a laissé sans support.
 */
export type Etat = 'a-revoir' | 'trace' | 'change' | 'efface';

export type Changement = 'place' | 'forme' | 'texte' | 'hauteur' | 'calque' | 'morceaux';

export interface Article {
  readonly etat: Etat;
  /** En quoi ces objets ne sont plus ceux de la planche générée. */
  readonly changements: readonly Changement[];
  /** Le premier d'entre eux ; effacé, tel qu'il était. */
  readonly exemple: EntiteDessin;
  readonly nombre: number;
  /** Ce que l'on peut en montrer. */
  readonly cles: readonly string[];
  /** Entités de la planche générée que l'on peut remettre, fonds compris. */
  readonly origines: readonly string[];
}

export interface Inventaire {
  readonly articles: readonly Article[];
  /** Effacements devenus sans objet : ce qu'ils effaçaient n'est plus sur la planche. */
  readonly sansObjet: number;
}

/**
 * ⚠ Les deux planches se donnent sans calque masqué : ce qui ne se voit pas a pu être
 * changé aussi. Le fond d'un texte ne se compte pas : il suit son texte.
 */
export function inventaire(planche: Planche, generee: Planche): Inventaire {
  const { retouches } = planche;
  if (!retouches) return { articles: [], sansObjet: 0 };
  const origineDe = new Map(retouches.ajouts.map((a) => [`a:${a.id}`, a.origine]));
  const avant = (origine: string): EntiteDessin | undefined => generee.element(`g:${origine}`)?.source;
  const remplacees = new Set(retouches.ajouts.map((a) => a.origine));

  const seuls: Omit<Article, 'nombre'>[] = [];
  const morceaux = new Map<string, { readonly cle: string; readonly source: EntiteDessin }[]>();
  for (const x of planche.objets) {
    const origine = origineDe.get(x.cle);
    if (origine === undefined) continue;
    if (x.aRevoir) seuls.push({ etat: 'a-revoir', changements: [], exemple: x.source, cles: [x.cle], origines: [] });
    else if (origine === '') seuls.push({ etat: 'trace', changements: [], exemple: x.source, cles: [x.cle], origines: [] });
    else morceaux.set(origine, [...(morceaux.get(origine) ?? []), x]);
  }

  const masques = new Set(retouches.masques);
  const presents = retouches.masques.filter((m) => avant(m) !== undefined);
  const effaces = presents.filter((m) => !remplacees.has(m));
  /** Un texte changé ou effacé emporte son fond : on le remet avec lui. */
  const fondDe = new Map(
    presents.flatMap((m) => {
      const fond = generee.fondDe(`g:${m}`)?.ref;
      return fond?.type === 'generee' && masques.has(fond.cle) ? [[m, fond.cle] as const] : [];
    }),
  );
  const fonds = new Set(fondDe.values());
  const avecFond = (m: string): string[] => [m, ...(fondDe.has(m) ? [fondDe.get(m) as string] : [])];
  for (const [origine, l] of morceaux) {
    const [de, premier] = [avant(origine), l[0]];
    if (!de || !premier || fonds.has(origine)) continue;
    seuls.push({ etat: 'change', changements: l.length > 1 ? ['morceaux'] : differences(de, premier.source), exemple: premier.source, cles: l.map((x) => x.cle), origines: avecFond(origine) });
  }
  for (const m of effaces) if (!fonds.has(m)) seuls.push({ etat: 'efface', changements: [], exemple: avant(m) as EntiteDessin, cles: [], origines: avecFond(m) });

  // Vingt lignes déplacées ensemble ne se lisent qu'une fois.
  const groupes = new Map<string, Omit<Article, 'nombre'>[]>();
  for (const a of seuls) {
    const cle = [a.etat, natureDe(a.exemple), ...a.changements].join('|');
    groupes.set(cle, [...(groupes.get(cle) ?? []), a]);
  }
  return {
    articles: [...groupes.values()].map((l) => ({ ...(l[0] as Omit<Article, 'nombre'>), nombre: l.length, cles: l.flatMap((a) => a.cles), origines: l.flatMap((a) => a.origines) })),
    sansObjet: retouches.masques.length - presents.length - [...remplacees].filter((o) => o !== '' && masques.has(o) && avant(o) === undefined).length,
  };
}

/** Sa forme seule, au dix-millième : ce qui y est écrit, sa hauteur et son calque se disent à part ; l'échelle d'où il vient ne le change pas. */
const forme = (e: EntiteDessin): string =>
  JSON.stringify(e, (nom, v: unknown) => (nom === 'texte' || nom === 'hauteur' || nom === 'layer' || nom === 'echelle' ? undefined : typeof v === 'number' ? Math.round(v * 1e4) / 1e4 + 0 : v));

function differences(avant: EntiteDessin, apres: EntiteDessin): Changement[] {
  const out: Changement[] = [];
  if (forme(avant) !== forme(apres)) {
    const [p, q] = [poigneesDe(avant)[0]?.p, poigneesDe(apres)[0]?.p];
    out.push(p && q && forme(transformer(avant, translation(q.x - p.x, q.y - p.y))) === forme(apres) ? 'place' : 'forme');
  }
  if (texteDe(avant) !== texteDe(apres)) out.push('texte');
  if ('hauteur' in avant && 'hauteur' in apres && avant.hauteur !== apres.hauteur) out.push('hauteur');
  if (avant.layer !== apres.layer) out.push('calque');
  return out;
}
