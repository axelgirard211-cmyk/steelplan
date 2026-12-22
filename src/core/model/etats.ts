import type { ProjectParams } from './project';

/**
 * ÉTATS FIGÉS — les variantes mises de côté, et ce qui est parti sous un indice.
 *
 * Deux questions que l'entreprise se pose tous les jours, et auxquelles un projet
 * qui ne garde que son état présent ne peut pas répondre :
 *  — « portique ou treillis, lequel est le moins cher ? » : il faut deux projets
 *    côte à côte, et les tenir à jour ensemble ;
 *  — « qu'est-ce qui a changé depuis l'indice A ? » : l'atelier a peut-être déjà
 *    débité, et doit savoir quels repères refaire.
 *
 * Les deux ont la même réponse : garder une COPIE des paramètres, dans le fichier
 * lui-même, qui voyage avec lui. Rien de dérivé n'y est stocké : modèle, masses
 * et prix se recalculent, comme pour le projet en cours.
 */

export const GENRES_ETAT = ['variante', 'indice'] as const;
export type GenreEtat = (typeof GENRES_ETAT)[number];

/** Le projet sans ses propres états : une copie ne contient pas ses copies. */
export type ProjetFige = Omit<ProjectParams, 'etats'>;

export interface EtatFige {
  readonly id: string;
  readonly genre: GenreEtat;
  /** Nom de la variante, ou lettre de l'indice diffusé. */
  readonly nom: string;
  /** Jour où il a été figé (AAAA-MM-JJ). */
  readonly date: string;
  readonly projet: ProjetFige;
}

/** Au-delà, un fichier de projet deviendrait une archive. */
export const ETATS_MAX = 40;

export function variantesDe(p: ProjectParams): readonly EtatFige[] {
  return p.etats.filter((e) => e.genre === 'variante');
}

/** États diffusés, du plus ancien au plus récent. */
export function indicesDe(p: ProjectParams): readonly EtatFige[] {
  return p.etats.filter((e) => e.genre === 'indice');
}

/** Copie de l'état présent, prête à être rangée dans `etats`. */
export function figer(p: ProjectParams, genre: GenreEtat, nom: string, date: string): EtatFige {
  const { etats, ...projet } = p;
  return { id: identifiantLibre(etats), genre, nom, date, projet };
}

/** Le projet sans ses copies : ce qu'il suffit d'envoyer pour le calculer. */
export function sansEtats(p: ProjectParams): ProjectParams {
  return p.etats.length > 0 ? { ...p, etats: [] } : p;
}

/** Identifiant court, unique dans le projet : il suit l'état quand on le renomme. */
function identifiantLibre(etats: readonly EtatFige[]): string {
  const pris = new Set(etats.map((e) => e.id));
  let n = etats.length + 1;
  while (pris.has(`etat-${n}`)) n += 1;
  return `etat-${n}`;
}

/**
 * Le projet tel qu'une VARIANTE le propose, pour l'affaire en cours.
 *
 * ⚠ Une variante change l'OUVRAGE, pas l'affaire. Le client, le site, la neige
 * et le vent, les flèches exigées, la grille de prix et les réglages d'atelier
 * sont ceux d'aujourd'hui : les reprendre de la copie comparerait un treillis
 * chiffré aux prix de mars à un portique chiffré aux prix de juin — ou sous la
 * neige d'une commune où l'on ne construit plus. Le poids de la couverture, lui,
 * appartient à la variante : il suit la peau qu'elle a choisie.
 */
export function appliquerVariante(courant: ProjectParams, e: EtatFige): ProjectParams {
  const { version, meta, site, atelier, prix, devis, etats } = courant;
  const { permanent, includeSelfWeight } = e.projet.loads.loads;
  const loads = { ...courant.loads, loads: { ...courant.loads.loads, permanent, includeSelfWeight } };
  return { ...e.projet, version, meta, site, loads, atelier, prix, devis, etats, variante: e.nom };
}

/**
 * Le projet tel qu'il est parti sous un INDICE : tout y est, cartouche et prix
 * compris. Seule l'histoire reste celle d'aujourd'hui.
 */
export function projetDeLIndice(courant: ProjectParams, e: EtatFige): ProjectParams {
  return { ...e.projet, etats: courant.etats };
}

/** Le projet qu'un état représente, dans l'affaire en cours. */
export function projetDeLEtat(courant: ProjectParams, e: EtatFige): ProjectParams {
  return e.genre === 'variante' ? appliquerVariante(courant, e) : projetDeLIndice(courant, e);
}

/* ------------------------------------------------------------------ */
/* Opérations — pures : chacune rend le projet suivant.                 */
/* ------------------------------------------------------------------ */

/** Nom de variante encore libre : « Pannes Z », puis « Pannes Z (2) ». */
export function nomLibre(p: ProjectParams, nom: string): string {
  const pris = new Set([p.variante, ...variantesDe(p).map((e) => e.nom)]);
  if (!pris.has(nom)) return nom;
  let n = 2;
  while (pris.has(`${nom} (${n})`)) n += 1;
  return `${nom} (${n})`;
}

/** Range une variante — l'état présent, ou un autre projet — à côté de l'état en cours. */
export function mettreDeCote(p: ProjectParams, nom: string, date: string, projet: ProjectParams = p): ProjectParams {
  const libre = nomLibre(p, nom);
  return { ...p, etats: [...p.etats, figer({ ...projet, variante: libre, etats: p.etats }, 'variante', libre, date)] };
}

/** Nom que prend l'état en cours quand on le quitte sans l'avoir nommé. */
export const SOLUTION_DE_DEPART = 'Solution de départ';

/**
 * Passe à une variante : elle devient l'état en cours, et CELUI QU'ON QUITTE
 * PREND SA PLACE. Rien ne se perd, et une même solution n'existe jamais deux
 * fois — l'une à jour, l'autre non.
 */
export function passerA(p: ProjectParams, id: string, date: string): ProjectParams {
  const cible = p.etats.find((e) => e.id === id);
  if (!cible || cible.genre !== 'variante') return p;
  const nom = p.variante || nomLibre(p, SOLUTION_DE_DEPART);
  const quitte = { ...figer({ ...p, variante: nom }, 'variante', nom, date), id: cible.id };
  return { ...appliquerVariante(p, cible), etats: p.etats.map((e) => (e === cible ? quitte : e)) };
}
