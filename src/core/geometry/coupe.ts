import { getProfile } from '../catalog/index';
import { decimal } from '../math/nombre';
import { rad2deg, roundMm } from '../math/tolerance';
import { cutLengths, inclinaisonDeCoupe, type CutLengths, type Member } from './member';

/**
 * LES COUPES D'UNE BARRE, EN CLAIR — les mêmes mots sur le plan de pièce, dans la
 * gamme et sur la fiche de la vue 3D.
 */

/** En deçà, la coupe est d'équerre (rad) : un vingtième de degré. */
export const EQUERRE = (0.05 * Math.PI) / 180;

/**
 * Une coupe dite en clair : « 84,3° dans l’âme, recul 36 mm ». L'angle règle la
 * scie ; le recul, d'un bord à l'autre du profil, se trace et se vérifie au mètre.
 */
export function phraseDeCoupe(m: Member, bout: 'start' | 'end'): string {
  const p = getProfile(m.profileId);
  const pente = cutLengths(m).pentes[bout === 'start' ? 0 : 1];
  const i = inclinaisonDeCoupe(m, bout);
  const [deFace, deDessus] = p.shape === 'I' || p.shape === 'U' ? ['dans l’âme', 'dans les semelles'] : ['vu de face', 'vu de dessus'];
  const dit = [
    { angle: i.ame, recul: pente.z * p.h, plan: deFace },
    { angle: i.semelles, recul: pente.y * p.b, plan: deDessus },
  ]
    .filter((c) => Math.abs(c.angle) > EQUERRE)
    .map((c) => `${decimal(90 - rad2deg(Math.abs(c.angle)), 1)}° ${c.plan}, recul ${roundMm(Math.abs(c.recul))} mm`);
  return dit.length > 0 ? dit.join(' et ') : 'd’équerre';
}

/**
 * Longueur des deux bords d'une pièce coupée de biais, pour la vérifier une fois
 * sciée ; vide quand la longueur hors tout dit tout.
 *
 * ⚠ Deux coupes parallèles donnent deux bords ÉGAUX, et plus courts que la pièce :
 * une traverse de 9 845 mm n'a aucun bord de cette longueur.
 */
export function phraseDesRives(l: CutLengths): string {
  const inegales = l.max - l.min > 1;
  return [
    ...(l.horsTout - l.max > 1 ? [`${inegales ? 'grand' : 'chaque'} côté ${roundMm(l.max)}`] : []),
    ...(inegales ? [`petit côté ${roundMm(l.min)}`] : []),
  ].join(' — ');
}
