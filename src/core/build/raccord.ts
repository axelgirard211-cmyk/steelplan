import { getProfile } from '../catalog/index';
import { squareCut, type Member } from '../geometry/member';
import { dot, EX, EZ, v3 } from '../math/vec3';
import { holeDiameter, minEdgeDistance } from '../model/connections';
import { leftSlopeRad, rafterLength, rightSlopeRad, roofNormal, roofUphill } from '../model/grid';
import { noeudsDePoutreAuVent } from '../model/poutreAuVent';
import type { ProjectParams } from '../model/project';
import { versantDePannes, type CoteDeVersant } from '../model/versants';
import { releveDuPortique } from './buildFrame';
import { dispositionDAttache } from './connections/contreventement';
import { gablePostStations, teteDePotelet } from './secondaire/facades';
import { corniereSousPanne } from './secondaire/pannes';

/**
 * LA PLACE DU JOINT d'une traverse livrée en deux tronçons.
 *
 * ⚠ Il se faisait exactement à mi-rampant. Sur le bâtiment par défaut, c'est sous une
 * échantignolle, au droit du potelet de pignon et, avec une poutre au vent en K, dans son
 * gousset : trois pièces au même endroit, et pas de quoi passer une clé.
 */

/** La traverse `id` du générateur est-elle déjà l'un de deux tronçons ? */
export const estUnTroncon = (id: string): boolean => /[ab]$/.test(id);

/** Une longueur de traverse déjà prise, depuis l'égout (mm). */
type Bande = readonly [de: number, a: number];

/** Pas auquel se cote un joint (mm). */
const PAS = 10;

/** Au bout d'une traverse, quand ni jarret ni gousset n'y va plus loin : la place de monter (mm). */
const BOUT_LIBRE = 300;

/**
 * Distance de l'égout au joint, suivant le rampant (mm) : là où on le demande, ou au plus près
 * qui laisse passer la clé derrière chaque platine.
 *
 * La même pour toutes les files, pignons compris : les tronçons gardent ainsi leur repère.
 */
export function positionDuRaccord(p: ProjectParams, cote: CoteDeVersant): number {
  return placeDuRaccord(p, cote).position;
}

/** La même distance, et si une clé y passe : entre des pannes trop serrées, elle ne passe nulle part. */
export function placeDuRaccord(p: ProjectParams, cote: CoteDeVersant): { readonly position: number; readonly libre: boolean } {
  const L = rafterLength(p.grid, cote);
  const voulue = Math.round((L * p.connections.splice.position) / 100 / PAS) * PAS;
  const prises = longueursPrises(p, cote, L);
  const libre = (s: number): boolean => s > 0 && s < L && prises.every(([de, a]) => s <= de || s >= a);
  const bords = prises.flatMap(([de, a]) => [Math.floor(de / PAS) * PAS, Math.ceil(a / PAS) * PAS]);
  const possibles = [voulue, ...bords].filter(libre).sort((a, b) => Math.abs(a - voulue) - Math.abs(b - voulue) || a - b);
  const position = possibles[0];
  // Rien de libre : il se fait là où on le demande, faute de mieux.
  return position === undefined ? { position: voulue, libre: false } : { position, libre: true };
}

/** Longueurs de traverse où le joint ne peut pas se faire, la place de la clé comprise. */
function longueursPrises(p: ProjectParams, cote: CoteDeVersant, L: number): Bande[] {
  const { connections: c, frame: f, grid: g, secondary: s } = p;
  // Derrière la platine : la tête du boulon, puis la clé et la main.
  const cle = c.splice.thickness + 4 * c.splice.bolt.d;
  const autour = (centre: number, demi: number): Bande => [centre - demi - cle, centre + demi + cle];

  const alpha = cote === 'gauche' ? leftSlopeRad(g) : rightSlopeRad(g);
  const [cosA, sinA] = [Math.cos(alpha), Math.sin(alpha)];
  const egout = cote === 'gauche' ? 0 : g.span;
  const attaches = attachesDePoutreAuVent(p, cote, L, cosA);
  const auNuDuPoteau = (getProfile(f.columnProfile).h / 2 + c.rafterToColumn.thickness) / cosA;
  const genou = auNuDuPoteau + Math.max(BOUT_LIBRE, f.haunch.enabled ? f.haunch.length : 0);
  const sommet = g.roofType === 'monopente' ? genou : c.ridge.thickness + Math.max(BOUT_LIBRE, f.ridgeHaunch.enabled ? f.ridgeHaunch.length : 0);

  const out: Bande[] = [[-Infinity, genou + cle], [L - sommet - cle, Infinity], ...attaches.map(([de, a]): Bande => [de - cle, a + cle])];
  if (s.purlins.enabled) {
    const n = roofNormal(g, egout);
    const m = roofUphill(g, egout);
    // L'échantignolle est à cheval sur la panne, mais pas centrée sur elle.
    const decalage = dot(corniereSousPanne(p, cote, v3(0, n.y, n.z)).centre, v3(0, m.y, m.z));
    for (const l of versantDePannes(p, cote).pannes) {
      const panne = Math.abs(l.y - egout) / cosA;
      out.push(autour(panne, getProfile(s.purlins.profile).b / 2));
      if (c.purlinCleat.enabled) out.push(autour(panne + decalage, getProfile(c.purlinCleat.profile).b));
    }
  }
  if (s.gablePosts.enabled) {
    const { b, h } = getProfile(s.gablePosts.profile);
    for (const y of gablePostStations(p).filter((q) => Math.abs(q - egout) < L * cosA)) {
      // ⚠ La tête est SOUS la traverse : la pente la ramène vers l'égout.
      const tete = teteDePotelet(p, y, 0).z - releveDuPortique(p, 0) - g.eaveHeight;
      out.push(autour(Math.abs(y - egout) * cosA + tete * sinA, Math.max(b, h) / 2));
    }
  }
  return out;
}

