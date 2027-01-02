import type { MemberRole } from '../geometry/member';
import type { ProjectParams } from '../model/project';
import { estAjoutee, FAMILLES_AJOUTEES, FAMILLES_DE_FICHES, placeDansLaTole, placeDuTrou, PREFIXE, SANS_RETOUCHE_3D } from '../model/retouches3d';
import { longueurAxe } from '../build/connections/geom';
import { buildProject } from '../build/buildProject';
import { trouAjoute } from '../build/retouches/assemblages';
import type { Constat, PlateKind, StructuralModel } from '../build/types';
import { blocDeplace } from './bloc';
import { Carnet, type Retouche } from './carnet';
import { lexique, piecesDe, type Lexique } from './lexique';

/**
 * INVENTAIRE DE CE QUI A ÉTÉ FAIT À LA MAIN : pièces ajoutées, changées, effacées.
 *
 * Déplacer un portique écrit trente fiches. On n'en lit pas trente : les pièces
 * d'un même genre, changées de la même façon, font une seule ligne ; et le bâtiment
 * entier, quand c'est lui que l'on a déplacé, en fait une aussi.
 */
export type Genre =
  | { readonly sorte: 'barre'; readonly role: MemberRole }
  | { readonly sorte: 'tole'; readonly nature: PlateKind }
  | { readonly sorte: 'jarret' | 'cordon' }
  /** Toute la charpente, déplacée d'un bloc. */
  | { readonly sorte: 'batiment' }
  /** La fiche ne trouve plus sa pièce. */
  | { readonly sorte: 'perdue' };

export type Changement = 'place' | 'profil' | 'nuance' | 'coupe' | 'grugeage' | 'percage' | 'contour' | 'epaisseur' | 'dimensions' | 'soudure';

export interface Article {
  readonly etat: 'ajoutee' | 'changee' | 'effacee';
  readonly genre: Genre;
  readonly changements: readonly Changement[];
  readonly ids: readonly string[];
}

/** Ce que dit chaque champ d'une fiche. */
const SENS: Readonly<Record<string, Changement>> = {
  debut: 'place',
  fin: 'place',
  haut: 'place',
  miroir: 'place',
  deplacement: 'place',
  u: 'place',
  v: 'place',
  profil: 'profil',
  face: 'profil',
  nuance: 'nuance',
  coupeDebut: 'coupe',
  coupeFin: 'coupe',
  entailles: 'grugeage',
  sansGrugeage: 'grugeage',
  contour: 'contour',
  epaisseur: 'epaisseur',
  longueur: 'dimensions',
  hauteur: 'dimensions',
  gorge: 'soudure',
  type: 'soudure',
  continu: 'soudure',
  rebouches: 'percage',
  ajoutes: 'percage',
};

export function inventaire(p: ProjectParams, m: StructuralModel): Article[] {
  const bloc = blocDeplace(p, m);
  if (!bloc) return parPiece(p, m);
  return [{ etat: 'changee', genre: { sorte: 'batiment' }, changements: ['place'], ids: piecesDe(m) }, ...parPiece(bloc.projet, bloc.modele)];
}

function parPiece(p: ProjectParams, m: StructuralModel): Article[] {
  const r = p.retouches3d;
  const changements = new Map<string, Set<Changement>>();
  const effacees = new Set<string>();
  for (const famille of FAMILLES_DE_FICHES) {
    for (const [id, fiche] of Object.entries(r[famille]) as [string, { readonly efface?: true }][]) {
      if (fiche.efface) effacees.add(id);
      const l = changements.get(id) ?? new Set();
      for (const k of Object.keys(fiche)) {
        const sens = famille === 'soudures' && k === 'longueur' ? 'soudure' : SENS[k];
        if (sens) l.add(sens);
      }
      changements.set(id, l);
    }
  }
  const ajoutees = [
    ...p.freeMembers.map((x) => `${PREFIXE.barre}${x.id}`),
    ...FAMILLES_AJOUTEES.flatMap((k) => r[k].map((x) => `${k === 'tolesLibres' ? PREFIXE.tole : k === 'jarretsLibres' ? PREFIXE.jarret : PREFIXE.soudure}${x.id}`)),
  ];

  const generer = genreDe(m);
  let avant: ((id: string) => Genre | null) | null = null;
  // Une pièce effacée n'est plus dans le modèle : c'est le générateur, seul, qui dit ce qu'elle était.
  const genre = (id: string): Genre => generer(id) ?? (avant ??= genreDe(buildProject({ ...p, freeMembers: [], retouches3d: SANS_RETOUCHE_3D })))(id) ?? { sorte: 'perdue' };

  const lignes = new Map<string, { readonly a: Omit<Article, 'ids'>; readonly ids: string[] }>();
  const noter = (etat: Article['etat'], id: string, l: readonly Changement[]): void => {
    const a = { etat, genre: genre(id), changements: l };
    const cle = JSON.stringify(a);
    const x = lignes.get(cle);
    if (x) x.ids.push(id);
    else lignes.set(cle, { a, ids: [id] });
  };
  for (const id of ajoutees) noter('ajoutee', id, []);
  for (const [id, l] of changements) {
    if (effacees.has(id)) noter('effacee', id, []);
    // Une pièce ajoutée puis percée reste une pièce ajoutée : elle est déjà comptée.
    else if (!estAjoutee(id)) noter('changee', id, [...l].sort());
  }
  const rang = { ajoutee: 0, changee: 1, effacee: 2 } as const;
  return [...lignes.values()].map(({ a, ids }) => ({ ...a, ids })).sort((a, b) => rang[a.etat] - rang[b.etat] || b.ids.length - a.ids.length);
}

