/**
 * CALCUL SUR UN AUTRE FIL — le côté qui calcule.
 *
 * Chaque module `*.worker.ts` sert une fonction ordinaire, testable sans
 * navigateur ; ce fichier porte seul le dialogue entre fils, dont l'autre moitié
 * est dans `ui/enFond.ts`.
 */

/** Avancement d'un calcul long. */
export type Progres = (fait: number, total: number, libelle: string) => void;

export interface Requete<D> {
  readonly rang: number;
  readonly demande: D;
}

export type Reponse =
  | { readonly rang: number; readonly type: 'progres'; readonly fait: number; readonly total: number; readonly libelle: string }
  | { readonly rang: number; readonly type: 'fin'; readonly resultat: unknown }
  | { readonly rang: number; readonly type: 'erreur'; readonly message: string };

export function servir<D>(calculer: (demande: D, progres: Progres) => unknown): void {
  const envoyer = (r: Reponse): void => (self as unknown as { postMessage(r: Reponse): void }).postMessage(r);
  self.onmessage = (e: MessageEvent<Requete<D>>): void => {
    const { rang, demande } = e.data;
    try {
      const resultat = calculer(demande, (fait, total, libelle) => envoyer({ rang, type: 'progres', fait, total, libelle }));
      envoyer({ rang, type: 'fin', resultat });
    } catch (err) {
      envoyer({ rang, type: 'erreur', message: err instanceof Error ? err.message : String(err) });
    }
  };
}