/**
 * Où la poutre au vent se soude sur une traverse, suivant sa longueur (mm) : aux deux bouts de
 * chacun de ses panneaux, et en leur milieu quand elle est en K. Le gousset est celui que posera `dispositionDAttache`.
 */
function attachesDePoutreAuVent(p: ProjectParams, cote: CoteDeVersant, L: number, cosA: number): Bande[] {
  const { roof } = p.bracing;
  if (!roof.enabled) return [];
  const { d, cls } = p.connections.gusset.bolt;
  const pince = Math.max(1.5 * holeDiameter({ d, cls }), minEdgeDistance({ d, cls }));
  const diametre = getProfile(roof.profile).h;
  const nu = (getProfile(p.frame.columnProfile).h / 2 + p.connections.rafterToColumn.thickness) / cosA;
  // La traverse couchée sur l'axe X, son âme droite : l'attache ne dépend que de l'angle du tube.
  const traverse: Member = {
    id: '',
    role: 'traverse',
    profileId: p.frame.rafterProfile,
    grade: p.frame.grade,
    start: v3(0, 0, 0),
    end: v3(L, 0, 0),
    up: EZ,
    mirrored: false,
    cutStart: squareCut(v3(nu, 0, 0), EX, -1),
    cutEnd: squareCut(v3(L - (p.grid.roofType === 'monopente' ? nu : p.connections.ridge.thickness), 0, 0), EX, 1),
    holes: [],
    notches: [],
    porteur: null,
    mark: '',
    assemblage: '',
    position: '',
  };
  /** Le gousset du nœud `s`, pour un tube qui part vers le nœud `vers` de la file d'à côté. */
  const gousset = (s: number, vers: number): Bande[] => {
    const l = Math.hypot(vers - s, p.grid.baySpacing);
    const a = v3((vers - s) / l, p.grid.baySpacing / l, 0);
    const at = dispositionDAttache(p, traverse, v3(s, 0, 0), a, EZ, 0, diametre);
    if (!at) return [];
    const trous = at.boulons.map((x) => s + x * dot(a, EX));
    return [[Math.min(...trous) - pince, Math.max(...trous) + pince]];
  };
  const egout = cote === 'gauche' ? 0 : p.grid.span;
  const noeuds = noeudsDePoutreAuVent(p, cote).map((y) => Math.abs(y - egout) / cosA);
  return noeuds.slice(1).flatMap((haut, i) => {
    const bas = noeuds[i] as number;
    if (roof.shape !== 'k') return [...gousset(bas, haut), ...gousset(haut, bas)];
    const milieu = (bas + haut) / 2;
    // Les deux brins d'un K se partagent le gousset de leur nœud, d'un panneau à l'autre aussi.
    const suivant = noeuds[i + 2];
    const brins = suivant === undefined ? [] : gousset(haut, (haut + suivant) / 2);
    return [...(i === 0 ? gousset(bas, milieu) : []), ...reunir([...gousset(haut, milieu), ...brins]), ...reunir([...gousset(milieu, bas), ...gousset(milieu, haut)])];
  });
}

/** Une seule longueur, de la première à la dernière. */
const reunir = (l: readonly Bande[]): Bande[] => (l.length === 0 ? [] : [[Math.min(...l.map((x) => x[0])), Math.max(...l.map((x) => x[1]))]]);
