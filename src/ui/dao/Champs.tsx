import type { ReactNode } from 'react';
import { ChampNombre } from '../champs';
import { auDixieme } from './valeurs';

/** Une partie de la palette : son titre, et ce qu'elle règle. */
export function Rubrique({ titre, children }: { titre: string; children: ReactNode }): JSX.Element {
  return (
    <section className="dao-rubrique">
      <h4>{titre}</h4>
      {children}
    </section>
  );
}

/** Une propriété et sa valeur. */
export function Ligne({ nom, children }: { nom: string; children: ReactNode }): JSX.Element {
  return (
    <>
      <dt>{nom}</dt>
      <dd>{children}</dd>
    </>
  );
}

/** Une cote dans un tableau : elle porte son nom pour qui ne voit pas l'en-tête de sa colonne. */
export function Cote({ nom, valeur, onChange, pas = 1, min, max }: { nom: string; valeur: number; onChange(v: number): void; pas?: number; min?: number; max?: number }): JSX.Element {
  return (
    <label>
      <span className="visually-hidden">{nom}</span>
      <ChampNombre valeur={auDixieme(valeur)} pas={pas} onChange={onChange} {...(min === undefined ? {} : { min })} {...(max === undefined ? {} : { max })} />
    </label>
  );
}
