import { estUnBordereau } from './postes';
import { appliquerRetouches, type PlancheRetouchee, type RetouchesDePlanche } from './retouches';
import type { Sheet } from './sheet';

/**
 * CE QUI RESTE À REVOIR AVANT D'IMPRIMER.
 *
 * ⚠ Le modèle redessine une planche ; ses retouches restent, à la même place. L'éditeur montrait
 * bien en violet celles qui n'allaient plus, mais à qui rouvrait la planche : qui imprimait le
 * dossier n'en savait rien. Et celles d'une planche disparue s'en allaient sans un mot.
 */
export interface Suivi {
  /** Les planches qui ont de quoi revoir, dans l'ordre du dossier, et combien. */
  readonly planches: readonly { readonly sheet: Sheet; readonly nombre: number }[];
  /** Les retouches dont la planche n'est plus au dossier : elles reviendraient avec elle. */
  readonly orphelines: readonly RetouchesDePlanche[];
}

/** ⚠ Un geste ne retouche qu'une planche, et une planche en porte des milliers de traits : les autres ne se recomposent pas. */
const composees = new WeakMap<RetouchesDePlanche, { readonly generee: Sheet; readonly vue: PlancheRetouchee }>();

/** La planche telle qu'elle s'imprime, et ce qu'elle a à revoir. */
export function retouchee(sheet: Sheet, r: RetouchesDePlanche | undefined): PlancheRetouchee {
  if (!r) return { sheet, aRevoir: 0 };
  const deja = composees.get(r);
  if (deja?.generee === sheet) return deja.vue;
  const vue = appliquerRetouches(sheet, r);
  composees.set(r, { generee: sheet, vue });
  return vue;
}

export function suivre(dossier: readonly Sheet[], retouches: ReadonlyMap<string, RetouchesDePlanche>): Suivi {
  const presentes = new Set(dossier.map((s) => s.id));
  return {
    planches: dossier.flatMap((sheet) => {
      const nombre = retouchee(sheet, retouches.get(sheet.id)).aRevoir;
      return nombre > 0 ? [{ sheet, nombre }] : [];
    }),
    // Un bordereau accompagne le dossier sans en être.
    orphelines: [...retouches.values()].filter((r) => !presentes.has(r.planche) && !estUnBordereau(r.planche)),
  };
}
