import { findProfile } from '../catalog/index';
import { entraxeSurSemelle, holeDiameter, minEdgeDistance } from './connections';
import type { ProjectParams } from './project';

/** Au-delà, ce n'est plus un raidisseur : aucun plat courant ne s'y prête (mm). */
const RAIDISSEUR_MAXI = 60;

/**
 * Contrôles du genou qui tiennent au POTEAU : ses raidisseurs, et la place des
 * boulons sur sa semelle.
 *
 * ⚠ Les pinces n'étaient contrôlées que sur la platine, qui déborde du poteau de
 * tous côtés. La semelle du poteau, elle, est plus étroite : à 100 mm d'entraxe
 * sur un IPE 270, un M20 se perçait à 17 mm du bord pour 26 au minimum.
 */
export function verifierGenou(
  p: ProjectParams,
  err: (path: string, message: string) => void,
  warn: (path: string, message: string) => void,
): void {
  const { raidisseurs: r, rafterToColumn: e, ridge } = p.connections;
  if ((r.bas || r.haut) && !(r.epaisseur > 0 && r.epaisseur <= RAIDISSEUR_MAXI)) {
    err('connections.raidisseurs.epaisseur', `Épaisseur de raidisseur attendue entre 1 et ${RAIDISSEUR_MAXI} mm.`);
  }

  for (const [path, pl] of [
    ['connections.rafterToColumn', e],
    ['connections.ridge', ridge],
  ] as const) {
    if (!Number.isInteger(pl.cols) || pl.cols < 2 || pl.cols % 2 !== 0) {
      err(`${path}.cols`, 'Les files de boulons vont par paires, de part et d’autre de l’âme : une file centrale tomberait dedans.');
    }
  }

  const poteaux = new Set([p.frame.columnProfile, ...(p.frame.distinctGableFrame ? [p.frame.gableColumnProfile] : [])]);
  for (const id of poteaux) {
    const po = findProfile(id);
    if (po?.shape !== 'I') continue;
    const bord = po.b / 2 - ((e.cols - 1) * e.gauge) / 2;
    const mini = minEdgeDistance(e.bolt);
    if (bord <= holeDiameter(e.bolt) / 2) {
      err('connections.rafterToColumn.gauge', `Boulons hors de la semelle du poteau ${po.id} (${po.b} mm de large) : réduire l’entraxe des files.`);
    } else if (bord < mini) {
      warn(
        'connections.rafterToColumn.gauge',
        `Boulons à ${Math.floor(bord)} mm du bord de la semelle du poteau ${po.id}, pour ${Math.ceil(mini)} mm au minimum (EN 1993-1-8) : réduire l’entraxe des files ou le diamètre.`,
      );
    }
    const assise = entraxeSurSemelle(po, e.bolt);
    if (e.gauge < assise) {
      warn(
        'connections.rafterToColumn.gauge',
        `Entraxe de files de ${e.gauge} mm : la rondelle d’un M${e.bolt.d} porte sur le congé du poteau ${po.id}. Prévoir au moins ${assise} mm.`,
      );
    }
  }
}
