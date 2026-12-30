import { diametreNominal } from '../../core/build/bolts';
import { LIBELLE_TOLE, type StructuralModel } from '../../core/build/types';
import { getProfile } from '../../core/catalog/index';
import { boulonsDe } from '../../core/edition3d/ensemble';
import type { Genre } from '../../core/edition3d/inventaire';
import { lexique } from '../../core/edition3d/lexique';
import { enMm } from '../../core/math/nombre';
import { NOM_DU_ROLE } from './commandes/tracer';

/** NOM COURT d'un objet, tel qu'il se lit près du pointeur : son repère, et ce qu'il est. */
export function nommer(m: StructuralModel, id: string): string {
  const lx = lexique(m);
  const b = lx.barres.get(id);
  if (b) return `${b.assemblage || b.mark} · ${getProfile(b.profileId).id}`;
  const t = lx.toles.get(id);
  if (t) return `${t.mark} · ${LIBELLE_TOLE[t.kind]} de ${enMm(t.thickness)}`;
  const h = lx.jarrets.get(id);
  if (h) return `${h.mark} · Jarret ${getProfile(h.profileId).id}`;
  const w = lx.cordons.get(id);
  if (w) return w.type === 'bout-a-bout' ? 'Soudure bout à bout' : `Cordon a${enMm(w.throat)}`;
  const v = boulonsDe(m).get(id);
  return v ? `Boulon M${diametreNominal(v)}` : id;
}

/** Ce qu'est une pièce, au singulier : une liste écrit « Poteau × 4 ». */
export function nomDuGenre(g: Genre): string {
  switch (g.sorte) {
    case 'barre':
      return NOM_DU_ROLE[g.role].replace(/^./u, (c) => c.toUpperCase());
    case 'tole':
      return LIBELLE_TOLE[g.nature];
    case 'jarret':
      return 'Jarret';
    case 'cordon':
      return 'Soudure';
    case 'batiment':
      return 'Tout le bâtiment';
    case 'perdue':
      return 'Pièce qui n’existe plus';
  }
}
