import { findProfile, profilesByFamily } from '../catalog/index';
import { attacheDePanne } from './attacheDePanne';
import { BOLT_DIAMETERS, type BoltSpec } from './connections';
import type { ProjectParams } from './project';

/** Ce qui sort d'affaire quand une aile est trop étroite : le premier profil assez large, s'il existe, ou de plus petits boulons. */
export function remedeEtroit(assez: string | undefined, bolt: BoltSpec): string {
  const petits = bolt.d > BOLT_DIAMETERS[0];
  if (assez) return `${assez} au moins${petits ? ', ou boulons plus petits' : ''}.`;
  return petits ? 'Prendre des boulons plus petits.' : 'Prendre une aile plus large.';
}

/** CONTRÔLE DES ATTACHES DE PANNES : la semelle de la panne et l'aile de l'échantignolle logent leurs boulons. */
export function verifierPannes(p: ProjectParams, warn: (path: string, message: string) => void): void {
  const { purlinCleat, secondaryBolt: bolt } = p.connections;
  const panne = p.secondary.purlins.enabled ? findProfile(p.secondary.purlins.profile) : undefined;
  const corniere = findProfile(purlinCleat.profile);
  if (!panne || !corniere) return;
  if (!purlinCleat.enabled) {
    warn('connections.purlinCleat.enabled', `Sans échantignolles, rien ne tient les pannes : elles restent à ${corniere.h} mm au-dessus de ce qui les porte, pour une attache à prévoir par ailleurs.`);
  }

  const { ys, dansLaPanne, dansLaCorniere } = attacheDePanne(panne, purlinCleat.enabled ? corniere : undefined, bolt);
  if (ys.length === 0) {
    warn('secondary.purlins.profile', `Pannes en ${panne.id} : sans aile à boulonner, aucune attache n’est percée. Prendre un IPE, un U, un C ou un Z.`);
  } else if (!dansLaPanne) {
    const assez = profilesByFamily(panne.family).find((q) => q.h >= panne.h && attacheDePanne(q, undefined, bolt).dansLaPanne);
    warn(
      'secondary.purlins.profile',
      `Pannes en ${panne.id} : l’aile est trop étroite pour un boulon M${bolt.d}, dont la rondelle monterait sur le congé ou le trou approcherait trop du bord. ${remedeEtroit(assez?.id, bolt)}`,
    );
  } else if (!dansLaCorniere) {
    const assez = profilesByFamily(corniere.family).find(
      (q) => q.shape === 'L' && corniere.shape === 'L' && q.a2 >= corniere.a2 && q.t >= corniere.t && attacheDePanne(panne, q, bolt).dansLaCorniere,
    );
    warn(
      'connections.purlinCleat.profile',
      `Échantignolles en ${corniere.id} : l’aile est trop étroite pour deux boulons M${bolt.d} de part et d’autre de l’âme d’une panne en ${panne.id}. ${remedeEtroit(assez?.id, bolt)}`,
    );
  }
}
