import { estAnnotation, traitsDAnnotation, type Annotation } from './annotations';
import { regleDe, type Regle } from './regle';
import { DrawScene, type DrawEntity, type Pt } from './scene';
import type { Sheet } from './sheet';

/**
 * RETOUCHES DU DESSINATEUR SUR LES PLANCHES GÉNÉRÉES.
 *
 * ⚠ Les planches sont reconstruites depuis le modèle à chaque modification. Une
 * retouche écrite DANS la planche disparaîtrait donc au premier changement de
 * portée. Elle est gardée à côté, planche par planche, et réappliquée sur la
 * planche régénérée — c'est le fonctionnement des logiciels de charpente qui
 * séparent le dessin généré des retouches manuelles.
 *
 * Deux sortes de retouches suffisent à tout :
 *  - un AJOUT : une entité du dessinateur (trait, texte, cote…) ;
 *  - un MASQUE : une entité générée qu'il a effacée.
 * Modifier une entité générée, c'est la masquer et ajouter sa version modifiée,
 * qui garde trace de son ORIGINE. Si le modèle change cette entité, son
 * empreinte disparaît de la planche régénérée : la retouche est alors dite « à
 * revoir », jamais appliquée ni perdue en silence.
 */

export type { CoteDAngle, CoteDeRayon, CoteDessin, Repere } from './annotations';

/**
 * Un trait, un texte, une cote. `echelle` : celle de la vue d'où ce trait a été sorti, quand
 * ce n'est pas celle de l'endroit où il est. Un trou de 22 reste un trou de 22 (`regle.ts`).
 */
export type EntiteDessin = (DrawEntity & { readonly echelle?: number }) | Annotation;

export interface Ajout {
  readonly id: string;
  readonly entite: EntiteDessin;
  /** Empreinte de l'entité générée que cet ajout remplace, s'il en remplace une. */
  readonly origine: string;
}

export interface RetouchesDePlanche {
  /** Identifiant de la planche (`Sheet.id`). */
  readonly planche: string;
  readonly ajouts: readonly Ajout[];
  /** Empreintes des entités générées effacées. */
  readonly masques: readonly string[];
}

/** Référence d'une entité affichée : générée (par son empreinte) ou ajoutée. */
export type RefEntite = { readonly type: 'generee'; readonly cle: string } | { readonly type: 'ajout'; readonly id: string };

export const cleDeRef = (r: RefEntite): string => (r.type === 'generee' ? `g:${r.cle}` : `a:${r.id}`);

/** Une entité éditable : sa référence, sa source, et les traits qui la dessinent. */
export interface ElementEditable {
  readonly ref: RefEntite;
  readonly source: EntiteDessin;
  readonly traits: readonly DrawEntity[];
  /** Ajout dont l'entité d'origine a disparu de la planche régénérée. */
  readonly aRevoir: boolean;
}

const r2 = (v: number): string => (Math.round(v * 100) / 100).toFixed(2);
const pts = (l: readonly Pt[]): string => l.map((p) => `${r2(p.x)},${r2(p.y)}`).join(';');

/**
 * Empreinte d'une entité générée : sa nature, son calque, sa géométrie au
 * centième de millimètre et son texte. Deux régénérations d'un même modèle
 * donnent les mêmes empreintes ; un changement de modèle qui déplace l'entité
 * change la sienne.
 */
export function empreinte(e: DrawEntity): string {
  const t = `${e.kind}|${e.layer}`;
  switch (e.kind) {
    case 'ligne':
      return `${t}|${pts([e.a, e.b])}`;
    case 'polyligne':
      return `${t}|${e.fermee ? 'f' : 'o'}|${pts(e.points)}`;
    case 'cercle':
      return `${t}|${pts([e.c])}|${r2(e.r)}`;
    case 'arc':
      return `${t}|${pts([e.c])}|${r2(e.r)}|${r2(e.a0)}|${r2(e.a1)}`;
    case 'texte':
      return `${t}|${pts([e.at])}|${r2(e.hauteur)}|${r2(e.rotation)}|${e.texte}`;
    case 'hachure':
      return `${t}|${pts(e.contour)}|${e.trous.map(pts).join('/')}|${r2(e.pas)}|${r2(e.angle)}`;
    case 'remplissage':
      return `${t}|${pts(e.contour)}|${e.trous.map(pts).join('/')}|${r2(e.gris)}`;
  }
}

