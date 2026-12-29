import { getProfile } from '../../catalog/index';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { add, dot, scale, sub, type Vec3 } from '../../math/vec3';
import { distanceAuSegment } from './geom';

/** Deux pièces à cela près aussi près l'une que l'autre (mm). */
const AUSSI_PRES = 0.1;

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
export function porteursDesAttaches(members: readonly Member[]): Map<string, string> {
  const out = new Map<string, string>();
  const porteurs = members.filter(
    (m) => m.role === 'traverse' || m.role === 'console' || m.role === 'membrure-sup',
  );
  const poteaux = members.filter((m) => m.role === 'poteau');
  for (const at of members.filter((m) => m.role === 'attache')) {
    const milieu = scale(add(at.start, at.end), 0.5);
    const portee = getProfile(at.profileId).h + 20;
    const proches = porteurs
      .filter((m) => dansLeMetal(m, milieu))
      .map((m) => ({ m, d: distanceAuSegment(milieu, m) - getProfile(m.profileId).h / 2 }))
      .filter((x) => x.d < portee);
    // ⚠ Les deux cornières d'une membrure sont à la même distance : la première, et non celle
    // que désigne la poussière du calcul, qui change dès qu'on tourne la ferme.
    const dMin = Math.min(...proches.map((x) => x.d));
    const meilleur = proches.find((x) => x.d < dMin + AUSSI_PRES);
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
