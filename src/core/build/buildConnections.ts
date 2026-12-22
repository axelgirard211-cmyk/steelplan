import { getProfile } from '../catalog/index';
import type { Hole } from '../geometry/holes';
import type { Member } from '../geometry/member';
import type { ProjectParams } from '../model/project';
import type { Weld } from '../geometry/weld';
import { add, dot, scale, sub, type Vec3 } from '../math/vec3';
import { fibreAbscissa, memberFrame } from '../geometry/member';
import { distanceAuSegment } from './connections/geom';
import { jarretsParTraverse } from './connections/liaisons';
import { attachesDePannes, percerEnSymetrie } from './connections/attaches';
import { attachesDeLisses, percerPoteauxEnSymetrie } from './connections/lisses';
import { passagesDeLiernes, percerPannesPourLiernes } from './connections/liernes';
import { eclisses, goussets } from './connections/eclisses';
import { attachesDeChevetres } from './connections/chevetres';
import { consoles, faitages, genoux, piedsDePoteaux, piedsDePotelets, tetesDePoteauxSousFerme } from './connections/platines';
import { attachesDeContreventement, type AttacheCV } from './connections/contreventement';
import { tetesDePotelets } from './connections/potelets';
import { raidisseursDePoteaux } from './connections/raidisseurs';
import { souduresDesAttaches, souduresDesJarrets, souduresDesToles } from './connections/soudures';
import { rienDeRetouche } from '../model/retouches3d';
import { piecesDuModele, retoucherLesCordons, retoucherLesToles } from './retouches/assemblages';
import type { Constat, Haunch, Plate } from './types';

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
}

export function buildConnections(
  p: ProjectParams,
  members: readonly Member[],
  haunches: readonly Haunch[] = [],
  attachesCV: readonly AttacheCV[] = [],
  origines?: ReadonlyMap<string, Member>,
): ConnectionResult {
  const plates: Plate[] = [];
  const holes = new Map<string, Hole[]>();
  const ajouter = (memberId: string, h: Hole[]): void => {
    const l = holes.get(memberId);
    if (l) l.push(...h);
    else holes.set(memberId, [...h]);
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
  }
  if (p.truss.enabled) {
    goussets(p, members, plates, ajouter, origines);
    tetesDePoteauxSousFerme(p, members, plates, ajouter);
  }
  if (p.frame.enabled && p.connections.splice.enabled) eclisses(p, members, plates, ajouter);
  attachesDePannes(p, members, ajouter);
  const porteursEquerres = attachesDeLisses(p, members, ajouter);
  attachesDeChevetres(p, members, plates, ajouter);
  passagesDeLiernes(p, members, ajouter);
  attachesDeContreventement(p, attachesCV, plates, ajouter);
  // Après les platines de faîtage et les goussets de contreventement, que la
  // tête de potelet doit trouver — et éviter.
  tetesDePotelets(p, members, plates, ajouter);
  percerEnSymetrie(members, holes);
  percerPoteauxEnSymetrie(members, holes);
  percerPannesPourLiernes(members, holes);

  const porteurs = new Map([...porteursDesAttaches(members), ...porteursEquerres]);
  const porteursJarrets = new Map([...jarrets].flatMap(([t, l]) => l.map((h) => [h.id, t] as const)));

  // La main passe après les assemblages et avant les cordons : une tôle épaissie
  // ou déplacée reçoit les siens, une tôle effacée n'en a pas.
  const retouchees = rienDeRetouche(p.retouches3d) ? null : retoucherLesToles(p, members, plates, holes);
  const posees = retouchees?.plates ?? plates;

  // Les cordons se déduisent des pièces posées et de leurs porteurs : ils ne
  // sont pas saisis séparément.
  const welds = [
    ...souduresDesToles(p, posees, parId),
    ...souduresDesJarrets(p, haunches, porteursJarrets, parId, posees),
    ...souduresDesAttaches(members, porteurs, parId),
  ];
  if (!retouchees) return { plates, holes, welds, porteurs, porteursJarrets, constats: [] };
  const cordons = retoucherLesCordons(p, welds, piecesDuModele(members, haunches, posees));
  return { plates: posees, holes, welds: cordons.welds, porteurs, porteursJarrets, constats: [...retouchees.constats, ...cordons.constats] };
}

/**
 * Échantignolle → la pièce qui la porte : la traverse, la console ou la
 * membrure dont le MÉTAL est sous elle — ou la tête de poteau, pour la panne
 * sablière posée à son aplomb.
 *
 * ⚠ « Sous elle » se juge entre les COUPES de la pièce, pas sur son épure. La
 * traverse commence au point de travail, à l'axe du poteau, mais son métal ne
 * commence qu'au nu de la platine : l'échantignolle de la sablière, à l'aplomb
 * du poteau, aurait été soudée sur une traverse qui n'existe pas à cet endroit.
 */
function porteursDesAttaches(members: readonly Member[]): Map<string, string> {
  const out = new Map<string, string>();
  const porteurs = members.filter(
    (m) => m.role === 'traverse' || m.role === 'console' || m.role === 'membrure-sup',
  );
  const poteaux = members.filter((m) => m.role === 'poteau');
  for (const at of members.filter((m) => m.role === 'attache')) {
    const milieu = scale(add(at.start, at.end), 0.5);
    const portee = getProfile(at.profileId).h + 20;
    const meilleur = porteurs
      .filter((m) => dansLeMetal(m, milieu))
      .map((m) => ({ m, d: distanceAuSegment(milieu, m) - getProfile(m.profileId).h / 2 }))
      .filter((x) => x.d < portee)
      .sort((a, b) => a.d - b.d)[0];
    if (meilleur) {
      out.set(at.id, meilleur.m.id);
      continue;
    }
    // Panne sablière : l'échantignolle coiffe la tête de poteau.
    const tete = poteaux.find((po) => {
      const pr = getProfile(po.profileId);
      return (
        Math.abs(milieu.x - po.end.x) < pr.b &&
        // À l'aplomb de la section du poteau, et non simplement « près » : une
        // échantignolle de rive, en l'air au bout d'un débord, n'y est pas.
        Math.abs(milieu.y - po.end.y) < pr.h / 2 + 10 &&
        milieu.z > po.end.z &&
        milieu.z - po.end.z < 2 * pr.h + portee
      );
    });
    if (tete) out.set(at.id, tete.id);
  }
  return out;
}

/**
 * `q` tombe-t-il entre les deux coupes de `m`, sur la fibre de la section qui
 * lui fait face ?
 *
 * ⚠ Pas sur l'AXE : une traverse en pente coupée d'aplomb au faîtage s'arrête
 * plus loin en haut qu'à l'axe. L'échantignolle de la faîtière, posée sur la
 * semelle haute à trois centimètres du faîtage, en était déclarée « hors du
 * métal » — et partait en pièce volante.
 */
function dansLeMetal(m: Member, q: Vec3): boolean {
  const f = memberFrame(m);
  const d = sub(q, m.start);
  const demi = getProfile(m.profileId).h / 2;
  const fibre = { y: 0, z: Math.max(-demi, Math.min(demi, dot(d, f.az))) };
  const s0 = fibreAbscissa(f, m.start, m.cutStart, fibre);
  const s1 = fibreAbscissa(f, m.start, m.cutEnd, fibre);
  const s = dot(d, f.ax);
  return s >= Math.min(s0, s1) - 1 && s <= Math.max(s0, s1) + 1;
}
