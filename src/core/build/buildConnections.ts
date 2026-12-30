import { EN_ATTENTE, memeTrou, type Hole } from '../geometry/holes';
import type { Member } from '../geometry/member';
import type { ProjectParams } from '../model/project';
import type { Weld } from '../geometry/weld';
import { jarretsParTraverse } from './connections/liaisons';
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
import { rienDeRetouche } from '../model/retouches3d';
import { piecesDuModele, retoucherLesCordons, retoucherLesToles } from './retouches/assemblages';
import { surSesFiles } from './retouches/deUnBloc';
import type { OssatureRetouchee } from './retouches/ossature';
import type { AssemblagesEffaces, Constat, Haunch, Plate } from './types';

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
  /** Retouches à la main qui n'ont pas trouvé leur pièce. */
  readonly constats: readonly Constat[];
  /** Ce que la main en a effacé. */
  readonly effaces: Omit<AssemblagesEffaces, 'jarrets'>;
}

const RIEN_D_EFFACE: ConnectionResult['effaces'] = { toles: [], cordons: [] };

export function buildConnections(
  p: ProjectParams,
  members: readonly Member[],
  haunches: readonly Haunch[] = [],
  attachesCV: readonly AttacheCV[] = [],
  main?: Pick<OssatureRetouchee, 'origines' | 'changees' | 'bloc'>,
): ConnectionResult {
  const plates: Plate[] = [];
  const holes = new Map<string, Hole[]>();
  const ajouter = (memberId: string, h: Hole[]): void => {
    const l = holes.get(memberId) ?? [];
    for (const x of h) {
      // ⚠ Une pièce copiée contre une autre se boulonne aux mêmes endroits : percé deux fois, un trou n'en est qu'un.
      const deja = l.findIndex((y) => memeTrou(x, y));
      if (deja < 0) l.push(x);
      else if (l[deja]?.from === EN_ATTENTE) l[deja] = x;
    }
    holes.set(memberId, l);
  };

  const parId = new Map(members.map((m) => [m.id, m]));

  const jarrets = jarretsParTraverse(haunches, members);

  piedsDePoteaux(p, members, plates);
  piedsDePotelets(p, members, plates);
  if (p.frame.enabled) {
    genoux(p, members, jarrets, plates, ajouter);
    raidisseursDePoteaux(p, members, jarrets, plates);
    consoles(p, members, plates, ajouter);
    faitages(p, members, jarrets, plates);
    raccordsDeTraverses(p, members, plates);
  }
  if (p.truss.enabled) {
    goussets(p, members, plates, ajouter, main?.origines, (d) => surSesFiles(main?.bloc ?? null, d));
    tetesDePoteauxSousFerme(p, members, plates, ajouter);
  }
  attachesDePannes(p, members, ajouter);
  const porteursEquerres = attachesDeLisses(p, members, ajouter);
  attachesDeChevetres(p, members, plates, ajouter);
  passagesDeLiernes(p, members, ajouter);
  attachesDeContreventement(p, attachesCV, plates);
  // Après les platines de faîtage et les goussets de contreventement, que la
  // tête de potelet doit trouver — et éviter.
  tetesDePotelets(p, members, haunches, plates, ajouter);
  percerEnSymetrie(members, holes);
  percerPoteauxEnSymetrie(members, holes);
  percerPannesPourLiernes(members, holes);

  // La main passe après les assemblages et avant les cordons : une tôle épaissie
  // ou déplacée reçoit les siens, une tôle effacée n'en a pas.
  const retouchees = rienDeRetouche(p.retouches3d) ? null : retoucherLesToles(p, members, plates, holes, main?.changees ?? new Set());
  const posees = retouchees?.plates ?? plates;
  const porteurs = new Map([...porteursDesAttaches(members, posees), ...porteursEquerres]);
  const porteursJarrets = new Map([...jarrets].flatMap(([t, l]) => l.map((h) => [h.id, t] as const)));

  // Les cordons se déduisent des pièces posées et de leurs porteurs : ils ne
  // sont pas saisis séparément.
  const welds = [
    ...souduresDesToles(p, posees, haunches, parId),
    ...souduresDesJarrets(p, haunches, porteursJarrets, parId, posees),
    ...souduresDesAttaches(members, porteurs, parId, posees),
  ];
  if (!retouchees) return { plates, holes, welds, porteurs, porteursJarrets, constats: [], effaces: RIEN_D_EFFACE };
  const cordons = retoucherLesCordons(p, welds, piecesDuModele(members, haunches, posees));
  return {
    plates: posees,
    holes,
    welds: cordons.welds,
    porteurs,
    porteursJarrets,
    constats: [...retouchees.constats, ...cordons.constats],
    effaces: { toles: retouchees.effacees, cordons: cordons.effaces },
  };
}