/** Ce qu'est une pièce de ce modèle ; `null` si elle n'y est pas. */
export const genreDe =
  (m: StructuralModel) =>
  (id: string): Genre | null => {
    const lx = lexique(m);
    const b = lx.barres.get(id);
    if (b) return { sorte: 'barre', role: b.role };
    const pl = lx.toles.get(id);
    if (pl) return { sorte: 'tole', nature: pl.kind };
    if (lx.jarrets.has(id)) return { sorte: 'jarret' };
    return lx.cordons.has(id) ? { sorte: 'cordon' } : null;
  };

/** Une retouche dont le modèle n'a rien pu faire : sa pièce n'y est plus, ou le métal que son trou perçait. */
export const sansObjet = (c: Constat): boolean => c.nature === 'orpheline' || c.nature === 'hors-du-metal';

/**
 * Le projet, sans les retouches qui n'ont plus d'objet : une travée retirée a emporté
 * la panne qu'elles changeaient, un assemblage recalculé n'a plus le trou qu'elles
 * rebouchaient, une barre raccourcie n'a plus le métal qu'elles perçaient.
 */
export function nettoyer(p: ProjectParams, m: StructuralModel): Retouche {
  const c = new Carnet(p);
  const lx = lexique(m);
  const de = (nature: Constat['nature']): Set<string> => new Set(m.constats.filter((x) => x.nature === nature).map((x) => x.piece));
  for (const id of de('hors-du-metal')) sansTrousPerdus(c, lx, id);
  const orphelines = de('orpheline');
  const aTrier: string[] = [];
  for (const id of orphelines) {
    if (estAjoutee(id)) for (const l of [c.barres, c.toles, c.jarrets, c.soudures]) l.retirer(id);
    if (lx.barres.has(id) || lx.toles.has(id)) aTrier.push(id);
    else for (const k of FAMILLES_DE_FICHES) if (c.lire(k, id)) c.poser(k, id, null);
  }
  if (aTrier.length === 0) return c.rendre();

  // La pièce est là, mais plus tous les trous que l'on y avait rebouchés : on la rebâtit ouverte pour voir lesquels restent.
  const ouvert = new Carnet({ ...p, ...c.rendre() });
  for (const k of ['trousDeBarre', 'trousDeTole'] as const) {
    for (const id of aTrier) if (ouvert.lire(k, id)) ouvert.completer(k, id, { rebouches: [] });
  }
  const n = lexique(buildProject({ ...p, ...ouvert.rendre() }));
  for (const id of aTrier) {
    const b = n.barres.get(id);
    const places = new Set(b ? b.holes.map((h) => placeDuTrou(h, longueurAxe(b))) : (n.toles.get(id)?.holes ?? []).map(placeDansLaTole));
    for (const k of ['trousDeBarre', 'trousDeTole'] as const) {
      const fiche = c.lire(k, id);
      if (fiche) c.completer(k, id, { rebouches: fiche.rebouches.filter((x) => places.has(x)) });
    }
  }
  return c.rendre();
}

/** Des trous percés à la main, ne garde que ceux que la pièce porte. */
function sansTrousPerdus(c: Carnet, lx: Lexique, id: string): void {
  const [b, pl] = [lx.barres.get(id), lx.toles.get(id)];
  if (b) {
    const l = longueurAxe(b);
    const places = new Set(b.holes.map((h) => placeDuTrou(h, l)));
    c.completer('trousDeBarre', id, { ajoutes: (c.lire('trousDeBarre', id)?.ajoutes ?? []).filter((t) => places.has(placeDuTrou(trouAjoute(b, t), l))) });
  }
  if (pl) {
    const places = new Set(pl.holes.map(placeDansLaTole));
    const libre = c.toles.lire(id);
    if (libre) c.toles.poser(id, { ...libre, trous: libre.trous.filter((t) => places.has(placeDansLaTole(t))) });
    else c.completer('trousDeTole', id, { ajoutes: (c.lire('trousDeTole', id)?.ajoutes ?? []).filter((t) => places.has(placeDansLaTole(t))) });
  }
}
