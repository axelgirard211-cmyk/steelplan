import { useEffect, useReducer, useRef } from 'react';
import type { Bilan } from '../../core/comparaison/bilan';
import type { Demande } from '../../core/comparaison/taches';
import { sansEtats } from '../../core/model/etats';
import type { ProjectParams } from '../../core/model/project';
import { INTERROMPU, type Fil } from '../enFond';
import { ouvrirComparaison } from './comparerEnFond';

/** Un état à résumer. */
export interface Sujet {
  readonly id: string;
  readonly projet: ProjectParams;
  /** Tout ce dont le bilan dépend, comparé par identité : on ne recalcule que si l'un change. */
  readonly cle: readonly unknown[];
}

export interface EtatDuBilan {
  /** Dernier bilan obtenu, même quand un nouveau se calcule. */
  readonly bilan: Bilan | null;
  readonly enCours: boolean;
  readonly erreur: string;
}

interface Memoire {
  readonly cle: readonly unknown[];
  readonly bilan: Bilan | null;
  readonly erreur: string;
}

/** Gardée d'une visite à l'autre : revenir à la vue ne recalcule rien. */
const memoire = new Map<string, Memoire>();

const memesCles = (a: readonly unknown[] | undefined, b: readonly unknown[]): boolean =>
  a !== undefined && a.length === b.length && a.every((x, i) => x === b[i]);

/** Les bilans des états donnés, calculés un à un sur un autre fil. */
export function useBilans(sujets: readonly Sujet[]): (id: string) => EtatDuBilan {
  const fil = useRef<Fil<Demande> | null>(null);
  const demandes = useRef(new Map<string, readonly unknown[]>());
  const [, redessiner] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const enAttente = demandes.current;
    return () => {
      fil.current?.fermer();
      fil.current = null;
      enAttente.clear();
    };
  }, []);

  useEffect(() => {
    for (const s of sujets) {
      if (memesCles(memoire.get(s.id)?.cle, s.cle) || memesCles(demandes.current.get(s.id), s.cle)) continue;
      demandes.current.set(s.id, s.cle);
      fil.current ??= ouvrirComparaison();
      const rendre = (m: Memoire): void => {
        // Le sujet a changé entre-temps : cette réponse n'est plus la sienne.
        if (demandes.current.get(s.id) !== s.cle) return;
        demandes.current.delete(s.id);
        memoire.set(s.id, m);
        redessiner();
      };
      fil.current.demander<Bilan>({ tache: 'bilan', projet: sansEtats(s.projet) }).then(
        (bilan) => rendre({ cle: s.cle, bilan, erreur: '' }),
        (e: Error) => {
          if (e.message !== INTERROMPU) rendre({ cle: s.cle, bilan: null, erreur: e.message });
        },
      );
    }
  });

  return (id) => {
    const s = sujets.find((x) => x.id === id);
    const m = memoire.get(id);
    return { bilan: m?.bilan ?? null, enCours: !s || !memesCles(m?.cle, s.cle), erreur: m?.erreur ?? '' };
  };
}