/** Empreintes des entités d'une planche, rendues uniques par leur rang d'apparition. */
export function empreintes(entites: readonly DrawEntity[]): string[] {
  const vus = new Map<string, number>();
  return entites.map((e) => {
    const base = empreinte(e);
    const n = vus.get(base) ?? 0;
    vus.set(base, n + 1);
    return n === 0 ? base : `${base}#${n}`;
  });
}

/** Les traits qui dessinent une entité du dessinateur. */
export const traitsDe = (e: EntiteDessin): DrawEntity[] => (estAnnotation(e) ? traitsDAnnotation(e) : [e]);

/** Une cote d'un ancien dossier, qui ne dit pas son échelle. */
const aRelire = (e: EntiteDessin): boolean => (e.kind === 'cote' || e.kind === 'cote-rayon') && e.echelle === 0;

/**
 * Les entités éditables d'une planche : les générées non effacées, puis les
 * ajouts du dessinateur, dans l'ordre où ils seront dessinés.
 *
 * ⚠ Ce qui remplace une entité générée se dessine à la place de celle-ci, et non
 * par-dessus tout : déplacé, le trait qui passait sous un repère y passe encore.
 */
export function elementsEditables(sheet: Sheet, r: RetouchesDePlanche | undefined, cles: readonly string[] = empreintes(sheet.scene.entities)): ElementEditable[] {
  const masques = new Set(r?.masques ?? []);
  const presentes = new Set(cles);
  const remplacants = new Map<string, ElementEditable[]>();
  const libres: ElementEditable[] = [];
  let regle: Regle | null = null;
  for (const a of r?.ajouts ?? []) {
    const aRevoir = a.origine !== '' && !presentes.has(a.origine);
    const source = aRelire(a.entite) ? (regle ??= regleDe(sheet, r, cles)).mesurer(a.entite) : a.entite;
    const el: ElementEditable = { ref: { type: 'ajout', id: a.id }, source, traits: traitsDe(source), aRevoir };
    if (!masques.has(a.origine) || aRevoir) libres.push(el);
    else remplacants.set(a.origine, [...(remplacants.get(a.origine) ?? []), el]);
  }
  const out: ElementEditable[] = [];
  for (const [i, e] of sheet.scene.entities.entries()) {
    const cle = cles[i] as string;
    if (masques.has(cle)) out.push(...(remplacants.get(cle) ?? []));
    else out.push({ ref: { type: 'generee', cle }, source: e, traits: [e], aRevoir: false });
  }
  return [...out, ...libres];
}

export interface PlancheRetouchee {
  readonly sheet: Sheet;
  /** Retouches dont l'entité d'origine a disparu : le plan a changé sous elles. */
  readonly aRevoir: number;
  /** Effacements devenus sans objet : l'entité effacée n'existe plus. */
  readonly masquesCaducs: number;
}

/** La planche telle que l'imprimera le dossier : générée, puis retouchée. */
export function appliquerRetouches(sheet: Sheet, r: RetouchesDePlanche | undefined): PlancheRetouchee {
  if (!r || (r.ajouts.length === 0 && r.masques.length === 0)) return { sheet, aRevoir: 0, masquesCaducs: 0 };
  const elements = elementsEditables(sheet, r);
  const s = new DrawScene();
  for (const el of elements) for (const t of el.traits) s.entite(t);
  const presentes = new Set(empreintes(sheet.scene.entities));
  return {
    sheet: { ...sheet, scene: s },
    aRevoir: elements.filter((e) => e.aRevoir).length,
    masquesCaducs: r.masques.filter((m) => !presentes.has(m)).length,
  };
}

