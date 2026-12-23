import type { ProjectParams } from '../model/project';
import { estAjoutee, FAMILLES_DE_FICHES } from '../model/retouches3d';
import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import { Carnet, type Retouche } from './carnet';
import { lexique } from './lexique';

/**
 * EFFACER, et RENDRE AU GÉNÉRATEUR.
 *
 * Une pièce ajoutée disparaît du projet. Une pièce du générateur y est marquée
 * effacée : il la repose à chaque construction, et la retouche la retire.
 */
export function effacer(p: ProjectParams, m: StructuralModel, pieces: Iterable<string>): Retouche {
  const lx = lexique(m);
  const c = new Carnet(p);
  const choisies = new Set(pieces);
  const parties = new Set<string>();

  const retirer = (id: string): void => {
    if (parties.has(id)) return;
    parties.add(id);
    if (lx.barres.has(id)) {
      // Ce que la main a soudé dessus part avec elle ; ce qu'y a soudé le générateur, il ne le reposera pas.
      for (const x of lx.soudees(id)) if (estAjoutee(x)) retirer(x);
      c.poser('trousDeBarre', id, null);
    }
    if (!estAjoutee(id)) {
      const famille = lx.barres.has(id) ? 'barres' : lx.jarrets.has(id) ? 'jarrets' : lx.toles.has(id) ? 'toles' : 'soudures';
      c.poser(famille, id, { efface: true });
      return;
    }
    c.poser('barres', id, null);
    for (const l of [c.barres, c.toles, c.jarrets, c.soudures]) l.retirer(id);
  };

  /*
   * ⚠ D'abord ce qui ne suit rien. Une échantignolle désignée AVEC sa traverse
   * tombe d'elle-même : la marquer effacée en plus la ferait manquer le jour où
   * la traverse est rendue.
   */
  for (const id of choisies) if (estAjoutee(id) || lx.meneurs(id).length === 0) retirer(id);
  // Une cornière ajoutée sous les seules pannes effacées n'a plus rien à porter.
  for (const [id] of [...c.barres.toutes()]) {
    const portees = lx.barres.get(id)?.role === 'attache' ? lx.percees(id) : [];
    if (portees.length > 0 && portees.every((x) => parties.has(x))) retirer(id);
  }
  for (const [id, s] of [...c.soudures.toutes()]) if (s.entre.some((x) => parties.has(x))) retirer(id);

  const suiveuses = [...choisies].filter((id) => !parties.has(id));
  if (suiveuses.length > 0) {
    const restantes = noms(buildProject({ ...p, ...c.rendre() }));
    for (const id of suiveuses) if (restantes.has(id)) retirer(id);
  }
  return sansOrphelines(p, m, c.rendre());
}

/** Sans les retouches des pièces que la commande vient de faire disparaître : elles n'ont plus d'objet. */
export function sansOrphelines(p: ProjectParams, m: StructuralModel, r: Retouche): Retouche {
  const n = buildProject({ ...p, ...r });
  const c = new Carnet({ ...p, ...r });
  const [avant, apres] = [noms(m), noms(n)];
  let change = false;
  for (const { piece, nature } of n.constats) {
    if (nature !== 'orpheline' || !avant.has(piece) || apres.has(piece)) continue;
    for (const k of FAMILLES_DE_FICHES) c.poser(k, piece, null);
    change = true;
  }
  return change ? c.rendre() : r;
}

const noms = (m: StructuralModel): Set<string> => new Set([...m.members, ...m.haunches, ...m.plates, ...m.welds].map((x) => x.id));

/** Les pièces désignées redeviennent ce que le générateur en fait. Une pièce ajoutée n'en vient pas : elle reste. */
export function rendreAuGenerateur(p: ProjectParams, pieces: Iterable<string>): Retouche {
  const c = new Carnet(p);
  for (const id of pieces) for (const k of FAMILLES_DE_FICHES) if (!estAjoutee(id) && c.lire(k, id)) c.poser(k, id, null);
  return c.rendre();
}
