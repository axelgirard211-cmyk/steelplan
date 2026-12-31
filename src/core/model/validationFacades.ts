import { findProfile, profilesByFamily } from '../catalog/index';
import { profilsDuPortique } from './frame';
import type { ProjectParams } from './project';
import { ailesBoulonnees, boulonAuPoteau } from './trusquinage';
import { remedeEtroit } from './validationPannes';

/**
 * CONTRÔLES DES FAÇADES : lisses et chevêtres d'ouverture, qui partagent un plan
 * et se boulonnent par leurs ailes.
 */
export function verifierFacades(
  p: ProjectParams,
  err: (path: string, message: string) => void,
  warn: (path: string, message: string) => void,
): void {
  const bolt = p.connections.secondaryBolt;
  const ouvertures = p.ouvertures.enabled && p.ouvertures.items.length > 0;
  const lisse = p.secondary.rails.enabled ? findProfile(p.secondary.rails.profile) : undefined;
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
        `${nom} en ${pr.id} : l’aile est trop étroite pour un boulon M${bolt.d}, dont la rondelle monterait sur le congé ou le trou approcherait trop du bord. ${remedeEtroit(assez?.id, bolt)}`,
      );
    }
  }

  // Ce qui porte les lisses : chacune n'en prend que la demi-semelle, celle d'à côté l'autre.
  if (!lisse || ailesBoulonnees(lisse, bolt).length === 0) return;
  const { frame, secondary } = p;
  const pignon = profilsDuPortique(p, true).poteau;
  const appuis: readonly (readonly [chemin: string, nom: string, id: string])[] = [
    ['frame.columnProfile', 'Poteaux', frame.columnProfile],
    ...(pignon === frame.columnProfile ? [] : [['frame.gableColumnProfile', 'Poteaux de pignon', pignon] as const]),
    ...(secondary.gablePosts.enabled && secondary.rails.onGables ? [['secondary.gablePosts.profile', 'Potelets', secondary.gablePosts.profile] as const] : []),
  ];
  for (const [chemin, nom, id] of appuis) {
    const pr = findProfile(id);
    if (!pr || boulonAuPoteau(pr, bolt).loge) continue;
    const assez = profilesByFamily(pr.family).find((q) => q.h >= pr.h && boulonAuPoteau(q, bolt).loge);
    warn(
      chemin,
      `${nom} en ${pr.id} : la semelle est trop étroite pour y boulonner en M${bolt.d} une lisse de chaque côté, le trou approcherait trop du bord ou l’écrou de l’âme. ${remedeEtroit(assez?.id, bolt)}`,
    );
  }
}