/* ------------------------------------------------------------------ */
/* Opérations — pures : chacune rend les nouvelles retouches.           */
/* ------------------------------------------------------------------ */

export const retouchesVides = (planche: string): RetouchesDePlanche => ({ planche, ajouts: [], masques: [] });

let compteur = 0;
/** Identifiant d'ajout : unique dans la session, lisible dans le fichier. */
export function nouvelId(): string {
  compteur += 1;
  return `r${Date.now().toString(36)}${compteur.toString(36)}`;
}

/** Ce que devient une entité : celles-ci, ou rien. */
export interface Remplacement {
  readonly el: Pick<ElementEditable, 'ref'>;
  readonly par: readonly EntiteDessin[];
}

export interface Reecriture {
  readonly retouches: RetouchesDePlanche;
  /** Où est passé chaque objet remplacé : sa clé d'avant, et celles d'après. */
  readonly suite: ReadonlyMap<string, readonly string[]>;
  /** Clés des objets nouveaux, dans leur ordre. */
  readonly neuves: readonly string[];
}

/**
 * Récrit une planche : des entités deviennent d'autres, et de nouvelles s'ajoutent.
 *
 * ⚠ Tous les morceaux d'une entité générée gardent son origine : coupée en deux, puis
 * portée par un modèle qui a changé, elle est à revoir des deux côtés de la coupe.
 */
export function reecrire(r: RetouchesDePlanche, changements: readonly Remplacement[], nouvelles: readonly EntiteDessin[] = [], id: () => string = nouvelId): Reecriture {
  const suite = new Map<string, readonly string[]>();
  const enAjouts = (l: readonly EntiteDessin[], origine: string, premier?: string): Ajout[] => l.map((entite, k) => ({ id: k === 0 && premier !== undefined ? premier : id(), entite, origine }));
  const noter = (ref: RefEntite, l: readonly Ajout[]): readonly Ajout[] => {
    suite.set(cleDeRef(ref), l.map((a) => cleDeRef({ type: 'ajout', id: a.id })));
    return l;
  };
  const surPlace = new Map(changements.flatMap(({ el: { ref }, par }) => (ref.type === 'ajout' ? [[ref.id, { ref, par }] as const] : [])));
  const generees = changements.flatMap(({ el: { ref }, par }) => (ref.type === 'generee' ? [{ ref, par }] : []));
  const ajouts = r.ajouts.flatMap((a) => {
    const c = surPlace.get(a.id);
    return c ? noter(c.ref, enAjouts(c.par, a.origine, a.id)) : [a];
  });
  for (const { ref, par } of generees) ajouts.push(...noter(ref, enAjouts(par, ref.cle)));
  const neufs = enAjouts(nouvelles, '');
  return {
    retouches: { ...r, ajouts: [...ajouts, ...neufs], masques: [...new Set([...r.masques, ...generees.map((g) => g.ref.cle)])] },
    suite,
    neuves: neufs.map((a) => cleDeRef({ type: 'ajout', id: a.id })),
  };
}

/** Rend des entités générées telles que la planche les dessinait : ce qui les remplaçait s'en va. */
export function rendre(r: RetouchesDePlanche, origines: Iterable<string>): RetouchesDePlanche {
  const rendues = new Set(origines);
  return { ...r, ajouts: r.ajouts.filter((a) => a.origine === '' || !rendues.has(a.origine)), masques: r.masques.filter((m) => !rendues.has(m)) };
}

/**
 * Retire les effacements devenus sans objet et adopte les retouches à revoir :
 * le dessinateur a vérifié, elles deviennent des ajouts ordinaires.
 */
export function valider(r: RetouchesDePlanche, sheet: Sheet): RetouchesDePlanche {
  const presentes = new Set(empreintes(sheet.scene.entities));
  return {
    ...r,
    masques: r.masques.filter((m) => presentes.has(m)),
    ajouts: r.ajouts.map((a) => (a.origine !== '' && !presentes.has(a.origine) ? { ...a, origine: '' } : a)),
  };
}
