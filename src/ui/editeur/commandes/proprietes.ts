import type { EntiteDessin } from '../../../core/drawing/retouches';
import type { Poste } from './conversation';

/** Change des objets sur place : leur texte, leur calque, leur hauteur. */
export function changer(poste: Poste, libelle: string, cles: Iterable<string>, f: (e: EntiteDessin) => EntiteDessin): void {
  const planche = poste.planche();
  poste.ecrire(
    libelle,
    [...cles].flatMap((cle) => {
      const x = planche.objet(cle);
      return x ? planche.change(cle, f(x.source)) : [];
    }),
  );
}
