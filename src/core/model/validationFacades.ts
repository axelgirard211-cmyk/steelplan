import { findProfile, profilesByFamily } from '../catalog/index';
import type { ProjectParams } from './project';
import { ailesBoulonnees } from './trusquinage';

/**
 * CONTRÔLES DES FAÇADES : lisses et chevêtres d'ouverture, qui partagent un plan
 * et se boulonnent par leurs ailes.
 */
export function verifierFacades(
  p: ProjectParams,
  err: (path: string, message: string) => void,
  warn: (path: string, message: string) => void,
): void {
  if (!p.secondary.rails.enabled) return;
  const bolt = p.connections.secondaryBolt;
  const ouvertures = p.ouvertures.enabled && p.ouvertures.items.length > 0;
  const lisse = findProfile(p.secondary.rails.profile);
  const chevetre = ouvertures ? findProfile(p.ouvertures.profile) : undefined;

  /*
   * ⚠ Chevêtres d'ouverture : même hauteur de profil que les lisses. Ils sont
   * dans le même plan : le bardage se fixe sur leurs semelles extérieures, et les
   * plats d'attache se plaquent sur leurs semelles intérieures — à fleur des deux.
   */
  if (chevetre && lisse && Math.abs(chevetre.h - lisse.h) > 0.5) {
    err(
      'ouvertures.profile',
      `Chevêtres en ${chevetre.id} (h = ${chevetre.h} mm) et lisses en ${lisse.id} (h = ${lisse.h} mm) : ils doivent avoir la même hauteur pour que le bardage reste plan et que les attaches se plaquent.`,
    );
  }

  for (const [chemin, nom, pr] of [
    ['secondary.rails.profile', 'Lisses', lisse],
    ['ouvertures.profile', 'Chevêtres', chevetre],
  ] as const) {
    if (!pr) continue;
    const ailes = ailesBoulonnees(pr, bolt);
    if (ailes.length === 0) {
      warn(chemin, `${nom} en ${pr.id} : sans aile à plaquer sur l’appui, aucune attache n’est générée. Prendre un U, un C, un Z ou un IPE.`);
    } else if (!ailes.every((a) => a.loge)) {
      const assez = profilesByFamily(pr.family).find((q) => q.h >= pr.h && ailesBoulonnees(q, bolt).every((a) => a.loge));
      warn(
        chemin,
        `${nom} en ${pr.id} : l’aile est trop étroite pour un boulon M${bolt.d}, dont la rondelle monterait sur le congé ou le trou approcherait trop du bord. ` +
          (assez ? `${assez.id} au moins, ou boulons plus petits.` : 'Prendre des boulons plus petits.'),
      );
    }
  }
}
