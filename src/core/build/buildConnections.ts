import type { Hole } from '../geometry/holes';
import type { Member } from '../geometry/member';
import type { ProjectParams } from '../model/project';
import type { Weld } from '../geometry/weld';
import { surLAxe } from './connections/geom';
import { attachesDePannes, percerEnSymetrie } from './connections/attaches';
import { attachesDeLisses, percerPoteauxEnSymetrie } from './connections/lisses';
import { porteursDesAttaches } from './connections/porteurs';
import { passagesDeLiernes, percerPannesPourLiernes } from './connections/liernes';
import { goussets } from './connections/goussets';
import { attachesDeChevetres } from './connections/chevetres';
import { consoles, faitages, genoux, piedsDePoteaux, piedsDePotelets, tetesDePoteauxSousFerme } from './connections/platines';
import { attachesDeContreventement, type AttacheCV } from './connections/contreventement';
import { tetesDePotelets } from './connections/potelets';
import { raccordsDeTraverses } from './connections/raccords';
import { raidisseursDePoteaux } from './connections/raidisseurs';
import { souduresDesAttaches, souduresDesJarrets, souduresDesToles } from './connections/soudures';
import type { Haunch, Plate } from './types';

/**
 * Génération des assemblages.
 *
 * Principe non négociable : les perçages ne sont JAMAIS saisis, ils sont
 * DÉDUITS du même modèle d'assemblage que la tôle qu'ils traversent. Une platine
 * et les trous de la pièce qu'elle vient boulonner sortent du même calcul, donc
 * elles ne peuvent pas diverger — c'est l'erreur qui coûte le plus cher en
 * atelier, et la seule façon de l'exclure est de ne pas se donner l'occasion de
 * la commettre.
 *
 * Ce module s'exécute APRÈS le reste du générateur : il lit la géométrie des
 * barres déjà construites et leur renvoie les trous à porter.
 */
export interface ConnectionResult {
  readonly plates: Plate[];
  /** Perçages à ajouter, indexés par identifiant de barre. */
  readonly holes: Map<string, Hole[]>;
  /** Cordons de soudure, avec leur gorge et leur longueur. */
  readonly welds: Weld[];
  /** Barres soudées sur une autre — échantignolle → sa traverse. */
  readonly porteurs: ReadonlyMap<string, string>;
  /** Traverse qui porte chaque jarret. */
  readonly porteursJarrets: ReadonlyMap<string, string>;
}

export function buildConnections(
  p: ProjectParams,
  members: readonly Member[],
  haunches: readonly Haunch[] = [],
  attachesCV: readonly AttacheCV[] = [],
): ConnectionResult {
  const plates: Plate[] = [];
  const holes = new Map<string, Hole[]>();
  const ajouter = (memberId: string, h: Hole[]): void => {
    const l = holes.get(memberId);
    if (l) l.push(...h);
    else holes.set(memberId, [...h]);
  };

  const parId = new Map(members.map((m) => [m.id, m]));

  piedsDePoteaux(p, members, plates);
  piedsDePotelets(p, members, plates);
  if (p.frame.enabled) {
    genoux(p, members, parId, plates, ajouter);
    raidisseursDePoteaux(p, members, plates);
    consoles(p, members, plates, ajouter);
    faitages(p, members, plates);
    raccordsDeTraverses(p, members, plates);
  }
  if (p.truss.enabled) {
    goussets(p, members, plates, ajouter);
    tetesDePoteauxSousFerme(p, members, plates, ajouter);
  }
  attachesDePannes(p, members, ajouter);
  const porteursEquerres = attachesDeLisses(p, members, ajouter);
  attachesDeChevetres(p, members, plates, ajouter);
  passagesDeLiernes(p, members, ajouter);
  attachesDeContreventement(p, attachesCV, plates, ajouter);
  // Après les platines de faîtage et les goussets de contreventement, que la
  // tête de potelet doit trouver — et éviter.
  tetesDePotelets(p, members, haunches, plates, ajouter);
  percerEnSymetrie(members, holes);
  percerPoteauxEnSymetrie(members, holes);
  percerPannesPourLiernes(members, holes);

  const porteurs = new Map([...porteursDesAttaches(members, plates), ...porteursEquerres]);
  const porteursJarrets = porteursDesJarrets(haunches, members);

  // Les cordons se déduisent des pièces posées et de leurs porteurs : ils ne
  // sont pas saisis séparément.
  const welds = [
    ...souduresDesToles(p, plates, haunches, parId),
    ...souduresDesJarrets(p, haunches, porteursJarrets, parId, plates),
    ...souduresDesAttaches(members, porteurs, parId, plates),
  ];

  return { plates, holes, welds, porteurs, porteursJarrets };
}

/**
 * Jarret : traverse et jarret se rattachent par la GÉOMÉTRIE — racine et pointe
 * sur l'axe de la traverse. Les identifiants ne le disent pas (« 0-JG » ne
 * préfixe pas « 0-TG »).
 */
function porteursDesJarrets(
  haunches: readonly Haunch[],
  members: readonly Member[],
): Map<string, string> {
  const out = new Map<string, string>();
  const traverses = members.filter((m) => m.role === 'traverse');
  for (const h of haunches) {
    const t = traverses.find((m) => surLAxe(h.root, m, 2) && surLAxe(h.tip, m, 2));
    if (t) out.set(h.id, t.id);
  }
  return out;
}
