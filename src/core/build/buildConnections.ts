import { getProfile } from '../catalog/index';
import type { Hole } from '../geometry/holes';
import type { Member } from '../geometry/member';
import type { ProjectParams } from '../model/project';
import type { Weld } from '../geometry/weld';
import { add, dot, scale, sub, type Vec3 } from '../math/vec3';
import { fibreAbscissa, memberFrame } from '../geometry/member';
import { distanceAuSegment, surLAxe } from './connections/geom';
import { attachesDePannes, percerEnSymetrie } from './connections/attaches';
import { attachesDeLisses, percerPoteauxEnSymetrie } from './connections/lisses';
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

  const porteurs = new Map([...porteursDesAttaches(members), ...porteursEquerres]);
  const porteursJarrets = porteursDesJarrets(haunches, members);

  // Les cordons se déduisent des pièces posées et de leurs porteurs : ils ne
  // sont pas saisis séparément.
  const welds = [
    ...souduresDesToles(p, plates, haunches, parId),
    ...souduresDesJarrets(p, haunches, porteursJarrets, parId, plates),
    ...souduresDesAttaches(members, porteurs, parId),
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
