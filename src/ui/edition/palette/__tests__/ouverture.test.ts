import { isValidElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ouverturePrise } from '../../../../core/edition3d/ouvertures';
import { DEFAULT_PROJECT } from '../../../../core/model/defaults';
import type { Ouverture } from '../../../../core/model/ouvertures';
import type { ProjectParams } from '../../../../core/model/project';
import { essai, type Essai } from '../../__tests__/essai';
import { FicheDOuverture } from '../FicheDOuverture';

/** LA FICHE D'UNE OUVERTURE : le cadre choisi, on règle le vide, et non ses barres. */
const OU1: Ouverture = { id: 'OU1', face: 'long-pan-gauche', type: 'porte', position: 8000, largeur: 900, hauteur: 2100, allege: 0 };
const p: ProjectParams = { ...DEFAULT_PROJECT, ouvertures: { ...DEFAULT_PROJECT.ouvertures, enabled: true, items: [OU1, { ...OU1, id: 'OU2', position: 14_000 }] } };

interface Champ {
  readonly valeur: unknown;
  onChange(v: unknown): void;
}

const prise = (e: Essai): Ouverture | null => ouverturePrise(e.depot.projet(), e.m(), { pieces: e.s.selection() });

/** Ses champs, par leur nom : ce qu'ils montrent, et ce que fait leur saisie. */
function champs(e: Essai): ReadonlyMap<string, Champ> {
  const out = new Map<string, Champ>();
  const visiter = (x: ReactNode): void => {
    if (Array.isArray(x)) return x.forEach(visiter);
    if (!isValidElement<{ nom?: string; children?: ReactNode }>(x)) return;
    const { nom, children } = x.props;
    if (nom !== undefined && isValidElement<Champ>(children)) out.set(nom, children.props);
    else visiter(children);
  };
  const o = prise(e);
  if (o) visiter(FicheDOuverture({ session: e.s, o }));
  return out;
}
const saisir = (e: Essai, nom: string, v: unknown): void => (champs(e).get(nom) as Champ).onChange(v);
const montre = (e: Essai): Record<string, unknown> => Object.fromEntries([...champs(e)].map(([nom, x]) => [nom, x.valeur]));

const choisi = (...ids: string[]): Essai => {
  const e = essai(p);
  e.s.choisir(ids);
  return e;
};

describe('fiche d’une ouverture', () => {
  it('elle montre les cotes du vide, et chaque saisie refait la façade autour', () => {
    const e = choisi('OU1-MG', 'OU1-MD', 'OU1-LT');
    expect(montre(e)).toEqual({ Nature: 'porte', 'Largeur du passage': 900, 'Hauteur du passage': 2100, Allège: 0, Façade: 'long-pan-gauche', 'Depuis la file 1': 8000 });
    saisir(e, 'Largeur du passage', 1200);
    saisir(e, 'Hauteur du passage', 1000);
    saisir(e, 'Allège', 1100);
    saisir(e, 'Depuis la file 1', 9000);
    saisir(e, 'Nature', 'chassis');
    expect(e.depot.projet().ouvertures.items).toEqual([{ ...OU1, type: 'chassis', largeur: 1200, hauteur: 1000, allege: 1100, position: 9000 }, { ...OU1, id: 'OU2', position: 14_000 }]);
    expect(e.journal()).toMatch(/✓ Changer la largeur de l’ouverture OU1\nOuverture OU1 : largeur 1\s200 mm\. La façade a suivi\./);
    expect(e.journal()).toMatch(/✓ Changer la nature de l’ouverture OU1\nOuverture OU1 : châssis\.$/);
    // La traverse basse est venue avec l'allège, et rien n'a été posé pièce par pièce.
    expect(e.m().members.some((b) => b.id === 'OU1-TB')).toBe(true);
    expect(e.depot.projet().retouches3d).toEqual(p.retouches3d);
  });

  it('au pignon, elle se compte depuis la file A', () => {
    const e = choisi('OU1-MG', 'OU1-MD', 'OU1-LT');
    saisir(e, 'Façade', 'pignon-ouest');
    expect(montre(e)).toMatchObject({ Façade: 'pignon-ouest', 'Depuis la file A': 8000 });
  });

  it('ce que le bâtiment ne reçoit pas est refusé, et la fiche garde ce qu’il a', () => {
    const e = choisi('OU1-MG', 'OU1-MD', 'OU1-LT');
    saisir(e, 'Depuis la file 1', 11_600);
    expect(e.journal()).toMatch(/Changer la position de l’ouverture OU1 : refusé\. Ouverture OU1 : rencontre le poteau de la file 3/);
    expect(e.depot.projet()).toEqual(p);
    expect(montre(e)).toMatchObject({ 'Depuis la file 1': 8000 });
  });

  it('un seul de ses montants suffit ; avec une autre pièce, ou un second cadre, ce sont des barres', () => {
    expect(prise(choisi('OU1-MD'))).toEqual(OU1);
    expect(prise(choisi('OU1-MD', '2-PG'))).toBeNull();
    expect(prise(choisi('OU1-MD', 'OU2-MG'))).toBeNull();
    expect(prise(choisi('2-PG'))).toBeNull();
    expect(prise(choisi())).toBeNull();
  });
});
